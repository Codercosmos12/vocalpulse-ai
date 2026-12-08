import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Eye,
  Gauge,
  Headphones,
  HelpCircle,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Volume2,
  XCircle,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import type {
  DictationExercise,
  LanguageOption,
  MistakeItem,
  ProficiencyLevel,
  VoicePersonaName,
} from '../../types/language';
import {apiFetch} from '../../utils/apiClient';
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakPhrase,
  startSpeechRecognition,
  stopSpeaking,
} from '../../utils/speech';
import {
  appendSeenItems,
  loadSeenItems,
  loadSessionSetCache,
  pickNextVarietyTheme,
  saveSessionSetCache,
} from '../../utils/storage';
import {AudioListenButton} from '../AudioListenButton';

interface DictationLabProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  voiceName: VoicePersonaName;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onAwardXp: (practicedPhrases: string[], xpReward: number) => void;
}

interface DiffToken {
  text: string;
  matched: boolean;
}

type DictationPracticeMode = 'type_what_you_hear' | 'comprehension_check';
type SpeedOption = 0.75 | 1.0 | 1.25;

const SPEED_OPTIONS: Array<{rate: SpeedOption; label: string}> = [
  {rate: 0.75, label: '0.75x Slow'},
  {rate: 1.0, label: '1.0x Normal'},
  {rate: 1.25, label: '1.25x Fast'},
];

function isCjkLanguage(langCode: string): boolean {
  const lower = langCode.toLowerCase();
  return lower.startsWith('ja') || lower.startsWith('zh') || lower.startsWith('yue');
}

function normalizeToken(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\p{P}\p{S}\s]/gu, '');
}

function tokenizeForDiff(text: string, langCode: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  if (isCjkLanguage(langCode)) {
    return Array.from(cleaned.replace(/[\p{P}\p{S}\s]/gu, ''));
  }
  return cleaned
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => normalizeToken(w).length > 0);
}

function evaluateDictation(
  targetText: string,
  userAttempt: string,
  langCode: string,
): {accuracy: number; tokens: DiffToken[]} {
  const targetTokens = tokenizeForDiff(targetText, langCode);
  const attemptTokens = tokenizeForDiff(userAttempt, langCode).map(normalizeToken);
  if (targetTokens.length === 0) {
    return {accuracy: 0, tokens: []};
  }

  const attemptBag = new Map<string, number>();
  for (const tok of attemptTokens) {
    if (!tok) continue;
    attemptBag.set(tok, (attemptBag.get(tok) ?? 0) + 1);
  }

  let matchedCount = 0;
  const tokens: DiffToken[] = targetTokens.map((raw) => {
    const norm = normalizeToken(raw);
    const avail = attemptBag.get(norm) ?? 0;
    if (avail > 0) {
      attemptBag.set(norm, avail - 1);
      matchedCount += 1;
      return {text: raw, matched: true};
    }
    return {text: raw, matched: false};
  });

  const accuracy = Math.round((matchedCount / targetTokens.length) * 100);
  return {accuracy, tokens};
}

export function DictationLab({
  activeLanguage,
  level,
  voiceName,
  savedPhrases,
  onSaveMistake,
  onAwardXp,
}: DictationLabProps) {
  const [clipMode, setClipMode] = useState<'sentence' | 'dialogue'>('sentence');
  const [practiceMode, setPracticeMode] = useState<DictationPracticeMode>('type_what_you_hear');
  const [playbackSpeed, setPlaybackSpeed] = useState<SpeedOption>(1.0);

  const [exercise, setExercise] = useState<DictationExercise | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seenClips, setSeenClips] = useState<string[]>(() =>
    loadSeenItems(`dictation_${clipMode}`, activeLanguage.code, level),
  );
  const lastThemeRef = useRef<string | undefined>(undefined);

  const [audioStatus, setAudioStatus] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [showClue, setShowClue] = useState(false);
  const [userInput, setUserInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState('');
  const [checkedDictation, setCheckedDictation] = useState(false);

  const [mcqSelections, setMcqSelections] = useState<Record<string, number>>({});
  const [checkedComprehension, setCheckedComprehension] = useState(false);
  const [xpAwarded, setXpAwarded] = useState(false);

  const stopMicRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );
  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const loadExercise = useCallback(
    async (isRefresh = false) => {
      const targetMode = clipMode;
      const tabKey = `dictation_${targetMode}`;
      const existingSeen = loadSeenItems(tabKey, activeLanguage.code, level);
      setSeenClips(existingSeen);

      if (!isRefresh) {
        const cached = loadSessionSetCache<DictationExercise>(tabKey, activeLanguage.code, level);
        if (cached && cached.fullText) {
          setExercise(cached);
          setError(null);
          setLoading(false);
          return;
        }
      }

      const {categoryFocus, variationSeed} = pickNextVarietyTheme(lastThemeRef.current);
      lastThemeRef.current = categoryFocus;

      stopMicRef.current?.();
      stopSpeaking();
      setIsRecording(false);
      setAudioStatus('idle');
      setLoading(true);
      setError(null);
      setShowClue(false);
      setUserInput('');
      setMicError('');
      setCheckedDictation(false);
      setMcqSelections({});
      setCheckedComprehension(false);
      setXpAwarded(false);

      try {
        const res = await apiFetch('/api/studio-dictation', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            languageName: activeLanguage.name,
            languageCode: activeLanguage.code,
            level,
            mode: targetMode,
            excludeItems: isRefresh ? existingSeen : [],
            isRefresh,
            categoryFocus,
            variationSeed,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not load dictation clip.');
        }
        if (mountedRef.current) {
          const loaded = data as DictationExercise;
          setExercise(loaded);
          saveSessionSetCache(tabKey, activeLanguage.code, level, loaded);
          if (loaded.fullText) {
            setSeenClips(appendSeenItems(tabKey, activeLanguage.code, level, [loaded.fullText]));
          }
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Unable to load dictation.');
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [activeLanguage.code, activeLanguage.name, clipMode, level],
  );

  useEffect(() => {
    mountedRef.current = true;
    const tabKey = `dictation_${clipMode}`;
    stopMicRef.current?.();
    stopSpeaking();
    setIsRecording(false);
    setAudioStatus('idle');
    setError(null);
    setShowClue(false);
    setUserInput('');
    setMicError('');
    setCheckedDictation(false);
    setMcqSelections({});
    setCheckedComprehension(false);
    setXpAwarded(false);
    setSeenClips(loadSeenItems(tabKey, activeLanguage.code, level));

    const cached = loadSessionSetCache<DictationExercise>(tabKey, activeLanguage.code, level);
    if (cached && cached.fullText) {
      setExercise(cached);
    } else {
      setExercise(null);
    }
    return () => {
      mountedRef.current = false;
      stopMicRef.current?.();
      stopSpeaking();
    };
  }, [activeLanguage.code, clipMode, level]);

  const handlePlayBlindAudio = (rateOverride?: SpeedOption) => {
    if (!exercise || !isSpeechSynthesisSupported()) return;
    const rateToUse = rateOverride ?? playbackSpeed;
    void speakPhrase(exercise.fullText, activeLanguage.code, {
      rate: rateToUse,
      voiceName,
      languageName: activeLanguage.name,
      onLoading: () => {
        if (mountedRef.current) setAudioStatus('loading');
      },
      onStart: () => {
        if (mountedRef.current) setAudioStatus('playing');
      },
      onEnd: () => {
        if (mountedRef.current) setAudioStatus('idle');
      },
      onError: () => {
        if (mountedRef.current) setAudioStatus('idle');
      },
    });
  };

  const handleToggleMic = () => {
    if (isRecording) {
      stopMicRef.current?.();
      setIsRecording(false);
      return;
    }
    stopSpeaking();
    setMicError('');
    setIsRecording(true);
    const stopFn = startSpeechRecognition(activeLanguage.code, {
      onResult: (transcript) => setUserInput(transcript),
      onError: (msg) => setMicError(msg),
      onEnd: () => setIsRecording(false),
    });
    stopMicRef.current = stopFn;
  };

  const diffResult = useMemo(() => {
    if (!exercise || !checkedDictation) return null;
    return evaluateDictation(exercise.fullText, userInput, activeLanguage.code);
  }, [activeLanguage.code, checkedDictation, exercise, userInput]);

  const grantExerciseXp = () => {
    if (!exercise || xpAwarded) return;
    setXpAwarded(true);
    onAwardXp([exercise.fullText], 20);
  };

  const handleCheckDictation = (e: FormEvent) => {
    e.preventDefault();
    if (!exercise) return;
    stopMicRef.current?.();
    setIsRecording(false);
    setCheckedDictation(true);
    grantExerciseXp();
  };

  const questions = exercise?.comprehensionQuestions ?? [];
  const allQuestionsAnswered =
    questions.length > 0 && questions.every((q) => typeof mcqSelections[q.id] === 'number');
  const comprehensionScore = questions.reduce(
    (acc, q) => acc + (mcqSelections[q.id] === q.correctOptionIndex ? 1 : 0),
    0,
  );

  const handleCheckComprehension = () => {
    if (!exercise || !allQuestionsAnswered) return;
    setCheckedComprehension(true);
    grantExerciseXp();
  };

  const isRevealed = checkedDictation || checkedComprehension;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/60 border border-stone-200/80 self-start">
          {(
            [
              {id: 'sentence', label: 'Single Clip'},
              {id: 'dialogue', label: 'Mini Dialogue'},
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setClipMode(item.id);
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                clipMode === item.id
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadExercise(Boolean(exercise))}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 cursor-pointer disabled:opacity-50 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${loading ? 'animate-spin' : ''}`} />
          <span>
            {loading
              ? 'Generating fresh set...'
              : exercise
                ? 'New Audio Clip'
                : 'Generate Audio Clip'}
          </span>
        </button>
      </div>

      {error && exercise && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadExercise(true)}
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
            Preparing a blind {activeLanguage.name} audio clip...
          </p>
        </div>
      ) : error && !exercise ? (
        <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadExercise(false)}
            className="px-4 py-2 rounded-xl bg-white border border-amber-200 text-xs font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      ) : !exercise ? (
        <div className="p-10 rounded-3xl bg-white border border-stone-200/90 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Headphones className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              Ready for a {level} {activeLanguage.name} Listening Clip
            </h3>
            <p className="text-xs text-stone-500 mt-1 max-w-md">
              Generate a blind {clipMode === 'dialogue' ? '2-speaker mini dialogue' : 'everyday audio clip'} with 0.75x–1.25x speed playback.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadExercise(false)}
            className="min-h-[42px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Generate Audio Clip
          </button>
        </div>
      ) : exercise ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Audio Player + Dual Mode Practice */}
          <div className="lg:col-span-7 p-6 sm:p-7 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] space-y-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                  <Headphones className="w-4 h-4" />
                  <span>{exercise.setTitle || `Blind Audio Mode · ${exercise.topicLabel}`}</span>
                </div>
                {exercise.setDescription && (
                  <p className="text-xs text-stone-500 mt-0.5">
                    {exercise.setDescription}
                    {seenClips.length > 0 && (
                      <span className="ml-1.5 text-stone-400 font-mono tabular-nums">
                        ({seenClips.length} clips heard)
                      </span>
                    )}
                  </p>
                )}
              </div>
              <span className="text-xs text-stone-400 shrink-0">
                {exercise.mode === 'dialogue' ? '2-Speaker Dialogue' : 'Native Clip'}
              </span>
            </div>

            {/* Audio Stage with 0.75x / 1.0x / 1.25x Speed Controls */}
            <div className="p-5 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-col items-center text-center gap-4">
              <p className="text-xs text-stone-500 max-w-md">
                {isRevealed
                  ? 'Replay at any speed to lock in rhythm and pronunciation.'
                  : 'Listen first—the transcript stays hidden until you submit your dictation or comprehension check.'}
              </p>

              {/* Speed Selector Pills */}
              <div className="inline-flex items-center gap-1 p-1 rounded-full bg-white border border-stone-200/90">
                <Gauge className="w-3.5 h-3.5 text-stone-400 ml-2 mr-1" />
                {SPEED_OPTIONS.map((opt) => {
                  const active = playbackSpeed === opt.rate;
                  return (
                    <button
                      key={opt.rate}
                      type="button"
                      onClick={() => setPlaybackSpeed(opt.rate)}
                      className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <motion.button
                type="button"
                whileTap={{scale: 0.97}}
                onClick={() => handlePlayBlindAudio()}
                disabled={audioStatus === 'loading'}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-sm shadow-indigo-600/20 cursor-pointer disabled:opacity-60"
              >
                {audioStatus === 'loading' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
                <span>
                  {audioStatus === 'loading'
                    ? 'Generating Human Audio...'
                    : audioStatus === 'playing'
                      ? `Playing (${playbackSpeed}x)...`
                      : `Play Audio (${playbackSpeed}x)`}
                </span>
              </motion.button>

              {exercise.listeningTip && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowClue((v) => !v)}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-500 cursor-pointer"
                  >
                    {showClue ? 'Hide listening clue' : 'Need a listening clue?'}
                  </button>
                  {showClue && (
                    <p className="mt-1.5 text-xs text-stone-600 max-w-md">{exercise.listeningTip}</p>
                  )}
                </div>
              )}
            </div>

            {/* Dual Mode Toggle: Type What You Hear vs Quick Comprehension Check */}
            <div className="inline-flex w-full p-1 rounded-xl bg-stone-100 border border-stone-200/80">
              <button
                type="button"
                onClick={() => setPracticeMode('type_what_you_hear')}
                className={`flex-1 py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  practiceMode === 'type_what_you_hear'
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Type What You Hear
              </button>
              <button
                type="button"
                onClick={() => setPracticeMode('comprehension_check')}
                className={`flex-1 py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  practiceMode === 'comprehension_check'
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Quick Comprehension Check</span>
              </button>
            </div>

            {practiceMode === 'type_what_you_hear' ? (
              <form onSubmit={handleCheckDictation} className="space-y-4">
                <div>
                  <label htmlFor="dictation-input" className="block text-sm font-semibold text-stone-900">
                    Type or speak what you heard in {activeLanguage.name}
                  </label>
                  <textarea
                    id="dictation-input"
                    rows={3}
                    value={userInput}
                    onChange={(e) => setUserInput(e.target.value)}
                    placeholder={`Write what you heard in ${activeLanguage.name}...`}
                    className="mt-2 w-full p-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-colors resize-none"
                  />
                  {micError && <p className="text-xs text-amber-700 mt-1.5">{micError}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {isSpeechRecognitionSupported() && (
                    <button
                      type="button"
                      onClick={handleToggleMic}
                      className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors ${
                        isRecording
                          ? 'bg-rose-500 border-rose-500 text-white'
                          : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-700'
                      }`}
                    >
                      {isRecording ? (
                        <MicOff className="w-4 h-4" />
                      ) : (
                        <Mic className="w-4 h-4 text-indigo-600" />
                      )}
                      <span>{isRecording ? 'Stop Mic' : 'Speak Instead'}</span>
                    </button>
                  )}

                  <motion.button
                    type="submit"
                    whileTap={{scale: 0.98}}
                    className="flex-1 min-h-[44px] px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <Eye className="w-4 h-4" />
                    <span>{checkedDictation ? 'Re-check Dictation' : 'Reveal & Check Accuracy'}</span>
                  </motion.button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                {questions.length === 0 ? (
                  <p className="text-xs text-stone-500">
                    Load a new clip to practice comprehension questions.
                  </p>
                ) : (
                  <>
                    <div className="space-y-4">
                      {questions.map((q, qIdx) => {
                        const selectedIdx = mcqSelections[q.id];
                        return (
                          <div
                            key={q.id}
                            className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2.5"
                          >
                            <div className="text-xs font-semibold text-indigo-600">
                              Question {qIdx + 1} of {questions.length}
                            </div>
                            <p className="text-sm font-semibold text-stone-900">{q.question}</p>
                            <div className="space-y-1.5">
                              {q.options.map((opt, optIdx) => {
                                const isChosen = selectedIdx === optIdx;
                                const isCorrectOpt = optIdx === q.correctOptionIndex;

                                let optionClasses =
                                  'bg-white hover:bg-stone-100 border-stone-200 text-stone-800';
                                if (checkedComprehension) {
                                  if (isCorrectOpt) {
                                    optionClasses =
                                      'bg-emerald-50 border-emerald-300 text-emerald-900 font-semibold';
                                  } else if (isChosen) {
                                    optionClasses = 'bg-rose-50 border-rose-300 text-rose-800';
                                  } else {
                                    optionClasses = 'bg-white/60 border-stone-200/60 text-stone-400';
                                  }
                                } else if (isChosen) {
                                  optionClasses =
                                    'bg-indigo-50 border-indigo-400 text-indigo-900 font-semibold';
                                }

                                return (
                                  <button
                                    key={optIdx}
                                    type="button"
                                    disabled={checkedComprehension}
                                    onClick={() =>
                                      setMcqSelections((prev) => ({...prev, [q.id]: optIdx}))
                                    }
                                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm text-left transition-colors flex items-center justify-between gap-2 cursor-pointer disabled:cursor-default ${optionClasses}`}
                                  >
                                    <span>{opt}</span>
                                    {checkedComprehension && isCorrectOpt && (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                    )}
                                    {checkedComprehension && isChosen && !isCorrectOpt && (
                                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                            {checkedComprehension && (
                              <p className="text-xs text-stone-600 pt-1 leading-relaxed">
                                {q.explanation}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {checkedComprehension ? (
                      <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs font-semibold text-emerald-800">
                        <span>
                          Comprehension score: {comprehensionScore} / {questions.length}
                        </span>
                        <span>Transcript unlocked →</span>
                      </div>
                    ) : (
                      <motion.button
                        type="button"
                        whileTap={{scale: 0.98}}
                        disabled={!allQuestionsAnswered}
                        onClick={handleCheckComprehension}
                        className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Check Answers &amp; Reveal Transcript</span>
                      </motion.button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Right: Transcript & Word-Diff / Line Breakdown */}
          <div className="lg:col-span-5">
            {isRevealed ? (
              <motion.div
                initial={{opacity: 0, y: 8}}
                animate={{opacity: 1, y: 0}}
                className="p-6 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  {diffResult ? (
                    <div>
                      <div className="text-xs text-stone-500">Word-Diff Accuracy</div>
                      <div className="text-3xl font-bold font-mono tabular-nums text-stone-900 mt-0.5">
                        {diffResult.accuracy}%
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-xs text-stone-500">Comprehension Check</div>
                      <div className="text-2xl font-bold font-mono tabular-nums text-stone-900 mt-0.5">
                        {comprehensionScore} / {questions.length} Correct
                      </div>
                    </div>
                  )}

                  {xpAwarded && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
                      <Zap className="w-3.5 h-3.5" />
                      <span>+20 XP</span>
                    </span>
                  )}
                </div>

                {diffResult && (
                  <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2">
                    <div className="text-[11px] font-medium text-stone-400">
                      Transcript comparison (green = caught, amber = missed)
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {diffResult.tokens.map((tok, idx) => (
                        <span
                          key={idx}
                          className={`px-2 py-1 rounded-lg text-xs font-semibold border ${
                            tok.matched
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-amber-50 border-amber-200 text-amber-800'
                          }`}
                        >
                          {tok.text}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {exercise.lines.map((line, idx) => {
                    const saved = isSaved(line.text);
                    return (
                      <div
                        key={idx}
                        className="p-3.5 rounded-2xl bg-stone-50/70 border border-stone-200/80 space-y-2"
                      >
                        {exercise.mode === 'dialogue' && line.speaker && (
                          <div className="text-[11px] font-semibold text-indigo-600">
                            {line.speaker}
                          </div>
                        )}
                        <div className="text-base font-semibold text-stone-900">{line.text}</div>
                        <div className="text-xs font-mono text-indigo-600">
                          {line.pronunciationGuide}
                        </div>
                        <div className="text-xs text-stone-500">{line.englishMeaning}</div>
                        <div className="flex items-center gap-2 pt-1">
                          <AudioListenButton
                            text={line.text}
                            langCode={activeLanguage.code}
                            languageName={activeLanguage.name}
                            voiceName={voiceName}
                            size="sm"
                          />
                          <button
                            type="button"
                            disabled={saved}
                            onClick={() =>
                              onSaveMistake({
                                phrase: line.text,
                                pronunciationGuide: line.pronunciationGuide,
                                englishMeaning: line.englishMeaning,
                                note: `Saved from Listening Lab (${exercise.topicLabel})`,
                                source: 'pronunciation',
                              })
                            }
                            className={`min-h-[34px] px-3 py-1 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default ${
                              saved
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-700'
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
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            ) : (
              <div className="p-7 rounded-3xl bg-white/75 border border-stone-200/80 text-center flex flex-col items-center justify-center min-h-[280px]">
                <CheckCircle2 className="w-7 h-7 text-stone-300" />
                <p className="text-sm font-medium text-stone-700 mt-3">
                  Transcript &amp; word-diff appear here
                </p>
                <p className="text-xs text-stone-400 mt-1 max-w-xs">
                  Listen at 0.75x, 1.0x, or 1.25x, then complete Type What You Hear or Quick Comprehension Check for +20 XP.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
