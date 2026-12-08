import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import geminiProxyHandler from './api/gemini.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function sanitizeApiKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  if (!clean || clean === 'MY_GEMINI_API_KEY' || clean === 'MY_APP_URL') return '';
  return clean;
}

function getBuiltInEnvKey(): string {
  return (
    sanitizeApiKey(process.env.VITE_GEMINI_API_KEY) ||
    sanitizeApiKey(process.env.GEMINI_API_KEY) ||
    sanitizeApiKey(process.env.API_KEY)
  );
}

function resolveRequestGeminiKey(req?: Request): {
  apiKey: string;
  source: 'custom' | 'vite_env' | 'server_env' | 'none';
} {
  // 1. Custom personal Gemini API key saved by the user in Settings (localStorage)
  const customKey = sanitizeApiKey(req?.header('x-custom-gemini-key'));
  if (customKey) {
    return {apiKey: customKey, source: 'custom'};
  }

  // 2. Built-in environment key (VITE_GEMINI_API_KEY, GEMINI_API_KEY, or API_KEY)
  const viteHeaderKey = sanitizeApiKey(req?.header('x-vite-gemini-key'));
  if (viteHeaderKey) {
    return {apiKey: viteHeaderKey, source: 'vite_env'};
  }

  const serverEnvKey = getBuiltInEnvKey();
  if (serverEnvKey) {
    return {apiKey: serverEnvKey, source: 'server_env'};
  }

  return {apiKey: '', source: 'none'};
}

// Per-key v1beta client cache for Gemini TTS (speechConfig requires v1beta on SDK 3.x)
const ttsClientCache = new Map<string, GoogleGenAI>();
function getTtsClient(req?: Request): GoogleGenAI {
  const {apiKey} = resolveRequestGeminiKey(req);
  if (!apiKey) {
    throw new Error(
      'MISSING_GEMINI_API_KEY: No Gemini API key is configured. Open Settings to paste a free Gemini API key.',
    );
  }
  const existing = ttsClientCache.get(apiKey);
  if (existing) {
    return existing;
  }
  if (ttsClientCache.size >= 25) {
    const oldestKey = ttsClientCache.keys().next().value;
    if (oldestKey) ttsClientCache.delete(oldestKey);
  }
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  ttsClientCache.set(apiKey, client);
  return client;
}

const geminiClientCache = new Map<string, GoogleGenAI>();
function getGeminiClient(req?: Request): GoogleGenAI {
  const {apiKey} = resolveRequestGeminiKey(req);
  if (!apiKey) {
    throw new Error(
      'MISSING_GEMINI_API_KEY: No Gemini API key is configured. Open Settings to paste a free Gemini API key.',
    );
  }
  const existing = geminiClientCache.get(apiKey);
  if (existing) {
    return existing;
  }
  if (geminiClientCache.size >= 25) {
    const oldestKey = geminiClientCache.keys().next().value;
    if (oldestKey) geminiClientCache.delete(oldestKey);
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  geminiClientCache.set(apiKey, client);
  return client;
}

const MAX_SERVER_CACHE_ENTRIES = 160;
const SERVER_CACHE_TTL_MS = 30 * 60 * 1000;
const curriculumResponseCache = new Map<string, {payload: unknown; expiresAt: number}>();
const curriculumInFlight = new Map<string, Promise<unknown>>();

const MAX_TTS_CACHE_ENTRIES = 120;
const TTS_CACHE_TTL_MS = 60 * 60 * 1000;
const ttsResponseCache = new Map<
  string,
  {payload: {audioBase64: string; mimeType: string; voiceName: string; modelUsed: string}; expiresAt: number}
>();
const ttsInFlight = new Map<
  string,
  Promise<{audioBase64: string; mimeType: string; voiceName: string; modelUsed: string}>
>();

function getKeyScopeTag(req: Request): string {
  const {apiKey, source} = resolveRequestGeminiKey(req);
  if (source !== 'custom') return source;
  let h = 0;
  for (let i = 0; i < apiKey.length; i += 1) {
    h = (h * 31 + apiKey.charCodeAt(i)) >>> 0;
  }
  return `custom_${h}`;
}

async function runWithServerCache<T>(
  req: Request,
  cacheKey: string,
  bypassCache: boolean,
  producer: () => Promise<T>,
): Promise<T> {
  const scopedKey = `${getKeyScopeTag(req)}:${cacheKey}`;
  if (!bypassCache) {
    const cached = curriculumResponseCache.get(scopedKey);
    if (cached && cached.expiresAt > Date.now()) {
      curriculumResponseCache.delete(scopedKey);
      curriculumResponseCache.set(scopedKey, cached);
      return cached.payload as T;
    }
    if (cached) {
      curriculumResponseCache.delete(scopedKey);
    }
    const existingFlight = curriculumInFlight.get(scopedKey);
    if (existingFlight) {
      return (await existingFlight) as T;
    }
  }

  const flight = producer()
    .then((result) => {
      if (!bypassCache && result && typeof result === 'object') {
        if (curriculumResponseCache.has(scopedKey)) {
          curriculumResponseCache.delete(scopedKey);
        } else if (curriculumResponseCache.size >= MAX_SERVER_CACHE_ENTRIES) {
          const oldest = curriculumResponseCache.keys().next().value;
          if (oldest) curriculumResponseCache.delete(oldest);
        }
        curriculumResponseCache.set(scopedKey, {
          payload: result,
          expiresAt: Date.now() + SERVER_CACHE_TTL_MS,
        });
      }
      return result;
    })
    .finally(() => {
      if (!bypassCache) {
        curriculumInFlight.delete(scopedKey);
      }
    });

  if (!bypassCache) {
    curriculumInFlight.set(scopedKey, flight);
  }
  return await flight;
}

function safeParseJson<T>(rawText: string | undefined): T {
  const trimmed = (rawText ?? '{}').trim();
  const stripped = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(stripped) as T;
}

function getLevelDirective(level: unknown, languageName?: unknown, languageCode?: unknown): string {
  const tier = typeof level === 'string' && level.trim() ? level.trim() : 'Conversational';
  const langLabel = typeof languageName === 'string' && languageName.trim() ? languageName.trim() : 'the target language';
  const code = typeof languageCode === 'string' ? languageCode.toLowerCase() : '';
  const lower = tier.toLowerCase();

  // Japanese JLPT calibration
  if (code.startsWith('ja') || /^n[1-5]$/.test(lower)) {
    if (lower === 'zero') {
      return `Official Tier: Starting from Zero (Pre-JLPT N5) in ${langLabel}. Use pure Hiragana/Katakana ONLY (no Kanji), full Romaji on every item, ultra-short 2-4 word survival chunks, and slow gentle clarity.`;
    }
    if (lower === 'n5') {
      return `Official Tier: JLPT N5. Stick strictly to Hiragana, Katakana, ~100 foundational N5 Kanji with Romaji support, and polite desu/masu forms in short clear sentences.`;
    }
    if (lower === 'n4') {
      return `Official Tier: JLPT N4. Use ~300 basic Kanji, te-form/ta-form/nai-form connectors, and blend polite desu/masu with friendly plain forms.`;
    }
    if (lower === 'n3') {
      return `Official Tier: JLPT N3. Use ~650 common Kanji, natural spoken contractions (~てる, ~ちゃう, んだ), nuance particles, and realistic everyday speed.`;
    }
    if (lower === 'n2') {
      return `Official Tier: JLPT N2. Use ~1,000+ Kanji, fluent register switching between natural casual speech and workplace Keigo, idiomatic expressions, and native-level cadence.`;
    }
    if (lower === 'n1') {
      return `Official Tier: JLPT N1. Use full Joyo Kanji, nuanced literary/business/idiomatic expressions, subtle implications, and full native speed.`;
    }
  }

  // Mandarin / Cantonese HSK calibration
  if (code.startsWith('zh') || code.startsWith('yue') || lower.startsWith('hsk')) {
    if (lower === 'zero') {
      return `Official Tier: Starting from Zero (Pre-HSK 1) in ${langLabel}. Use 1-3 syllable survival expressions with full tone-marked Pinyin and ultra-clear tone contrast.`;
    }
    if (lower === 'hsk 1') {
      return `Official Tier: HSK 1. Stay strictly within ~150 core words, simple present-time SVO sentences, and full tone-marked Pinyin scaffolding on every phrase.`;
    }
    if (lower === 'hsk 2') {
      return `Official Tier: HSK 2. Use ~300 basic words, common measure words, 了/过 basics, and full Pinyin support.`;
    }
    if (lower === 'hsk 3') {
      return `Official Tier: HSK 3. Use ~600 words, natural connectors (因为…所以, 虽然…但是), result complements, and relaxed conversational cadence.`;
    }
    if (lower === 'hsk 4') {
      return `Official Tier: HSK 4. Use ~1,200 words, natural spoken fillers (其实, 说实话, 反正), common idioms, and fluent multi-clause dialogue.`;
    }
    if (lower === 'hsk 5') {
      return `Official Tier: HSK 5. Use ~2,500 words, chengyu & colloquial phrasing, natural native speed, and minimal Pinyin scaffolding (for pronunciationGuide only put tone notes/key difficult characters rather than beginner hand-holding).`;
    }
    if (lower === 'hsk 6') {
      return `Official Tier: HSK 6 Mastery. Use 5,000+ word range, subtle cultural allusions, native rhetorical speed, and sophisticated idioms without beginner scaffolding.`;
    }
  }

  // Korean TOPIK calibration
  if (code.startsWith('ko') || lower.startsWith('topik')) {
    if (lower === 'zero') {
      return `Official Tier: Starting from Zero (Pre-TOPIK 1) in ${langLabel}. Use short Hangul survival words with Revised Romanization and ultra-clear pronunciation.`;
    }
    if (lower === 'topik 1') {
      return `Official Tier: TOPIK 1. Use ~800 core words, polite -아/어요 endings, core particles (은/는, 이/가, 을/를), and short everyday sentences.`;
    }
    if (lower === 'topik 2') {
      return `Official Tier: TOPIK 2. Use ~1,500 words, basic connective endings (-고, -아서/어서, -지만), and polite/basic honorific phrasing.`;
    }
    if (lower === 'topik 3') {
      return `Official Tier: TOPIK 3. Use intermediate conversational Korean, natural endings (-거든요, -잖아요, -는데), and clear Jondaetmal/Banmal control.`;
    }
    if (lower === 'topik 4') {
      return `Official Tier: TOPIK 4. Use rich upper-intermediate vocabulary, workplace & social nuance, idioms, and multi-clause turns.`;
    }
    if (lower === 'topik 5' || lower === 'topik 6') {
      return `Official Tier: ${tier}. Use advanced Sino-Korean vocabulary, nuanced formal/casual speech levels, proverbs, and natural native speed.`;
    }
  }

  // CEFR & legacy fallback
  if (lower.includes('zero') || lower === 'a0' || lower === 'beginner') {
    return `Official Tier: ${tier} in ${langLabel}. Use very simple everyday words, short 3-7 word sentences, gentle pacing, and crystal-clear beginner explanations.`;
  }
  if (lower === 'a1') {
    return `Official Tier: CEFR A1 in ${langLabel}. Stick to high-frequency concrete vocabulary, simple present tense, polite requests, and short clear sentences.`;
  }
  if (lower === 'a2') {
    return `Official Tier: CEFR A2 in ${langLabel}. Use practical everyday vocabulary, past/future basics, simple connectors (because, so, but), and clear sentences.`;
  }
  if (lower === 'b1' || lower === 'conversational') {
    return `Official Tier: ${tier} in ${langLabel}. Use natural everyday idioms, relaxed native phrasing, connected speech, and medium-length conversational turns.`;
  }
  if (lower === 'b2') {
    return `Official Tier: CEFR B2 in ${langLabel}. Use rich idiomatic expressions, nuanced conditionals/opinions, natural fillers, and confident workplace or social fluency.`;
  }
  if (lower === 'c1' || lower === 'c2' || lower === 'advanced') {
    return `Official Tier: ${tier} in ${langLabel}. Use sophisticated vocabulary, complex syntax, subtle cultural/pragmatic nuance, fast reductions, and near-native native speed.`;
  }

  return `Official Tier: ${tier} in ${langLabel}. Calibrate vocabulary density, script complexity, grammar, and speaking speed strictly to match this proficiency tier.`;
}

function buildPersonalizationDirective(
  prefs: unknown,
  targetLanguageName: string,
): {
  nativeLang: string;
  vibeInstruction: string;
  focusInstruction: string;
  learnerNameNote: string;
  explanationLanguageRule: string;
} {
  const obj = (prefs && typeof prefs === 'object' ? prefs : {}) as {
    displayName?: unknown;
    nativeLanguage?: unknown;
    focusGoals?: unknown;
    tutorVibe?: unknown;
  };

  const displayName =
    typeof obj.displayName === 'string' &&
    obj.displayName.trim() &&
    obj.displayName.trim() !== 'Guest Learner'
      ? obj.displayName.trim()
      : '';
  const nativeLang =
    typeof obj.nativeLanguage === 'string' && obj.nativeLanguage.trim()
      ? obj.nativeLanguage.trim()
      : 'English';
  const focusList = Array.isArray(obj.focusGoals)
    ? obj.focusGoals.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : [];
  const tutorVibe = typeof obj.tutorVibe === 'string' ? obj.tutorVibe.trim() : '';

  const vibeInstruction =
    tutorVibe === 'Direct & Detailed Coach'
      ? 'Tutor Vibe: Direct & Detailed Coach — provide crisp, structured, precision-focused feedback on grammar, register, and subtle native phrasing.'
      : tutorVibe === 'Playful & Energetic'
        ? 'Tutor Vibe: Playful & Energetic — keep the tone lively, witty, warm, and upbeat with fun natural follow-ups.'
        : 'Tutor Vibe: Warm & Encouraging Friend — act like a relaxed, supportive friend who makes speaking feel safe and effortless.';

  const focusInstruction =
    focusList.length > 0
      ? `Learner Focus Goals: ${focusList.join(', ')}. Tailor scenarios, examples, and vocabulary toward these topics.`
      : '';

  const learnerNameNote = displayName ? `Learner name: ${displayName}.` : '';

  const explanationLanguageRule =
    nativeLang.toLowerCase() !== targetLanguageName.toLowerCase() &&
    nativeLang.toLowerCase() !== 'english'
      ? `IMPORTANT: Write all learner-facing translations, explanations, correction reasons, nuances, and meanings clearly in ${nativeLang} (the learner's native language) rather than English.`
      : `Write learner-facing explanations, translations, and nuances clearly in ${nativeLang}.`;

  return {
    nativeLang,
    vibeInstruction,
    focusInstruction,
    learnerNameNote,
    explanationLanguageRule,
  };
}

function isAuthOrKeyError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes('MISSING_GEMINI_API_KEY') ||
    message.includes('GEMINI_API_KEY') ||
    message.includes('403') ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('API_KEY_INVALID') ||
    message.includes('API key not valid')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitOrTransientError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toUpperCase();
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('TOO_MANY_REQUESTS') ||
    msg.includes('RATE_LIMIT') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('OVERLOADED')
  );
}

const RATE_LIMIT_RETRY_DELAY_MS = 1500;

interface GeminiCandidateSpec {
  model: string;
  timeoutMs?: number;
  extraConfig?: Record<string, unknown>;
}

export async function callGeminiWithFallback(
  ai: GoogleGenAI,
  endpointTag: string,
  contents: string,
  config: Record<string, unknown>,
  options?: {
    useFreshTemperature?: boolean;
    variationSeed?: number;
    timeoutMs?: number;
  },
) {
  const safeSeed =
    typeof options?.variationSeed === 'number' &&
    Number.isFinite(options.variationSeed) &&
    options.variationSeed > 0
      ? Math.floor(options.variationSeed)
      : undefined;

  const baseTimeout = options?.timeoutMs ?? 14000;
  const freshConfig = options?.useFreshTemperature ? {temperature: 1.0} : {};

  const candidates: GeminiCandidateSpec[] = [
    {
      model: 'gemini-3.8-flash-lite',
      timeoutMs: baseTimeout,
      extraConfig: freshConfig,
    },
    {
      model: 'gemini-3.8-flash',
      timeoutMs: baseTimeout + 1000,
      extraConfig: freshConfig,
    },
    {
      model: 'gemini-3.5-flash-lite',
      timeoutMs: baseTimeout,
      extraConfig: freshConfig,
    },
    {
      model: 'gemini-4-hydrogen',
      timeoutMs: baseTimeout,
      extraConfig: {
        ...(safeSeed ? {seed: safeSeed} : {}),
        thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
      },
    },
    {
      model: 'gemini-3.1-flash-lite',
      timeoutMs: 11000,
      extraConfig: {
        thinkingConfig: {thinkingLevel: ThinkingLevel.MINIMAL},
      },
    },
  ];

  let lastError: unknown;
  const attemptSummaries: string[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const timeoutMs = candidate.timeoutMs ?? 14000;
    const startedAt = Date.now();

    try {
      const result = await ai.models.generateContent({
        model: candidate.model,
        contents,
        config: {
          ...config,
          ...(candidate.extraConfig ?? {}),
          abortSignal: AbortSignal.timeout(timeoutMs),
        },
      });
      console.log(
        `[VocalPulse ${endpointTag}] ${candidate.model} succeeded in ${Date.now() - startedAt}ms`,
      );
      return result;
    } catch (err) {
      lastError = err;
      const elapsedMs = Date.now() - startedAt;
      const msg = err instanceof Error ? err.message : String(err);
      attemptSummaries.push(`${candidate.model}(${elapsedMs}ms): ${msg.slice(0, 180)}`);
      console.error(
        `[VocalPulse ${endpointTag}] Model ${candidate.model} failed after ${elapsedMs}ms:`,
        err,
      );
      if (isAuthOrKeyError(err)) {
        throw err;
      }
      const nextCandidate = candidates[i + 1];
      if (nextCandidate && isRateLimitOrTransientError(err)) {
        console.warn(
          `[VocalPulse ${endpointTag}] Waiting ${RATE_LIMIT_RETRY_DELAY_MS}ms before trying ${nextCandidate.model}...`,
        );
        await sleep(RATE_LIMIT_RETRY_DELAY_MS);
      }
    }
  }

  const combinedError = new Error(attemptSummaries.join(' | ') || String(lastError));
  throw combinedError;
}

async function generateVoiceJsonWithFallback(
  ai: GoogleGenAI,
  endpointTag: string,
  contents: string,
  config: Record<string, unknown>,
) {
  return callGeminiWithFallback(ai, endpointTag, contents, config, {
    timeoutMs: 13000,
  });
}

async function generateCurriculumJsonWithFallback(
  ai: GoogleGenAI,
  endpointTag: string,
  contents: string,
  config: Record<string, unknown>,
) {
  return callGeminiWithFallback(ai, endpointTag, contents, config, {
    timeoutMs: 14000,
  });
}

const VARIETY_THEMES_SERVER = [
  'Numbers, Quantities & Prices',
  'Core Action Verbs & Daily Movements',
  'Time, Calendar & Schedules',
  'People, Family & Social Roles',
  'Places, Neighborhood & Transit',
  'Food, Drinks & Ordering Out',
  'Descriptive Adjectives & Qualities',
  'Emotions, Reactions & Opinions',
  'Travel, Directions & Unexpected Moments',
  'Work, Tech & Everyday Errands',
];

function buildFreshnessDirective(
  excludeItems: unknown,
  categoryFocus: unknown,
  variationSeed: unknown,
  itemDescription: string,
): {
  resolvedCategory: string;
  resolvedSeed: number;
  directiveText: string;
} {
  const randomFallbackCategory =
    VARIETY_THEMES_SERVER[Math.floor(Math.random() * VARIETY_THEMES_SERVER.length)];
  const resolvedCategory =
    typeof categoryFocus === 'string' && categoryFocus.trim()
      ? categoryFocus.trim()
      : randomFallbackCategory;

  const parsedSeed = Number(variationSeed);
  const resolvedSeed =
    Number.isFinite(parsedSeed) && parsedSeed > 0
      ? Math.floor(parsedSeed)
      : Math.floor(100000 + Math.random() * 900000);

  const cleanExcludes = Array.isArray(excludeItems)
    ? excludeItems
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim())
        .slice(-60)
    : [];

  const excludeSection =
    cleanExcludes.length > 0
      ? `EXCLUSION LIST (DO NOT REPEAT OR REUSE ANY OF THESE): ${cleanExcludes.join(', ')}.\nGenerate brand-new ${itemDescription} that are completely different from every item in the exclusion list above.`
      : `Generate fresh, high-variety ${itemDescription} tailored to the theme below.`;

  const directiveText = `
FRESH VARIETY REQUIREMENT (Seed #${resolvedSeed}):
- Active Theme Focus: "${resolvedCategory}"
- ${excludeSection}
- Also include "setTitle" (concise 3-6 word section title matching this exact theme & tier) and "setDescription" (1 crisp motivating sentence explaining what this specific set unlocks).
`;

  return {resolvedCategory, resolvedSeed, directiveText};
}

async function generateFreshCurriculumJson(
  ai: GoogleGenAI,
  endpointTag: string,
  contents: string,
  config: Record<string, unknown>,
  variationSeed?: number,
) {
  const safeSeed =
    typeof variationSeed === 'number' && Number.isFinite(variationSeed) && variationSeed > 0
      ? Math.floor(variationSeed)
      : Math.floor(100000 + Math.random() * 900000);

  return callGeminiWithFallback(ai, endpointTag, contents, config, {
    useFreshTemperature: true,
    variationSeed: safeSeed,
    timeoutMs: 14000,
  });
}

function handleGeminiError(res: Response, err: unknown, fallbackMessage: string) {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[VocalPulse API Error]', err);

  if (message.includes('MISSING_GEMINI_API_KEY') || message.includes('GEMINI_API_KEY')) {
    return res.status(503).json({
      error: 'No Gemini API key is configured. Open Settings to paste a free Gemini API key.',
      code: 'MISSING_API_KEY',
    });
  }
  if (
    message.includes('403') ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('API_KEY_INVALID') ||
    message.includes('API key not valid')
  ) {
    return res.status(403).json({
      error: 'The active Gemini API key was rejected. Open Settings to check or update your key.',
      code: 'API_KEY_INVALID',
    });
  }
  if (isRateLimitOrTransientError(err)) {
    return res.status(429).json({
      error:
        'Voice & lesson servers are briefly busy right now. Give it a second and tap Retry Now, or paste a personal free key in Settings.',
      code: 'RATE_LIMITED',
    });
  }
  return res.status(500).json({
    error: fallbackMessage,
    details: message,
    code: 'GENERATION_FAILED',
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({status: 'ok'});
  });

  app.all('/api/gemini', async (req: Request, res: Response) => {
    try {
      await geminiProxyHandler(req, res);
    } catch (err) {
      console.error('[Gemini Serverless Proxy Error in Dev]', err);
      if (!res.headersSent) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Server error in Gemini proxy',
          code: 'GENERATION_FAILED',
        });
      }
    }
  });

  app.get('/api/key-status', (req: Request, res: Response) => {
    const resolved = resolveRequestGeminiKey(req);
    res.json({
      configured: resolved.source !== 'none',
      source: resolved.source,
    });
  });

  // Gemini TTS endpoint: gemini-3.8-flash-lite-tts -> fallback to gemini-3.8-flash-tts
  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      const {text, voiceName, languageName} = req.body ?? {};
      const cleanText = typeof text === 'string' ? text.trim() : '';
      if (!cleanText) {
        return res.status(400).json({error: 'Text is required for speech generation.'});
      }

      const allowedVoices = new Set(['Zephyr', 'Puck', 'Kore', 'Fenrir', 'Charon']);
      const normalizedVoice = voiceName === 'Aoede' ? 'Zephyr' : voiceName;
      const selectedVoice = allowedVoices.has(normalizedVoice) ? normalizedVoice : 'Zephyr';
      const ttsAi = getTtsClient(req);
      const canCacheTts = cleanText.length <= 140;
      const ttsCacheKey = `${getKeyScopeTag(req)}:${String(languageName || '')}:${selectedVoice}:${cleanText}`;
      if (canCacheTts) {
        const cached = ttsResponseCache.get(ttsCacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          ttsResponseCache.delete(ttsCacheKey);
          ttsResponseCache.set(ttsCacheKey, cached);
          return res.json(cached.payload);
        }
        if (cached) {
          ttsResponseCache.delete(ttsCacheKey);
        }
        const pendingTts = ttsInFlight.get(ttsCacheKey);
        if (pendingTts) {
          return res.json(await pendingTts);
        }
      }

      const synthesizeAudio = async () => {
        const deliveryStyle = languageName
          ? `Speak warmly, naturally, and casually in ${languageName} like a close friend with authentic pauses and emotion`
          : 'Speak warmly, naturally, and casually like a close friend with authentic pauses and emotion';

        const runTtsModel = (model: string) =>
          ttsAi.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: cleanText,
                    speechMetadata: {
                      style: deliveryStyle,
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: selectedVoice,
                  },
                },
              },
            },
          });

        let response;
        let modelUsed = 'gemini-3.8-flash-lite-tts';

        try {
          response = await runTtsModel('gemini-3.8-flash-lite-tts');
        } catch (primaryErr) {
          if (isAuthOrKeyError(primaryErr)) {
            throw primaryErr;
          }

          if (isRateLimitOrTransientError(primaryErr)) {
            console.warn(
              `[VocalPulse TTS] gemini-3.8-flash-lite-tts hit rate limit, waiting ${RATE_LIMIT_RETRY_DELAY_MS}ms to retry once...`,
            );
            await sleep(RATE_LIMIT_RETRY_DELAY_MS);
            try {
              response = await runTtsModel('gemini-3.8-flash-lite-tts');
            } catch (retryErr) {
              if (isAuthOrKeyError(retryErr)) {
                throw retryErr;
              }
              console.warn(
                '[VocalPulse TTS] Retry of gemini-3.8-flash-lite-tts failed, falling back to gemini-3.8-flash-tts...',
              );
              if (isRateLimitOrTransientError(retryErr)) {
                await sleep(RATE_LIMIT_RETRY_DELAY_MS);
              }
              modelUsed = 'gemini-3.8-flash-tts';
              response = await runTtsModel('gemini-3.8-flash-tts');
            }
          } else {
            console.error(
              '[VocalPulse TTS] gemini-3.8-flash-lite-tts failed, falling back to gemini-3.8-flash-tts:',
              primaryErr,
            );
            modelUsed = 'gemini-3.8-flash-tts';
            response = await runTtsModel('gemini-3.8-flash-tts');
          }
        }

        const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        const base64Audio = inlineData?.data;
        const mimeType = inlineData?.mimeType || 'audio/wav';

        if (!base64Audio) {
          throw new Error('EMPTY_TTS_AUDIO');
        }

        return {
          audioBase64: base64Audio,
          mimeType,
          voiceName: selectedVoice,
          modelUsed,
        };
      };

      const flight = synthesizeAudio();
      if (canCacheTts) {
        ttsInFlight.set(ttsCacheKey, flight);
      }

      try {
        const resultPayload = await flight;
        if (canCacheTts) {
          if (ttsResponseCache.size >= MAX_TTS_CACHE_ENTRIES) {
            const oldest = ttsResponseCache.keys().next().value;
            if (oldest) ttsResponseCache.delete(oldest);
          }
          ttsResponseCache.set(ttsCacheKey, {
            payload: resultPayload,
            expiresAt: Date.now() + TTS_CACHE_TTL_MS,
          });
        }
        return res.json(resultPayload);
      } finally {
        if (canCacheTts) {
          ttsInFlight.delete(ttsCacheKey);
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'EMPTY_TTS_AUDIO') {
        return res.status(502).json({error: 'TTS model returned empty audio data.'});
      }
      return handleGeminiError(res, err, 'Could not synthesize native human audio.');
    }
  });

  // Phase 1 + Multi-Unit Roadmap: Interactive lesson / Unit Checkpoint Boss Quiz
  app.post('/api/lesson', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        stepId,
        stepTitle,
        stepFocus,
        unitTitle,
        isBossCheckpoint,
        learningGoal,
        recentPhrases,
        visitorPreferences,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode || !stepId) {
        return res.status(400).json({error: 'Missing required language or step parameters.'});
      }

      const ai = getGeminiClient(req);
      const levelDirective = getLevelDirective(level, languageName, languageCode);
      const personal = buildPersonalizationDirective(visitorPreferences, String(languageName));
      const bypassCache =
        Boolean(isRefresh) || (Array.isArray(recentPhrases) && recentPhrases.length > 0);
      const cacheKey = `lesson:${String(languageCode)}:${String(level || 'A1')}:${String(stepId)}:${String(stepTitle || '')}:${String(unitTitle || '')}:${Boolean(isBossCheckpoint)}:${personal.nativeLang}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const questionCount = isBossCheckpoint ? 4 : 3;

        const modeInstruction = isBossCheckpoint
          ? `Create ${questionCount} "Unit Checkpoint Boss Quiz" questions mixing "multiple_choice" (2), "sentence_order" (1), and "speaking_prompt" (1) testing Unit "${unitTitle || stepTitle}". For "multiple_choice", provide 4 options, correctOptionIndex (0-3), expectedChunks []. For "sentence_order", split targetPhrase into 4-5 chunks in expectedChunks, options [], correctOptionIndex 0. For "speaking_prompt", options [], expectedChunks [].`
          : stepId === 'warmup'
            ? `Create ${questionCount} "multiple_choice" warmup vocabulary questions. Each question tests an essential everyday word or short expression in ${languageName}. Provide 4 distinct answer choices in ${personal.nativeLang} (when asking for meaning) OR 4 distinct ${languageName} phrases (when asking how to say a ${personal.nativeLang} phrase), with exactly 1 clearly correct answer at correctOptionIndex (0-3).`
            : stepId === 'phrasing'
              ? `Create ${questionCount} "multiple_choice" natural phrasing questions. Present a real-life conversational scenario in ${personal.nativeLang} and ask which response sounds most natural and idiomatic in ${languageName}. Provide 4 options in ${languageName} (each option formatted cleanly as "Native script — brief pronunciation"). Set correctOptionIndex (0-3).`
              : stepId === 'builder'
                ? `Create ${questionCount} "sentence_order" sentence builder puzzles. For each question, provide a practical conversational sentence in ${languageName} ("targetPhrase") and split it into 4 to 5 logical word/phrase chunks in the EXACT correct order in "expectedChunks". Make sure joining "expectedChunks" reconstructs the natural sentence cleanly.`
                : `Create ${questionCount} "speaking_prompt" quick speaking drills. Give the learner an everyday spoken response to practice aloud in ${languageName}, focusing on rhythm, natural cadence, and pronunciation clarity.`;

        const avoidanceNote =
          Array.isArray(recentPhrases) && recentPhrases.length > 0
            ? `Avoid repeating these recently practiced phrases: ${recentPhrases.slice(0, 6).join(', ')}.`
            : '';

        const unitContext = unitTitle ? `Roadmap Unit: "${unitTitle}".` : '';
        const goalContext = learningGoal ? `Learner Goal: "${learningGoal}".` : '';

        const prompt = `
You are an expert, supportive language coach designing a focused drill for a learner studying ${languageName} (BCP-47 locale: ${languageCode}).
${levelDirective}
${personal.learnerNameNote}
${personal.vibeInstruction}
${personal.focusInstruction}
${personal.explanationLanguageRule}
${unitContext}
${goalContext}
Lesson Node: "${stepTitle}" — Focus: ${stepFocus}.
${modeInstruction}
${avoidanceNote}

CRITICAL RULES:
- Every item MUST include "targetPhrase" written authentically in ${languageName}'s native script calibrated strictly to the Official Tier above.
- Every item MUST include a clear "pronunciationGuide" tailored to the language (Romaji for Japanese, Pinyin with tone marks for Mandarin, Revised Romanization for Korean, IPA/syllable-stress guide for English, or clear phonetic romanization for any other script).
- Keep lessonSummary, prompt, culturalTip, and phoneticFocus ultra-crisp (<= 10 words each) for fast loading.
`;

        const response = await generateCurriculumJsonWithFallback(ai, 'Lesson', prompt, {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              lessonTitle: {type: Type.STRING},
              lessonSummary: {type: Type.STRING},
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: {type: Type.STRING},
                    questionType: {type: Type.STRING},
                    prompt: {type: Type.STRING},
                    targetPhrase: {type: Type.STRING},
                    pronunciationGuide: {type: Type.STRING},
                    englishMeaning: {type: Type.STRING},
                    culturalTip: {type: Type.STRING},
                    phoneticFocus: {type: Type.STRING},
                    options: {
                      type: Type.ARRAY,
                      items: {type: Type.STRING},
                    },
                    correctOptionIndex: {type: Type.INTEGER},
                    expectedChunks: {
                      type: Type.ARRAY,
                      items: {type: Type.STRING},
                    },
                  },
                  required: [
                    'id',
                    'questionType',
                    'prompt',
                    'targetPhrase',
                    'pronunciationGuide',
                    'englishMeaning',
                    'culturalTip',
                    'phoneticFocus',
                    'options',
                    'correctOptionIndex',
                    'expectedChunks',
                  ],
                },
              },
            },
            required: ['lessonTitle', 'lessonSummary', 'questions'],
          },
        });

        const data = safeParseJson<{questions?: unknown[]}>(response.text);
        if (!data.questions || !Array.isArray(data.questions) || data.questions.length === 0) {
          throw new Error('INCOMPLETE_LESSON');
        }
        return data;
      });

      return res.json(parsed);
    } catch (err) {
      if (err instanceof Error && err.message === 'INCOMPLETE_LESSON') {
        return res.status(502).json({error: 'Model returned an incomplete lesson. Please try again.'});
      }
      return handleGeminiError(res, err, 'Could not generate the daily drill right now. Please try again.');
    }
  });

  // Phase 3 Mode A: Generate 5 practical real-life phrases for Shadow & Score
  app.post('/api/shadow-phrases', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        excludeItems,
        categoryFocus,
        variationSeed,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode) {
        return res.status(400).json({error: 'Missing active language parameters.'});
      }

      const ai = getGeminiClient(req);
      const bypassCache =
        Boolean(isRefresh) || (Array.isArray(excludeItems) && excludeItems.length > 0);
      const cacheKey = `shadow:${String(languageCode)}:${String(level || 'Conversational')}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);
        const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
          excludeItems,
          categoryFocus,
          variationSeed,
          'spoken pronunciation shadowing phrases',
        );
        const prompt = `
Generate 5 practical, real-life spoken phrases in ${languageName} (${languageCode}) for pronunciation shadowing practice (ELSA Speak style).
${levelDirective}
${directiveText}
Center the phrases around "${resolvedCategory}" while keeping them ultra-useful in everyday life.
Every phrase MUST include:
- id: short unique slug
- contextLabel: 1-2 word topic (e.g. "Morning Café", "Friendly Greeting", "Transit", "Work Chat", "Casual Reaction")
- phrase: authentic native script calibrated to the ${level || 'Conversational'} level
- pronunciationGuide: accurate Romaji, Pinyin with tone marks, Revised Romanization, or clear syllable-stress guide
- englishMeaning: natural English translation
`;

        const response = await generateFreshCurriculumJson(
          ai,
          'ShadowPhrases',
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                setTitle: {type: Type.STRING},
                setDescription: {type: Type.STRING},
                phrases: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      contextLabel: {type: Type.STRING},
                      phrase: {type: Type.STRING},
                      pronunciationGuide: {type: Type.STRING},
                      englishMeaning: {type: Type.STRING},
                    },
                    required: ['id', 'contextLabel', 'phrase', 'pronunciationGuide', 'englishMeaning'],
                  },
                },
              },
              required: ['setTitle', 'setDescription', 'phrases'],
            },
          },
          resolvedSeed,
        );

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not generate shadowing phrases right now.');
    }
  });

  // Phase 3 Mode A: Word-by-word pronunciation scoring
  app.post('/api/shadow-score', async (req: Request, res: Response) => {
    try {
      const {languageName, languageCode, targetPhrase, pronunciationGuide, spokenTranscript} =
        req.body ?? {};
      if (!languageName || !targetPhrase || !spokenTranscript?.trim()) {
        return res.status(400).json({error: 'Speak or enter your spoken attempt to score.'});
      }

      const ai = getGeminiClient(req);
      const prompt = `
You are an ELSA Speak-style pronunciation coach for ${languageName} (${languageCode}).
Target phrase: "${targetPhrase}"
Pronunciation guide: "${pronunciationGuide || ''}"
What the learner's speech recognition captured: "${spokenTranscript.trim()}"

Analyze the spoken transcript against the target phrase word-by-word (or logical word/phrase tokens for CJK languages like Japanese, Mandarin, and Korean so every part of the target phrase is represented in order).
Return:
- clarityScore: integer from 0 to 100
- overallPraise: 1 encouraging sentence summarizing their clarity
- wordResults: array covering every word/token of the target phrase in order:
  - word: the target word/token
  - status: exactly one of "matched" (accurate), "close" (slightly off/similar sound), or "missed" (omitted or misheard)
  - heardAs: brief note if close/missed, or empty string if matched
- tongueAndStressTip: 1 specific, practical tongue position, airflow, tone, or syllable-stress tip tailored to this phrase.
`;

      const response = await generateCurriculumJsonWithFallback(ai, 'ShadowScore', prompt, {
        responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              clarityScore: {type: Type.INTEGER},
              overallPraise: {type: Type.STRING},
              wordResults: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    word: {type: Type.STRING},
                    status: {type: Type.STRING},
                    heardAs: {type: Type.STRING},
                  },
                  required: ['word', 'status', 'heardAs'],
                },
              },
              tongueAndStressTip: {type: Type.STRING},
            },
          required: ['clarityScore', 'overallPraise', 'wordResults', 'tongueAndStressTip'],
        },
      });

      const parsed = safeParseJson(response.text);
      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not score pronunciation right now.');
    }
  });

  // Phase 3 Mode B: "Sound Like a Native" (Speak-Style Phrasing Fixer)
  app.post('/api/native-phrasing', async (req: Request, res: Response) => {
    try {
      const {languageName, languageCode, level, inputPhrase, visitorPreferences} = req.body ?? {};
      if (!languageName || !languageCode || !inputPhrase?.trim()) {
        return res.status(400).json({error: 'Please enter or speak a sentence to rewrite.'});
      }

      const ai = getGeminiClient(req);
      const levelDirective = getLevelDirective(level, languageName, languageCode);
      const personal = buildPersonalizationDirective(visitorPreferences, String(languageName));
      const prompt = `
You are a Speak-style natural phrasing coach for ${languageName} (${languageCode}).
${levelDirective}
${personal.vibeInstruction}
${personal.explanationLanguageRule}
The learner wants to say: "${inputPhrase.trim()}"

Task:
1. Write 1 friendly, crystal-clear sentence ("whyTextbook") in ${personal.nativeLang} explaining why this phrasing might sound textbook, stiff, literal, or robotic (or how native ${languageName} speakers naturally frame this idea).
2. Provide 3 natural native alternatives in ${languageName} corresponding to these exact 3 tiers:
   - Tier 1: "Casual Friend"
   - Tier 2: "Everyday Natural"
   - Tier 3: "Confident Pro"
For each alternative include:
- tier: exact tier name ("Casual Friend", "Everyday Natural", or "Confident Pro")
- phrase: authentic native script in ${languageName}
- pronunciationGuide: accurate Romaji, Pinyin, Romanization, or syllable stress guide
- englishNuance: concise meaning & when to use this tone (written in ${personal.nativeLang})
`;

      const response = await generateCurriculumJsonWithFallback(ai, 'NativePhrasing', prompt, {
        responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              whyTextbook: {type: Type.STRING},
              alternatives: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    tier: {type: Type.STRING},
                    phrase: {type: Type.STRING},
                    pronunciationGuide: {type: Type.STRING},
                    englishNuance: {type: Type.STRING},
                  },
                  required: ['tier', 'phrase', 'pronunciationGuide', 'englishNuance'],
                },
              },
            },
          required: ['whyTextbook', 'alternatives'],
        },
      });

      const parsed = safeParseJson(response.text);
      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not generate native alternatives right now.');
    }
  });

  // Phase 2 + Roleplay Missions: AI Voice Friend real-time conversational turn
  app.post('/api/voice-chat', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        mode,
        aiRole,
        scenarioTitle,
        scenarioContext,
        missionObjectives,
        history,
        userMessage,
        visitorPreferences,
      } = req.body ?? {};

      if (!languageName || !languageCode || !scenarioTitle) {
        return res.status(400).json({error: 'Missing conversation parameters.'});
      }

      const ai = getGeminiClient(req);
      const isOpeningTurn = !userMessage || !String(userMessage).trim();
      const isMissionMode =
        mode === 'roleplay_mission' &&
        Array.isArray(missionObjectives) &&
        missionObjectives.length > 0;

      const levelGuidance = getLevelDirective(level, languageName, languageCode);
      const personal = buildPersonalizationDirective(visitorPreferences, String(languageName));

      const transcriptText = Array.isArray(history)
        ? history
            .slice(-6)
            .map((m: {role: string; text: string}) => `${m.role === 'ai' ? 'Friend' : 'Learner'}: ${m.text}`)
            .join('\n')
        : '';

      const missionChecklistBlock = isMissionMode
        ? `\nMission Objectives:\n${(missionObjectives as Array<{id: string; label: string; completed: boolean}>)
            .map((obj) => `- [${obj.completed ? 'DONE' : 'PENDING'}] id="${obj.id}": ${obj.label}`)
            .join('\n')}`
        : '';

      const personalizationTail = [
        personal.learnerNameNote,
        personal.vibeInstruction,
        personal.focusInstruction,
        personal.explanationLanguageRule,
      ]
        .filter(Boolean)
        .join(' ');

      const systemInstruction = isMissionMode
        ? `You are roleplaying as "${aiRole || 'a friendly local'}" in ${languageName} (${languageCode}). Mission: "${scenarioTitle}" (${scenarioContext || ''}). ${levelGuidance} ${personalizationTail} Stay warmly in character and keep replies crisp (1-2 short spoken sentences) so the learner can complete objectives smoothly.`
        : `You are an AI Voice Friend speaking ${languageName} (${languageCode}). Scenario: "${scenarioTitle}" (${scenarioContext || ''}). ${levelGuidance} ${personalizationTail} Keep replies concise and natural (1-2 short conversational sentences) for fast spoken dialogue.`;

      const prompt = isOpeningTurn
        ? `
${isMissionMode ? `Start the roleplay in character as "${aiRole || 'local partner'}" at "${scenarioContext || scenarioTitle}". Greet the learner warmly in ${languageName} (native script) and invite them to start.` : `Start the conversation naturally with a friendly opening greeting${personal.learnerNameNote ? ` (${personal.learnerNameNote})` : ''} and one easy, engaging question in ${languageName} (native script) aligned with their vibe and focus.`}
Provide:
- aiReply: Your greeting + opening line in authentic ${languageName} native script (1-2 short conversational sentences).
- aiPronunciationGuide: Clear pronunciation guide (Romaji, Pinyin, Romanization, or phonetic stress).
- aiEnglishMeaning: Natural translation of aiReply in ${personal.nativeLang}.
- hasCorrection: false
- correctionReason: ""
- naturalAlternatives: []
- vocabularyHighlight: One useful word/phrase from your greeting ({ word, pronunciationGuide, meaning in ${personal.nativeLang} }).
- completedObjectiveIds: []
`
        : `
Recent conversation:
${transcriptText || '(Session just started)'}

Learner just said: "${String(userMessage).trim()}"
${missionChecklistBlock}

Your task:
1. ${isMissionMode ? `Reply naturally IN CHARACTER in ${languageName} (native script, 1-2 short spoken sentences) nudging toward pending objectives.` : `Respond naturally in ${languageName} (native script, 1-2 short conversational sentences with a brief follow-up question).`}
2. Evaluate the learner's message according to your Tutor Vibe:
   - Did they make a grammar error, awkward phrasing, wrong politeness/register, or speak outside ${languageName} when practicing ${languageName}?
   - If YES: set hasCorrection = true, write a concise 1-sentence reason (<= 12 words) in ${personal.nativeLang} for correctionReason, and provide EXACTLY 2 natural alternatives in naturalAlternatives (phrase, pronunciationGuide, nuance <= 8 words in ${personal.nativeLang}).
   - If their sentence was natural and grammatical: set hasCorrection = false, correctionReason = "", and naturalAlternatives = [].
3. Pick one helpful word or expression for vocabularyHighlight ({ word, pronunciationGuide, meaning in ${personal.nativeLang} }).
4. ${isMissionMode ? `Return "completedObjectiveIds" with every objective id demonstrated across the conversation so far.` : `Set completedObjectiveIds to [].`}
`;

      const response = await generateVoiceJsonWithFallback(ai, 'VoiceChat', prompt, {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            aiReply: {type: Type.STRING},
            aiPronunciationGuide: {type: Type.STRING},
            aiEnglishMeaning: {type: Type.STRING},
            hasCorrection: {type: Type.BOOLEAN},
            correctionReason: {type: Type.STRING},
            naturalAlternatives: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  phrase: {type: Type.STRING},
                  pronunciationGuide: {type: Type.STRING},
                  nuance: {type: Type.STRING},
                },
                required: ['phrase', 'pronunciationGuide', 'nuance'],
              },
            },
            vocabularyHighlight: {
              type: Type.OBJECT,
              properties: {
                word: {type: Type.STRING},
                pronunciationGuide: {type: Type.STRING},
                meaning: {type: Type.STRING},
              },
              required: ['word', 'pronunciationGuide', 'meaning'],
            },
            completedObjectiveIds: {
              type: Type.ARRAY,
              items: {type: Type.STRING},
            },
          },
          required: [
            'aiReply',
            'aiPronunciationGuide',
            'aiEnglishMeaning',
            'hasCorrection',
            'correctionReason',
            'naturalAlternatives',
            'vocabularyHighlight',
            'completedObjectiveIds',
          ],
        },
      });

      const parsed = safeParseJson<{
        aiReply?: string;
        aiPronunciationGuide?: string;
        aiEnglishMeaning?: string;
        hasCorrection?: boolean;
        correctionReason?: string;
        naturalAlternatives?: unknown[];
        vocabularyHighlight?: unknown;
        completedObjectiveIds?: string[];
      }>(response.text);

      if (!parsed.aiReply) {
        console.error('[VocalPulse VoiceChat] Empty aiReply in parsed response:', parsed);
        return res.status(502).json({error: 'Voice Friend returned an empty reply. Please try again.'});
      }

      return res.json(parsed);
    } catch (err) {
      console.error('[VocalPulse VoiceChat Error]', err);
      return handleGeminiError(res, err, 'Voice Friend could not reply right now. Please try again.');
    }
  });

  // Phase 2: End Session & Recap summary generator (strictly grounded in real transcript)
  app.post('/api/voice-recap', async (req: Request, res: Response) => {
    try {
      const {languageName, level, scenarioTitle, messages, visitorPreferences} = req.body ?? {};
      if (!languageName || !Array.isArray(messages)) {
        return res.status(400).json({error: 'Missing session transcript for recap.'});
      }

      const validMessages = messages.filter(
        (m: {role?: string; text?: string}) =>
          m &&
          (m.role === 'user' || m.role === 'ai') &&
          typeof m.text === 'string' &&
          m.text.trim().length > 0,
      );

      const userTurns = validMessages.filter((m: {role: string}) => m.role === 'user');
      if (userTurns.length === 0) {
        return res.status(400).json({
          error: 'Say or type at least one sentence first so I can analyze your real conversation!',
        });
      }

      const ai = getGeminiClient(req);
      const personal = buildPersonalizationDirective(visitorPreferences, String(languageName));
      const formattedHistory = validMessages
        .map(
          (m: {
            role: string;
            text: string;
            correction?: {reason: string; naturalAlternatives: Array<{phrase: string}>};
          }) => {
            const base = `${m.role === 'ai' ? 'Friend' : 'Learner'}: ${m.text.trim()}`;
            if (m.role === 'user' && m.correction?.reason) {
              return `${base} [In-session correction note: ${m.correction.reason}]`;
            }
            return base;
          },
        )
        .join('\n');

      const prompt = `
Review ONLY this exact completed ${languageName} speaking practice transcript (Level: ${level || 'Conversational'}, Scenario: "${scenarioTitle || 'Free Talk'}", Learner turns: ${userTurns.length}):
${personal.learnerNameNote}
${personal.vibeInstruction}
${personal.explanationLanguageRule}

${formattedHistory}

STRICT GROUNDING RULES (CRITICAL — DO NOT FABRICATE ANYTHING):
1. fluencyScore: An integer from 25 to 100 reflecting ONLY how smoothly and accurately the Learner communicated across their actual turns above relative to their ${level || 'Conversational'} level.
2. summaryFeedback: 1-2 warm, honest sentences in ${personal.nativeLang} referencing what the Learner actually said in this transcript and one concrete next focus.
3. keyCorrections:
   - Quote ONLY exact, verbatim sentences or phrases the "Learner:" actually said in the transcript above in the "original" field.
   - NEVER invent, guess, or fabricate example mistakes the Learner did not say.
   - If the Learner made zero grammar, vocabulary, or phrasing mistakes in their turns, you MUST return an empty array [].
   - Otherwise return up to 3 real corrections (each with original, naturalPhrase, pronunciationGuide, englishMeaning in ${personal.nativeLang}, reason in ${personal.nativeLang}).
4. newVocabulary:
   - Extract 1 to 3 useful ${languageName} words or phrases that ACTUALLY appeared in the transcript above (either spoken by Friend or Learner).
   - Do NOT invent unrelated vocabulary that was not used in this conversation.
   - Each item has word, pronunciationGuide, meaning in ${personal.nativeLang}.
`;

      const response = await generateVoiceJsonWithFallback(ai, 'VoiceRecap', prompt, {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            fluencyScore: {type: Type.INTEGER},
            summaryFeedback: {type: Type.STRING},
            keyCorrections: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  original: {type: Type.STRING},
                  naturalPhrase: {type: Type.STRING},
                  pronunciationGuide: {type: Type.STRING},
                  englishMeaning: {type: Type.STRING},
                  reason: {type: Type.STRING},
                },
                required: ['original', 'naturalPhrase', 'pronunciationGuide', 'englishMeaning', 'reason'],
              },
            },
            newVocabulary: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: {type: Type.STRING},
                  pronunciationGuide: {type: Type.STRING},
                  meaning: {type: Type.STRING},
                },
                required: ['word', 'pronunciationGuide', 'meaning'],
              },
            },
          },
          required: ['fluencyScore', 'summaryFeedback', 'keyCorrections', 'newVocabulary'],
        },
      });

      const parsed = safeParseJson<{
        fluencyScore?: number;
        summaryFeedback?: string;
        keyCorrections?: Array<{
          original: string;
          naturalPhrase: string;
          pronunciationGuide: string;
          englishMeaning: string;
          reason: string;
        }>;
        newVocabulary?: Array<{
          word: string;
          pronunciationGuide: string;
          meaning: string;
        }>;
      }>(response.text);

      const normalizeForTranscriptCheck = (s: string) =>
        s
          .toLowerCase()
          .replace(/[\s\p{P}\p{S}]+/gu, '')
          .trim();

      const normalizedUserTexts = userTurns
        .map((m: {text: string}) => normalizeForTranscriptCheck(m.text))
        .filter(Boolean);

      const verifiedCorrections = Array.isArray(parsed?.keyCorrections)
        ? parsed.keyCorrections
            .filter((item) => {
              if (!item || typeof item.original !== 'string' || !item.original.trim()) return false;
              const normOrig = normalizeForTranscriptCheck(item.original);
              if (!normOrig) return false;
              return normalizedUserTexts.some(
                (u) => u.includes(normOrig) || normOrig.includes(u),
              );
            })
            .slice(0, 3)
        : [];

      const verifiedVocab = Array.isArray(parsed?.newVocabulary)
        ? parsed.newVocabulary
            .filter(
              (v) =>
                v &&
                typeof v.word === 'string' &&
                v.word.trim().length > 0 &&
                typeof v.meaning === 'string' &&
                v.meaning.trim().length > 0,
            )
            .slice(0, 3)
        : [];

      const fluencyScore = Math.max(
        25,
        Math.min(100, Math.round(Number(parsed?.fluencyScore) || 70)),
      );
      const accuracyBonus = Math.round((fluencyScore / 100) * 15);
      const turnXp = Math.min(45, userTurns.length * 10);
      const xpAwarded = Math.max(10, Math.min(60, turnXp + accuracyBonus));

      return res.json({
        fluencyScore,
        xpAwarded,
        summaryFeedback:
          typeof parsed?.summaryFeedback === 'string' && parsed.summaryFeedback.trim()
            ? parsed.summaryFeedback.trim()
            : `You completed ${userTurns.length} speaking ${userTurns.length === 1 ? 'turn' : 'turns'} in ${languageName}.`,
        keyCorrections: verifiedCorrections,
        newVocabulary: verifiedVocab,
      });
    } catch (err) {
      console.error('[VocalPulse VoiceRecap Error]', err);
      return handleGeminiError(res, err, 'Could not generate session recap right now.');
    }
  });

  // Phase 4: Mistake Bank custom phrase enrichment (Gemini 3.8 Flash Lite)
  app.post('/api/enrich-phrase', async (req: Request, res: Response) => {
    try {
      const {languageName, languageCode, level, inputPhrase} = req.body ?? {};
      const cleanInput = typeof inputPhrase === 'string' ? inputPhrase.trim() : '';
      if (!languageName || !languageCode || !cleanInput) {
        return res.status(400).json({error: 'Please enter a phrase or sentence to generate a flashcard.'});
      }

      const ai = getGeminiClient(req);
      const levelDirective = getLevelDirective(level, languageName, languageCode);
      const prompt = `
You are an expert language coach helping a learner build a high-value flashcard for ${languageName} (${languageCode}).
${levelDirective}
The learner entered: "${cleanInput}"

Task:
Convert or refine this into the most natural, authentic spoken ${languageName} expression and build a complete study card:
- originalInput: "${cleanInput}"
- naturalPhrase: The natural ${languageName} phrasing in authentic native script.
- pronunciationGuide: Accurate pronunciation guide (Romaji for Japanese, Pinyin with tone marks for Mandarin, Revised Romanization for Korean, IPA/syllable stress for English, or clear phonetic romanization).
- englishMeaning: Clear, concise English meaning of naturalPhrase.
- whyNatural: 1 warm, practical sentence explaining why native speakers say it this way (or key nuance/grammar note).
- exampleSentence: 1 short, practical everyday example sentence in ${languageName}'s native script using naturalPhrase.
- examplePronunciation: Pronunciation guide for exampleSentence.
- exampleMeaning: Natural English translation of exampleSentence.
`;

      const response = await generateVoiceJsonWithFallback(ai, 'EnrichPhrase', prompt, {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            originalInput: {type: Type.STRING},
            naturalPhrase: {type: Type.STRING},
            pronunciationGuide: {type: Type.STRING},
            englishMeaning: {type: Type.STRING},
            whyNatural: {type: Type.STRING},
            exampleSentence: {type: Type.STRING},
            examplePronunciation: {type: Type.STRING},
            exampleMeaning: {type: Type.STRING},
          },
          required: [
            'originalInput',
            'naturalPhrase',
            'pronunciationGuide',
            'englishMeaning',
            'whyNatural',
            'exampleSentence',
            'examplePronunciation',
            'exampleMeaning',
          ],
        },
      });

      const parsed = safeParseJson(response.text);
      return res.json(parsed);
    } catch (err) {
      console.error('[VocalPulse EnrichPhrase Error]', err);
      return handleGeminiError(res, err, 'Could not auto-fill phrase details right now.');
    }
  });

  // Fluency Studio Module 3: Listening & Dictation Lab
  app.post('/api/studio-dictation', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        mode,
        excludeItems,
        categoryFocus,
        variationSeed,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode) {
        return res.status(400).json({error: 'Missing active language parameters.'});
      }

      const ai = getGeminiClient(req);
      const clipMode = mode === 'dialogue' ? 'dialogue' : 'sentence';
      const bypassCache =
        Boolean(isRefresh) || (Array.isArray(excludeItems) && excludeItems.length > 0);
      const cacheKey = `dictation:${String(languageCode)}:${String(level || 'Conversational')}:${clipMode}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);
        const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
          excludeItems,
          categoryFocus,
          variationSeed,
          'dictation audio clips',
        );

        const prompt = `
Create a realistic Blind Listening & Dictation Lab clip in ${languageName} (${languageCode}).
${levelDirective}
${directiveText}
Clip Mode: ${clipMode === 'dialogue' ? '2-speaker mini dialogue (2 short natural lines: Speaker A and Speaker B)' : '1-2 short everyday spoken sentences'} set around "${resolvedCategory}".

Requirements:
- id: short unique slug
- mode: "${clipMode}"
- topicLabel: 2-3 word topic
- setTitle: 3-5 word headline
- setDescription: 1 crisp sentence (<= 10 words)
- lines: array with ${clipMode === 'dialogue' ? '2 items (speaker names)' : '1 item (speaker: "Speaker")'}. Each has speaker, text (native script), pronunciationGuide, englishMeaning.
- fullText: All lines joined cleanly in authentic ${languageName} native script (no speaker prefixes).
- pronunciationGuide: Pronunciation guide for fullText.
- englishMeaning: Concise English translation of fullText.
- listeningTip: 1 short listening clue (<= 10 words).
- comprehensionQuestions: EXACTLY 2 MCQs in English:
  - id: "q1", "q2"
  - question: Concise comprehension question (<= 12 words)
  - options: 4 distinct short English answer choices
  - correctOptionIndex: integer 0-3
  - explanation: 1 short sentence (<= 10 words)
`;

        const response = await generateFreshCurriculumJson(
          ai,
          'StudioDictation',
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                id: {type: Type.STRING},
                mode: {type: Type.STRING},
                topicLabel: {type: Type.STRING},
                setTitle: {type: Type.STRING},
                setDescription: {type: Type.STRING},
                fullText: {type: Type.STRING},
                pronunciationGuide: {type: Type.STRING},
                englishMeaning: {type: Type.STRING},
                listeningTip: {type: Type.STRING},
                lines: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      speaker: {type: Type.STRING},
                      text: {type: Type.STRING},
                      pronunciationGuide: {type: Type.STRING},
                      englishMeaning: {type: Type.STRING},
                    },
                    required: ['speaker', 'text', 'pronunciationGuide', 'englishMeaning'],
                  },
                },
                comprehensionQuestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      question: {type: Type.STRING},
                      options: {
                        type: Type.ARRAY,
                        items: {type: Type.STRING},
                      },
                      correctOptionIndex: {type: Type.INTEGER},
                      explanation: {type: Type.STRING},
                    },
                    required: ['id', 'question', 'options', 'correctOptionIndex', 'explanation'],
                  },
                },
              },
              required: [
                'id',
                'mode',
                'topicLabel',
                'setTitle',
                'setDescription',
                'fullText',
                'pronunciationGuide',
                'englishMeaning',
                'listeningTip',
                'lines',
                'comprehensionQuestions',
              ],
            },
          },
          resolvedSeed,
        );

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not generate a dictation clip right now.');
    }
  });

  // Fluency Studio Module 4: Interactive Graded Story Reader
  app.post('/api/studio-story', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        excludeItems,
        categoryFocus,
        variationSeed,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode) {
        return res.status(400).json({error: 'Missing active language parameters.'});
      }

      const ai = getGeminiClient(req);
      const bypassCache =
        Boolean(isRefresh) || (Array.isArray(excludeItems) && excludeItems.length > 0);
      const cacheKey = `story:${String(languageCode)}:${String(level || 'Conversational')}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);
        const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
          excludeItems,
          categoryFocus,
          variationSeed,
          'graded mini-stories and slice-of-life scenes',
        );

        const prompt = `
Write a crisp 3-sentence graded mini-story in ${languageName} (${languageCode}) inspired by "${resolvedCategory}" (5-8 words per sentence).
${levelDirective}
${directiveText}

Requirements:
- id: short unique slug
- title: Short engaging English + native title (NOT in exclusion list)
- sceneContext: 1 short sentence (<= 10 words) setting the scene in English
- setTitle: Short 3-5 word header summarizing this story theme
- setDescription: 1 concise sentence (<= 10 words) describing what skill this story unlocks
- sentences: array of EXACTLY 3 short sentences in chronological order. Each sentence MUST include:
  - id: "s1", "s2", "s3"
  - text: Authentic sentence (5-8 words) in ${languageName} native script
  - pronunciationGuide: Pronunciation guide for the sentence
  - englishTranslation: Concise English translation
  - words: Sequential word/meaningful tokens. Each token has:
    - surface: exact substring from the sentence
    - reading: pronunciation/reading
    - meaning: 1-2 word English gloss
    - note: 2-4 word grammar/usage note
`;

        const response = await generateFreshCurriculumJson(
          ai,
          'StudioStory',
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                id: {type: Type.STRING},
                title: {type: Type.STRING},
                sceneContext: {type: Type.STRING},
                setTitle: {type: Type.STRING},
                setDescription: {type: Type.STRING},
                sentences: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      text: {type: Type.STRING},
                      pronunciationGuide: {type: Type.STRING},
                      englishTranslation: {type: Type.STRING},
                      words: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            surface: {type: Type.STRING},
                            reading: {type: Type.STRING},
                            meaning: {type: Type.STRING},
                            note: {type: Type.STRING},
                          },
                          required: ['surface', 'reading', 'meaning', 'note'],
                        },
                      },
                    },
                    required: ['id', 'text', 'pronunciationGuide', 'englishTranslation', 'words'],
                  },
                },
              },
              required: ['id', 'title', 'sceneContext', 'setTitle', 'setDescription', 'sentences'],
            },
          },
          resolvedSeed,
        );

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not generate a graded story right now.');
    }
  });

  // Fluency Studio Module 5: Interactive Grammar & Sentence Builder Lab
  app.post('/api/studio-grammar', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        grammarFocus,
        mistakeHints,
        excludeItems,
        categoryFocus,
        variationSeed,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode) {
        return res.status(400).json({error: 'Missing active language parameters.'});
      }

      const ai = getGeminiClient(req);
      const bypassCache =
        Boolean(isRefresh) ||
        (Array.isArray(excludeItems) && excludeItems.length > 0) ||
        grammarFocus === 'auto_mistake_bank';
      const cacheKey = `grammar:${String(languageCode)}:${String(level || 'Conversational')}:${String(grammarFocus || 'default')}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);
        const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
          excludeItems,
          categoryFocus,
          variationSeed,
          'spoken grammar patterns and rules',
        );
        const focusInstruction =
          grammarFocus === 'auto_mistake_bank' && Array.isArray(mistakeHints) && mistakeHints.length > 0
            ? `The learner asked to auto-pick a grammar pattern based on their saved Mistake Bank items: ${mistakeHints.slice(0, 6).join(' | ')}. Diagnose the highest-leverage grammar or phrasing pattern they need to master from these mistakes and build the drill around it.`
            : typeof grammarFocus === 'string' && grammarFocus.trim() && grammarFocus !== 'auto_mistake_bank'
              ? `Grammar Focus Area: "${grammarFocus.trim()}". Target one high-leverage spoken rule inside this exact focus area with examples themed around "${resolvedCategory}".`
              : `Pick ONE high-leverage spoken grammar pattern, particle, connector, or tense rule suitable for the ${level || 'Conversational'} level, using fresh examples themed around "${resolvedCategory}".`;

        const prompt = `
Create an Interactive Grammar & Sentence Builder Lab for ${languageName} (${languageCode}).
${levelDirective}
${focusInstruction}
${directiveText}

Return:
- id: short unique slug
- grammarFocus: Short category label
- patternName: Clear pattern title (MUST NOT repeat patterns in exclusion list)
- patternFormula: Short structural formula
- intuition: 1 crisp plain-English sentence (<= 16 words) explaining the rule
- setTitle: Concise 3-5 word header
- setDescription: 1 short sentence (<= 10 words)
- examples: EXACTLY 2 short real-life spoken examples ({ phrase, pronunciationGuide, englishMeaning })
- challenges: EXACTLY 3 interactive drills ("fill_blank" for c1 & c3, "word_order" for c2):
  For EVERY challenge:
  - id: "c1".."c3"
  - drillType: "fill_blank" (c1, c3) OR "word_order" (c2)
  - promptEnglish: Brief English meaning/instruction (<= 10 words)
  - sentenceWithBlank: For "fill_blank", ${languageName} sentence with "___". For "word_order", "".
  - hint: Brief clue (<= 6 words)
  - expectedAnswer: ONLY missing token(s) for "fill_blank"; full reordered sentence for "word_order"
  - acceptableVariants: 0-1 alternative valid answers
  - expectedChunks: For "word_order", 4-5 logical chunks in exact order. For "fill_blank", [].
  - scrambledChunks: For "word_order", same chunks shuffled. For "fill_blank", [].
  - pronunciationGuide: Pronunciation guide for full correct sentence
  - explanation: 1 concise sentence (<= 10 words)
`;

        const response = await generateFreshCurriculumJson(
          ai,
          'StudioGrammar',
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                id: {type: Type.STRING},
                grammarFocus: {type: Type.STRING},
                patternName: {type: Type.STRING},
                patternFormula: {type: Type.STRING},
                intuition: {type: Type.STRING},
                setTitle: {type: Type.STRING},
                setDescription: {type: Type.STRING},
                examples: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      phrase: {type: Type.STRING},
                      pronunciationGuide: {type: Type.STRING},
                      englishMeaning: {type: Type.STRING},
                    },
                    required: ['phrase', 'pronunciationGuide', 'englishMeaning'],
                  },
                },
                challenges: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      drillType: {type: Type.STRING},
                      promptEnglish: {type: Type.STRING},
                      sentenceWithBlank: {type: Type.STRING},
                      hint: {type: Type.STRING},
                      expectedAnswer: {type: Type.STRING},
                      acceptableVariants: {
                        type: Type.ARRAY,
                        items: {type: Type.STRING},
                      },
                      scrambledChunks: {
                        type: Type.ARRAY,
                        items: {type: Type.STRING},
                      },
                      expectedChunks: {
                        type: Type.ARRAY,
                        items: {type: Type.STRING},
                      },
                      pronunciationGuide: {type: Type.STRING},
                      explanation: {type: Type.STRING},
                    },
                    required: [
                      'id',
                      'drillType',
                      'promptEnglish',
                      'sentenceWithBlank',
                      'hint',
                      'expectedAnswer',
                      'acceptableVariants',
                      'scrambledChunks',
                      'expectedChunks',
                      'pronunciationGuide',
                      'explanation',
                    ],
                  },
                },
              },
              required: [
                'id',
                'grammarFocus',
                'patternName',
                'patternFormula',
                'intuition',
                'setTitle',
                'setDescription',
                'examples',
                'challenges',
              ],
            },
          },
          resolvedSeed,
        );

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not generate a grammar drill right now.');
    }
  });

  // Fluency Studio Module 7: Idioms, Slang & Daily Expressions Explorer
  app.post('/api/studio-idioms', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        excludeItems,
        categoryFocus,
        variationSeed,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode) {
        return res.status(400).json({error: 'Missing active language parameters.'});
      }

      const ai = getGeminiClient(req);
      const bypassCache =
        Boolean(isRefresh) || (Array.isArray(excludeItems) && excludeItems.length > 0);
      const cacheKey = `idioms:${String(languageCode)}:${String(level || 'Conversational')}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);
        const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
          excludeItems,
          categoryFocus,
          variationSeed,
          'native idioms, conversational fillers, and everyday expressions',
        );

        const prompt = `
Create a Daily Pack of 5 high-frequency native idioms, conversational fillers, and natural everyday expressions in ${languageName} (${languageCode}) around "${resolvedCategory}".
${levelDirective}
${directiveText}

Contrast what textbooks teach versus how native speakers ACTUALLY talk in daily life.
Return:
- id: short unique slug
- themeLabel: Short theme title
- setTitle: 3-5 word headline for this idioms pack
- setDescription: 1 concise sentence (<= 10 words)
- items: EXACTLY 5 brand-new items (NOT in exclusion list), keeping every explanation crisp (<= 8 words):
  - id: short slug
  - tag: 1-2 word category ("Conversational Filler", "Daily Idiom", "Friendly Slang", "Natural Reaction", "Softener")
  - expression: Authentic native expression in ${languageName} script
  - pronunciationGuide: Accurate pronunciation guide
  - textbookEquivalent: Brief literal/textbook phrasing
  - naturalMeaning: Crisp 3-6 word English meaning
  - culturalContext: 4-8 word practical usage note
  - exampleSentence: 1 short 5-8 word everyday sentence using the expression
  - examplePronunciation: Pronunciation guide for exampleSentence
  - exampleMeaning: Concise English translation
`;

        const response = await generateFreshCurriculumJson(
          ai,
          'StudioIdioms',
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                id: {type: Type.STRING},
                themeLabel: {type: Type.STRING},
                setTitle: {type: Type.STRING},
                setDescription: {type: Type.STRING},
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      tag: {type: Type.STRING},
                      expression: {type: Type.STRING},
                      pronunciationGuide: {type: Type.STRING},
                      textbookEquivalent: {type: Type.STRING},
                      naturalMeaning: {type: Type.STRING},
                      culturalContext: {type: Type.STRING},
                      exampleSentence: {type: Type.STRING},
                      examplePronunciation: {type: Type.STRING},
                      exampleMeaning: {type: Type.STRING},
                    },
                    required: [
                      'id',
                      'tag',
                      'expression',
                      'pronunciationGuide',
                      'textbookEquivalent',
                      'naturalMeaning',
                      'culturalContext',
                      'exampleSentence',
                      'examplePronunciation',
                      'exampleMeaning',
                    ],
                  },
                },
              },
              required: ['id', 'themeLabel', 'setTitle', 'setDescription', 'items'],
            },
          },
          resolvedSeed,
        );

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not load daily idioms and expressions right now.');
    }
  });

  // Fluency Studio Module 6: 6-Second Speed-Speaking Reflex Drill (Generate prompts)
  app.post('/api/studio-reflex', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        excludeItems,
        categoryFocus,
        variationSeed,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode) {
        return res.status(400).json({error: 'Missing active language parameters.'});
      }

      const ai = getGeminiClient(req);
      const bypassCache =
        Boolean(isRefresh) || (Array.isArray(excludeItems) && excludeItems.length > 0);
      const cacheKey = `reflex:${String(languageCode)}:${String(level || 'Conversational')}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);
        const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
          excludeItems,
          categoryFocus,
          variationSeed,
          'spoken rapid-fire reflex questions',
        );

        const prompt = `
Generate 4 rapid-fire Speed-Speaking Reflex prompts in ${languageName} (${languageCode}) themed around "${resolvedCategory}" to train spontaneous speaking without translating in one's head.
${levelDirective}
${directiveText}
Each prompt should be a short, natural everyday question or conversational cue a friend or local would ask aloud, expecting a quick 1-sentence spoken reaction within 6 seconds.

Return { setTitle, setDescription, prompts: [...] } with 4 brand-new items (NOT in exclusion list), each having:
- id: short unique slug
- situationTag: 1-2 word context (e.g., "Coffee Shop", "Weekend", "Check-In", "Quick Favor")
- promptText: The spoken question/cue in authentic ${languageName} native script
- pronunciationGuide: Clear pronunciation guide
- englishHint: Natural English translation (only revealed if learner asks for hint)
- sampleNaturalReplies: 2 quick, natural sample replies in ${languageName}
`;

        const response = await generateFreshCurriculumJson(
          ai,
          'StudioReflex',
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                setTitle: {type: Type.STRING},
                setDescription: {type: Type.STRING},
                prompts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      situationTag: {type: Type.STRING},
                      promptText: {type: Type.STRING},
                      pronunciationGuide: {type: Type.STRING},
                      englishHint: {type: Type.STRING},
                      sampleNaturalReplies: {
                        type: Type.ARRAY,
                        items: {type: Type.STRING},
                      },
                    },
                    required: [
                      'id',
                      'situationTag',
                      'promptText',
                      'pronunciationGuide',
                      'englishHint',
                      'sampleNaturalReplies',
                    ],
                  },
                },
              },
              required: ['setTitle', 'setDescription', 'prompts'],
            },
          },
          resolvedSeed,
        );

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not generate reflex prompts right now.');
    }
  });

  // Fluency Studio Module 6: Instant Reflex Scoring (Fast Model)
  app.post('/api/studio-reflex-score', async (req: Request, res: Response) => {
    try {
      const {languageName, languageCode, level, promptText, spokenReply, responseTimeMs} = req.body ?? {};
      if (!languageName || !promptText) {
        return res.status(400).json({error: 'Missing reflex prompt parameters.'});
      }

      const ai = getGeminiClient(req);
      const trimmedReply = typeof spokenReply === 'string' ? spokenReply.trim() : '';
      const timeSec = typeof responseTimeMs === 'number' ? (responseTimeMs / 1000).toFixed(1) : '6.0';

      const prompt = `
Score a 6-Second Speed-Speaking Reflex drill in ${languageName} (${languageCode}), Level: ${level || 'Conversational'}.
Prompt heard by learner: "${promptText}"
Learner's spoken reply: "${trimmedReply || '(No reply captured before timer ended)'}"
Response time: ${timeSec} seconds (out of 6.0s).

Evaluate:
- naturalnessScore: integer 0-100 (if empty/timed out, 0; if understandable & on-topic, 65-98 based on naturalness and relevance)
- speedRating: one of "Lightning Reflex" (<= 3.2s with valid reply), "Quick & Natural" (<= 6.0s with valid reply), "Good Effort" (close/hesitant), or "Timed Out" (if no reply)
- feedback: 1 warm, encouraging, ultra-concise coaching sentence
- betterReply: { phrase, pronunciationGuide, englishMeaning } giving the cleanest native reflex reply to this prompt
`;

      const response = await generateVoiceJsonWithFallback(ai, 'StudioReflexScore', prompt, {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            naturalnessScore: {type: Type.INTEGER},
            speedRating: {type: Type.STRING},
            feedback: {type: Type.STRING},
            betterReply: {
              type: Type.OBJECT,
              properties: {
                phrase: {type: Type.STRING},
                pronunciationGuide: {type: Type.STRING},
                englishMeaning: {type: Type.STRING},
              },
              required: ['phrase', 'pronunciationGuide', 'englishMeaning'],
            },
          },
          required: ['naturalnessScore', 'speedRating', 'feedback', 'betterReply'],
        },
      });

      const parsed = safeParseJson(response.text);
      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not score your reflex reply right now.');
    }
  });

  // Onboarding: 3-Question Adaptive Placement Check
  app.post('/api/placement-questions', async (req: Request, res: Response) => {
    try {
      const {languageName, languageCode, scaleName, tierIds} = req.body ?? {};
      if (!languageName || !languageCode || !Array.isArray(tierIds) || tierIds.length === 0) {
        return res.status(400).json({error: 'Missing placement language parameters.'});
      }

      const ai = getGeminiClient(req);
      const prompt = `
Create a 3-question Adaptive Placement Check for ${languageName} (${languageCode}) using official scale "${scaleName || 'CEFR'}" with tiers [${tierIds.join(', ')}].
Question 1 should test Tier 1-2 (foundational/elementary), Question 2 should test Tier 3 (intermediate), and Question 3 should test Tier 4-5 (upper-intermediate/advanced nuance).

Return { questions: [...] } with EXACTLY 3 items, each containing:
- id: "p1", "p2", "p3"
- tierTarget: the exact tier id from [${tierIds.join(', ')}] that this question measures
- prompt: Clear English question asking what the phrase means or which response fits best
- nativeSnippet: Short authentic phrase or sentence in ${languageName} native script (no English translation inside nativeSnippet)
- pronunciationGuide: Accurate pronunciation guide (or subtle minimal hint for higher tier)
- options: 4 distinct English or ${languageName} answer choices
- correctOptionIndex: integer 0-3
`;

      const response = await generateCurriculumJsonWithFallback(ai, 'PlacementQuestions', prompt, {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: {type: Type.STRING},
                  tierTarget: {type: Type.STRING},
                  prompt: {type: Type.STRING},
                  nativeSnippet: {type: Type.STRING},
                  pronunciationGuide: {type: Type.STRING},
                  options: {
                    type: Type.ARRAY,
                    items: {type: Type.STRING},
                  },
                  correctOptionIndex: {type: Type.INTEGER},
                },
                required: [
                  'id',
                  'tierTarget',
                  'prompt',
                  'nativeSnippet',
                  'pronunciationGuide',
                  'options',
                  'correctOptionIndex',
                ],
              },
            },
          },
          required: ['questions'],
        },
      });

      const parsed = safeParseJson(response.text);
      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not generate placement check right now.');
    }
  });

  // Onboarding: Evaluate 3-question Placement Check & Assign Native Tier
  app.post('/api/placement-evaluate', async (req: Request, res: Response) => {
    try {
      const {languageName, languageCode, scaleName, tierIds, results} = req.body ?? {};
      if (!languageName || !languageCode || !Array.isArray(tierIds) || !Array.isArray(results)) {
        return res.status(400).json({error: 'Missing placement evaluation parameters.'});
      }

      const ai = getGeminiClient(req);
      const summaryLines = results
        .map(
          (r: {tierTarget?: string; correct?: boolean; prompt?: string}, i: number) =>
            `Q${i + 1} (Target: ${r.tierTarget || 'unknown'}): ${r.correct ? 'CORRECT' : 'INCORRECT'} — ${r.prompt || ''}`,
        )
        .join('\n');

      const prompt = `
Evaluate this 3-question placement check for ${languageName} (${languageCode}) on official scale "${scaleName || 'CEFR'}".
Allowed tiers in ascending order: [${tierIds.join(', ')}].

Learner performance:
${summaryLines}

Assign the SINGLE best starting tier from [${tierIds.join(', ')}]:
- If 0/3 correct: recommend the lowest starting tier (e.g. "${tierIds[0]}" or "${tierIds[1] ?? tierIds[0]}").
- If 1/3 correct: recommend Tier 1 (${tierIds[1] ?? tierIds[0]}).
- If 2/3 correct: recommend Tier 2 or Tier 3 (${tierIds[Math.min(3, tierIds.length - 1)]}).
- If 3/3 correct: recommend Tier 4 or Tier 5 (${tierIds[Math.min(4, tierIds.length - 1)]}).

Return:
- recommendedTier: MUST be an exact string from [${tierIds.join(', ')}]
- summary: 1 warm sentence explaining why this tier fits their current level
- strengthNote: 1 concise encouraging tip for what to focus on first in ${languageName}
`;

      const response = await generateVoiceJsonWithFallback(ai, 'PlacementEvaluate', prompt, {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendedTier: {type: Type.STRING},
            summary: {type: Type.STRING},
            strengthNote: {type: Type.STRING},
          },
          required: ['recommendedTier', 'summary', 'strengthNote'],
        },
      });

      const parsed = safeParseJson<{recommendedTier?: string; summary?: string; strengthNote?: string}>(
        response.text,
      );
      const validSet = new Set(tierIds as string[]);
      if (!parsed.recommendedTier || !validSet.has(parsed.recommendedTier)) {
        parsed.recommendedTier = (tierIds[1] as string) ?? (tierIds[0] as string);
      }
      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not evaluate placement check right now.');
    }
  });

  // Multi-Unit Interactive Roadmap Generator (Learn Tab)
  app.post('/api/roadmap', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        scaleName,
        learningGoal,
        dailyTargetMinutes,
        excludeItems,
        categoryFocus,
        variationSeed,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode) {
        return res.status(400).json({error: 'Missing active language parameters.'});
      }

      const ai = getGeminiClient(req);
      const tierId = typeof level === 'string' && level.trim() ? level.trim() : 'A1';
      const goal = typeof learningGoal === 'string' && learningGoal.trim() ? learningGoal : 'Daily Speaking Fluency';
      const mins = Number(dailyTargetMinutes) || 10;
      const bypassCache =
        Boolean(isRefresh) || (Array.isArray(excludeItems) && excludeItems.length > 0);
      const cacheKey = `roadmap:${String(languageCode)}:${tierId}:${goal}:${mins}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);
        const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
          excludeItems,
          categoryFocus,
          variationSeed,
          'roadmap unit titles and lesson topics',
        );

        const prompt = `
Design a structured 2-Unit progression roadmap for ${languageName} (${languageCode}) tailored strictly to Official Tier "${tierId}" (${scaleName || 'CEFR'}) and Goal "${goal}" (${mins} min/day), infused with scenarios around "${resolvedCategory}".
${levelDirective}
${directiveText}

Return:
- tierId: "${tierId}"
- scaleName: "${scaleName || 'CEFR'}"
- goalLabel: "${goal}"
- setTitle: Concise 3-5 word roadmap headline (e.g., "${tierId} ${resolvedCategory} Path")
- setDescription: 1 crisp sentence (<= 10 words) describing the skills unlocked
- CONCISENESS RULE (for fast loading): Keep unit titles <= 4 words, unit subtitles <= 7 words, grammarFocus <= 5 words, keyOutcomes <= 4 words each, node titles <= 4 words, node subtitles <= 6 words, and node focus <= 6 words.
- units: EXACTLY 2 brand-new progressive units (unitNumber 1 and 2, titles NOT in exclusion list). Each unit MUST have:
  - id: short unique slug like "u1-${tierId.toLowerCase().replace(/\s+/g, '-')}-${resolvedSeed}"
  - unitNumber: 1 or 2
  - title: Practical Unit Title tailored to ${tierId} and ${languageName}
  - subtitle: Concise 1-line summary
  - grammarFocus: Concise grammar highlight
  - keyOutcomes: 2 short milestone phrases
  - nodes: EXACTLY 4 sequential nodes inside the unit:
    - Node 1: stepId "warmup", isBossCheckpoint false, xpReward 25, durationLabel "2 min"
    - Node 2: stepId "phrasing", isBossCheckpoint false, xpReward 25, durationLabel "3 min"
    - Node 3: stepId "builder", isBossCheckpoint false, xpReward 25, durationLabel "3 min"
    - Node 4: stepId "speaking", isBossCheckpoint true, title "Unit Checkpoint Boss Quiz", xpReward 50, durationLabel "4 min"
    Each node has: id (unique across roadmap), stepId, nodeNumber (1..4), title, subtitle, focus, durationLabel, xpReward, isBossCheckpoint.
`;

        const response = await generateFreshCurriculumJson(
          ai,
          'Roadmap',
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                tierId: {type: Type.STRING},
                scaleName: {type: Type.STRING},
                goalLabel: {type: Type.STRING},
                setTitle: {type: Type.STRING},
                setDescription: {type: Type.STRING},
                units: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      unitNumber: {type: Type.INTEGER},
                      title: {type: Type.STRING},
                      subtitle: {type: Type.STRING},
                      grammarFocus: {type: Type.STRING},
                      keyOutcomes: {
                        type: Type.ARRAY,
                        items: {type: Type.STRING},
                      },
                      nodes: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            id: {type: Type.STRING},
                            stepId: {type: Type.STRING},
                            nodeNumber: {type: Type.INTEGER},
                            title: {type: Type.STRING},
                            subtitle: {type: Type.STRING},
                            focus: {type: Type.STRING},
                            durationLabel: {type: Type.STRING},
                            xpReward: {type: Type.INTEGER},
                            isBossCheckpoint: {type: Type.BOOLEAN},
                          },
                          required: [
                            'id',
                            'stepId',
                            'nodeNumber',
                            'title',
                            'subtitle',
                            'focus',
                            'durationLabel',
                            'xpReward',
                            'isBossCheckpoint',
                          ],
                        },
                      },
                    },
                    required: ['id', 'unitNumber', 'title', 'subtitle', 'grammarFocus', 'keyOutcomes', 'nodes'],
                  },
                },
              },
              required: ['tierId', 'scaleName', 'goalLabel', 'setTitle', 'setDescription', 'units'],
            },
          },
          resolvedSeed,
        );

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not build learning roadmap right now.');
    }
  });

  // Unit Grammar & Vocab Cheat-Sheet Generator
  app.post('/api/unit-cheatsheet', async (req: Request, res: Response) => {
    try {
      const {languageName, languageCode, level, unitTitle, grammarFocus} = req.body ?? {};
      if (!languageName || !languageCode || !unitTitle) {
        return res.status(400).json({error: 'Missing unit cheat-sheet parameters.'});
      }

      const ai = getGeminiClient(req);
      const cacheKey = `cheatsheet:${String(languageCode)}:${String(level || '')}:${String(unitTitle)}`;

      const parsed = await runWithServerCache(req, cacheKey, false, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);

        const prompt = `
Create a crisp, high-yield Grammar & Vocabulary Cheat-Sheet for ${languageName} (${languageCode}) covering Unit "${unitTitle}" (Grammar Focus: "${grammarFocus || ''}").
${levelDirective}

Return:
- unitTitle: "${unitTitle}"
- tierLabel: "${level || ''}"
- summary: 1 encouraging sentence summarizing the unit's core takeaway
- grammarRules: 2 clear rules, each with:
  - title, formula, explanation (plain English, <= 12 words), exampleNative (native script), exampleGuide (pronunciation guide), exampleEnglish
- keyVocabulary: 5 high-frequency words/expressions for this unit, each with:
  - phrase (native script), pronunciationGuide, englishMeaning, usageNote (short 1-line tip)
- commonPitfall: 1 practical warning about the #1 mistake learners make at this tier
`;

        const response = await generateCurriculumJsonWithFallback(ai, 'UnitCheatSheet', prompt, {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              unitTitle: {type: Type.STRING},
              tierLabel: {type: Type.STRING},
              summary: {type: Type.STRING},
              grammarRules: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: {type: Type.STRING},
                    formula: {type: Type.STRING},
                    explanation: {type: Type.STRING},
                    exampleNative: {type: Type.STRING},
                    exampleGuide: {type: Type.STRING},
                    exampleEnglish: {type: Type.STRING},
                  },
                  required: [
                    'title',
                    'formula',
                    'explanation',
                    'exampleNative',
                    'exampleGuide',
                    'exampleEnglish',
                  ],
                },
              },
              keyVocabulary: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    phrase: {type: Type.STRING},
                    pronunciationGuide: {type: Type.STRING},
                    englishMeaning: {type: Type.STRING},
                    usageNote: {type: Type.STRING},
                  },
                  required: ['phrase', 'pronunciationGuide', 'englishMeaning', 'usageNote'],
                },
              },
              commonPitfall: {type: Type.STRING},
            },
            required: ['unitTitle', 'tierLabel', 'summary', 'grammarRules', 'keyVocabulary', 'commonPitfall'],
          },
        });

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not generate unit cheat-sheet right now.');
    }
  });

  // Dynamic Writing System / Phonics Academy Content & Interactive Quiz Generator
  app.post('/api/academy-items', async (req: Request, res: Response) => {
    try {
      const {
        languageName,
        languageCode,
        level,
        academyKind,
        excludeItems,
        categoryFocus,
        variationSeed,
        isRefresh,
      } = req.body ?? {};
      if (!languageName || !languageCode || !academyKind) {
        return res.status(400).json({error: 'Missing writing system academy parameters.'});
      }

      const ai = getGeminiClient(req);
      const bypassCache =
        Boolean(isRefresh) || (Array.isArray(excludeItems) && excludeItems.length > 0);
      const cacheKey = `academy:${String(languageCode)}:${String(level || 'A1')}:${String(academyKind)}`;

      const parsed = await runWithServerCache(req, cacheKey, bypassCache, async () => {
        const levelDirective = getLevelDirective(level, languageName, languageCode);
        const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
          excludeItems,
          categoryFocus,
          variationSeed,
          'characters, radicals, syllables, or phonology patterns',
        );

        const hasExcludes = Array.isArray(excludeItems) && excludeItems.length > 0;
        const academyInstruction =
          academyKind === 'kana_kanji'
            ? `Generate 6 essential ${level || 'N5'} Japanese Kanji study cards calibrated strictly to this JLPT tier, focused on "${resolvedCategory}". ${hasExcludes ? 'Because the learner already practiced earlier starter Kanji, choose 6 COMPLETELY NEW Kanji (NOT 日, 月, 火, 水 or anything in the exclusion list) matching the tier and active theme.' : 'Pick 6 core Kanji matching this exact JLPT tier and theme.'} Include Onyomi in reading, Kunyomi in secondaryReading, meaning in meaningOrRule, stroke count & stroke-order memory tip in strokeOrArticulationTip, and a real compound word in exampleWord/exampleReading/exampleMeaning.`
            : academyKind === 'pinyin_hanzi'
              ? `Generate 6 brand-new Mandarin Hanzi & Radical study cards calibrated strictly to ${level || 'HSK 1'} and themed around "${resolvedCategory}". Include Pinyin in reading, radical (部首) & tone in secondaryReading, meaning in meaningOrRule, radical & stroke-order tip in strokeOrArticulationTip, and a natural compound word in exampleWord/exampleReading/exampleMeaning.`
              : academyKind === 'hangul'
                ? `Generate 6 brand-new Korean Hangul sound-change & syllable mastery cards (batchim linking, nasalization, aspiration contrasts, and key words) calibrated to ${level || 'TOPIK 1'} and themed around "${resolvedCategory}".`
                : academyKind === 'script_alphabet'
                  ? `Generate 6 brand-new ${languageName} script characters/vowel marks/sound combinations calibrated to ${level || 'A1'} and themed around "${resolvedCategory}", explaining isolated vs connected shapes or script nuances and real example words.`
                  : `Generate 6 brand-new ${languageName} Phonics & Sound Lab cards calibrated to ${level || 'B1'} and themed around "${resolvedCategory}" (for English: connected speech reductions, flap-T, silent letters, word stress; for European/Latin languages: authentic liaison, rolling R, nasal vowels, accent stress, or tricky spelling-to-sound rules).`;

        const prompt = `
You are an expert writing-system and phonology instructor for ${languageName} (${languageCode}).
${levelDirective}
${directiveText}
${academyInstruction}

Generate 6 brand-new items (and 3 matching quizQuestions) that are NOT in the exclusion list!
Keep every meaning, tip, and quiz explanation ultra-concise (3-8 words each) for fast loading.
Also create 3 interactive audio/reading matching "quizQuestions" testing the learner on these exact 6 new characters/sounds!
Return:
- setTitle: Crisp 3-5 word section title reflecting the active tier & "${resolvedCategory}"
- setDescription: 1 short motivating sentence (<= 10 words)
- headline: Same concise module headline as setTitle
- overview: Same concise 1-sentence overview as setDescription
- items: EXACTLY 6 cards ({ id, symbol, reading, secondaryReading, meaningOrRule, strokeOrArticulationTip, exampleWord, exampleReading, exampleMeaning, categoryTag })
- quizQuestions: EXACTLY 3 items ({ id, prompt, audioText (native word/syllable to speak aloud), displayHint (romanization or character clue), options (4 choices), correctOptionIndex (0-3), explanation })
`;

        const response = await generateFreshCurriculumJson(
          ai,
          'AcademyItems',
          prompt,
          {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                setTitle: {type: Type.STRING},
                setDescription: {type: Type.STRING},
                headline: {type: Type.STRING},
                overview: {type: Type.STRING},
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      symbol: {type: Type.STRING},
                      reading: {type: Type.STRING},
                      secondaryReading: {type: Type.STRING},
                      meaningOrRule: {type: Type.STRING},
                      strokeOrArticulationTip: {type: Type.STRING},
                      exampleWord: {type: Type.STRING},
                      exampleReading: {type: Type.STRING},
                      exampleMeaning: {type: Type.STRING},
                      categoryTag: {type: Type.STRING},
                    },
                    required: [
                      'id',
                      'symbol',
                      'reading',
                      'secondaryReading',
                      'meaningOrRule',
                      'strokeOrArticulationTip',
                      'exampleWord',
                      'exampleReading',
                      'exampleMeaning',
                      'categoryTag',
                    ],
                  },
                },
                quizQuestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: {type: Type.STRING},
                      prompt: {type: Type.STRING},
                      audioText: {type: Type.STRING},
                      displayHint: {type: Type.STRING},
                      options: {
                        type: Type.ARRAY,
                        items: {type: Type.STRING},
                      },
                      correctOptionIndex: {type: Type.INTEGER},
                      explanation: {type: Type.STRING},
                    },
                    required: [
                      'id',
                      'prompt',
                      'audioText',
                      'displayHint',
                      'options',
                      'correctOptionIndex',
                      'explanation',
                    ],
                  },
                },
              },
              required: ['setTitle', 'setDescription', 'headline', 'overview', 'items', 'quizQuestions'],
            },
          },
          resolvedSeed,
        );

        return safeParseJson(response.text);
      });

      return res.json(parsed);
    } catch (err) {
      return handleGeminiError(res, err, 'Could not load writing system academy right now.');
    }
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VocalPulse AI server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
