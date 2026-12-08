import {GoogleGenAI} from '@google/genai';

function sanitizeApiKey(raw) {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  if (!clean || clean === 'MY_GEMINI_API_KEY' || clean === 'MY_APP_URL') return '';
  return clean;
}

function getBuiltInEnvKey() {
  return (
    sanitizeApiKey(process.env.GEMINI_API_KEY) ||
    sanitizeApiKey(process.env.API_KEY) ||
    sanitizeApiKey(process.env.VITE_GEMINI_API_KEY)
  );
}

function getHttpStatusFromError(err) {
  const message = (err instanceof Error ? err.message : String(err)).toUpperCase();
  if (
    message.includes('PERMISSION_DENIED') ||
    message.includes('API_KEY_INVALID') ||
    message.includes('API KEY NOT VALID') ||
    message.includes('403')
  ) {
    return 403;
  }
  if (
    message.includes('429') ||
    message.includes('RESOURCE_EXHAUSTED') ||
    message.includes('TOO_MANY_REQUESTS') ||
    message.includes('RATE_LIMIT')
  ) {
    return 429;
  }
  if (message.includes('503') || message.includes('UNAVAILABLE') || message.includes('OVERLOADED')) {
    return 503;
  }
  const status = err && typeof err === 'object' ? Number(err.status || err.statusCode) : NaN;
  if (Number.isFinite(status) && status >= 400 && status <= 599) {
    return status;
  }
  return 500;
}

function getErrorCode(statusCode) {
  if (statusCode === 403) return 'API_KEY_INVALID';
  if (statusCode === 429) return 'RATE_LIMITED';
  if (statusCode === 503) return 'SERVICE_UNAVAILABLE';
  return 'GENERATION_FAILED';
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method === 'OPTIONS') {
    return res.status(200).json({ok: true});
  }

  if (req.method === 'GET') {
    const serverKey = getBuiltInEnvKey();
    return res.status(200).json({
      configured: Boolean(serverKey),
      source: serverKey ? 'server_env' : 'none',
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({error: 'Method not allowed. Send POST to /api/gemini.'});
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({error: 'Invalid JSON request body.'});
      }
    }
    body = body && typeof body === 'object' ? body : {};

    const {model, contents, config, userApiKey} = body;
    const apiKey = sanitizeApiKey(userApiKey) || getBuiltInEnvKey();

    if (!apiKey) {
      return res.status(503).json({
        error: 'No Gemini API key is configured. Open Settings to paste a free Gemini API key.',
        code: 'MISSING_API_KEY',
      });
    }

    if (typeof model !== 'string' || !model.trim()) {
      return res.status(400).json({error: 'Missing required "model" parameter.'});
    }

    if (contents === undefined || contents === null) {
      return res.status(400).json({error: 'Missing required "contents" parameter.'});
    }

    const cleanModel = model.trim();
    const isTtsRequest =
      cleanModel.includes('-tts') ||
      Boolean(config && typeof config === 'object' && config.speechConfig) ||
      Boolean(
        config &&
          typeof config === 'object' &&
          Array.isArray(config.responseModalities) &&
          config.responseModalities.includes('AUDIO'),
      );

    const ai = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: cleanModel,
      contents,
      ...(config !== undefined ? {config} : {}),
    });

    const parts = response?.candidates?.[0]?.content?.parts;
    const audioPart = Array.isArray(parts)
      ? parts.find((part) => part && part.inlineData && typeof part.inlineData.data === 'string')
      : null;

    let text = '';
    try {
      text = typeof response?.text === 'string' ? response.text : '';
    } catch {
      text = '';
    }

    return res.status(200).json({
      text,
      audioBase64: audioPart?.inlineData?.data ?? null,
      audioMimeType: audioPart?.inlineData?.mimeType ?? null,
    });
  } catch (err) {
    const statusCode = getHttpStatusFromError(err);
    const message = err instanceof Error ? err.message : String(err || 'Gemini request failed.');
    return res.status(statusCode).json({
      error: message,
      code: getErrorCode(statusCode),
    });
  }
}
