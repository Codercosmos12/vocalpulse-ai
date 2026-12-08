import {loadCustomGeminiApiKey} from './storage';

export type ApiKeySource = 'custom' | 'server_env' | 'none';

export interface ApiKeyStatus {
  configured: boolean;
  source: ApiKeySource;
  message?: string;
}

export interface GeminiProxyPayload {
  model: string;
  contents: unknown;
  config?: Record<string, unknown>;
  signal?: AbortSignal;
}

export interface GeminiProxyResponse {
  text: string;
  audioBase64: string | null;
  audioMimeType: string | null;
}

export class GeminiProxyError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'GeminiProxyError';
    this.status = status;
    this.code = code;
  }
}

export const API_KEY_STATUS_EVENT = 'vocalpulse:api-key-status';

let interceptorInstalled = false;

export function getClientResolvedKeyInfo(): {key: string; source: 'custom' | 'none'} {
  const custom = loadCustomGeminiApiKey();
  if (custom && custom !== 'MY_GEMINI_API_KEY') {
    return {key: custom, source: 'custom'};
  }
  return {key: '', source: 'none'};
}

const nativeFetch =
  typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch.bind(window)
    : typeof fetch === 'function'
      ? fetch
      : null;

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!nativeFetch) {
    throw new Error('Fetch API is not available in this browser environment.');
  }
  return nativeFetch(input, init);
}

export async function postGeminiProxy(payload: GeminiProxyPayload): Promise<GeminiProxyResponse> {
  if (!nativeFetch) {
    throw new Error('Fetch API is not available in this browser environment.');
  }

  const customKey = loadCustomGeminiApiKey();
  const bodyPayload: Record<string, unknown> = {
    model: payload.model,
    contents: payload.contents,
    ...(payload.config !== undefined ? {config: payload.config} : {}),
  };

  if (customKey && customKey !== 'MY_GEMINI_API_KEY') {
    bodyPayload.userApiKey = customKey;
  }

  const response = await nativeFetch('/api/gemini', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(bodyPayload),
    ...(payload.signal ? {signal: payload.signal} : {}),
  });

  const rawText = await response.text();
  let parsed: {
    text?: string;
    audioBase64?: string | null;
    audioMimeType?: string | null;
    error?: string;
    code?: string;
  } = {};

  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as typeof parsed;
    } catch {
      parsed = {
        error: `Unexpected server response (${response.status}).`,
        code: 'INVALID_RESPONSE',
      };
    }
  }

  if (!response.ok) {
    const code = parsed.code || (response.status === 429 ? 'RATE_LIMITED' : 'GENERATION_FAILED');
    const message =
      parsed.error ||
      (response.status === 429
        ? 'Voice & lesson servers are briefly busy right now. Give it a second and tap Retry Now, or paste a personal free key in Settings.'
        : `Request failed with status ${response.status}.`);

    if (
      typeof window !== 'undefined' &&
      (code === 'MISSING_API_KEY' || code === 'API_KEY_INVALID')
    ) {
      window.dispatchEvent(
        new CustomEvent<ApiKeyStatus>(API_KEY_STATUS_EVENT, {
          detail: {
            configured: false,
            source: customKey ? 'custom' : 'none',
            message,
          },
        }),
      );
    }

    throw new GeminiProxyError(message, response.status, code);
  }

  return {
    text: typeof parsed.text === 'string' ? parsed.text : '',
    audioBase64: typeof parsed.audioBase64 === 'string' ? parsed.audioBase64 : null,
    audioMimeType: typeof parsed.audioMimeType === 'string' ? parsed.audioMimeType : null,
  };
}

export function installApiFetchInterceptor(): void {
  if (interceptorInstalled || typeof window === 'undefined' || !nativeFetch) {
    return;
  }
  interceptorInstalled = true;
}

export async function checkApiKeyStatus(): Promise<ApiKeyStatus> {
  const clientInfo = getClientResolvedKeyInfo();
  if (clientInfo.source === 'custom') {
    return {configured: true, source: 'custom'};
  }

  try {
    const res = await apiFetch('/api/gemini', {method: 'GET'});
    if (res.ok) {
      const data = (await res.json()) as {configured?: boolean; source?: ApiKeySource};
      if (data.configured) {
        return {
          configured: true,
          source: data.source === 'custom' ? 'custom' : 'server_env',
        };
      }
      return {configured: false, source: 'none'};
    }
  } catch {
    // Fall back gracefully if offline
  }

  return {
    configured: false,
    source: 'none',
  };
}

export function emitApiKeyStatusRefresh(status: ApiKeyStatus): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ApiKeyStatus>(API_KEY_STATUS_EVENT, {detail: status}));
}
