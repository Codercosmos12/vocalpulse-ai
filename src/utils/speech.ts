import type {VoicePersonaName} from '../types/language';
import {apiFetch} from './apiClient';

interface CachedAudioClip {
  audioBase64: string;
  mimeType: string;
}

const MAX_AUDIO_CACHE_ENTRIES = 60;
const audioClipCache = new Map<string, CachedAudioClip>();
let sharedAudioContext: AudioContext | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeRequestController: AbortController | null = null;
let activeAbortHandler: (() => void) | null = null;
let playbackGeneration = 0;

function setCachedAudioClip(key: string, clip: CachedAudioClip): void {
  if (audioClipCache.has(key)) {
    audioClipCache.delete(key);
  } else if (audioClipCache.size >= MAX_AUDIO_CACHE_ENTRIES) {
    const oldestKey = audioClipCache.keys().next().value;
    if (oldestKey !== undefined) {
      audioClipCache.delete(oldestKey);
    }
  }
  audioClipCache.set(key, clip);
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new Ctx();
  }
  return sharedAudioContext;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseSampleRate(mimeType: string): number {
  const match = /rate=(\d+)/i.exec(mimeType);
  if (match && match[1]) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000) {
      return parsed;
    }
  }
  return 24000;
}

function hasRiffHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 // F
  );
}

async function decodeToAudioBuffer(
  ctx: AudioContext,
  bytes: Uint8Array,
  mimeType: string,
): Promise<AudioBuffer> {
  const normalizedMime = mimeType.toLowerCase();
  if (
    hasRiffHeader(bytes) ||
    normalizedMime.includes('wav') ||
    normalizedMime.includes('mp3') ||
    normalizedMime.includes('mpeg') ||
    normalizedMime.includes('ogg')
  ) {
    const arrayBuffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(arrayBuffer).set(bytes);
    return await ctx.decodeAudioData(arrayBuffer);
  }

  // Raw 16-bit little-endian mono PCM (e.g., audio/L16;rate=24000)
  const sampleRate = parseSampleRate(mimeType);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);

  for (let i = 0; i < sampleCount; i += 1) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }

  const audioBuffer = ctx.createBuffer(1, sampleCount, sampleRate);
  audioBuffer.copyToChannel(float32, 0);
  return audioBuffer;
}

function fallbackBrowserSpeak(
  text: string,
  langCode: string,
  rate: number,
  options?: {onStart?: () => void; onEnd?: () => void; onError?: () => void},
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    options?.onError?.();
    return;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = langCode;
  utterance.rate = rate;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) {
    const normalized = langCode.toLowerCase();
    const baseLang = normalized.split('-')[0];
    const match =
      voices.find((v) => v.lang.toLowerCase() === normalized) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(baseLang));
    if (match) utterance.voice = match;
  }
  utterance.onstart = () => options?.onStart?.();
  utterance.onend = () => {
    activeAbortHandler = null;
    options?.onEnd?.();
  };
  utterance.onerror = () => {
    activeAbortHandler = null;
    options?.onError?.();
  };
  window.speechSynthesis.speak(utterance);
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && (Boolean(getAudioContext()) || 'speechSynthesis' in window);
}

export function stopSpeaking(): void {
  playbackGeneration += 1;
  if (activeRequestController) {
    activeRequestController.abort();
    activeRequestController = null;
  }
  if (activeSourceNode) {
    try {
      activeSourceNode.onended = null;
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {
      // Ignore already stopped source
    }
    activeSourceNode = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (activeAbortHandler) {
    const abortCb = activeAbortHandler;
    activeAbortHandler = null;
    try {
      abortCb();
    } catch {
      // Ignore cleanup callback errors
    }
  }
}

export async function speakPhrase(
  text: string,
  langCode: string,
  options?: {
    rate?: number;
    voiceName?: VoicePersonaName;
    languageName?: string;
    onLoading?: () => void;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  },
): Promise<void> {
  const cleanText = text.trim();
  if (!cleanText) {
    options?.onError?.();
    return;
  }

  stopSpeaking();
  const currentGen = playbackGeneration;
  const voiceName: VoicePersonaName = options?.voiceName ?? 'Zephyr';
  const playbackRate = options?.rate ?? 1.0;
  const cacheKey = `${langCode.toLowerCase()}:${voiceName}:${cleanText}`;

  activeAbortHandler = () => {
    options?.onEnd?.();
  };

  try {
    let clip = audioClipCache.get(cacheKey);
    if (clip) {
      // Refresh LRU ordering
      setCachedAudioClip(cacheKey, clip);
    } else {
      options?.onLoading?.();
      const controller = new AbortController();
      activeRequestController = controller;

      const response = await apiFetch('/api/tts', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          text: cleanText,
          voiceName,
          languageName: options?.languageName,
        }),
        signal: controller.signal,
      });

      if (activeRequestController === controller) {
        activeRequestController = null;
      }

      if (!response.ok) {
        throw new Error(`TTS HTTP ${response.status}`);
      }

      const data = (await response.json()) as {audioBase64?: string; mimeType?: string};
      if (!data.audioBase64) {
        throw new Error('Empty audio payload');
      }

      clip = {
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || 'audio/L16;rate=24000',
      };
      setCachedAudioClip(cacheKey, clip);
    }

    if (currentGen !== playbackGeneration) return;

    const ctx = getAudioContext();
    if (!ctx) {
      throw new Error('Web Audio API unavailable');
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const bytes = base64ToUint8Array(clip.audioBase64);
    const buffer = await decodeToAudioBuffer(ctx, bytes, clip.mimeType);

    if (currentGen !== playbackGeneration) return;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate;
    source.connect(ctx.destination);
    activeSourceNode = source;

    source.onended = () => {
      if (activeSourceNode === source) {
        activeSourceNode = null;
      }
      if (currentGen === playbackGeneration) {
        activeAbortHandler = null;
        options?.onEnd?.();
      }
    };

    options?.onStart?.();
    source.start(0);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (currentGen === playbackGeneration) {
        activeAbortHandler = null;
        options?.onEnd?.();
      }
      return;
    }
    if (currentGen !== playbackGeneration) return;

    console.error('[VocalPulse TTS Fallback]', err);

    // Fallback to browser speech only if Gemini TTS API fails
    fallbackBrowserSpeak(cleanText, langCode, playbackRate, {
      onStart: options?.onStart,
      onEnd: options?.onEnd,
      onError: options?.onError,
    });
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: {error: string}) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function startSpeechRecognition(
  langCode: string,
  callbacks: {
    onResult: (transcript: string) => void;
    onError: (message: string) => void;
    onEnd: () => void;
  },
): (() => void) | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError('Speech recognition is not supported in this browser.');
    callbacks.onEnd();
    return null;
  }

  const recognition = new Ctor();
  recognition.lang = langCode;
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript ?? '';
    if (transcript) {
      callbacks.onResult(transcript);
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'not-allowed') {
      callbacks.onError('Microphone permission was denied. Allow mic access or type instead.');
    } else if (event.error === 'no-speech') {
      callbacks.onError('No speech detected. Try speaking clearly closer to your mic.');
    } else {
      callbacks.onError(`Mic input paused (${event.error}).`);
    }
  };

  recognition.onend = () => {
    callbacks.onEnd();
  };

  try {
    recognition.start();
    return () => {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
    };
  } catch {
    callbacks.onError('Could not start microphone recognition.');
    callbacks.onEnd();
    return null;
  }
}

export interface ContinuousRecognitionController {
  stop: () => void;
  cancel: () => void;
}

export function startContinuousSpeechRecognition(
  langCode: string,
  callbacks: {
    onTranscriptUpdate: (snapshot: {
      finalText: string;
      interimText: string;
      fullText: string;
    }) => void;
    onError: (message: string) => void;
    onEnd: (reason: 'manual' | 'cancel' | 'timeout' | 'error', finalTranscript: string) => void;
  },
  maxDurationMs = 10 * 60 * 1000,
): ContinuousRecognitionController | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError('Speech recognition is not supported in this browser.');
    callbacks.onEnd('error', '');
    return null;
  }

  const joiner = langCode.toLowerCase().startsWith('ja') || langCode.toLowerCase().startsWith('zh') ? '' : ' ';
  const committedSegments: string[] = [];
  let sessionFinalText = '';
  let sessionInterimText = '';
  let activeInstance: SpeechRecognitionInstance | null = null;
  let restartTimer: number | null = null;
  let stopped = false;
  let stopReason: 'manual' | 'cancel' | 'timeout' | 'error' = 'manual';
  let consecutiveNetworkErrors = 0;

  const joinClean = (parts: string[]): string =>
    parts
      .map((p) => p.trim())
      .filter(Boolean)
      .join(joiner)
      .trim();

  const getCurrentTranscript = (includeInterim = true): {
    finalText: string;
    interimText: string;
    fullText: string;
  } => {
    const finalText = joinClean([...committedSegments, sessionFinalText]);
    const interimText = sessionInterimText.trim();
    const fullText = includeInterim ? joinClean([finalText, interimText]) : finalText;
    return {finalText, interimText, fullText};
  };

  const cleanupTimers = () => {
    if (restartTimer !== null) {
      window.clearTimeout(restartTimer);
      restartTimer = null;
    }
    window.clearTimeout(maxDurationTimer);
  };

  const finalizeAndStop = (reason: 'manual' | 'cancel' | 'timeout' | 'error') => {
    if (stopped) return;
    stopped = true;
    stopReason = reason;
    cleanupTimers();

    const captured = reason === 'cancel' ? '' : getCurrentTranscript(true).fullText;
    const instance = activeInstance;
    activeInstance = null;
    if (instance) {
      instance.onresult = null;
      instance.onerror = null;
      instance.onend = null;
      try {
        if (reason === 'cancel' && typeof instance.abort === 'function') {
          instance.abort();
        } else {
          instance.stop();
        }
      } catch {
        // Ignore stop/abort errors
      }
    }

    callbacks.onEnd(stopReason, captured);
  };

  const maxDurationTimer = window.setTimeout(() => {
    finalizeAndStop('timeout');
  }, maxDurationMs);

  const spawnInstance = () => {
    if (stopped) return;

    const recognition = new Ctor();
    recognition.lang = langCode;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    activeInstance = recognition;
    sessionFinalText = '';
    sessionInterimText = '';

    recognition.onresult = (event) => {
      if (stopped) return;
      consecutiveNetworkErrors = 0;

      const finals: string[] = [];
      const interims: string[] = [];
      const results = event.results;
      const len = results?.length ?? 0;

      for (let i = 0; i < len; i += 1) {
        const result = results[i];
        const text = result?.[0]?.transcript ?? '';
        if (!text) continue;
        if (result?.isFinal) {
          finals.push(text);
        } else {
          interims.push(text);
        }
      }

      sessionFinalText = joinClean(finals);
      sessionInterimText = joinClean(interims);
      callbacks.onTranscriptUpdate(getCurrentTranscript(true));
    };

    recognition.onerror = (event) => {
      if (stopped) return;
      if (
        event.error === 'not-allowed' ||
        event.error === 'service-not-allowed' ||
        event.error === 'audio-capture'
      ) {
        callbacks.onError('Microphone permission was denied or unavailable. Allow mic access or type instead.');
        finalizeAndStop('error');
        return;
      }

      if (event.error === 'network') {
        consecutiveNetworkErrors += 1;
        if (consecutiveNetworkErrors >= 3) {
          callbacks.onError('Speech recognition lost network connection. You can still type your reply.');
          finalizeAndStop('error');
        }
      }
      // For 'no-speech' or 'aborted', allow onend to restart recognition seamlessly.
    };

    recognition.onend = () => {
      if (stopped) return;

      // Commit any finalized (or trailing interim) speech from this segment before restarting.
      const segmentText = sessionFinalText.trim() || sessionInterimText.trim();
      if (segmentText) {
        committedSegments.push(segmentText);
      }
      sessionFinalText = '';
      sessionInterimText = '';
      callbacks.onTranscriptUpdate(getCurrentTranscript(true));

      restartTimer = window.setTimeout(() => {
        spawnInstance();
      }, 90);
    };

    try {
      recognition.start();
    } catch (err) {
      console.error('[VocalPulse ContinuousSpeech] Failed to start recognition instance:', err);
      callbacks.onError('Could not start continuous microphone recognition.');
      finalizeAndStop('error');
    }
  };

  spawnInstance();

  return {
    stop: () => finalizeAndStop('manual'),
    cancel: () => finalizeAndStop('cancel'),
  };
}
