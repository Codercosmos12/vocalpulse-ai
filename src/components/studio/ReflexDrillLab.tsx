import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Play,
  RefreshCw,
  Timer,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import type {
  LanguageOption,
  MistakeItem,
  ProficiencyLevel,
  ReflexPromptItem,
  ReflexScoreResult,
  VoicePersonaName,
} from '../../types/language';
import {apiFetch} from '../../utils/apiClient';
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakPhrase,
  startContinuousSpeechRecognition,
  stopSpeaking,
  type ContinuousRecognitionController,
} from '../../utils/speech';
import {
  appendSeenItems,
  loadSeenItems,
  loadSessionSetCache,
  pickNextVarietyTheme,
  saveSessionSetCache,
} from '../../utils/storage';
import {AudioListenButton} from '../AudioListenButton';
import {getTierMetadata} from '../../data/proficiency';

interface ReflexDrillLabProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  voiceName: VoicePersonaName;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onAwardXp: (practicedPhrases: string[], xpReward: number) => void;
}

const REFLEX_DURATION_MS = 6000;

type ReflexRoundPhase = 'ready' | 'playing_prompt' | 'countdown' | 'scoring' | 'scored' | 'finished';

export function ReflexDrillLab({
  activeLanguage,
  level,
  voiceName,
  savedPhrases,
  onSaveMistake,
  onAwardXp,
}: ReflexDrillLabProps) {
  const [prompts, setPrompts] = useState<ReflexPromptItem[]>([]);
  const [reflexMeta, setReflexMeta] = useState<{setTitle?: string; setDescription?: string}>({});
  const [seenPrompts, setSeenPrompts] = useState<string[]>(() =>
    loadSeenItems('reflex', activeLanguage.code, level),
  );
  const lastThemeRef = useRef<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [promptIdx, setPromptIdx] = useState(0);
  const [roundPhase, setRoundPhase] = useState<ReflexRoundPhase>('ready');
  const [remainingMs, setRemainingMs] = useState(REFLEX_DURATION_MS);
  const [spokenReply, setSpokenReply] = useState('');
  const [typedFallback, setTypedFallback] = useState('');
  const [showEnglishHint, setShowEnglishHint] = useState(false);
  const [micError, setMicError] = useState('');
  const [scoreResult, setScoreResult] = useState<ReflexScoreResult | null>(null);

  const mountedRef = useRef(true);
  const micControllerRef = useRef<ContinuousRecognitionController | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const latestSpokenRef = useRef<string>('');
  const activePromptRef = useRef<ReflexPromptItem | null>(null);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );
  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const clearCountdownAndMic = useCallback(() => {
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    micControllerRef.current?.cancel();
    micControllerRef.current = null;
  }, []);

  const loadPrompts = useCallback(
    async (isRefresh = false) => {
      const existingSeen = loadSeenItems('reflex', activeLanguage.code, level);
      setSeenPrompts(existingSeen);

      if (!isRefresh) {
        const cached = loadSessionSetCache<{
          prompts: ReflexPromptItem[];
          setTitle?: string;
          setDescription?: string;
        }>('reflex', activeLanguage.code, level);
        if (cached && Array.isArray(cached.prompts) && cached.prompts.length > 0) {
          setPrompts(cached.prompts);
          setReflexMeta({setTitle: cached.setTitle, setDescription: cached.setDescription});
          setError(null);
          setLoading(false);
          return;
        }
      }

      const {categoryFocus, variationSeed} = pickNextVarietyTheme(lastThemeRef.current);
      lastThemeRef.current = categoryFocus;

      clearCountdownAndMic();
      stopSpeaking();
      setLoading(true);
      setError(null);
      setPromptIdx(0);
      setRoundPhase('ready');
      setRemainingMs(REFLEX_DURATION_MS);
      setSpokenReply('');
      setTypedFallback('');
      setShowEnglishHint(false);
      setMicError('');
      setScoreResult(null);

      try {
        const res = await apiFetch('/api/studio-reflex', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            languageName: activeLanguage.name,
            languageCode: activeLanguage.code,
            level,
            excludeItems: isRefresh ? existingSeen : [],
            isRefresh,
            categoryFocus,
            variationSeed,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not load speed-speaking prompts.');
        }
        if (mountedRef.current) {
          const loadedPrompts: ReflexPromptItem[] = Array.isArray(data.prompts)
            ? data.prompts.slice(0, 4)
            : [];
          const meta = {
            setTitle: typeof data.setTitle === 'string' ? data.setTitle : undefined,
            setDescription: typeof data.setDescription === 'string' ? data.setDescription : undefined,
          };
          setPrompts(loadedPrompts);
          setReflexMeta(meta);
          if (loadedPrompts.length > 0) {
            saveSessionSetCache('reflex', activeLanguage.code, level, {
              prompts: loadedPrompts,
              ...meta,
            });
          }
          const tokens = loadedPrompts.map((p) => p.promptText).filter(Boolean);
          if (tokens.length > 0) {
            setSeenPrompts(appendSeenItems('reflex', activeLanguage.code, level, tokens));
          }
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Unable to load reflex drill.');
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [activeLanguage.code, activeLanguage.name, clearCountdownAndMic, level],
  );

  useEffect(() => {
    mountedRef.current = true;
    clearCountdownAndMic();
    stopSpeaking();
    setError(null);
    setPromptIdx(0);
    setRoundPhase('ready');
    setRemainingMs(REFLEX_DURATION_MS);
    setSpokenReply('');
    setTypedFallback('');
    setShowEnglishHint(false);
    setMicError('');
    setScoreResult(null);
    setSeenPrompts(loadSeenItems('reflex', activeLanguage.code, level));

    const cached = loadSessionSetCache<{
      prompts: ReflexPromptItem[];
      setTitle?: string;
      setDescription?: string;
    }>('reflex', activeLanguage.code, level);
    if (cached && Array.isArray(cached.prompts) && cached.prompts.length > 0) {
      setPrompts(cached.prompts);
      setReflexMeta({setTitle: cached.setTitle, setDescription: cached.setDescription});
    } else {
      setPrompts([]);
      setReflexMeta({});
    }
    return () => {
      mountedRef.current = false;
      clearCountdownAndMic();
      stopSpeaking();
    };
  }, [activeLanguage.code, clearCountdownAndMic, level]);

  const currentPrompt = prompts[promptIdx] ?? null;
  activePromptRef.current = currentPrompt;

  const submitReflexReply = useCallback(
    async (capturedReply: string, elapsedMs: number) => {
      const promptItem = activePromptRef.current;
      if (!promptItem) return;

      clearCountdownAndMic();
      setRoundPhase('scoring');

      try {
        const res = await apiFetch('/api/studio-reflex-score', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            languageName: activeLanguage.name,
            languageCode: activeLanguage.code,
            level,
            promptText: promptItem.promptText,
            spokenReply: capturedReply,
            responseTimeMs: Math.min(REFLEX_DURATION_MS, Math.max(200, elapsedMs)),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not score reflex attempt.');
        }
        if (mountedRef.current) {
          setScoreResult(data as ReflexScoreResult);
          setRoundPhase('scored');
        }
      } catch (err) {
        if (mountedRef.current) {
          setScoreResult({
            naturalnessScore: capturedReply.trim() ? 75 : 0,
            speedRating: capturedReply.trim() ? 'Quick & Natural' : 'Timed Out',
            feedback:
              err instanceof Error
                ? err.message
                : 'Keep responding spontaneously without pausing to translate.',
            betterReply: {
              phrase: promptItem.sampleNaturalReplies[0] ?? promptItem.promptText,
              pronunciationGuide: promptItem.pronunciationGuide,
              englishMeaning: promptItem.englishHint,
            },
          });
          setRoundPhase('scored');
        }
      }
    },
    [activeLanguage.code, activeLanguage.name, clearCountdownAndMic, level],
  );

  const startSixSecondCountdown = useCallback(() => {
    if (!mountedRef.current) return;
    setRoundPhase('countdown');
    setRemainingMs(REFLEX_DURATION_MS);
    setSpokenReply('');
    latestSpokenRef.current = '';
    startTimeRef.current = Date.now();

    if (isSpeechRecognitionSupported()) {
      micControllerRef.current = startContinuousSpeechRecognition(
        activeLanguage.code,
        {
          onTranscriptUpdate: (snap) => {
            latestSpokenRef.current = snap.fullText;
            if (mountedRef.current) {
              setSpokenReply(snap.fullText);
            }
          },
          onError: (msg) => {
            if (mountedRef.current) setMicError(msg);
          },
          onEnd: (_reason, finalText) => {
            const best = finalText.trim() || latestSpokenRef.current.trim();
            if (best) latestSpokenRef.current = best;
          },
        },
        REFLEX_DURATION_MS + 500,
      );
    }

    countdownIntervalRef.current = window.setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const left = Math.max(0, REFLEX_DURATION_MS - elapsed);
      if (mountedRef.current) {
        setRemainingMs(left);
      }
      if (left <= 0) {
        if (countdownIntervalRef.current !== null) {
          window.clearInterval(countdownIntervalRef.current);
          countdownIntervalRef.current = null;
        }
        const replyToScore = latestSpokenRef.current.trim() || typedFallback.trim();
        void submitReflexReply(replyToScore, REFLEX_DURATION_MS);
      }
    }, 100);
  }, [activeLanguage.code, submitReflexReply, typedFallback]);

  const handleStartPromptRound = () => {
    if (!currentPrompt) return;
    clearCountdownAndMic();
    setScoreResult(null);
    setMicError('');
    setSpokenReply('');
    setTypedFallback('');
    setShowEnglishHint(false);

    if (!isSpeechSynthesisSupported()) {
      startSixSecondCountdown();
      return;
    }

    setRoundPhase('playing_prompt');
    let startedCountdown = false;
    const triggerCountdown = () => {
      if (startedCountdown || !mountedRef.current) return;
      startedCountdown = true;
      startSixSecondCountdown();
    };

    const rate = getTierMetadata(activeLanguage.code, level).ttsRate;
    void speakPhrase(currentPrompt.promptText, activeLanguage.code, {
      rate,
      voiceName,
      languageName: activeLanguage.name,
      onEnd: triggerCountdown,
      onError: triggerCountdown,
    });
  };

  const handleSubmitEarly = () => {
    if (roundPhase !== 'countdown') return;
    const elapsed = Date.now() - startTimeRef.current;
    const replyToScore = latestSpokenRef.current.trim() || typedFallback.trim();
    void submitReflexReply(replyToScore, elapsed);
  };

  const handleNextPrompt = () => {
    const next = promptIdx + 1;
    if (next < prompts.length) {
      setPromptIdx(next);
      setRoundPhase('ready');
      setRemainingMs(REFLEX_DURATION_MS);
      setSpokenReply('');
      setTypedFallback('');
      setShowEnglishHint(false);
      setScoreResult(null);
    } else {
      setRoundPhase('finished');
      onAwardXp(
        prompts.map((p) => p.sampleNaturalReplies[0] || p.promptText),
        25,
      );
    }
  };

  const secondsLeftLabel = (remainingMs / 1000).toFixed(1);
  const progressPct = Math.round((remainingMs / REFLEX_DURATION_MS) * 100);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-stone-700">
            <Timer className="w-4 h-4 text-indigo-600" />
            <span>
              {reflexMeta.setTitle ||
                'Speak immediately within 6 seconds — skip translating in your head'}
            </span>
          </div>
          {reflexMeta.setDescription && (
            <p className="text-xs text-stone-500 mt-0.5">
              {reflexMeta.setDescription}
              {seenPrompts.length > 0 && (
                <span className="ml-1.5 text-stone-400 font-mono tabular-nums">
                  ({seenPrompts.length} cues trained)
                </span>
              )}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadPrompts(prompts.length > 0)}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${loading ? 'animate-spin' : ''}`} />
          <span>
            {loading ? 'Generating fresh set...' : prompts.length > 0 ? 'New Set' : 'Generate Set'}
          </span>
        </button>
      </div>

      {error && prompts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPrompts(true)}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      )}

      {loading ? (
        <div className="p-10 rounded-3xl bg-white border border-stone-200/90 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
          <p className="text-sm font-medium text-stone-700 mt-3">
            Preparing 4 fresh {activeLanguage.name} reflex cues...
          </p>
        </div>
      ) : error && prompts.length === 0 ? (
        <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPrompts(false)}
            className="px-4 py-2 rounded-xl bg-white border border-amber-200 text-xs font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      ) : prompts.length === 0 ? (
        <div className="p-10 rounded-3xl bg-white border border-stone-200/90 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Timer className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              Ready for a 6-Second {activeLanguage.name} Reflex Round
            </h3>
            <p className="text-xs text-stone-500 mt-1 max-w-md">
              Generate 4 rapid-fire speaking cues tailored to {level}, saved locally in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPrompts(false)}
            className="min-h-[42px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Generate Reflex Cues
          </button>
        </div>
      ) : roundPhase === 'finished' ? (
        <motion.div
          initial={{opacity: 0, y: 8}}
          animate={{opacity: 1, y: 0}}
          className="p-8 rounded-3xl bg-white border border-emerald-200 shadow-[0_4px_20px_rgba(16,185,129,0.08)] text-center space-y-4"
        >
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-stone-900">Reflex Round Complete</h3>
            <p className="text-sm text-stone-500 mt-1">
              You trained rapid-fire speaking across {prompts.length} real-life prompts in{' '}
              {activeLanguage.name}.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-semibold text-emerald-700">
            <Zap className="w-4 h-4" />
            <span>+25 XP Awarded</span>
          </div>
          <div>
            <button
              type="button"
              onClick={() => void loadPrompts(true)}
              className="min-h-[44px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
            >
              Start Another Reflex Round
            </button>
          </div>
        </motion.div>
      ) : currentPrompt ? (
        <div className="p-6 sm:p-8 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] space-y-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-indigo-600">
              Prompt {promptIdx + 1} of {prompts.length} · {currentPrompt.situationTag}
            </span>
            <button
              type="button"
              onClick={() => setShowEnglishHint((v) => !v)}
              className="text-xs font-medium text-stone-400 hover:text-stone-700 cursor-pointer"
            >
              {showEnglishHint ? 'Hide meaning' : 'Peek meaning'}
            </button>
          </div>

          <div className="p-5 rounded-2xl bg-stone-50 border border-stone-200/80 text-center space-y-2">
            <div className="text-xl sm:text-2xl font-bold text-stone-900">
              {currentPrompt.promptText}
            </div>
            <div className="text-xs font-mono text-indigo-600">
              {currentPrompt.pronunciationGuide}
            </div>
            {showEnglishHint && (
              <div className="text-xs text-stone-500 pt-1">“{currentPrompt.englishHint}”</div>
            )}
          </div>

          {roundPhase === 'ready' && (
            <div className="flex flex-col items-center gap-3 py-2">
              <motion.button
                type="button"
                whileHover={{y: -1}}
                whileTap={{scale: 0.97}}
                onClick={handleStartPromptRound}
                className="min-h-[48px] px-7 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm shadow-indigo-600/20 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white" />
                <span>Hear Prompt & Start 6s Timer</span>
              </motion.button>
              <p className="text-xs text-stone-400">
                Audio plays once, then the 6.0-second mic countdown begins immediately.
              </p>
            </div>
          )}

          {roundPhase === 'playing_prompt' && (
            <div className="py-4 flex flex-col items-center gap-2 text-center">
              <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
              <p className="text-xs font-semibold text-indigo-600">
                Listen carefully — 6s countdown starts right after...
              </p>
            </div>
          )}

          {roundPhase === 'countdown' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-rose-50/70 border border-rose-200/90 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-700">
                    <Mic className="w-4 h-4 animate-pulse" />
                    <span>Speak your reply now!</span>
                  </div>
                  <span className="font-mono text-lg font-bold tabular-nums text-rose-600">
                    {secondsLeftLabel}s
                  </span>
                </div>
                <div className="h-2 rounded-full bg-rose-100 overflow-hidden">
                  <motion.div
                    className="h-full bg-rose-500 rounded-full"
                    initial={false}
                    animate={{width: `${progressPct}%`}}
                    transition={{duration: 0.1, ease: 'linear'}}
                  />
                </div>
                <div className="p-3 rounded-xl bg-white border border-stone-200/80 text-sm text-stone-900 min-h-[44px]">
                  {spokenReply ? (
                    <span>{spokenReply}</span>
                  ) : (
                    <span className="text-xs text-stone-400">
                      Listening for your {activeLanguage.name} reply...
                    </span>
                  )}
                </div>
              </div>

              {!isSpeechRecognitionSupported() && (
                <input
                  type="text"
                  value={typedFallback}
                  onChange={(e) => setTypedFallback(e.target.value)}
                  placeholder="Mic unavailable — type your quick reply..."
                  className="w-full h-11 px-4 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 focus:outline-none focus:border-indigo-500"
                />
              )}

              {micError && <p className="text-xs text-amber-700">{micError}</p>}

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleSubmitEarly}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <MicOff className="w-4 h-4" />
                  <span>Done Speaking</span>
                </button>
              </div>
            </div>
          )}

          {roundPhase === 'scoring' && (
            <div className="py-5 flex flex-col items-center gap-2 text-center">
              <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
              <p className="text-xs font-medium text-stone-600">Scoring reflex & naturalness...</p>
            </div>
          )}

          {roundPhase === 'scored' && scoreResult && (
            <motion.div
              initial={{opacity: 0, y: 6}}
              animate={{opacity: 1, y: 0}}
              className="space-y-4"
            >
              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-xs font-semibold text-indigo-700">
                      {scoreResult.speedRating}
                    </span>
                    <span className="font-mono text-sm font-bold text-stone-900">
                      {scoreResult.naturalnessScore}/100
                    </span>
                  </div>
                  <p className="text-xs text-stone-600 mt-1.5">{scoreResult.feedback}</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-emerald-50/50 border border-emerald-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-emerald-700">
                    Natural Reflex Reply
                  </div>
                  <div className="text-base font-bold text-stone-900 mt-0.5">
                    {scoreResult.betterReply.phrase}
                  </div>
                  <div className="text-xs font-mono text-indigo-600 mt-0.5">
                    {scoreResult.betterReply.pronunciationGuide}
                  </div>
                  <div className="text-xs text-stone-500 mt-0.5">
                    “{scoreResult.betterReply.englishMeaning}”
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <AudioListenButton
                    text={scoreResult.betterReply.phrase}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    size="sm"
                  />
                  <button
                    type="button"
                    disabled={isSaved(scoreResult.betterReply.phrase)}
                    onClick={() =>
                      onSaveMistake({
                        phrase: scoreResult.betterReply.phrase,
                        pronunciationGuide: scoreResult.betterReply.pronunciationGuide,
                        englishMeaning: scoreResult.betterReply.englishMeaning,
                        note: `Reflex reply to: ${currentPrompt.promptText}`,
                        source: 'pronunciation',
                      })
                    }
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                      isSaved(scoreResult.betterReply.phrase)
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-700'
                    }`}
                  >
                    {isSaved(scoreResult.betterReply.phrase) ? (
                      <BookmarkCheck className="w-3.5 h-3.5" />
                    ) : (
                      <Bookmark className="w-3.5 h-3.5" />
                    )}
                    <span>{isSaved(scoreResult.betterReply.phrase) ? 'Saved' : 'Save'}</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleStartPromptRound}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs sm:text-sm font-medium cursor-pointer"
                >
                  Retry Prompt
                </button>
                <button
                  type="button"
                  onClick={handleNextPrompt}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  {promptIdx + 1 < prompts.length ? 'Next Prompt' : 'Finish Reflex Round'}
                </button>
              </div>
            </motion.div>
          )}
        </div>
      ) : null}
    </div>
  );
}
