import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronRight,
  GitBranch,
  Headphones,
  Loader2,
  MessageSquareQuote,
  Mic,
  MicOff,
  RefreshCw,
  Sparkles,
  Timer,
  Wand2,
} from 'lucide-react';
import {motion} from 'motion/react';
import {getStiffStarterSentences} from '../data/languages';
import {getProficiencyLadder, getTierMetadata} from '../data/proficiency';
import type {
  LanguageOption,
  MistakeItem,
  NativePhrasingResult,
  ProficiencyLevel,
  ShadowPhrase,
  ShadowScoreResult,
  StudioModuleId,
  VisitorProfileMeta,
  VoicePersonaName,
} from '../types/language';
import {apiFetch} from '../utils/apiClient';
import {isSpeechRecognitionSupported, startSpeechRecognition, stopSpeaking} from '../utils/speech';
import {
  appendSeenItems,
  loadSeenItems,
  loadSessionSetCache,
  pickNextVarietyTheme,
  saveSessionSetCache,
} from '../utils/storage';
import {AudioListenButton} from './AudioListenButton';
import {DictationLab} from './studio/DictationLab';
import {GrammarExplorerLab} from './studio/GrammarExplorerLab';
import {IdiomsExplorerLab} from './studio/IdiomsExplorerLab';
import {ReflexDrillLab} from './studio/ReflexDrillLab';
import {StoryReaderLab} from './studio/StoryReaderLab';

interface PronunciationViewProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  onChangeLevel: (level: ProficiencyLevel) => void;
  voiceName: VoicePersonaName;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onAwardXp: (practicedPhrases: string[], xpReward: number) => void;
  visitorMeta?: VisitorProfileMeta;
}

const STUDIO_MODULES: Array<{
  id: StudioModuleId;
  title: string;
  description: string;
  tag: string;
  icon: typeof Mic;
}> = [
  {
    id: 'shadow_score',
    title: 'Shadow & Pronunciation Coach',
    description: 'Listen to human native audio and get word-by-word clarity scoring & articulation tips.',
    tag: 'Clarity Score',
    icon: Mic,
  },
  {
    id: 'native_fixer',
    title: 'Sound Like a Native',
    description: 'Rewrite stiff or literal sentences across Casual Friend, Everyday, and Confident Pro tones.',
    tag: '3-Tone Rewriter',
    icon: Wand2,
  },
  {
    id: 'dictation_lab',
    title: 'Listening & Dictation Lab',
    description: 'Blind audio clips (0.75x–1.25x) with word-diff dictation and comprehension checks.',
    tag: '+20 XP',
    icon: Headphones,
  },
  {
    id: 'story_reader',
    title: 'Interactive Graded Story Reader',
    description: 'Read-along audio scenes with sentence shadowing and tap-any-word instant translation.',
    tag: '+20 XP',
    icon: BookOpen,
  },
  {
    id: 'grammar_explorer',
    title: 'Grammar & Sentence Builder Lab',
    description: 'Targeted rules with fill-in-the-blank and sentence reordering drills—or Mistake Bank auto-pick.',
    tag: '+20 XP',
    icon: GitBranch,
  },
  {
    id: 'idioms_explorer',
    title: 'Idioms, Slang & Daily Expressions',
    description: 'Daily 5-phrase packs contrasting stiff textbook lines against how natives really talk.',
    tag: '+20 XP',
    icon: MessageSquareQuote,
  },
  {
    id: 'speed_reflex',
    title: '6-Second Speed-Speaking Reflex',
    description: 'Rapid-fire anti-translation trainer — hear a cue and reply aloud before 6.0s expires.',
    tag: '+25 XP',
    icon: Timer,
  },
];

export function PronunciationView({
  activeLanguage,
  level,
  onChangeLevel,
  voiceName,
  savedPhrases,
  onSaveMistake,
  onAwardXp,
  visitorMeta,
}: PronunciationViewProps) {
  const [activeModule, setActiveModule] = useState<StudioModuleId | null>(null);
  const starterSentences = useMemo(
    () => getStiffStarterSentences(activeLanguage.code, activeLanguage.name, level),
    [activeLanguage.code, activeLanguage.name, level],
  );

  // Mode A: Shadow & Score state
  const [shadowPhrases, setShadowPhrases] = useState<ShadowPhrase[]>([]);
  const [shadowSetMeta, setShadowSetMeta] = useState<{setTitle?: string; setDescription?: string}>({});
  const [seenShadowItems, setSeenShadowItems] = useState<string[]>(() =>
    loadSeenItems('shadow_phrases', activeLanguage.code, level),
  );
  const lastShadowThemeRef = useRef<string | undefined>(undefined);
  const [selectedPhraseIdx, setSelectedPhraseIdx] = useState(0);
  const [loadingPhrases, setLoadingPhrases] = useState(false);
  const [phrasesError, setPhrasesError] = useState<string | null>(null);

  const [isRecordingShadow, setIsRecordingShadow] = useState(false);
  const [shadowTranscript, setShadowTranscript] = useState('');
  const [shadowMicError, setShadowMicError] = useState('');
  const [scoringShadow, setScoringShadow] = useState(false);
  const [shadowScoreResult, setShadowScoreResult] = useState<ShadowScoreResult | null>(null);
  const [shadowScoreError, setShadowScoreError] = useState<string | null>(null);

  // Mode B: Sound Like a Native state
  const [nativeInput, setNativeInput] = useState('');
  const [isRecordingNative, setIsRecordingNative] = useState(false);
  const [nativeMicError, setNativeMicError] = useState('');
  const [loadingNative, setLoadingNative] = useState(false);
  const [nativeError, setNativeError] = useState<string | null>(null);
  const [nativeResult, setNativeResult] = useState<NativePhrasingResult | null>(null);

  const stopMicRef = useRef<(() => void) | null>(null);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );
  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const fetchShadowPhrases = useCallback(
    async (isRefresh = false) => {
      const existingSeen = loadSeenItems('shadow_phrases', activeLanguage.code, level);
      setSeenShadowItems(existingSeen);

      if (!isRefresh) {
        const cached = loadSessionSetCache<{
          phrases: ShadowPhrase[];
          setTitle?: string;
          setDescription?: string;
        }>('shadow_phrases', activeLanguage.code, level);
        if (cached && Array.isArray(cached.phrases) && cached.phrases.length > 0) {
          setShadowPhrases(cached.phrases);
          setShadowSetMeta({setTitle: cached.setTitle, setDescription: cached.setDescription});
          setPhrasesError(null);
          setLoadingPhrases(false);
          return;
        }
      }

      const {categoryFocus, variationSeed} = pickNextVarietyTheme(lastShadowThemeRef.current);
      lastShadowThemeRef.current = categoryFocus;

      setLoadingPhrases(true);
      setPhrasesError(null);
      setSelectedPhraseIdx(0);
      setShadowTranscript('');
      setShadowScoreResult(null);
      setShadowScoreError(null);
      setShadowMicError('');

      try {
        const response = await apiFetch('/api/shadow-phrases', {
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
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Could not load shadowing phrases.');
        }
        const loadedPhrases: ShadowPhrase[] = Array.isArray(data.phrases)
          ? data.phrases.slice(0, 5)
          : [];
        const meta = {
          setTitle: typeof data.setTitle === 'string' ? data.setTitle : undefined,
          setDescription: typeof data.setDescription === 'string' ? data.setDescription : undefined,
        };
        setShadowPhrases(loadedPhrases);
        setShadowSetMeta(meta);
        if (loadedPhrases.length > 0) {
          saveSessionSetCache('shadow_phrases', activeLanguage.code, level, {
            phrases: loadedPhrases,
            ...meta,
          });
        }
        const tokens = loadedPhrases.map((p) => p.phrase).filter(Boolean);
        if (tokens.length > 0) {
          setSeenShadowItems(appendSeenItems('shadow_phrases', activeLanguage.code, level, tokens));
        }
      } catch (err) {
        setPhrasesError(err instanceof Error ? err.message : 'Unable to load phrases.');
      } finally {
        setLoadingPhrases(false);
      }
    },
    [activeLanguage.code, activeLanguage.name, level],
  );

  // Hydrate cached Shadow phrases from localStorage without firing Gemini on mount
  useEffect(() => {
    stopMicRef.current?.();
    stopSpeaking();
    setIsRecordingShadow(false);
    setIsRecordingNative(false);
    const cached = loadSessionSetCache<{
      phrases: ShadowPhrase[];
      setTitle?: string;
      setDescription?: string;
    }>('shadow_phrases', activeLanguage.code, level);
    if (cached && Array.isArray(cached.phrases) && cached.phrases.length > 0) {
      setShadowPhrases(cached.phrases);
      setShadowSetMeta({setTitle: cached.setTitle, setDescription: cached.setDescription});
    } else {
      setShadowPhrases([]);
      setShadowSetMeta({});
    }
    setSelectedPhraseIdx(0);
    setPhrasesError(null);
    setSeenShadowItems(loadSeenItems('shadow_phrases', activeLanguage.code, level));
    setShadowScoreResult(null);
    setShadowScoreError(null);
    setNativeResult(null);
    setNativeError(null);
    setNativeMicError('');
  }, [activeLanguage.code, level]);

  useEffect(() => {
    return () => {
      stopMicRef.current?.();
      stopSpeaking();
    };
  }, []);

  const currentShadowPhrase = shadowPhrases[selectedPhraseIdx];

  const handleSelectShadowPhrase = (index: number) => {
    stopMicRef.current?.();
    setIsRecordingShadow(false);
    setSelectedPhraseIdx(index);
    setShadowTranscript('');
    setShadowScoreResult(null);
    setShadowScoreError(null);
    setShadowMicError('');
  };

  const evaluateShadowAttempt = async (transcriptToScore: string) => {
    if (!currentShadowPhrase || !transcriptToScore.trim()) return;
    setScoringShadow(true);
    setShadowScoreError(null);

    try {
      const response = await apiFetch('/api/shadow-score', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          languageCode: activeLanguage.code,
          targetPhrase: currentShadowPhrase.phrase,
          pronunciationGuide: currentShadowPhrase.pronunciationGuide,
          spokenTranscript: transcriptToScore.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not score pronunciation.');
      }
      setShadowScoreResult(data as ShadowScoreResult);
    } catch (err) {
      setShadowScoreError(err instanceof Error ? err.message : 'Unable to score attempt.');
    } finally {
      setScoringShadow(false);
    }
  };

  const handleToggleShadowMic = () => {
    if (isRecordingShadow) {
      stopMicRef.current?.();
      setIsRecordingShadow(false);
      return;
    }

    setShadowMicError('');
    setShadowScoreError(null);
    setShadowTranscript('');
    setShadowScoreResult(null);
    setIsRecordingShadow(true);

    const stopFn = startSpeechRecognition(activeLanguage.code, {
      onResult: (transcript) => {
        setShadowTranscript(transcript);
        evaluateShadowAttempt(transcript);
      },
      onError: (msg) => setShadowMicError(msg),
      onEnd: () => setIsRecordingShadow(false),
    });
    stopMicRef.current = stopFn;
  };

  const handleScoreSubmit = (e: FormEvent) => {
    e.preventDefault();
    evaluateShadowAttempt(shadowTranscript);
  };

  // Mode B handlers
  const runNativePhrasing = async (phraseToFix: string) => {
    const trimmed = phraseToFix.trim();
    if (!trimmed) return;
    setLoadingNative(true);
    setNativeError(null);

    try {
      const response = await apiFetch('/api/native-phrasing', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          languageCode: activeLanguage.code,
          level,
          inputPhrase: trimmed,
          visitorPreferences: visitorMeta
            ? {
                displayName: visitorMeta.displayName,
                nativeLanguage: visitorMeta.nativeLanguage,
                tutorVibe: visitorMeta.tutorVibe,
                focusGoals: visitorMeta.focusGoals,
              }
            : undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not generate native alternatives.');
      }
      setNativeResult(data as NativePhrasingResult);
    } catch (err) {
      setNativeError(err instanceof Error ? err.message : 'Unable to rewrite phrasing right now.');
    } finally {
      setLoadingNative(false);
    }
  };

  const handleNativeSubmit = (e: FormEvent) => {
    e.preventDefault();
    runNativePhrasing(nativeInput);
  };

  const handleToggleNativeMic = () => {
    if (isRecordingNative) {
      stopMicRef.current?.();
      setIsRecordingNative(false);
      return;
    }

    setNativeMicError('');
    setIsRecordingNative(true);

    const stopFn = startSpeechRecognition(activeLanguage.code, {
      onResult: (transcript) => {
        setNativeInput(transcript);
        runNativePhrasing(transcript);
      },
      onError: (msg) => setNativeMicError(msg),
      onEnd: () => setIsRecordingNative(false),
    });
    stopMicRef.current = stopFn;
  };

  const clarityScore = shadowScoreResult?.clarityScore ?? 0;
  const ringRadius = 32;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (clarityScore / 100) * ringCircumference;

  const activeModuleMeta = STUDIO_MODULES.find((m) => m.id === activeModule) ?? null;

  const ladder = useMemo(
    () => getProficiencyLadder(activeLanguage.code),
    [activeLanguage.code],
  );
  const tierMeta = useMemo(
    () => getTierMetadata(activeLanguage.code, level),
    [activeLanguage.code, level],
  );

  const LevelSwitcherPill = () => (
    <div
      role="group"
      aria-label={`${ladder.scaleName} studio tier`}
      className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-full bg-stone-100 border border-stone-200/80 shrink-0"
    >
      {ladder.tiers.map((t) => {
        const active = level === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeLevel(t.id)}
            title={t.fullLabel}
            className={`px-2.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              active
                ? 'bg-white text-indigo-600 shadow-sm'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {t.shortLabel}
          </button>
        );
      })}
    </div>
  );

  // HUB LAUNCHER GRID VIEW
  if (!activeModule) {
    return (
      <div className="space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-indigo-600">
              {activeLanguage.name} · {activeLanguage.nativeName} · {activeLanguage.guideLabel}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight mt-1 text-balance">
              Fluency Studio
            </h1>
            <p className="text-sm text-stone-500 mt-1.5 max-w-2xl">
              Targeted speaking, listening, reading, and grammar labs adapted to {activeLanguage.name} ({tierMeta.fullLabel}).
            </p>
          </div>

          <LevelSwitcherPill />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {STUDIO_MODULES.map((mod, idx) => {
            const Icon = mod.icon;
            const isFullRowAccent = idx === STUDIO_MODULES.length - 1 && STUDIO_MODULES.length % 3 === 1;
            return (
              <motion.button
                key={mod.id}
                type="button"
                whileHover={{y: -2}}
                whileTap={{scale: 0.99}}
                transition={{type: 'spring', stiffness: 400, damping: 30}}
                onClick={() => {
                  stopSpeaking();
                  setActiveModule(mod.id);
                }}
                className={`p-5 rounded-2xl bg-white border border-stone-200/90 hover:border-indigo-300 shadow-[0_1px_4px_rgba(28,25,23,0.03)] hover:shadow-[0_8px_24px_rgba(79,70,229,0.08)] text-left transition-all cursor-pointer flex flex-col justify-between gap-5 ${
                  isFullRowAccent ? 'sm:col-span-2 lg:col-span-3' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="w-11 h-11 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                      mod.tag.includes('XP')
                        ? 'bg-emerald-50 border-emerald-200/80 text-emerald-700'
                        : 'bg-stone-50 border-stone-200 text-stone-600'
                    }`}
                  >
                    {mod.tag}
                  </span>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-stone-900">{mod.title}</h2>
                    <ChevronRight className="w-4 h-4 text-stone-300 shrink-0" />
                  </div>
                  <p className="text-xs text-stone-500 mt-1.5 leading-relaxed">
                    {mod.description}
                  </p>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Inline Active Tool Header with "Back to Studio" Pill */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              stopMicRef.current?.();
              stopSpeaking();
              setIsRecordingShadow(false);
              setIsRecordingNative(false);
              setActiveModule(null);
            }}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-full bg-white hover:bg-stone-100 border border-stone-200 shadow-[0_1px_2px_rgba(28,25,23,0.04)] text-xs sm:text-sm font-semibold text-stone-700 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-indigo-600" />
            <span>Back to Studio</span>
          </button>

          <div>
            <p className="text-xs font-medium text-indigo-600">
              {activeLanguage.name} · {activeLanguage.nativeName} · {level}
            </p>
            <h1 className="text-xl sm:text-2xl font-bold text-stone-900 tracking-tight">
              {activeModuleMeta?.title}
            </h1>
          </div>
        </div>

        <LevelSwitcherPill />
      </div>

      {/* MODE A: SHADOW & SCORE */}
      {activeModule === 'shadow_score' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: 5 Real-Life Phrase Selector */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-stone-700">
                  {shadowSetMeta.setTitle || '5 Daily Shadowing Phrases'}
                </span>
                {shadowSetMeta.setDescription && (
                  <p className="text-[11px] text-stone-500 mt-0.5">
                    {shadowSetMeta.setDescription}
                    {seenShadowItems.length > 0 && (
                      <span className="ml-1.5 text-stone-400 font-mono tabular-nums">
                        ({seenShadowItems.length} practiced)
                      </span>
                    )}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void fetchShadowPhrases(shadowPhrases.length > 0)}
                disabled={loadingPhrases}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-500 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingPhrases ? 'animate-spin' : ''}`} />
                <span>
                  {loadingPhrases
                    ? 'Generating fresh set...'
                    : shadowPhrases.length > 0
                      ? 'New 5 Phrases'
                      : 'Generate 5 Phrases'}
                </span>
              </button>
            </div>

            {phrasesError && shadowPhrases.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{phrasesError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchShadowPhrases(true)}
                  disabled={loadingPhrases}
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
                >
                  Retry Now
                </button>
              </div>
            )}

            {loadingPhrases ? (
              <div className="p-8 rounded-2xl bg-white border border-stone-200/90 flex flex-col items-center justify-center text-center">
                <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
                <p className="text-xs text-stone-500 mt-2.5">
                  Generating 5 fresh {activeLanguage.name} phrases...
                </p>
              </div>
            ) : phrasesError && shadowPhrases.length === 0 ? (
              <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-3">
                <div className="flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{phrasesError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchShadowPhrases(false)}
                  className="px-3.5 py-2 rounded-xl bg-white border border-amber-200 text-amber-900 hover:bg-amber-100/50 font-semibold cursor-pointer"
                >
                  Retry Now
                </button>
              </div>
            ) : shadowPhrases.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white border border-stone-200/90 text-center space-y-3">
                <p className="text-xs font-medium text-stone-700">
                  Ready to practice {level} {activeLanguage.name} pronunciation shadowing.
                </p>
                <button
                  type="button"
                  onClick={() => void fetchShadowPhrases(false)}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Generate 5 Phrases
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {shadowPhrases.map((item, idx) => {
                  const isActive = idx === selectedPhraseIdx;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      whileHover={{y: -1}}
                      whileTap={{scale: 0.99}}
                      onClick={() => handleSelectShadowPhrase(idx)}
                      className={`w-full p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                        isActive
                          ? 'bg-white border-indigo-400 shadow-[0_6px_20px_rgba(79,70,229,0.08)]'
                          : 'bg-white/80 hover:bg-white border-stone-200/90'
                      }`}
                    >
                      <div className="text-xs text-stone-400 flex items-center gap-1.5">
                        <span className="font-mono tabular-nums text-indigo-600 font-semibold">
                          0{idx + 1}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.contextLabel}</span>
                      </div>
                      <div className="text-base font-semibold text-stone-900 mt-1 break-words">
                        {item.phrase}
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5 truncate">
                        {item.englishMeaning}
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Active Shadowing & Word-by-Word Scoring Stage */}
          <div className="lg:col-span-7">
            {currentShadowPhrase ? (
              <div className="p-6 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] space-y-6">
                {/* Target Phrase Header */}
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-indigo-600">
                      {currentShadowPhrase.contextLabel} · {activeLanguage.guideLabel}
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-bold text-stone-900 mt-1.5 break-words leading-snug">
                      {currentShadowPhrase.phrase}
                    </h2>
                    <div className="text-sm font-mono text-indigo-600 mt-2">
                      {currentShadowPhrase.pronunciationGuide}
                    </div>
                    <div className="text-sm text-stone-500 mt-1.5">
                      “{currentShadowPhrase.englishMeaning}”
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isSaved(currentShadowPhrase.phrase)}
                    onClick={() =>
                      onSaveMistake({
                        phrase: currentShadowPhrase.phrase,
                        pronunciationGuide: currentShadowPhrase.pronunciationGuide,
                        englishMeaning: currentShadowPhrase.englishMeaning,
                        note:
                          shadowScoreResult?.tongueAndStressTip ||
                          `Shadowing practice · ${currentShadowPhrase.contextLabel}`,
                        source: 'pronunciation',
                      })
                    }
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                      isSaved(currentShadowPhrase.phrase)
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-700'
                    }`}
                  >
                    {isSaved(currentShadowPhrase.phrase) ? (
                      <BookmarkCheck className="w-4 h-4" />
                    ) : (
                      <Bookmark className="w-4 h-4" />
                    )}
                    <span className="hidden sm:inline">
                      {isSaved(currentShadowPhrase.phrase) ? 'Saved' : 'Save'}
                    </span>
                  </button>
                </div>

                {/* Listen (Gemini Native Human Audio) + Repeat Mic Controls */}
                <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <AudioListenButton
                      text={currentShadowPhrase.phrase}
                      langCode={activeLanguage.code}
                      languageName={activeLanguage.name}
                      voiceName={voiceName}
                      label="Listen"
                      variant="primary"
                    />
                    <AudioListenButton
                      text={currentShadowPhrase.phrase}
                      langCode={activeLanguage.code}
                      languageName={activeLanguage.name}
                      voiceName={voiceName}
                      label="0.78× Slow"
                      rate={0.78}
                    />
                  </div>

                  {isSpeechRecognitionSupported() && (
                    <motion.button
                      type="button"
                      whileTap={{scale: 0.96}}
                      onClick={handleToggleShadowMic}
                      disabled={scoringShadow}
                      className={`min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                        isRecordingShadow
                          ? 'bg-rose-500 hover:bg-rose-400 text-white shadow-sm shadow-rose-500/25'
                          : 'bg-stone-900 hover:bg-stone-800 text-white'
                      }`}
                    >
                      {isRecordingShadow ? (
                        <>
                          <MicOff className="w-4 h-4" />
                          <span>Listening... Tap to Stop</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-4 h-4 text-indigo-300" />
                          <span>Tap Mic &amp; Repeat</span>
                        </>
                      )}
                    </motion.button>
                  )}
                </div>

                {/* Fallback / Manual Attempt Box so anyone can also test or type */}
                <form onSubmit={handleScoreSubmit} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={shadowTranscript}
                    onChange={(e) => setShadowTranscript(e.target.value)}
                    placeholder={
                      isSpeechRecognitionSupported()
                        ? 'Your spoken transcript appears here (or type to test)...'
                        : 'Mic unsupported here — type what you spoke to check word accuracy...'
                    }
                    className="flex-1 h-11 px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={scoringShadow || !shadowTranscript.trim()}
                    className="min-h-[44px] px-4 rounded-xl bg-indigo-50 hover:bg-indigo-100 disabled:bg-stone-100 disabled:text-stone-400 border border-indigo-200 disabled:border-stone-200 text-indigo-700 text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
                  >
                    {scoringShadow ? 'Scoring...' : 'Score Attempt'}
                  </button>
                </form>

                {shadowMicError && <p className="text-xs text-amber-700">{shadowMicError}</p>}
                {shadowScoreError && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                    <span>{shadowScoreError}</span>
                    <button
                      type="button"
                      onClick={() => void evaluateShadowAttempt(shadowTranscript)}
                      disabled={scoringShadow || !shadowTranscript.trim()}
                      className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 font-semibold text-amber-900 cursor-pointer shrink-0"
                    >
                      Retry Now
                    </button>
                  </div>
                )}

                {scoringShadow && (
                  <div className="py-6 flex items-center justify-center gap-2.5 text-sm text-stone-500">
                    <Loader2 className="w-5 h-5 text-indigo-600 animate-spin" />
                    <span>Analyzing word-by-word clarity...</span>
                  </div>
                )}

                {/* Word-by-Word Clarity Results */}
                {shadowScoreResult && !scoringShadow && (
                  <motion.div
                    initial={{opacity: 0, y: 8}}
                    animate={{opacity: 1, y: 0}}
                    className="p-5 rounded-2xl bg-stone-50 border border-stone-200/90 space-y-5"
                  >
                    <div className="flex items-center justify-between gap-4 pb-4 border-b border-stone-200/80">
                      <div>
                        <div className="text-xs font-semibold text-stone-500">
                          Clarity Breakdown
                        </div>
                        <p className="text-sm font-medium text-stone-800 mt-1">
                          {shadowScoreResult.overallPraise}
                        </p>
                      </div>

                      <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
                        <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80" aria-hidden="true">
                          <circle
                            cx="40"
                            cy="40"
                            r={ringRadius}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="6"
                            className="text-stone-200"
                          />
                          <motion.circle
                            cx="40"
                            cy="40"
                            r={ringRadius}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="6"
                            strokeLinecap="round"
                            strokeDasharray={ringCircumference}
                            initial={{strokeDashoffset: ringCircumference}}
                            animate={{strokeDashoffset: ringOffset}}
                            transition={{duration: 0.7, ease: [0.16, 1, 0.3, 1]}}
                            className={
                              clarityScore >= 80
                                ? 'text-emerald-500'
                                : clarityScore >= 55
                                  ? 'text-amber-500'
                                  : 'text-rose-500'
                            }
                          />
                        </svg>
                        <span className="absolute font-mono text-sm font-bold tabular-nums text-stone-900">
                          {clarityScore}%
                        </span>
                      </div>
                    </div>

                    {/* Word-by-word interactive tokens */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
                        <span>Word-by-word accuracy</span>
                        <div className="flex items-center gap-3">
                          <span className="text-emerald-700 font-medium">✓ Matched</span>
                          <span className="text-amber-700 font-medium">~ Close</span>
                          <span className="text-rose-700 font-medium">× Missed</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {shadowScoreResult.wordResults.map((item, wIdx) => {
                          const statusStyles =
                            item.status === 'matched'
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                              : item.status === 'close'
                                ? 'bg-amber-50 border-amber-300 text-amber-800'
                                : 'bg-rose-50 border-rose-300 text-rose-800';
                          const statusMark =
                            item.status === 'matched' ? '✓' : item.status === 'close' ? '~' : '×';

                          return (
                            <div
                              key={wIdx}
                              className={`px-3 py-2 rounded-xl border text-sm font-semibold flex flex-col ${statusStyles}`}
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs opacity-80">{statusMark}</span>
                                <span>{item.word}</span>
                              </div>
                              {item.heardAs && item.status !== 'matched' && (
                                <span className="text-[11px] font-normal opacity-85 mt-0.5">
                                  {item.heardAs}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* 1 Specific Tongue / Stress Tip */}
                    <div className="p-4 rounded-xl bg-white border border-stone-200/80">
                      <div className="text-xs font-semibold text-indigo-600 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Tongue &amp; Stress Tip</span>
                      </div>
                      <p className="text-sm text-stone-700 mt-1 leading-relaxed">
                        {shadowScoreResult.tongueAndStressTip}
                      </p>
                    </div>
                  </motion.div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* MODE B: SOUND LIKE A NATIVE (Speak-Style Phrasing Fixer) */}
      {activeModule === 'native_fixer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Input Column */}
          <form
            onSubmit={handleNativeSubmit}
            className="lg:col-span-5 p-6 rounded-2xl bg-white border border-stone-200/90 shadow-[0_2px_10px_rgba(28,25,23,0.03)] space-y-4"
          >
            <div>
              <label htmlFor="native-phrase-input" className="block text-sm font-semibold text-stone-900">
                Enter a stiff, literal, or broken sentence
              </label>
              <textarea
                id="native-phrase-input"
                rows={3}
                value={nativeInput}
                onChange={(e) => setNativeInput(e.target.value)}
                placeholder={`Type or speak in English or ${activeLanguage.name}...`}
                className="mt-2 w-full p-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-colors resize-none"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-stone-400">Try a stiff example:</div>
              <div className="flex flex-wrap gap-2">
                {starterSentences.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setNativeInput(sample);
                      runNativePhrasing(sample);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-xs text-stone-600 transition-colors cursor-pointer text-left"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <motion.button
                type="submit"
                whileTap={{scale: 0.98}}
                disabled={loadingNative || !nativeInput.trim()}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                {loadingNative ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Polishing...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>Make It Natural</span>
                  </>
                )}
              </motion.button>

              {isSpeechRecognitionSupported() && (
                <button
                  type="button"
                  onClick={handleToggleNativeMic}
                  className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    isRecordingNative
                      ? 'bg-rose-500 border-rose-500 text-white'
                      : 'bg-white hover:bg-stone-50 border-stone-200 text-stone-700'
                  }`}
                >
                  {isRecordingNative ? (
                    <MicOff className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4 text-indigo-600" />
                  )}
                  <span>{isRecordingNative ? 'Stop' : 'Speak'}</span>
                </button>
              )}
            </div>

            {nativeMicError && <p className="text-xs text-amber-700">{nativeMicError}</p>}
            {nativeError && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                <span>{nativeError}</span>
                <button
                  type="button"
                  onClick={() => void runNativePhrasing(nativeInput)}
                  disabled={loadingNative || !nativeInput.trim()}
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 font-semibold text-amber-900 cursor-pointer shrink-0"
                >
                  Retry Now
                </button>
              </div>
            )}
          </form>

          {/* Results Column: 1 friendly line + 3 Natural Alternatives */}
          <div className="lg:col-span-7">
            {!nativeResult && !loadingNative ? (
              <div className="p-10 rounded-2xl bg-white/70 border border-stone-200/80 text-center">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                  <Sparkles className="w-5 h-5" />
                </div>
                <h2 className="text-base font-semibold text-stone-900 mt-4">
                  Sound Like a Native {activeLanguage.name} Speaker
                </h2>
                <p className="text-sm text-stone-500 mt-1 max-w-md mx-auto">
                  Submit any literal or textbook phrase to see why it sounds stiff and get 3 natural rewrites across Casual Friend, Everyday Natural, and Confident Pro tones.
                </p>
              </div>
            ) : loadingNative ? (
              <div className="p-12 rounded-2xl bg-white border border-stone-200 flex flex-col items-center justify-center text-center">
                <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
                <p className="text-sm text-stone-600 mt-3">
                  Crafting 3 natural {activeLanguage.name} alternatives...
                </p>
              </div>
            ) : nativeResult ? (
              <motion.div
                initial={{opacity: 0, y: 8}}
                animate={{opacity: 1, y: 0}}
                className="space-y-4"
              >
                {/* 1 friendly line explaining why it sounded textbook/robotic */}
                <div className="p-5 rounded-2xl bg-amber-50/70 border border-amber-200/80">
                  <div className="text-xs font-semibold text-amber-800">Why it sounds textbook</div>
                  <p className="text-sm text-stone-800 mt-1 leading-relaxed">
                    {nativeResult.whyTextbook}
                  </p>
                </div>

                {/* 3 Native Alternatives */}
                <div className="space-y-3">
                  {nativeResult.alternatives.map((alt, idx) => {
                    const saved = isSaved(alt.phrase);
                    return (
                      <motion.div
                        key={idx}
                        whileHover={{y: -1}}
                        className="p-5 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-indigo-600">{alt.tier}</div>
                          <div className="text-xl font-bold text-stone-900 mt-1 break-words">
                            {alt.phrase}
                          </div>
                          <div className="text-xs font-mono text-indigo-600 mt-1">
                            {alt.pronunciationGuide}
                          </div>
                          <div className="text-xs text-stone-500 mt-1.5">{alt.englishNuance}</div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <AudioListenButton
                            text={alt.phrase}
                            langCode={activeLanguage.code}
                            languageName={activeLanguage.name}
                            voiceName={voiceName}
                            variant="primary"
                            size="sm"
                          />
                          <button
                            type="button"
                            disabled={saved}
                            onClick={() =>
                              onSaveMistake({
                                phrase: alt.phrase,
                                pronunciationGuide: alt.pronunciationGuide,
                                englishMeaning: alt.englishNuance,
                                note: `${alt.tier} · ${nativeResult.whyTextbook}`,
                                originalPhrase: nativeInput.trim() || undefined,
                                source: 'pronunciation',
                              })
                            }
                            className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default transition-colors ${
                              saved
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-700'
                            }`}
                          >
                            {saved ? (
                              <BookmarkCheck className="w-3.5 h-3.5" />
                            ) : (
                              <Bookmark className="w-3.5 h-3.5" />
                            )}
                            <span>{saved ? 'Saved' : 'Save'}</span>
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </motion.div>
            ) : null}
          </div>
        </div>
      )}

      {/* MODULE 3: LISTENING & DICTATION LAB */}
      {activeModule === 'dictation_lab' && (
        <DictationLab
          activeLanguage={activeLanguage}
          level={level}
          voiceName={voiceName}
          savedPhrases={savedPhrases}
          onSaveMistake={onSaveMistake}
          onAwardXp={onAwardXp}
        />
      )}

      {/* MODULE 4: INTERACTIVE GRADED STORY READER */}
      {activeModule === 'story_reader' && (
        <StoryReaderLab
          activeLanguage={activeLanguage}
          level={level}
          voiceName={voiceName}
          savedPhrases={savedPhrases}
          onSaveMistake={onSaveMistake}
          onAwardXp={onAwardXp}
        />
      )}

      {/* MODULE 5: GRAMMAR & SENTENCE BUILDER LAB */}
      {activeModule === 'grammar_explorer' && (
        <GrammarExplorerLab
          activeLanguage={activeLanguage}
          level={level}
          voiceName={voiceName}
          savedPhrases={savedPhrases}
          onSaveMistake={onSaveMistake}
          onAwardXp={onAwardXp}
        />
      )}

      {/* MODULE 6: IDIOMS, SLANG & DAILY EXPRESSIONS EXPLORER */}
      {activeModule === 'idioms_explorer' && (
        <IdiomsExplorerLab
          activeLanguage={activeLanguage}
          level={level}
          voiceName={voiceName}
          savedPhrases={savedPhrases}
          onSaveMistake={onSaveMistake}
          onAwardXp={onAwardXp}
        />
      )}

      {/* MODULE 7: 6-SECOND SPEED-SPEAKING REFLEX DRILL */}
      {activeModule === 'speed_reflex' && (
        <ReflexDrillLab
          activeLanguage={activeLanguage}
          level={level}
          voiceName={voiceName}
          savedPhrases={savedPhrases}
          onSaveMistake={onSaveMistake}
          onAwardXp={onAwardXp}
        />
      )}
    </div>
  );
}
