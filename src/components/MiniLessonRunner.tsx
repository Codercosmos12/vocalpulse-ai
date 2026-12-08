import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  X,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import type {
  DailyStepDefinition,
  GeneratedLesson,
  LanguageOption,
  LessonQuestion,
  MistakeItem,
  ProficiencyLevel,
  VisitorProfileMeta,
  VoicePersonaName,
} from '../types/language';
import {apiFetch} from '../utils/apiClient';
import {isSpeechRecognitionSupported, speakPhrase, startSpeechRecognition} from '../utils/speech';
import {
  loadSessionSetCache,
  loadVisitorMeta,
  saveSessionSetCache,
} from '../utils/storage';
import {AudioListenButton} from './AudioListenButton';

interface MiniLessonRunnerProps {
  step: DailyStepDefinition;
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  learningGoal?: string;
  voiceName: VoicePersonaName;
  visitorMeta?: VisitorProfileMeta;
  recentPhrases: string[];
  savedPhrases: MistakeItem[];
  onClose: () => void;
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onCompleteLesson: (practicedPhrases: string[], xpReward: number) => void;
}

function deterministicShuffle(items: string[], seedStr: string): string[] {
  const copy = [...items];
  if (copy.length <= 1) return copy;
  let hash = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = copy.length - 1; i > 0; i -= 1) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    const j = hash % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  if (copy.every((val, idx) => val === items[idx]) && copy.length >= 2) {
    const first = copy[0];
    copy[0] = copy[1];
    copy[1] = first;
  }
  return copy;
}

export function MiniLessonRunner({
  step,
  activeLanguage,
  level,
  learningGoal,
  voiceName,
  visitorMeta,
  recentPhrases,
  savedPhrases,
  onClose,
  onSaveMistake,
  onCompleteLesson,
}: MiniLessonRunnerProps) {
  const [lesson, setLesson] = useState<GeneratedLesson | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [selectedChunkIndices, setSelectedChunkIndices] = useState<number[]>([]);
  const [checkedState, setCheckedState] = useState<'idle' | 'correct' | 'incorrect'>('idle');
  const [correctCount, setCorrectCount] = useState(0);
  const [completedView, setCompletedView] = useState(false);

  const [isListeningMic, setIsListeningMic] = useState(false);
  const [spokenTranscript, setSpokenTranscript] = useState('');
  const [micMessage, setMicMessage] = useState('');
  const stopMicRef = useRef<(() => void) | null>(null);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );

  const fetchLesson = useCallback(
    async (forceRefresh = false) => {
      const lessonCacheKey = `lesson_${step.nodeId || step.id}`;
      setError(null);
      setCurrentIdx(0);
      setSelectedOption(null);
      setSelectedChunkIndices([]);
      setCheckedState('idle');
      setCorrectCount(0);
      setCompletedView(false);
      setSpokenTranscript('');
      setMicMessage('');

      if (!forceRefresh) {
        const cached = loadSessionSetCache<GeneratedLesson>(
          lessonCacheKey,
          activeLanguage.code,
          level,
        );
        if (cached && Array.isArray(cached.questions) && cached.questions.length > 0) {
          setLesson(cached);
          setLoading(false);
          return;
        }
      }

      setLoading(true);

      try {
        const resolvedMeta = visitorMeta ?? loadVisitorMeta();
        const response = await apiFetch('/api/lesson', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            languageName: activeLanguage.name,
            languageCode: activeLanguage.code,
            level,
            stepId: step.id,
            stepTitle: step.title,
            stepFocus: step.focus,
            unitTitle: step.unitTitle,
            isBossCheckpoint: step.isBossCheckpoint,
            learningGoal,
            recentPhrases,
            isRefresh: forceRefresh,
            visitorPreferences: {
              displayName: resolvedMeta.displayName,
              nativeLanguage: resolvedMeta.nativeLanguage,
              focusGoals: resolvedMeta.focusGoals,
              tutorVibe: resolvedMeta.tutorVibe,
            },
          }),
        });

        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load drill.');
        }

        const loaded = data as GeneratedLesson;
        saveSessionSetCache(lessonCacheKey, activeLanguage.code, level, loaded);
        setLesson(loaded);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to connect to lesson generator.');
      } finally {
        setLoading(false);
      }
    },
    [
      activeLanguage.code,
      activeLanguage.name,
      learningGoal,
      level,
      recentPhrases,
      step.focus,
      step.id,
      step.isBossCheckpoint,
      step.nodeId,
      step.title,
      step.unitTitle,
    ],
  );

  useEffect(() => {
    fetchLesson();
    return () => {
      stopMicRef.current?.();
    };
  }, [fetchLesson]);

  const currentQuestion: LessonQuestion | undefined = lesson?.questions?.[currentIdx];

  const shuffledChunks = useMemo(() => {
    if (!currentQuestion || currentQuestion.questionType !== 'sentence_order') return [];
    return deterministicShuffle(
      currentQuestion.expectedChunks ?? [],
      `${currentQuestion.id}-${currentQuestion.targetPhrase}`,
    );
  }, [currentQuestion]);

  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const handleSaveQuestionPhrase = (q: LessonQuestion, customNote?: string) => {
    onSaveMistake({
      phrase: q.targetPhrase,
      pronunciationGuide: q.pronunciationGuide,
      englishMeaning: q.englishMeaning,
      note: customNote || q.culturalTip || q.phoneticFocus,
      originalPhrase: q.englishMeaning,
      source: 'daily_path',
    });
  };

  const handleCheckAnswer = () => {
    if (!currentQuestion || checkedState !== 'idle') return;

    if (currentQuestion.questionType === 'multiple_choice') {
      if (selectedOption === null) return;
      const isRight = selectedOption === currentQuestion.correctOptionIndex;
      setCheckedState(isRight ? 'correct' : 'incorrect');
      if (isRight) setCorrectCount((c) => c + 1);
      speakPhrase(currentQuestion.targetPhrase, activeLanguage.code, {
        rate: 1.0,
        voiceName,
        languageName: activeLanguage.name,
      });
    } else if (currentQuestion.questionType === 'sentence_order') {
      const assembled = selectedChunkIndices.map((idx) => shuffledChunks[idx] ?? '');
      const expected = currentQuestion.expectedChunks ?? [];
      const isRight =
        assembled.length === expected.length &&
        assembled.every((val, i) => val.trim() === expected[i]?.trim());
      setCheckedState(isRight ? 'correct' : 'incorrect');
      if (isRight) setCorrectCount((c) => c + 1);
      speakPhrase(currentQuestion.targetPhrase, activeLanguage.code, {
        rate: 1.0,
        voiceName,
        languageName: activeLanguage.name,
      });
    } else {
      setCheckedState('correct');
      setCorrectCount((c) => c + 1);
    }
  };

  const handleNext = () => {
    if (!lesson) return;
    stopMicRef.current?.();
    setIsListeningMic(false);

    if (currentIdx + 1 < lesson.questions.length) {
      setCurrentIdx((i) => i + 1);
      setSelectedOption(null);
      setSelectedChunkIndices([]);
      setCheckedState('idle');
      setSpokenTranscript('');
      setMicMessage('');
    } else {
      const phrases = lesson.questions.map((q) => q.targetPhrase);
      onCompleteLesson(phrases, step.xpReward);
      setCompletedView(true);
    }
  };

  const handleToggleMic = () => {
    if (isListeningMic) {
      stopMicRef.current?.();
      setIsListeningMic(false);
      return;
    }

    setMicMessage('');
    setSpokenTranscript('');
    setIsListeningMic(true);

    const stopFn = startSpeechRecognition(activeLanguage.code, {
      onResult: (transcript) => setSpokenTranscript(transcript),
      onError: (msg) => setMicMessage(msg),
      onEnd: () => setIsListeningMic(false),
    });
    stopMicRef.current = stopFn;
  };

  const totalQuestions = lesson?.questions?.length ?? 3;
  const progressWidthPct = completedView
    ? 100
    : Math.round(((currentIdx + (checkedState !== 'idle' ? 1 : 0)) / totalQuestions) * 100);

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/35 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${step.title} mini-lesson`}
    >
      <motion.div
        initial={{opacity: 0, y: 14, scale: 0.98}}
        animate={{opacity: 1, y: 0, scale: 1}}
        transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
        className="w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-2xl bg-white sm:border sm:border-stone-200 sm:rounded-2xl shadow-2xl shadow-stone-900/15 flex flex-col overflow-hidden"
      >
        {/* Top bar */}
        <div className="px-5 py-4 border-b border-stone-200/80 flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              stopMicRef.current?.();
              onClose();
            }}
            aria-label="Exit lesson"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-xs text-stone-500 mb-1.5">
              <span className="truncate font-medium text-stone-700">
                Step {step.stepNumber}: {step.title} · {activeLanguage.name} · {level}
              </span>
              {!loading && !error && !completedView && (
                <span className="font-mono tabular-nums shrink-0">
                  {currentIdx + 1}/{totalQuestions}
                </span>
              )}
            </div>
            <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
              <motion.div
                className="h-full bg-indigo-600 rounded-full"
                initial={false}
                animate={{width: `${progressWidthPct}%`}}
                transition={{duration: 0.35, ease: [0.16, 1, 0.3, 1]}}
              />
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
              <h3 className="text-lg font-semibold text-stone-900 mt-4">
                Crafting your {activeLanguage.name} drill
              </h3>
              <p className="text-sm text-stone-500 mt-1 max-w-sm">
                Preparing {step.isBossCheckpoint ? '5 checkpoint boss' : '3 bite-sized'}{' '}
                {step.title.toLowerCase()} prompts with {activeLanguage.guideLabel.toLowerCase()} and
                audio playback.
              </p>
            </div>
          ) : error ? (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-semibold text-stone-900 mt-4">
                Drill temporarily busy
              </h3>
              <p className="text-sm text-stone-600 mt-1 max-w-md">{error}</p>
              <div className="flex items-center gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => void fetchLesson(true)}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold cursor-pointer transition-colors"
                >
                  Retry Now
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-medium cursor-pointer"
                >
                  Back to Path
                </button>
              </div>
            </div>
          ) : completedView && lesson ? (
            <div className="space-y-6">
              <div className="text-center py-4">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h2 className="text-2xl font-bold text-stone-900 mt-4">
                  Mission Step Complete
                </h2>
                <p className="text-sm text-stone-500 mt-1">
                  You practiced {lesson.questions.length} phrases in {activeLanguage.name}.
                </p>

                <div className="mt-5 inline-flex items-center gap-6 px-6 py-3 rounded-2xl bg-stone-50 border border-stone-200/80">
                  <div className="text-left">
                    <div className="text-xs text-stone-500">Earned</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-indigo-600 flex items-center gap-1">
                      <Zap className="w-4 h-4" />
                      <span>+{step.xpReward} XP</span>
                    </div>
                  </div>
                  <div className="h-8 w-px bg-stone-200" />
                  <div className="text-left">
                    <div className="text-xs text-stone-500">Accuracy</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-stone-900">
                      {correctCount}/{lesson.questions.length}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-medium text-stone-500">
                  Phrases from this drill
                </div>
                {lesson.questions.map((q) => {
                  const saved = isSaved(q.targetPhrase);
                  return (
                    <div
                      key={q.id}
                      className="p-4 rounded-xl bg-stone-50/80 border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-base font-semibold text-stone-900">{q.targetPhrase}</div>
                        <div className="text-xs font-mono text-indigo-600 mt-0.5">{q.pronunciationGuide}</div>
                        <div className="text-xs text-stone-500 mt-1">{q.englishMeaning}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <AudioListenButton
                          text={q.targetPhrase}
                          langCode={activeLanguage.code}
                          languageName={activeLanguage.name}
                          voiceName={voiceName}
                          size="sm"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveQuestionPhrase(q)}
                          disabled={saved}
                          className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer disabled:cursor-default ${
                            saved
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-700'
                          }`}
                        >
                          {saved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                          <span>{saved ? 'Saved' : 'Save'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : currentQuestion ? (
            <div className="space-y-6">
              <div>
                <p className="text-xs text-indigo-600 font-medium">{lesson?.lessonTitle}</p>
                <h2 className="text-xl font-semibold text-stone-900 mt-1 leading-snug">
                  {currentQuestion.prompt}
                </h2>
              </div>

              <div className="p-5 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-stone-500">
                      {activeLanguage.name} · {activeLanguage.guideLabel}
                    </div>
                    <div className="text-2xl font-bold text-stone-900 mt-1 break-words">
                      {currentQuestion.questionType === 'sentence_order' && checkedState === 'idle'
                        ? currentQuestion.englishMeaning
                        : currentQuestion.targetPhrase}
                    </div>
                    {!(currentQuestion.questionType === 'sentence_order' && checkedState === 'idle') && (
                      <div className="text-sm font-mono text-indigo-600 mt-1.5">
                        {currentQuestion.pronunciationGuide}
                      </div>
                    )}
                    {currentQuestion.questionType !== 'sentence_order' &&
                      (checkedState !== 'idle' || currentQuestion.questionType === 'speaking_prompt') && (
                        <div className="text-sm text-stone-600 mt-1.5">
                          “{currentQuestion.englishMeaning}”
                        </div>
                      )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSaveQuestionPhrase(currentQuestion)}
                    disabled={isSaved(currentQuestion.targetPhrase)}
                    title="Save to Mistake Bank"
                    className={`min-h-[40px] min-w-[40px] px-3 rounded-xl border inline-flex items-center gap-1.5 text-xs font-medium shrink-0 cursor-pointer transition-colors ${
                      isSaved(currentQuestion.targetPhrase)
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-600'
                    }`}
                  >
                    {isSaved(currentQuestion.targetPhrase) ? (
                      <BookmarkCheck className="w-4 h-4" />
                    ) : (
                      <Bookmark className="w-4 h-4" />
                    )}
                    <span className="hidden sm:inline">
                      {isSaved(currentQuestion.targetPhrase) ? 'Saved' : 'Save'}
                    </span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <AudioListenButton
                    text={currentQuestion.targetPhrase}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    label="Listen"
                    rate={1.0}
                    variant="primary"
                    size="sm"
                  />
                  <AudioListenButton
                    text={currentQuestion.targetPhrase}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    label="0.78× Slow"
                    rate={0.78}
                    size="sm"
                  />
                </div>
              </div>

              {currentQuestion.questionType === 'multiple_choice' && (
                <div className="space-y-2.5">
                  {currentQuestion.options.map((opt, idx) => {
                    const isSelected = selectedOption === idx;
                    const isCorrectOpt = idx === currentQuestion.correctOptionIndex;

                    let cardStyle =
                      'bg-white hover:bg-stone-50 border-stone-200 text-stone-800';
                    if (checkedState === 'idle' && isSelected) {
                      cardStyle = 'bg-indigo-50 border-indigo-500 text-stone-900 shadow-sm';
                    } else if (checkedState !== 'idle') {
                      if (isCorrectOpt) {
                        cardStyle = 'bg-emerald-50 border-emerald-300 text-emerald-900';
                      } else if (isSelected && !isCorrectOpt) {
                        cardStyle = 'bg-rose-50 border-rose-300 text-rose-900';
                      } else {
                        cardStyle = 'bg-stone-50 border-stone-200/60 text-stone-400';
                      }
                    }

                    return (
                      <motion.button
                        key={idx}
                        type="button"
                        whileTap={checkedState === 'idle' ? {scale: 0.99} : undefined}
                        disabled={checkedState !== 'idle'}
                        onClick={() => setSelectedOption(idx)}
                        className={`w-full min-h-[52px] px-4 py-3 rounded-xl border text-left text-sm font-medium flex items-center justify-between gap-3 transition-colors cursor-pointer disabled:cursor-default ${cardStyle}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-stone-100 border border-stone-200 flex items-center justify-center font-mono text-xs text-stone-600 shrink-0">
                            {idx + 1}
                          </span>
                          <span className="break-words">{opt}</span>
                        </div>
                        {checkedState !== 'idle' && isCorrectOpt && (
                          <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                        )}
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {currentQuestion.questionType === 'sentence_order' && (
                <div className="space-y-4">
                  <div className="min-h-[68px] p-3.5 rounded-xl bg-stone-50 border border-stone-200 flex flex-wrap items-center gap-2">
                    {selectedChunkIndices.length === 0 ? (
                      <span className="text-xs text-stone-400">
                        Tap blocks below in natural spoken order...
                      </span>
                    ) : (
                      selectedChunkIndices.map((chunkIdx, orderPos) => (
                        <button
                          key={`${chunkIdx}-${orderPos}`}
                          type="button"
                          disabled={checkedState !== 'idle'}
                          onClick={() =>
                            setSelectedChunkIndices((prev) => prev.filter((_, i) => i !== orderPos))
                          }
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm font-medium cursor-pointer disabled:cursor-default"
                        >
                          {shuffledChunks[chunkIdx]}
                        </button>
                      ))
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {shuffledChunks.map((chunk, idx) => {
                      const isUsed = selectedChunkIndices.includes(idx);
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={isUsed || checkedState !== 'idle'}
                          onClick={() => setSelectedChunkIndices((prev) => [...prev, idx])}
                          className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-sm font-medium transition-colors ${
                            isUsed
                              ? 'bg-stone-100 border-stone-200/60 text-stone-300 cursor-default'
                              : 'bg-white hover:bg-stone-50 border-stone-200 text-stone-800 shadow-[0_1px_2px_rgba(28,25,23,0.04)] cursor-pointer'
                          }`}
                        >
                          {chunk}
                        </button>
                      );
                    })}

                    {selectedChunkIndices.length > 0 && checkedState === 'idle' && (
                      <button
                        type="button"
                        onClick={() => setSelectedChunkIndices([])}
                        className="min-h-[42px] px-3 py-2 rounded-xl text-xs text-stone-500 hover:text-stone-800 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Clear</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {currentQuestion.questionType === 'speaking_prompt' && (
                <div className="space-y-3">
                  <div className="p-4 rounded-xl bg-stone-50 border border-stone-200/80">
                    <div className="text-xs font-medium text-indigo-600">Pronunciation focus</div>
                    <p className="text-sm text-stone-600 mt-1">{currentQuestion.phoneticFocus}</p>
                  </div>

                  {isSpeechRecognitionSupported() ? (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <button
                        type="button"
                        onClick={handleToggleMic}
                        className={`min-h-[46px] px-5 py-2.5 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                          isListeningMic
                            ? 'bg-rose-500 hover:bg-rose-400 text-white'
                            : 'bg-stone-900 hover:bg-stone-800 text-white'
                        }`}
                      >
                        {isListeningMic ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                        <span>{isListeningMic ? 'Stop Listening' : 'Speak Aloud Check'}</span>
                      </button>

                      {spokenTranscript && (
                        <div className="text-sm text-stone-600">
                          Heard: <span className="font-medium text-indigo-700">“{spokenTranscript}”</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-stone-500">
                      Listen to the audio above, repeat aloud twice, then tap Mark Practiced below.
                    </p>
                  )}

                  {micMessage && <p className="text-xs text-amber-700">{micMessage}</p>}
                </div>
              )}

              {checkedState !== 'idle' && (
                <motion.div
                  initial={{opacity: 0, y: 6}}
                  animate={{opacity: 1, y: 0}}
                  className={`p-4 rounded-xl border ${
                    checkedState === 'correct'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold">
                        {checkedState === 'correct'
                          ? 'Nice work — natural and clear.'
                          : `Correct phrase: ${currentQuestion.targetPhrase}`}
                      </div>
                      <p className="text-xs text-stone-600 mt-1">{currentQuestion.culturalTip}</p>
                    </div>
                    {checkedState === 'incorrect' && !isSaved(currentQuestion.targetPhrase) && (
                      <button
                        type="button"
                        onClick={() => handleSaveQuestionPhrase(currentQuestion, 'Missed in Daily Path drill')}
                        className="px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-medium text-stone-800 hover:border-indigo-400 shrink-0 cursor-pointer"
                      >
                        Save to Mistake Bank
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </div>
          ) : null}
        </div>

        {/* Footer CTA */}
        {!loading && !error && (
          <div className="px-5 py-4 border-t border-stone-200/80 bg-stone-50/70 flex items-center justify-end gap-3">
            {completedView ? (
              <motion.button
                type="button"
                whileTap={{scale: 0.98}}
                onClick={onClose}
                className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                Back to Daily Path
              </motion.button>
            ) : checkedState === 'idle' ? (
              <motion.button
                type="button"
                whileTap={{scale: 0.98}}
                disabled={
                  !currentQuestion ||
                  (currentQuestion.questionType === 'multiple_choice' && selectedOption === null) ||
                  (currentQuestion.questionType === 'sentence_order' &&
                    selectedChunkIndices.length === 0)
                }
                onClick={handleCheckAnswer}
                className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                {currentQuestion?.questionType === 'speaking_prompt'
                  ? 'Mark Practiced'
                  : 'Check Answer'}
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileTap={{scale: 0.98}}
                onClick={handleNext}
                className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                {currentIdx + 1 < totalQuestions
                  ? 'Next Question'
                  : `Complete & Claim +${step.xpReward} XP`}
              </motion.button>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}
