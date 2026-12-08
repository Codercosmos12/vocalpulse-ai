import type {
  AcademyKind,
  AcademyPack,
  DailyIdiomsPack,
  DictationExercise,
  EnrichedPhraseResult,
  GradedStory,
  GrammarDrill,
  LanguageRoadmap,
  NativePhrasingResult,
  PlacementEvaluation,
  PlacementQuestion,
  ReflexPromptItem,
  ReflexScoreResult,
  ShadowPhrase,
  ShadowScoreResult,
  UnitCheatSheet,
  VoiceCorrection,
  VoiceFriendMode,
  VoiceSessionSummary,
  VocabHighlight,
} from '../types/language';
import {GeminiProxyError, postGeminiProxy} from '../utils/apiClient';
import {loadCustomGeminiApiKey} from '../utils/storage';

const SchemaType = {
  STRING: 'STRING',
  NUMBER: 'NUMBER',
  INTEGER: 'INTEGER',
  BOOLEAN: 'BOOLEAN',
  ARRAY: 'ARRAY',
  OBJECT: 'OBJECT',
} as const;

const RATE_LIMIT_RETRY_DELAY_MS = 1500;
const inFlightCurriculumRequests = new Map<string, Promise<unknown>>();
const inFlightTtsRequests = new Map<
  string,
  Promise<{audioBase64: string; mimeType: string; voiceName: string; modelUsed: string}>
>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getKeyScopeTag(): string {
  const customKey = loadCustomGeminiApiKey();
  if (!customKey || customKey === 'MY_GEMINI_API_KEY') return 'server';
  let h = 0;
  for (let i = 0; i < customKey.length; i += 1) {
    h = (h * 31 + customKey.charCodeAt(i)) >>> 0;
  }
  return `custom_${h}`;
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

function isAuthOrKeyError(err: unknown): boolean {
  if (err instanceof GeminiProxyError) {
    if (
      err.code === 'MISSING_API_KEY' ||
      err.code === 'API_KEY_INVALID' ||
      err.status === 403
    ) {
      return true;
    }
  }
  const message = (err instanceof Error ? err.message : String(err)).toUpperCase();
  return (
    message.includes('MISSING_GEMINI_API_KEY') ||
    message.includes('MISSING_API_KEY') ||
    message.includes('GEMINI_API_KEY') ||
    message.includes('PERMISSION_DENIED') ||
    message.includes('API_KEY_INVALID') ||
    message.includes('API KEY NOT VALID')
  );
}

function isRateLimitOrTransientError(err: unknown): boolean {
  if (err instanceof GeminiProxyError) {
    if (
      err.status === 429 ||
      err.status === 503 ||
      err.code === 'RATE_LIMITED' ||
      err.code === 'SERVICE_UNAVAILABLE'
    ) {
      return true;
    }
  }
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

function formatCalmError(err: unknown, fallbackMessage: string): Error {
  if (isAuthOrKeyError(err)) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('rejected') || msg.includes('API_KEY_INVALID') || msg.includes('403')) {
      return new Error(
        'The active Gemini API key was rejected. Open Settings to check or update your key.',
      );
    }
    return new Error(
      'No Gemini API key is configured. Open Settings to paste a free Gemini API key.',
    );
  }
  if (isRateLimitOrTransientError(err)) {
    return new Error(
      'Voice & lesson servers are briefly busy right now. Give it a second and tap Retry Now, or paste a personal free key in Settings.',
    );
  }
  if (err instanceof Error && err.message && err.message !== 'GENERATION_FAILED') {
    return err;
  }
  return new Error(fallbackMessage);
}

function getLevelDirective(level: unknown, languageName?: unknown, languageCode?: unknown): string {
  const tier = typeof level === 'string' && level.trim() ? level.trim() : 'Conversational';
  const langLabel =
    typeof languageName === 'string' && languageName.trim()
      ? languageName.trim()
      : 'the target language';
  const code = typeof languageCode === 'string' ? languageCode.toLowerCase() : '';
  const lower = tier.toLowerCase();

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

const VARIETY_THEMES = [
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
    VARIETY_THEMES[Math.floor(Math.random() * VARIETY_THEMES.length)];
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

export async function callGeminiWithFallback(
  endpointTag: string,
  contents: unknown,
  config: Record<string, unknown>,
  options?: {
    useFreshTemperature?: boolean;
    variationSeed?: number;
    timeoutMs?: number;
    fallbackMessage?: string;
  },
): Promise<{text: string}> {
  const safeSeed =
    typeof options?.variationSeed === 'number' &&
    Number.isFinite(options.variationSeed) &&
    options.variationSeed > 0
      ? Math.floor(options.variationSeed)
      : undefined;

  const baseTimeout = options?.timeoutMs ?? 15000;
  const freshConfig = options?.useFreshTemperature ? {temperature: 1.0} : {};

  const candidates: Array<{
    model: string;
    timeoutMs: number;
    extraConfig: Record<string, unknown>;
  }> = [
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
        thinkingConfig: {thinkingLevel: 'LOW'},
      },
    },
    {
      model: 'gemini-3.1-flash-lite',
      timeoutMs: 12000,
      extraConfig: {
        thinkingConfig: {thinkingLevel: 'MINIMAL'},
      },
    },
  ];

  let lastError: unknown;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), candidate.timeoutMs);

    try {
      const result = await postGeminiProxy({
        model: candidate.model,
        contents,
        config: {
          ...config,
          ...candidate.extraConfig,
        },
        signal: controller.signal,
      });
      return {text: result.text};
    } catch (err) {
      lastError = err;
      if (isAuthOrKeyError(err)) {
        throw formatCalmError(err, options?.fallbackMessage || 'Request failed.');
      }
      const nextCandidate = candidates[i + 1];
      if (nextCandidate && isRateLimitOrTransientError(err)) {
        await sleep(RATE_LIMIT_RETRY_DELAY_MS);
      }
    } finally {
      window.clearTimeout(timer);
    }
  }

  throw formatCalmError(
    lastError,
    options?.fallbackMessage || `Unable to reach ${endpointTag} right now. Please try again.`,
  );
}

function dedupeFlight<T>(
  dedupeKey: string,
  bypassDedupe: boolean,
  producer: () => Promise<T>,
): Promise<T> {
  if (bypassDedupe) {
    return producer();
  }
  const scopedKey = `${getKeyScopeTag()}:${dedupeKey}`;
  const existing = inFlightCurriculumRequests.get(scopedKey);
  if (existing) {
    return existing as Promise<T>;
  }
  const flight = producer().finally(() => {
    inFlightCurriculumRequests.delete(scopedKey);
  });
  inFlightCurriculumRequests.set(scopedKey, flight);
  return flight;
}

export async function generateTtsAudio(params: {
  text: string;
  voiceName?: string;
  languageName?: string;
  signal?: AbortSignal;
}): Promise<{audioBase64: string; mimeType: string; voiceName: string; modelUsed: string}> {
  const cleanText = params.text.trim();
  if (!cleanText) {
    throw new Error('Text is required for speech generation.');
  }

  const allowedVoices = new Set(['Zephyr', 'Puck', 'Kore', 'Fenrir', 'Charon']);
  const normalizedVoice = params.voiceName === 'Aoede' ? 'Zephyr' : params.voiceName;
  const selectedVoice =
    normalizedVoice && allowedVoices.has(normalizedVoice) ? normalizedVoice : 'Zephyr';

  const canDedupe = !params.signal && cleanText.length <= 140;
  const dedupeKey = `${getKeyScopeTag()}:${String(params.languageName || '')}:${selectedVoice}:${cleanText}`;
  if (canDedupe) {
    const existing = inFlightTtsRequests.get(dedupeKey);
    if (existing) {
      return existing;
    }
  }

  const runTask = async () => {
    const deliveryStyle = params.languageName
      ? `Speak warmly, naturally, and casually in ${params.languageName} like a close friend with authentic pauses and emotion`
      : 'Speak warmly, naturally, and casually like a close friend with authentic pauses and emotion';

    const contents = [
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
    ];

    const config = {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: selectedVoice,
          },
        },
      },
    };

    const callTtsModel = (model: string) =>
      postGeminiProxy({
        model,
        contents,
        config,
        signal: params.signal,
      });

    let response;
    let modelUsed = 'gemini-3.8-flash-lite-tts';

    try {
      response = await callTtsModel('gemini-3.8-flash-lite-tts');
    } catch (primaryErr) {
      if (primaryErr instanceof DOMException && primaryErr.name === 'AbortError') {
        throw primaryErr;
      }
      if (isAuthOrKeyError(primaryErr)) {
        throw formatCalmError(primaryErr, 'Could not synthesize native human audio.');
      }

      if (isRateLimitOrTransientError(primaryErr)) {
        await sleep(RATE_LIMIT_RETRY_DELAY_MS);
        if (params.signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        try {
          response = await callTtsModel('gemini-3.8-flash-lite-tts');
        } catch (retryErr) {
          if (retryErr instanceof DOMException && retryErr.name === 'AbortError') {
            throw retryErr;
          }
          if (isAuthOrKeyError(retryErr)) {
            throw formatCalmError(retryErr, 'Could not synthesize native human audio.');
          }
          if (isRateLimitOrTransientError(retryErr)) {
            await sleep(RATE_LIMIT_RETRY_DELAY_MS);
          }
          if (params.signal?.aborted) {
            throw new DOMException('Aborted', 'AbortError');
          }
          modelUsed = 'gemini-3.8-flash-tts';
          response = await callTtsModel('gemini-3.8-flash-tts');
        }
      } else {
        modelUsed = 'gemini-3.8-flash-tts';
        response = await callTtsModel('gemini-3.8-flash-tts');
      }
    }

    if (!response.audioBase64) {
      throw new Error('TTS model returned empty audio data.');
    }

    return {
      audioBase64: response.audioBase64,
      mimeType: response.audioMimeType || 'audio/wav',
      voiceName: selectedVoice,
      modelUsed,
    };
  };

  const flight = runTask();
  if (canDedupe) {
    inFlightTtsRequests.set(dedupeKey, flight);
  }
  try {
    return await flight;
  } finally {
    if (canDedupe) {
      inFlightTtsRequests.delete(dedupeKey);
    }
  }
}

export async function fetchDailyLesson(params: {
  languageName: string;
  languageCode: string;
  level: string;
  stepId: string;
  stepTitle: string;
  stepFocus: string;
  unitTitle?: string;
  isBossCheckpoint?: boolean;
  learningGoal?: string;
  recentPhrases?: string[];
  isRefresh?: boolean;
  visitorPreferences?: unknown;
}): Promise<{lessonTitle: string; lessonSummary: string; questions: unknown[]}> {
  const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
  const personal = buildPersonalizationDirective(params.visitorPreferences, params.languageName);
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.recentPhrases) && params.recentPhrases.length > 0);
  const dedupeKey = `lesson:${params.languageCode}:${params.level}:${params.stepId}:${params.stepTitle}:${params.unitTitle || ''}:${Boolean(params.isBossCheckpoint)}:${personal.nativeLang}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const questionCount = params.isBossCheckpoint ? 4 : 3;
    const modeInstruction = params.isBossCheckpoint
      ? `Create ${questionCount} "Unit Checkpoint Boss Quiz" questions mixing "multiple_choice" (2), "sentence_order" (1), and "speaking_prompt" (1) testing Unit "${params.unitTitle || params.stepTitle}". For "multiple_choice", provide 4 options, correctOptionIndex (0-3), expectedChunks []. For "sentence_order", split targetPhrase into 4-5 chunks in expectedChunks, options [], correctOptionIndex 0. For "speaking_prompt", options [], expectedChunks [].`
      : params.stepId === 'warmup'
        ? `Create ${questionCount} "multiple_choice" warmup vocabulary questions. Each question tests an essential everyday word or short expression in ${params.languageName}. Provide 4 distinct answer choices in ${personal.nativeLang} (when asking for meaning) OR 4 distinct ${params.languageName} phrases (when asking how to say a ${personal.nativeLang} phrase), with exactly 1 clearly correct answer at correctOptionIndex (0-3).`
        : params.stepId === 'phrasing'
          ? `Create ${questionCount} "multiple_choice" natural phrasing questions. Present a real-life conversational scenario in ${personal.nativeLang} and ask which response sounds most natural and idiomatic in ${params.languageName}. Provide 4 options in ${params.languageName} (each option formatted cleanly as "Native script — brief pronunciation"). Set correctOptionIndex (0-3).`
          : params.stepId === 'builder'
            ? `Create ${questionCount} "sentence_order" sentence builder puzzles. For each question, provide a practical conversational sentence in ${params.languageName} ("targetPhrase") and split it into 4 to 5 logical word/phrase chunks in the EXACT correct order in "expectedChunks". Make sure joining "expectedChunks" reconstructs the natural sentence cleanly.`
            : `Create ${questionCount} "speaking_prompt" quick speaking drills. Give the learner an everyday spoken response to practice aloud in ${params.languageName}, focusing on rhythm, natural cadence, and pronunciation clarity.`;

    const avoidanceNote =
      Array.isArray(params.recentPhrases) && params.recentPhrases.length > 0
        ? `Avoid repeating these recently practiced phrases: ${params.recentPhrases.slice(0, 6).join(', ')}.`
        : '';

    const unitContext = params.unitTitle ? `Roadmap Unit: "${params.unitTitle}".` : '';
    const goalContext = params.learningGoal ? `Learner Goal: "${params.learningGoal}".` : '';

    const prompt = `
You are an expert, supportive language coach designing a focused drill for a learner studying ${params.languageName} (BCP-47 locale: ${params.languageCode}).
${levelDirective}
${personal.learnerNameNote}
${personal.vibeInstruction}
${personal.focusInstruction}
${personal.explanationLanguageRule}
${unitContext}
${goalContext}
Lesson Node: "${params.stepTitle}" — Focus: ${params.stepFocus}.
${modeInstruction}
${avoidanceNote}

CRITICAL RULES:
- Every item MUST include "targetPhrase" written authentically in ${params.languageName}'s native script calibrated strictly to the Official Tier above.
- Every item MUST include a clear "pronunciationGuide" tailored to the language (Romaji for Japanese, Pinyin with tone marks for Mandarin, Revised Romanization for Korean, IPA/syllable-stress guide for English, or clear phonetic romanization for any other script).
- Keep lessonSummary, prompt, culturalTip, and phoneticFocus ultra-crisp (<= 10 words each) for fast loading.
`;

    const response = await callGeminiWithFallback(
      'Lesson',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            lessonTitle: {type: SchemaType.STRING},
            lessonSummary: {type: SchemaType.STRING},
            questions: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  questionType: {type: SchemaType.STRING},
                  prompt: {type: SchemaType.STRING},
                  targetPhrase: {type: SchemaType.STRING},
                  pronunciationGuide: {type: SchemaType.STRING},
                  englishMeaning: {type: SchemaType.STRING},
                  culturalTip: {type: SchemaType.STRING},
                  phoneticFocus: {type: SchemaType.STRING},
                  options: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
                  correctOptionIndex: {type: SchemaType.INTEGER},
                  expectedChunks: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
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
      },
      {fallbackMessage: 'Could not generate the daily drill right now. Please try again.'},
    );

    const data = safeParseJson<{
      lessonTitle: string;
      lessonSummary: string;
      questions?: unknown[];
    }>(response.text);
    if (!data.questions || !Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error('Model returned an incomplete lesson. Please try again.');
    }
    return {
      lessonTitle: data.lessonTitle,
      lessonSummary: data.lessonSummary,
      questions: data.questions,
    };
  });
}

export async function fetchShadowPhrases(params: {
  languageName: string;
  languageCode: string;
  level: string;
  excludeItems?: string[];
  categoryFocus?: string;
  variationSeed?: number;
  isRefresh?: boolean;
}): Promise<{setTitle?: string; setDescription?: string; phrases: ShadowPhrase[]}> {
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.excludeItems) && params.excludeItems.length > 0);
  const dedupeKey = `shadow:${params.languageCode}:${params.level}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
    const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
      params.excludeItems,
      params.categoryFocus,
      params.variationSeed,
      'spoken pronunciation shadowing phrases',
    );
    const prompt = `
Generate 5 practical, real-life spoken phrases in ${params.languageName} (${params.languageCode}) for pronunciation shadowing practice (ELSA Speak style).
${levelDirective}
${directiveText}
Center the phrases around "${resolvedCategory}" while keeping them ultra-useful in everyday life.
Every phrase MUST include:
- id: short unique slug
- contextLabel: 1-2 word topic (e.g. "Morning Café", "Friendly Greeting", "Transit", "Work Chat", "Casual Reaction")
- phrase: authentic native script calibrated to the ${params.level || 'Conversational'} level
- pronunciationGuide: accurate Romaji, Pinyin with tone marks, Revised Romanization, or clear syllable-stress guide
- englishMeaning: natural English translation
`;

    const response = await callGeminiWithFallback(
      'ShadowPhrases',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            setTitle: {type: SchemaType.STRING},
            setDescription: {type: SchemaType.STRING},
            phrases: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  contextLabel: {type: SchemaType.STRING},
                  phrase: {type: SchemaType.STRING},
                  pronunciationGuide: {type: SchemaType.STRING},
                  englishMeaning: {type: SchemaType.STRING},
                },
                required: ['id', 'contextLabel', 'phrase', 'pronunciationGuide', 'englishMeaning'],
              },
            },
          },
          required: ['setTitle', 'setDescription', 'phrases'],
        },
      },
      {
        useFreshTemperature: true,
        variationSeed: resolvedSeed,
        fallbackMessage: 'Could not generate shadowing phrases right now.',
      },
    );

    return safeParseJson(response.text);
  });
}

export async function scoreShadowPronunciation(params: {
  languageName: string;
  languageCode: string;
  targetPhrase: string;
  pronunciationGuide?: string;
  spokenTranscript: string;
}): Promise<ShadowScoreResult> {
  const prompt = `
You are an ELSA Speak-style pronunciation coach for ${params.languageName} (${params.languageCode}).
Target phrase: "${params.targetPhrase}"
Pronunciation guide: "${params.pronunciationGuide || ''}"
What the learner's speech recognition captured: "${params.spokenTranscript.trim()}"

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

  const response = await callGeminiWithFallback(
    'ShadowScore',
    prompt,
    {
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          clarityScore: {type: SchemaType.INTEGER},
          overallPraise: {type: SchemaType.STRING},
          wordResults: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: {
                word: {type: SchemaType.STRING},
                status: {type: SchemaType.STRING},
                heardAs: {type: SchemaType.STRING},
              },
              required: ['word', 'status', 'heardAs'],
            },
          },
          tongueAndStressTip: {type: SchemaType.STRING},
        },
        required: ['clarityScore', 'overallPraise', 'wordResults', 'tongueAndStressTip'],
      },
    },
    {fallbackMessage: 'Could not score pronunciation right now.'},
  );

  return safeParseJson<ShadowScoreResult>(response.text);
}

export async function fetchNativePhrasing(params: {
  languageName: string;
  languageCode: string;
  level: string;
  inputPhrase: string;
  visitorPreferences?: unknown;
}): Promise<NativePhrasingResult> {
  const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
  const personal = buildPersonalizationDirective(params.visitorPreferences, params.languageName);
  const prompt = `
You are a Speak-style natural phrasing coach for ${params.languageName} (${params.languageCode}).
${levelDirective}
${personal.vibeInstruction}
${personal.explanationLanguageRule}
The learner wants to say: "${params.inputPhrase.trim()}"

Task:
1. Write 1 friendly, crystal-clear sentence ("whyTextbook") in ${personal.nativeLang} explaining why this phrasing might sound textbook, stiff, literal, or robotic (or how native ${params.languageName} speakers naturally frame this idea).
2. Provide 3 natural native alternatives in ${params.languageName} corresponding to these exact 3 tiers:
   - Tier 1: "Casual Friend"
   - Tier 2: "Everyday Natural"
   - Tier 3: "Confident Pro"
For each alternative include:
- tier: exact tier name ("Casual Friend", "Everyday Natural", or "Confident Pro")
- phrase: authentic native script in ${params.languageName}
- pronunciationGuide: accurate Romaji, Pinyin, Romanization, or syllable stress guide
- englishNuance: concise meaning & when to use this tone (written in ${personal.nativeLang})
`;

  const response = await callGeminiWithFallback(
    'NativePhrasing',
    prompt,
    {
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          whyTextbook: {type: SchemaType.STRING},
          alternatives: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: {
                tier: {type: SchemaType.STRING},
                phrase: {type: SchemaType.STRING},
                pronunciationGuide: {type: SchemaType.STRING},
                englishNuance: {type: SchemaType.STRING},
              },
              required: ['tier', 'phrase', 'pronunciationGuide', 'englishNuance'],
            },
          },
        },
        required: ['whyTextbook', 'alternatives'],
      },
    },
    {fallbackMessage: 'Could not generate native alternatives right now.'},
  );

  return safeParseJson<NativePhrasingResult>(response.text);
}

export async function sendVoiceChatTurn(params: {
  languageName: string;
  languageCode: string;
  level: string;
  mode: VoiceFriendMode;
  aiRole?: string;
  scenarioTitle: string;
  scenarioContext?: string;
  missionObjectives?: Array<{id: string; label: string; completed: boolean}>;
  history: Array<{role: string; text: string}>;
  userMessage: string;
  visitorPreferences?: unknown;
}): Promise<{
  aiReply: string;
  aiPronunciationGuide: string;
  aiEnglishMeaning: string;
  hasCorrection: boolean;
  correctionReason: string;
  naturalAlternatives: Array<{phrase: string; pronunciationGuide: string; nuance: string}>;
  vocabularyHighlight: VocabHighlight;
  completedObjectiveIds: string[];
}> {
  const isOpeningTurn = !params.userMessage || !params.userMessage.trim();
  const isMissionMode =
    params.mode === 'roleplay_mission' &&
    Array.isArray(params.missionObjectives) &&
    params.missionObjectives.length > 0;

  const levelGuidance = getLevelDirective(params.level, params.languageName, params.languageCode);
  const personal = buildPersonalizationDirective(params.visitorPreferences, params.languageName);

  const transcriptText = Array.isArray(params.history)
    ? params.history
        .slice(-6)
        .map((m) => `${m.role === 'ai' ? 'Friend' : 'Learner'}: ${m.text}`)
        .join('\n')
    : '';

  const missionChecklistBlock = isMissionMode
    ? `\nMission Objectives:\n${params.missionObjectives!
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
    ? `You are roleplaying as "${params.aiRole || 'a friendly local'}" in ${params.languageName} (${params.languageCode}). Mission: "${params.scenarioTitle}" (${params.scenarioContext || ''}). ${levelGuidance} ${personalizationTail} Stay warmly in character and keep replies crisp (1-2 short spoken sentences) so the learner can complete objectives smoothly.`
    : `You are an AI Voice Friend speaking ${params.languageName} (${params.languageCode}). Scenario: "${params.scenarioTitle}" (${params.scenarioContext || ''}). ${levelGuidance} ${personalizationTail} Keep replies concise and natural (1-2 short conversational sentences) for fast spoken dialogue.`;

  const prompt = isOpeningTurn
    ? `
${isMissionMode ? `Start the roleplay in character as "${params.aiRole || 'local partner'}" at "${params.scenarioContext || params.scenarioTitle}". Greet the learner warmly in ${params.languageName} (native script) and invite them to start.` : `Start the conversation naturally with a friendly opening greeting${personal.learnerNameNote ? ` (${personal.learnerNameNote})` : ''} and one easy, engaging question in ${params.languageName} (native script) aligned with their vibe and focus.`}
Provide:
- aiReply: Your greeting + opening line in authentic ${params.languageName} native script (1-2 short conversational sentences).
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

Learner just said: "${params.userMessage.trim()}"
${missionChecklistBlock}

Your task:
1. ${isMissionMode ? `Reply naturally IN CHARACTER in ${params.languageName} (native script, 1-2 short spoken sentences) nudging toward pending objectives.` : `Respond naturally in ${params.languageName} (native script, 1-2 short conversational sentences with a brief follow-up question).`}
2. Evaluate the learner's message according to your Tutor Vibe:
   - Did they make a grammar error, awkward phrasing, wrong politeness/register, or speak outside ${params.languageName} when practicing ${params.languageName}?
   - If YES: set hasCorrection = true, write a concise 1-sentence reason (<= 12 words) in ${personal.nativeLang} for correctionReason, and provide EXACTLY 2 natural alternatives in naturalAlternatives (phrase, pronunciationGuide, nuance <= 8 words in ${personal.nativeLang}).
   - If their sentence was natural and grammatical: set hasCorrection = false, correctionReason = "", and naturalAlternatives = [].
3. Pick one helpful word or expression for vocabularyHighlight ({ word, pronunciationGuide, meaning in ${personal.nativeLang} }).
4. ${isMissionMode ? `Return "completedObjectiveIds" with every objective id demonstrated across the conversation so far.` : `Set completedObjectiveIds to [].`}
`;

  const response = await callGeminiWithFallback(
    'VoiceChat',
    prompt,
    {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          aiReply: {type: SchemaType.STRING},
          aiPronunciationGuide: {type: SchemaType.STRING},
          aiEnglishMeaning: {type: SchemaType.STRING},
          hasCorrection: {type: SchemaType.BOOLEAN},
          correctionReason: {type: SchemaType.STRING},
          naturalAlternatives: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: {
                phrase: {type: SchemaType.STRING},
                pronunciationGuide: {type: SchemaType.STRING},
                nuance: {type: SchemaType.STRING},
              },
              required: ['phrase', 'pronunciationGuide', 'nuance'],
            },
          },
          vocabularyHighlight: {
            type: SchemaType.OBJECT,
            properties: {
              word: {type: SchemaType.STRING},
              pronunciationGuide: {type: SchemaType.STRING},
              meaning: {type: SchemaType.STRING},
            },
            required: ['word', 'pronunciationGuide', 'meaning'],
          },
          completedObjectiveIds: {
            type: SchemaType.ARRAY,
            items: {type: SchemaType.STRING},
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
    },
    {timeoutMs: 13000, fallbackMessage: 'Voice Friend could not reply right now. Please try again.'},
  );

  const parsed = safeParseJson<{
    aiReply?: string;
    aiPronunciationGuide?: string;
    aiEnglishMeaning?: string;
    hasCorrection?: boolean;
    correctionReason?: string;
    naturalAlternatives?: Array<{phrase: string; pronunciationGuide: string; nuance: string}>;
    vocabularyHighlight?: VocabHighlight;
    completedObjectiveIds?: string[];
  }>(response.text);

  if (!parsed.aiReply || !parsed.aiReply.trim()) {
    throw new Error('Voice Friend returned an empty reply. Please try again.');
  }

  return {
    aiReply: parsed.aiReply,
    aiPronunciationGuide: parsed.aiPronunciationGuide ?? '',
    aiEnglishMeaning: parsed.aiEnglishMeaning ?? '',
    hasCorrection: Boolean(parsed.hasCorrection),
    correctionReason: parsed.correctionReason ?? '',
    naturalAlternatives: Array.isArray(parsed.naturalAlternatives) ? parsed.naturalAlternatives : [],
    vocabularyHighlight: parsed.vocabularyHighlight ?? {word: '', pronunciationGuide: '', meaning: ''},
    completedObjectiveIds: Array.isArray(parsed.completedObjectiveIds)
      ? parsed.completedObjectiveIds
      : [],
  };
}

export async function generateVoiceSessionRecap(params: {
  languageName: string;
  level: string;
  scenarioTitle: string;
  messages: Array<{role: string; text: string; correction?: VoiceCorrection}>;
  visitorPreferences?: unknown;
}): Promise<VoiceSessionSummary> {
  const validMessages = params.messages.filter(
    (m) =>
      m &&
      (m.role === 'user' || m.role === 'ai') &&
      typeof m.text === 'string' &&
      m.text.trim().length > 0,
  );

  const userTurns = validMessages.filter((m) => m.role === 'user');
  if (userTurns.length === 0) {
    throw new Error('Say or type at least one sentence first so I can analyze your real conversation!');
  }

  const personal = buildPersonalizationDirective(params.visitorPreferences, params.languageName);
  const formattedHistory = validMessages
    .map((m) => {
      const base = `${m.role === 'ai' ? 'Friend' : 'Learner'}: ${m.text.trim()}`;
      if (m.role === 'user' && m.correction?.reason) {
        return `${base} [In-session correction note: ${m.correction.reason}]`;
      }
      return base;
    })
    .join('\n');

  const prompt = `
Review ONLY this exact completed ${params.languageName} speaking practice transcript (Level: ${params.level || 'Conversational'}, Scenario: "${params.scenarioTitle || 'Free Talk'}", Learner turns: ${userTurns.length}):
${personal.learnerNameNote}
${personal.vibeInstruction}
${personal.explanationLanguageRule}

${formattedHistory}

STRICT GROUNDING RULES (CRITICAL — DO NOT FABRICATE ANYTHING):
1. fluencyScore: An integer from 25 to 100 reflecting ONLY how smoothly and accurately the Learner communicated across their actual turns above relative to their ${params.level || 'Conversational'} level.
2. summaryFeedback: 1-2 warm, honest sentences in ${personal.nativeLang} referencing what the Learner actually said in this transcript and one concrete next focus.
3. keyCorrections:
   - Quote ONLY exact, verbatim sentences or phrases the "Learner:" actually said in the transcript above in the "original" field.
   - NEVER invent, guess, or fabricate example mistakes the Learner did not say.
   - If the Learner made zero grammar, vocabulary, or phrasing mistakes in their turns, you MUST return an empty array [].
   - Otherwise return up to 3 real corrections (each with original, naturalPhrase, pronunciationGuide, englishMeaning in ${personal.nativeLang}, reason in ${personal.nativeLang}).
4. newVocabulary:
   - Extract 1 to 3 useful ${params.languageName} words or phrases that ACTUALLY appeared in the transcript above (either spoken by Friend or Learner).
   - Do NOT invent unrelated vocabulary that was not used in this conversation.
   - Each item has word, pronunciationGuide, meaning in ${personal.nativeLang}.
`;

  const response = await callGeminiWithFallback(
    'VoiceRecap',
    prompt,
    {
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          fluencyScore: {type: SchemaType.INTEGER},
          summaryFeedback: {type: SchemaType.STRING},
          keyCorrections: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: {
                original: {type: SchemaType.STRING},
                naturalPhrase: {type: SchemaType.STRING},
                pronunciationGuide: {type: SchemaType.STRING},
                englishMeaning: {type: SchemaType.STRING},
                reason: {type: SchemaType.STRING},
              },
              required: ['original', 'naturalPhrase', 'pronunciationGuide', 'englishMeaning', 'reason'],
            },
          },
          newVocabulary: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: {
                word: {type: SchemaType.STRING},
                pronunciationGuide: {type: SchemaType.STRING},
                meaning: {type: SchemaType.STRING},
              },
              required: ['word', 'pronunciationGuide', 'meaning'],
            },
          },
        },
        required: ['fluencyScore', 'summaryFeedback', 'keyCorrections', 'newVocabulary'],
      },
    },
    {timeoutMs: 13000, fallbackMessage: 'Could not generate session recap right now.'},
  );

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
    newVocabulary?: VocabHighlight[];
  }>(response.text);

  const normalizeForTranscriptCheck = (s: string) =>
    s
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]+/gu, '')
      .trim();

  const normalizedUserTexts = userTurns
    .map((m) => normalizeForTranscriptCheck(m.text))
    .filter(Boolean);

  const verifiedCorrections = Array.isArray(parsed?.keyCorrections)
    ? parsed.keyCorrections
        .filter((item) => {
          if (!item || typeof item.original !== 'string' || !item.original.trim()) return false;
          const normOrig = normalizeForTranscriptCheck(item.original);
          if (!normOrig) return false;
          return normalizedUserTexts.some((u) => u.includes(normOrig) || normOrig.includes(u));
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

  return {
    fluencyScore,
    xpAwarded,
    summaryFeedback:
      typeof parsed?.summaryFeedback === 'string' && parsed.summaryFeedback.trim()
        ? parsed.summaryFeedback.trim()
        : `You completed ${userTurns.length} speaking ${userTurns.length === 1 ? 'turn' : 'turns'} in ${params.languageName}.`,
    keyCorrections: verifiedCorrections,
    newVocabulary: verifiedVocab,
  };
}

export async function enrichMistakePhrase(params: {
  languageName: string;
  languageCode: string;
  level: string;
  inputPhrase: string;
}): Promise<EnrichedPhraseResult> {
  const cleanInput = params.inputPhrase.trim();
  const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
  const prompt = `
You are an expert language coach helping a learner build a high-value flashcard for ${params.languageName} (${params.languageCode}).
${levelDirective}
The learner entered: "${cleanInput}"

Task:
Convert or refine this into the most natural, authentic spoken ${params.languageName} expression and build a complete study card:
- originalInput: "${cleanInput}"
- naturalPhrase: The natural ${params.languageName} phrasing in authentic native script.
- pronunciationGuide: Accurate pronunciation guide (Romaji for Japanese, Pinyin with tone marks for Mandarin, Revised Romanization for Korean, IPA/syllable stress for English, or clear phonetic romanization).
- englishMeaning: Clear, concise English meaning of naturalPhrase.
- whyNatural: 1 warm, practical sentence explaining why native speakers say it this way (or key nuance/grammar note).
- exampleSentence: 1 short, practical everyday example sentence in ${params.languageName}'s native script using naturalPhrase.
- examplePronunciation: Pronunciation guide for exampleSentence.
- exampleMeaning: Natural English translation of exampleSentence.
`;

  const response = await callGeminiWithFallback(
    'EnrichPhrase',
    prompt,
    {
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          originalInput: {type: SchemaType.STRING},
          naturalPhrase: {type: SchemaType.STRING},
          pronunciationGuide: {type: SchemaType.STRING},
          englishMeaning: {type: SchemaType.STRING},
          whyNatural: {type: SchemaType.STRING},
          exampleSentence: {type: SchemaType.STRING},
          examplePronunciation: {type: SchemaType.STRING},
          exampleMeaning: {type: SchemaType.STRING},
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
    },
    {timeoutMs: 13000, fallbackMessage: 'Could not auto-fill phrase details right now.'},
  );

  return safeParseJson<EnrichedPhraseResult>(response.text);
}

export async function fetchStudioDictation(params: {
  languageName: string;
  languageCode: string;
  level: string;
  mode: 'sentence' | 'dialogue';
  excludeItems?: string[];
  categoryFocus?: string;
  variationSeed?: number;
  isRefresh?: boolean;
}): Promise<DictationExercise> {
  const clipMode = params.mode === 'dialogue' ? 'dialogue' : 'sentence';
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.excludeItems) && params.excludeItems.length > 0);
  const dedupeKey = `dictation:${params.languageCode}:${params.level}:${clipMode}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
    const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
      params.excludeItems,
      params.categoryFocus,
      params.variationSeed,
      'dictation audio clips',
    );

    const prompt = `
Create a realistic Blind Listening & Dictation Lab clip in ${params.languageName} (${params.languageCode}).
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
- fullText: All lines joined cleanly in authentic ${params.languageName} native script (no speaker prefixes).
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

    const response = await callGeminiWithFallback(
      'StudioDictation',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            id: {type: SchemaType.STRING},
            mode: {type: SchemaType.STRING},
            topicLabel: {type: SchemaType.STRING},
            setTitle: {type: SchemaType.STRING},
            setDescription: {type: SchemaType.STRING},
            fullText: {type: SchemaType.STRING},
            pronunciationGuide: {type: SchemaType.STRING},
            englishMeaning: {type: SchemaType.STRING},
            listeningTip: {type: SchemaType.STRING},
            lines: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  speaker: {type: SchemaType.STRING},
                  text: {type: SchemaType.STRING},
                  pronunciationGuide: {type: SchemaType.STRING},
                  englishMeaning: {type: SchemaType.STRING},
                },
                required: ['speaker', 'text', 'pronunciationGuide', 'englishMeaning'],
              },
            },
            comprehensionQuestions: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  question: {type: SchemaType.STRING},
                  options: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
                  correctOptionIndex: {type: SchemaType.INTEGER},
                  explanation: {type: SchemaType.STRING},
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
      {
        useFreshTemperature: true,
        variationSeed: resolvedSeed,
        fallbackMessage: 'Could not generate a dictation clip right now.',
      },
    );

    return safeParseJson<DictationExercise>(response.text);
  });
}

export async function fetchStudioStory(params: {
  languageName: string;
  languageCode: string;
  level: string;
  excludeItems?: string[];
  categoryFocus?: string;
  variationSeed?: number;
  isRefresh?: boolean;
}): Promise<GradedStory> {
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.excludeItems) && params.excludeItems.length > 0);
  const dedupeKey = `story:${params.languageCode}:${params.level}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
    const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
      params.excludeItems,
      params.categoryFocus,
      params.variationSeed,
      'graded mini-stories and slice-of-life scenes',
    );

    const prompt = `
Write a crisp 3-sentence graded mini-story in ${params.languageName} (${params.languageCode}) inspired by "${resolvedCategory}" (5-8 words per sentence).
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
  - text: Authentic sentence (5-8 words) in ${params.languageName} native script
  - pronunciationGuide: Pronunciation guide for the sentence
  - englishTranslation: Concise English translation
  - words: Sequential word/meaningful tokens. Each token has:
    - surface: exact substring from the sentence
    - reading: pronunciation/reading
    - meaning: 1-2 word English gloss
    - note: 2-4 word grammar/usage note
`;

    const response = await callGeminiWithFallback(
      'StudioStory',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            id: {type: SchemaType.STRING},
            title: {type: SchemaType.STRING},
            sceneContext: {type: SchemaType.STRING},
            setTitle: {type: SchemaType.STRING},
            setDescription: {type: SchemaType.STRING},
            sentences: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  text: {type: SchemaType.STRING},
                  pronunciationGuide: {type: SchemaType.STRING},
                  englishTranslation: {type: SchemaType.STRING},
                  words: {
                    type: SchemaType.ARRAY,
                    items: {
                      type: SchemaType.OBJECT,
                      properties: {
                        surface: {type: SchemaType.STRING},
                        reading: {type: SchemaType.STRING},
                        meaning: {type: SchemaType.STRING},
                        note: {type: SchemaType.STRING},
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
      {
        useFreshTemperature: true,
        variationSeed: resolvedSeed,
        fallbackMessage: 'Could not generate a graded story right now.',
      },
    );

    return safeParseJson<GradedStory>(response.text);
  });
}

export async function fetchStudioGrammar(params: {
  languageName: string;
  languageCode: string;
  level: string;
  grammarFocus?: string;
  mistakeHints?: string[];
  excludeItems?: string[];
  categoryFocus?: string;
  variationSeed?: number;
  isRefresh?: boolean;
}): Promise<GrammarDrill> {
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.excludeItems) && params.excludeItems.length > 0) ||
    params.grammarFocus === 'auto_mistake_bank';
  const dedupeKey = `grammar:${params.languageCode}:${params.level}:${params.grammarFocus || 'default'}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
    const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
      params.excludeItems,
      params.categoryFocus,
      params.variationSeed,
      'spoken grammar patterns and rules',
    );
    const focusInstruction =
      params.grammarFocus === 'auto_mistake_bank' &&
      Array.isArray(params.mistakeHints) &&
      params.mistakeHints.length > 0
        ? `The learner asked to auto-pick a grammar pattern based on their saved Mistake Bank items: ${params.mistakeHints.slice(0, 6).join(' | ')}. Diagnose the highest-leverage grammar or phrasing pattern they need to master from these mistakes and build the drill around it.`
        : typeof params.grammarFocus === 'string' &&
            params.grammarFocus.trim() &&
            params.grammarFocus !== 'auto_mistake_bank'
          ? `Grammar Focus Area: "${params.grammarFocus.trim()}". Target one high-leverage spoken rule inside this exact focus area with examples themed around "${resolvedCategory}".`
          : `Pick ONE high-leverage spoken grammar pattern, particle, connector, or tense rule suitable for the ${params.level || 'Conversational'} level, using fresh examples themed around "${resolvedCategory}".`;

    const prompt = `
Create an Interactive Grammar & Sentence Builder Lab for ${params.languageName} (${params.languageCode}).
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
  - sentenceWithBlank: For "fill_blank", ${params.languageName} sentence with "___". For "word_order", "".
  - hint: Brief clue (<= 6 words)
  - expectedAnswer: ONLY missing token(s) for "fill_blank"; full reordered sentence for "word_order"
  - acceptableVariants: 0-1 alternative valid answers
  - expectedChunks: For "word_order", 4-5 logical chunks in exact order. For "fill_blank", [].
  - scrambledChunks: For "word_order", same chunks shuffled. For "fill_blank", [].
  - pronunciationGuide: Pronunciation guide for full correct sentence
  - explanation: 1 concise sentence (<= 10 words)
`;

    const response = await callGeminiWithFallback(
      'StudioGrammar',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            id: {type: SchemaType.STRING},
            grammarFocus: {type: SchemaType.STRING},
            patternName: {type: SchemaType.STRING},
            patternFormula: {type: SchemaType.STRING},
            intuition: {type: SchemaType.STRING},
            setTitle: {type: SchemaType.STRING},
            setDescription: {type: SchemaType.STRING},
            examples: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  phrase: {type: SchemaType.STRING},
                  pronunciationGuide: {type: SchemaType.STRING},
                  englishMeaning: {type: SchemaType.STRING},
                },
                required: ['phrase', 'pronunciationGuide', 'englishMeaning'],
              },
            },
            challenges: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  drillType: {type: SchemaType.STRING},
                  promptEnglish: {type: SchemaType.STRING},
                  sentenceWithBlank: {type: SchemaType.STRING},
                  hint: {type: SchemaType.STRING},
                  expectedAnswer: {type: SchemaType.STRING},
                  acceptableVariants: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
                  scrambledChunks: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
                  expectedChunks: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
                  pronunciationGuide: {type: SchemaType.STRING},
                  explanation: {type: SchemaType.STRING},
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
      {
        useFreshTemperature: true,
        variationSeed: resolvedSeed,
        fallbackMessage: 'Could not generate a grammar drill right now.',
      },
    );

    return safeParseJson<GrammarDrill>(response.text);
  });
}

export async function fetchStudioIdioms(params: {
  languageName: string;
  languageCode: string;
  level: string;
  excludeItems?: string[];
  categoryFocus?: string;
  variationSeed?: number;
  isRefresh?: boolean;
}): Promise<DailyIdiomsPack> {
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.excludeItems) && params.excludeItems.length > 0);
  const dedupeKey = `idioms:${params.languageCode}:${params.level}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
    const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
      params.excludeItems,
      params.categoryFocus,
      params.variationSeed,
      'native idioms, conversational fillers, and everyday expressions',
    );

    const prompt = `
Create a Daily Pack of 5 high-frequency native idioms, conversational fillers, and natural everyday expressions in ${params.languageName} (${params.languageCode}) around "${resolvedCategory}".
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
  - expression: Authentic native expression in ${params.languageName} script
  - pronunciationGuide: Accurate pronunciation guide
  - textbookEquivalent: Brief literal/textbook phrasing
  - naturalMeaning: Crisp 3-6 word English meaning
  - culturalContext: 4-8 word practical usage note
  - exampleSentence: 1 short 5-8 word everyday sentence using the expression
  - examplePronunciation: Pronunciation guide for exampleSentence
  - exampleMeaning: Concise English translation
`;

    const response = await callGeminiWithFallback(
      'StudioIdioms',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            id: {type: SchemaType.STRING},
            themeLabel: {type: SchemaType.STRING},
            setTitle: {type: SchemaType.STRING},
            setDescription: {type: SchemaType.STRING},
            items: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  tag: {type: SchemaType.STRING},
                  expression: {type: SchemaType.STRING},
                  pronunciationGuide: {type: SchemaType.STRING},
                  textbookEquivalent: {type: SchemaType.STRING},
                  naturalMeaning: {type: SchemaType.STRING},
                  culturalContext: {type: SchemaType.STRING},
                  exampleSentence: {type: SchemaType.STRING},
                  examplePronunciation: {type: SchemaType.STRING},
                  exampleMeaning: {type: SchemaType.STRING},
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
      {
        useFreshTemperature: true,
        variationSeed: resolvedSeed,
        fallbackMessage: 'Could not load daily idioms and expressions right now.',
      },
    );

    return safeParseJson<DailyIdiomsPack>(response.text);
  });
}

export async function fetchStudioReflex(params: {
  languageName: string;
  languageCode: string;
  level: string;
  excludeItems?: string[];
  categoryFocus?: string;
  variationSeed?: number;
  isRefresh?: boolean;
}): Promise<{setTitle?: string; setDescription?: string; prompts: ReflexPromptItem[]}> {
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.excludeItems) && params.excludeItems.length > 0);
  const dedupeKey = `reflex:${params.languageCode}:${params.level}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
    const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
      params.excludeItems,
      params.categoryFocus,
      params.variationSeed,
      'spoken rapid-fire reflex questions',
    );

    const prompt = `
Generate 4 rapid-fire Speed-Speaking Reflex prompts in ${params.languageName} (${params.languageCode}) themed around "${resolvedCategory}" to train spontaneous speaking without translating in one's head.
${levelDirective}
${directiveText}
Each prompt should be a short, natural everyday question or conversational cue a friend or local would ask aloud, expecting a quick 1-sentence spoken reaction within 6 seconds.

Return { setTitle, setDescription, prompts: [...] } with 4 brand-new items (NOT in exclusion list), each having:
- id: short unique slug
- situationTag: 1-2 word context (e.g., "Coffee Shop", "Weekend", "Check-In", "Quick Favor")
- promptText: The spoken question/cue in authentic ${params.languageName} native script
- pronunciationGuide: Clear pronunciation guide
- englishHint: Natural English translation (only revealed if learner asks for hint)
- sampleNaturalReplies: 2 quick, natural sample replies in ${params.languageName}
`;

    const response = await callGeminiWithFallback(
      'StudioReflex',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            setTitle: {type: SchemaType.STRING},
            setDescription: {type: SchemaType.STRING},
            prompts: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  situationTag: {type: SchemaType.STRING},
                  promptText: {type: SchemaType.STRING},
                  pronunciationGuide: {type: SchemaType.STRING},
                  englishHint: {type: SchemaType.STRING},
                  sampleNaturalReplies: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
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
      {
        useFreshTemperature: true,
        variationSeed: resolvedSeed,
        fallbackMessage: 'Could not generate reflex prompts right now.',
      },
    );

    return safeParseJson(response.text);
  });
}

export async function scoreStudioReflex(params: {
  languageName: string;
  languageCode: string;
  level: string;
  promptText: string;
  spokenReply: string;
  responseTimeMs: number;
}): Promise<ReflexScoreResult> {
  const trimmedReply = params.spokenReply.trim();
  const timeSec = Number.isFinite(params.responseTimeMs)
    ? (params.responseTimeMs / 1000).toFixed(1)
    : '6.0';

  const prompt = `
Score a 6-Second Speed-Speaking Reflex drill in ${params.languageName} (${params.languageCode}), Level: ${params.level || 'Conversational'}.
Prompt heard by learner: "${params.promptText}"
Learner's spoken reply: "${trimmedReply || '(No reply captured before timer ended)'}"
Response time: ${timeSec} seconds (out of 6.0s).

Evaluate:
- naturalnessScore: integer 0-100 (if empty/timed out, 0; if understandable & on-topic, 65-98 based on naturalness and relevance)
- speedRating: one of "Lightning Reflex" (<= 3.2s with valid reply), "Quick & Natural" (<= 6.0s with valid reply), "Good Effort" (close/hesitant), or "Timed Out" (if no reply)
- feedback: 1 warm, encouraging, ultra-concise coaching sentence
- betterReply: { phrase, pronunciationGuide, englishMeaning } giving the cleanest native reflex reply to this prompt
`;

  const response = await callGeminiWithFallback(
    'StudioReflexScore',
    prompt,
    {
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          naturalnessScore: {type: SchemaType.INTEGER},
          speedRating: {type: SchemaType.STRING},
          feedback: {type: SchemaType.STRING},
          betterReply: {
            type: SchemaType.OBJECT,
            properties: {
              phrase: {type: SchemaType.STRING},
              pronunciationGuide: {type: SchemaType.STRING},
              englishMeaning: {type: SchemaType.STRING},
            },
            required: ['phrase', 'pronunciationGuide', 'englishMeaning'],
          },
        },
        required: ['naturalnessScore', 'speedRating', 'feedback', 'betterReply'],
      },
    },
    {timeoutMs: 13000, fallbackMessage: 'Could not score your reflex reply right now.'},
  );

  return safeParseJson<ReflexScoreResult>(response.text);
}

export async function fetchPlacementQuestions(params: {
  languageName: string;
  languageCode: string;
  scaleName: string;
  tierIds: string[];
}): Promise<{questions: PlacementQuestion[]}> {
  const prompt = `
Create a 3-question Adaptive Placement Check for ${params.languageName} (${params.languageCode}) using official scale "${params.scaleName || 'CEFR'}" with tiers [${params.tierIds.join(', ')}].
Question 1 should test Tier 1-2 (foundational/elementary), Question 2 should test Tier 3 (intermediate), and Question 3 should test Tier 4-5 (upper-intermediate/advanced nuance).

Return { questions: [...] } with EXACTLY 3 items, each containing:
- id: "p1", "p2", "p3"
- tierTarget: the exact tier id from [${params.tierIds.join(', ')}] that this question measures
- prompt: Clear English question asking what the phrase means or which response fits best
- nativeSnippet: Short authentic phrase or sentence in ${params.languageName} native script (no English translation inside nativeSnippet)
- pronunciationGuide: Accurate pronunciation guide (or subtle minimal hint for higher tier)
- options: 4 distinct English or ${params.languageName} answer choices
- correctOptionIndex: integer 0-3
`;

  const response = await callGeminiWithFallback(
    'PlacementQuestions',
    prompt,
    {
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          questions: {
            type: SchemaType.ARRAY,
            items: {
              type: SchemaType.OBJECT,
              properties: {
                id: {type: SchemaType.STRING},
                tierTarget: {type: SchemaType.STRING},
                prompt: {type: SchemaType.STRING},
                nativeSnippet: {type: SchemaType.STRING},
                pronunciationGuide: {type: SchemaType.STRING},
                options: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
                correctOptionIndex: {type: SchemaType.INTEGER},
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
    },
    {fallbackMessage: 'Could not generate placement check right now.'},
  );

  return safeParseJson<{questions: PlacementQuestion[]}>(response.text);
}

export async function evaluatePlacementCheck(params: {
  languageName: string;
  languageCode: string;
  scaleName: string;
  tierIds: string[];
  results: Array<{tierTarget?: string; correct?: boolean; prompt?: string}>;
}): Promise<PlacementEvaluation> {
  const summaryLines = params.results
    .map(
      (r, i) =>
        `Q${i + 1} (Target: ${r.tierTarget || 'unknown'}): ${r.correct ? 'CORRECT' : 'INCORRECT'} — ${r.prompt || ''}`,
    )
    .join('\n');

  const prompt = `
Evaluate this 3-question placement check for ${params.languageName} (${params.languageCode}) on official scale "${params.scaleName || 'CEFR'}".
Allowed tiers in ascending order: [${params.tierIds.join(', ')}].

Learner performance:
${summaryLines}

Assign the SINGLE best starting tier from [${params.tierIds.join(', ')}]:
- If 0/3 correct: recommend the lowest starting tier (e.g. "${params.tierIds[0]}" or "${params.tierIds[1] ?? params.tierIds[0]}").
- If 1/3 correct: recommend Tier 1 (${params.tierIds[1] ?? params.tierIds[0]}).
- If 2/3 correct: recommend Tier 2 or Tier 3 (${params.tierIds[Math.min(3, params.tierIds.length - 1)]}).
- If 3/3 correct: recommend Tier 4 or Tier 5 (${params.tierIds[Math.min(4, params.tierIds.length - 1)]}).

Return:
- recommendedTier: MUST be an exact string from [${params.tierIds.join(', ')}]
- summary: 1 warm sentence explaining why this tier fits their current level
- strengthNote: 1 concise encouraging tip for what to focus on first in ${params.languageName}
`;

  const response = await callGeminiWithFallback(
    'PlacementEvaluate',
    prompt,
    {
      responseMimeType: 'application/json',
      responseSchema: {
        type: SchemaType.OBJECT,
        properties: {
          recommendedTier: {type: SchemaType.STRING},
          summary: {type: SchemaType.STRING},
          strengthNote: {type: SchemaType.STRING},
        },
        required: ['recommendedTier', 'summary', 'strengthNote'],
      },
    },
    {timeoutMs: 13000, fallbackMessage: 'Could not evaluate placement check right now.'},
  );

  const parsed = safeParseJson<Partial<PlacementEvaluation>>(response.text);
  const validSet = new Set(params.tierIds);
  const recommendedTier =
    parsed.recommendedTier && validSet.has(parsed.recommendedTier)
      ? parsed.recommendedTier
      : params.tierIds[1] ?? params.tierIds[0];

  return {
    recommendedTier,
    summary: parsed.summary || 'Placement complete.',
    strengthNote: parsed.strengthNote || '',
  };
}

export async function fetchLearningRoadmap(params: {
  languageName: string;
  languageCode: string;
  level: string;
  scaleName: string;
  learningGoal: string;
  dailyTargetMinutes: number;
  excludeItems?: string[];
  categoryFocus?: string;
  variationSeed?: number;
  isRefresh?: boolean;
}): Promise<LanguageRoadmap> {
  const tierId = params.level.trim() || 'A1';
  const goal = params.learningGoal.trim() || 'Daily Speaking Fluency';
  const mins = Number(params.dailyTargetMinutes) || 10;
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.excludeItems) && params.excludeItems.length > 0);
  const dedupeKey = `roadmap:${params.languageCode}:${tierId}:${goal}:${mins}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
    const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
      params.excludeItems,
      params.categoryFocus,
      params.variationSeed,
      'roadmap unit titles and lesson topics',
    );

    const prompt = `
Design a structured 2-Unit progression roadmap for ${params.languageName} (${params.languageCode}) tailored strictly to Official Tier "${tierId}" (${params.scaleName || 'CEFR'}) and Goal "${goal}" (${mins} min/day), infused with scenarios around "${resolvedCategory}".
${levelDirective}
${directiveText}

Return:
- tierId: "${tierId}"
- scaleName: "${params.scaleName || 'CEFR'}"
- goalLabel: "${goal}"
- setTitle: Concise 3-5 word roadmap headline (e.g., "${tierId} ${resolvedCategory} Path")
- setDescription: 1 crisp sentence (<= 10 words) describing the skills unlocked
- CONCISENESS RULE (for fast loading): Keep unit titles <= 4 words, unit subtitles <= 7 words, grammarFocus <= 5 words, keyOutcomes <= 4 words each, node titles <= 4 words, node subtitles <= 6 words, and node focus <= 6 words.
- units: EXACTLY 2 brand-new progressive units (unitNumber 1 and 2, titles NOT in exclusion list). Each unit MUST have:
  - id: short unique slug like "u1-${tierId.toLowerCase().replace(/\s+/g, '-')}-${resolvedSeed}"
  - unitNumber: 1 or 2
  - title: Practical Unit Title tailored to ${tierId} and ${params.languageName}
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

    const response = await callGeminiWithFallback(
      'Roadmap',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            tierId: {type: SchemaType.STRING},
            scaleName: {type: SchemaType.STRING},
            goalLabel: {type: SchemaType.STRING},
            setTitle: {type: SchemaType.STRING},
            setDescription: {type: SchemaType.STRING},
            units: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  unitNumber: {type: SchemaType.INTEGER},
                  title: {type: SchemaType.STRING},
                  subtitle: {type: SchemaType.STRING},
                  grammarFocus: {type: SchemaType.STRING},
                  keyOutcomes: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
                  nodes: {
                    type: SchemaType.ARRAY,
                    items: {
                      type: SchemaType.OBJECT,
                      properties: {
                        id: {type: SchemaType.STRING},
                        stepId: {type: SchemaType.STRING},
                        nodeNumber: {type: SchemaType.INTEGER},
                        title: {type: SchemaType.STRING},
                        subtitle: {type: SchemaType.STRING},
                        focus: {type: SchemaType.STRING},
                        durationLabel: {type: SchemaType.STRING},
                        xpReward: {type: SchemaType.INTEGER},
                        isBossCheckpoint: {type: SchemaType.BOOLEAN},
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
                required: [
                  'id',
                  'unitNumber',
                  'title',
                  'subtitle',
                  'grammarFocus',
                  'keyOutcomes',
                  'nodes',
                ],
              },
            },
          },
          required: ['tierId', 'scaleName', 'goalLabel', 'setTitle', 'setDescription', 'units'],
        },
      },
      {
        useFreshTemperature: true,
        variationSeed: resolvedSeed,
        fallbackMessage: 'Could not build learning roadmap right now.',
      },
    );

    return safeParseJson<LanguageRoadmap>(response.text);
  });
}

export async function fetchUnitCheatSheet(params: {
  languageName: string;
  languageCode: string;
  level: string;
  unitTitle: string;
  grammarFocus?: string;
}): Promise<UnitCheatSheet> {
  const dedupeKey = `cheatsheet:${params.languageCode}:${params.level}:${params.unitTitle}`;
  return dedupeFlight(dedupeKey, false, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);

    const prompt = `
Create a crisp, high-yield Grammar & Vocabulary Cheat-Sheet for ${params.languageName} (${params.languageCode}) covering Unit "${params.unitTitle}" (Grammar Focus: "${params.grammarFocus || ''}").
${levelDirective}

Return:
- unitTitle: "${params.unitTitle}"
- tierLabel: "${params.level || ''}"
- summary: 1 encouraging sentence summarizing the unit's core takeaway
- grammarRules: 2 clear rules, each with:
  - title, formula, explanation (plain English, <= 12 words), exampleNative (native script), exampleGuide (pronunciation guide), exampleEnglish
- keyVocabulary: 5 high-frequency words/expressions for this unit, each with:
  - phrase (native script), pronunciationGuide, englishMeaning, usageNote (short 1-line tip)
- commonPitfall: 1 practical warning about the #1 mistake learners make at this tier
`;

    const response = await callGeminiWithFallback(
      'UnitCheatSheet',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            unitTitle: {type: SchemaType.STRING},
            tierLabel: {type: SchemaType.STRING},
            summary: {type: SchemaType.STRING},
            grammarRules: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  title: {type: SchemaType.STRING},
                  formula: {type: SchemaType.STRING},
                  explanation: {type: SchemaType.STRING},
                  exampleNative: {type: SchemaType.STRING},
                  exampleGuide: {type: SchemaType.STRING},
                  exampleEnglish: {type: SchemaType.STRING},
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
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  phrase: {type: SchemaType.STRING},
                  pronunciationGuide: {type: SchemaType.STRING},
                  englishMeaning: {type: SchemaType.STRING},
                  usageNote: {type: SchemaType.STRING},
                },
                required: ['phrase', 'pronunciationGuide', 'englishMeaning', 'usageNote'],
              },
            },
            commonPitfall: {type: SchemaType.STRING},
          },
          required: [
            'unitTitle',
            'tierLabel',
            'summary',
            'grammarRules',
            'keyVocabulary',
            'commonPitfall',
          ],
        },
      },
      {fallbackMessage: 'Could not generate unit cheat-sheet right now.'},
    );

    return safeParseJson<UnitCheatSheet>(response.text);
  });
}

export async function fetchAcademyItems(params: {
  languageName: string;
  languageCode: string;
  level: string;
  academyKind: AcademyKind;
  excludeItems?: string[];
  categoryFocus?: string;
  variationSeed?: number;
  isRefresh?: boolean;
}): Promise<AcademyPack> {
  const bypass =
    Boolean(params.isRefresh) ||
    (Array.isArray(params.excludeItems) && params.excludeItems.length > 0);
  const dedupeKey = `academy:${params.languageCode}:${params.level}:${params.academyKind}`;

  return dedupeFlight(dedupeKey, bypass, async () => {
    const levelDirective = getLevelDirective(params.level, params.languageName, params.languageCode);
    const {resolvedCategory, resolvedSeed, directiveText} = buildFreshnessDirective(
      params.excludeItems,
      params.categoryFocus,
      params.variationSeed,
      'characters, radicals, syllables, or phonology patterns',
    );

    const hasExcludes = Array.isArray(params.excludeItems) && params.excludeItems.length > 0;
    const academyInstruction =
      params.academyKind === 'kana_kanji'
        ? `Generate 6 essential ${params.level || 'N5'} Japanese Kanji study cards calibrated strictly to this JLPT tier, focused on "${resolvedCategory}". ${hasExcludes ? 'Because the learner already practiced earlier starter Kanji, choose 6 COMPLETELY NEW Kanji (NOT 日, 月, 火, 水 or anything in the exclusion list) matching the tier and active theme.' : 'Pick 6 core Kanji matching this exact JLPT tier and theme.'} Include Onyomi in reading, Kunyomi in secondaryReading, meaning in meaningOrRule, stroke count & stroke-order memory tip in strokeOrArticulationTip, and a real compound word in exampleWord/exampleReading/exampleMeaning.`
        : params.academyKind === 'pinyin_hanzi'
          ? `Generate 6 brand-new Mandarin Hanzi & Radical study cards calibrated strictly to ${params.level || 'HSK 1'} and themed around "${resolvedCategory}". Include Pinyin in reading, radical (部首) & tone in secondaryReading, meaning in meaningOrRule, radical & stroke-order tip in strokeOrArticulationTip, and a natural compound word in exampleWord/exampleReading/exampleMeaning.`
          : params.academyKind === 'hangul'
            ? `Generate 6 brand-new Korean Hangul sound-change & syllable mastery cards (batchim linking, nasalization, aspiration contrasts, and key words) calibrated to ${params.level || 'TOPIK 1'} and themed around "${resolvedCategory}".`
            : params.academyKind === 'script_alphabet'
              ? `Generate 6 brand-new ${params.languageName} script characters/vowel marks/sound combinations calibrated to ${params.level || 'A1'} and themed around "${resolvedCategory}", explaining isolated vs connected shapes or script nuances and real example words.`
              : `Generate 6 brand-new ${params.languageName} Phonics & Sound Lab cards calibrated to ${params.level || 'B1'} and themed around "${resolvedCategory}" (for English: connected speech reductions, flap-T, silent letters, word stress; for European/Latin languages: authentic liaison, rolling R, nasal vowels, accent stress, or tricky spelling-to-sound rules).`;

    const prompt = `
You are an expert writing-system and phonology instructor for ${params.languageName} (${params.languageCode}).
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

    const response = await callGeminiWithFallback(
      'AcademyItems',
      prompt,
      {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            setTitle: {type: SchemaType.STRING},
            setDescription: {type: SchemaType.STRING},
            headline: {type: SchemaType.STRING},
            overview: {type: SchemaType.STRING},
            items: {
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  symbol: {type: SchemaType.STRING},
                  reading: {type: SchemaType.STRING},
                  secondaryReading: {type: SchemaType.STRING},
                  meaningOrRule: {type: SchemaType.STRING},
                  strokeOrArticulationTip: {type: SchemaType.STRING},
                  exampleWord: {type: SchemaType.STRING},
                  exampleReading: {type: SchemaType.STRING},
                  exampleMeaning: {type: SchemaType.STRING},
                  categoryTag: {type: SchemaType.STRING},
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
              type: SchemaType.ARRAY,
              items: {
                type: SchemaType.OBJECT,
                properties: {
                  id: {type: SchemaType.STRING},
                  prompt: {type: SchemaType.STRING},
                  audioText: {type: SchemaType.STRING},
                  displayHint: {type: SchemaType.STRING},
                  options: {type: SchemaType.ARRAY, items: {type: SchemaType.STRING}},
                  correctOptionIndex: {type: SchemaType.INTEGER},
                  explanation: {type: SchemaType.STRING},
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
      {
        useFreshTemperature: true,
        variationSeed: resolvedSeed,
        fallbackMessage: 'Could not load writing system academy right now.',
      },
    );

    return safeParseJson<AcademyPack>(response.text);
  });
}
