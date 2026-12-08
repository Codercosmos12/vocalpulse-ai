import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  GitBranch,
  HelpCircle,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import {GRAMMAR_FOCUS_OPTIONS} from '../../data/languages';
import type {
  GrammarChallenge,
  GrammarDrill,
  LanguageOption,
  MistakeItem,
  ProficiencyLevel,
  VoicePersonaName,
} from '../../types/language';
import {apiFetch} from '../../utils/apiClient';
import {isSpeechRecognitionSupported, startSpeechRecognition, stopSpeaking} from '../../utils/speech';
import {
  appendSeenItems,
  loadSeenItems,
  loadSessionSetCache,
  pickNextVarietyTheme,
  saveSessionSetCache,
} from '../../utils/storage';
import {AudioListenButton} from '../AudioListenButton';

interface GrammarExplorerLabProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  voiceName: VoicePersonaName;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onAwardXp: (practicedPhrases: string[], xpReward: number) => void;
}

function normalizeGrammarText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\p{P}\p{S}\s]/gu, '')
    .trim();
}

function isAnswerMatch(attempt: string, challenge: GrammarChallenge): boolean {
  const normAttempt = normalizeGrammarText(attempt);
  if (!normAttempt) return false;
  const targets = [
    challenge.expectedAnswer,
    ...(challenge.acceptableVariants ?? []),
    ...(challenge.expectedChunks?.length ? [challenge.expectedChunks.join('')] : []),
  ];
  return targets.some((t) => normalizeGrammarText(t) === normAttempt);
}

function renderBlankSentence(sentence: string) {
  const parts = sentence.split('___');
  if (parts.length === 1) {
    return <span>{sentence}</span>;
  }
  return (
    <span>
      {parts.map((part, idx) => (
        <span key={idx}>
          {part}
          {idx < parts.length - 1 && (
            <span className="inline-block min-w-[64px] mx-1 px-2.5 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 font-mono text-indigo-600 text-center">
              ___
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

export function GrammarExplorerLab({
  activeLanguage,
  level,
  voiceName,
  savedPhrases,
  onSaveMistake,
  onAwardXp,
}: GrammarExplorerLabProps) {
  const [selectedFocus, setSelectedFocus] = useState<string>(GRAMMAR_FOCUS_OPTIONS[0]);
  const [drill, setDrill] = useState<GrammarDrill | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seenPatterns, setSeenPatterns] = useState<string[]>(() =>
    loadSeenItems(`grammar_${GRAMMAR_FOCUS_OPTIONS[0]}`, activeLanguage.code, level),
  );
  const lastThemeRef = useRef<string | undefined>(undefined);

  const [challengeIdx, setChallengeIdx] = useState(0);
  const [answerInput, setAnswerInput] = useState('');
  const [selectedChunkIndices, setSelectedChunkIndices] = useState<number[]>([]);
  const [showHint, setShowHint] = useState(false);
  const [checkedStatus, setCheckedStatus] = useState<'idle' | 'correct' | 'review'>('idle');
  const [completedAll, setCompletedAll] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);

  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState('');
  const stopMicRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  const savedPhrasesRef = useRef(savedPhrases);
  savedPhrasesRef.current = savedPhrases;

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );
  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const loadDrill = useCallback(
    async (isRefresh = false) => {
      const targetFocus = selectedFocus;
      const tabKey = `grammar_${targetFocus}`;
      const existingSeen = loadSeenItems(tabKey, activeLanguage.code, level);
      setSeenPatterns(existingSeen);

      if (!isRefresh) {
        const cached = loadSessionSetCache<GrammarDrill>(tabKey, activeLanguage.code, level);
        if (cached && Array.isArray(cached.challenges) && cached.challenges.length > 0) {
          setDrill(cached);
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
      setLoading(true);
      setError(null);
      setChallengeIdx(0);
      setAnswerInput('');
      setSelectedChunkIndices([]);
      setShowHint(false);
      setCheckedStatus('idle');
      setCompletedAll(false);
      setCorrectCount(0);
      setMicError('');

      const mistakeHints =
        targetFocus === 'auto_mistake_bank'
          ? savedPhrasesRef.current
              .slice(0, 6)
              .map((m) => (m.note ? `${m.phrase} (${m.note})` : m.phrase))
          : undefined;

      try {
        const res = await apiFetch('/api/studio-grammar', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            languageName: activeLanguage.name,
            languageCode: activeLanguage.code,
            level,
            grammarFocus: targetFocus,
            mistakeHints,
            excludeItems: isRefresh ? existingSeen : [],
            isRefresh,
            categoryFocus,
            variationSeed,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not generate a grammar drill.');
        }
        if (mountedRef.current) {
          const loaded = data as GrammarDrill;
          setDrill(loaded);
          saveSessionSetCache(tabKey, activeLanguage.code, level, loaded);
          if (loaded.patternName) {
            setSeenPatterns(appendSeenItems(tabKey, activeLanguage.code, level, [loaded.patternName]));
          }
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Unable to load grammar drill.');
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [activeLanguage.code, activeLanguage.name, level, selectedFocus],
  );

  useEffect(() => {
    mountedRef.current = true;
    const tabKey = `grammar_${selectedFocus}`;
    stopMicRef.current?.();
    stopSpeaking();
    setIsRecording(false);
    setError(null);
    setChallengeIdx(0);
    setAnswerInput('');
    setSelectedChunkIndices([]);
    setShowHint(false);
    setCheckedStatus('idle');
    setCompletedAll(false);
    setCorrectCount(0);
    setMicError('');
    setSeenPatterns(loadSeenItems(tabKey, activeLanguage.code, level));

    const cached = loadSessionSetCache<GrammarDrill>(tabKey, activeLanguage.code, level);
    if (cached && Array.isArray(cached.challenges) && cached.challenges.length > 0) {
      setDrill(cached);
    } else {
      setDrill(null);
    }
    return () => {
      mountedRef.current = false;
      stopMicRef.current?.();
      stopSpeaking();
    };
  }, [activeLanguage.code, level, selectedFocus]);

  const currentChallenge = drill?.challenges?.[challengeIdx];
  const isWordOrder =
    currentChallenge?.drillType === 'word_order' &&
    Array.isArray(currentChallenge.scrambledChunks) &&
    currentChallenge.scrambledChunks.length > 0;

  const builtSentence = useMemo(() => {
    if (!currentChallenge || !isWordOrder) return '';
    return selectedChunkIndices.map((idx) => currentChallenge.scrambledChunks[idx]).join(' ');
  }, [currentChallenge, isWordOrder, selectedChunkIndices]);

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
      onResult: (transcript) => setAnswerInput(transcript),
      onError: (msg) => setMicError(msg),
      onEnd: () => setIsRecording(false),
    });
    stopMicRef.current = stopFn;
  };

  const handleCheckChallenge = (e: FormEvent) => {
    e.preventDefault();
    if (!currentChallenge || checkedStatus !== 'idle') return;
    const candidate = isWordOrder ? builtSentence : answerInput;
    if (!candidate.trim()) return;

    stopMicRef.current?.();
    setIsRecording(false);

    const matched = isAnswerMatch(candidate, currentChallenge);
    if (matched) {
      setCorrectCount((c) => c + 1);
      setCheckedStatus('correct');
    } else {
      setCheckedStatus('review');
    }
  };

  const handleNextChallenge = () => {
    if (!drill) return;
    const next = challengeIdx + 1;
    if (next < drill.challenges.length) {
      setChallengeIdx(next);
      setAnswerInput('');
      setSelectedChunkIndices([]);
      setShowHint(false);
      setCheckedStatus('idle');
      setMicError('');
    } else {
      setCompletedAll(true);
      onAwardXp(
        [
          ...(drill.examples ?? []).map((ex) => ex.phrase),
          ...drill.challenges.map((c) => c.expectedAnswer),
        ],
        20,
      );
    }
  };

  const fullCorrectDisplaySentence = useMemo(() => {
    if (!currentChallenge) return '';
    if (
      currentChallenge.drillType === 'fill_blank' &&
      currentChallenge.sentenceWithBlank.includes('___')
    ) {
      return currentChallenge.sentenceWithBlank.replace('___', currentChallenge.expectedAnswer);
    }
    return currentChallenge.expectedAnswer;
  }, [currentChallenge]);

  return (
    <div className="space-y-5">
      {/* Grammar Focus Selector + Auto-Pick from Mistake Bank */}
      <div className="p-4 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-stone-600">Choose Grammar Focus</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setSelectedFocus('auto_mistake_bank');
              }}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 ${
                selectedFocus === 'auto_mistake_bank'
                  ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                  : 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-700'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto-Pick Based on My Mistake Bank</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadDrill(Boolean(drill))}
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${loading ? 'animate-spin' : ''}`} />
              <span>
                {loading ? 'Generating fresh set...' : drill ? 'New Rule' : 'Generate Drill'}
              </span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {GRAMMAR_FOCUS_OPTIONS.map((focus) => {
            const active = selectedFocus === focus;
            return (
              <button
                key={focus}
                type="button"
                disabled={loading}
                onClick={() => setSelectedFocus(focus)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-stone-900 border-stone-900 text-white'
                    : 'bg-stone-50 hover:bg-stone-100 border-stone-200/80 text-stone-600'
                }`}
              >
                {focus}
              </button>
            );
          })}
        </div>
      </div>

      {error && drill && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadDrill(true)}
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
            {selectedFocus === 'auto_mistake_bank'
              ? 'Analyzing your Mistake Bank to pick a personalized grammar rule...'
              : `Building a fresh ${activeLanguage.name} ${selectedFocus} drill...`}
          </p>
        </div>
      ) : error && !drill ? (
        <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadDrill(false)}
            className="px-4 py-2 rounded-xl bg-white border border-amber-200 text-xs font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      ) : !drill ? (
        <div className="p-10 rounded-3xl bg-white border border-stone-200/90 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <GitBranch className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              {selectedFocus === 'auto_mistake_bank'
                ? 'Personalized Mistake-Bank Grammar Drill'
                : `${activeLanguage.name} ${selectedFocus} · ${level}`}
            </h3>
            <p className="text-xs text-stone-500 mt-1 max-w-md">
              Generate a plain-English rule card and 3 interactive sentence-building drills saved in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadDrill(false)}
            className="min-h-[42px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Generate Grammar Drill
          </button>
        </div>
      ) : drill ? (
        <div className="space-y-5">
          {/* 1-Card Plain-English Rule + 2 Real-Life Examples */}
          <div className="p-6 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                <GitBranch className="w-4 h-4" />
                <span>
                  {drill.setTitle ||
                    `${drill.grammarFocus ? `${drill.grammarFocus} · ` : ''}${drill.patternName}`}
                  {seenPatterns.length > 0 && (
                    <span className="ml-1.5 text-stone-400 font-mono tabular-nums font-normal">
                      ({seenPatterns.length} patterns)
                    </span>
                  )}
                </span>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200/80 font-mono text-xs font-semibold text-indigo-700 self-start sm:self-auto">
                {drill.patternFormula}
              </span>
            </div>

            {drill.setDescription && (
              <p className="text-xs text-stone-500">{drill.setDescription}</p>
            )}
            <p className="text-sm text-stone-700 leading-relaxed">{drill.intuition}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(drill.examples ?? []).slice(0, 2).map((example, exIdx) => {
                const saved = isSaved(example.phrase);
                return (
                  <div
                    key={exIdx}
                    className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-col justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-stone-400">
                        Example {exIdx + 1}
                      </div>
                      <div className="text-base font-bold text-stone-900 mt-0.5 break-words">
                        {example.phrase}
                      </div>
                      <div className="text-xs font-mono text-indigo-600 mt-0.5">
                        {example.pronunciationGuide}
                      </div>
                      <div className="text-xs text-stone-500 mt-1">“{example.englishMeaning}”</div>
                    </div>

                    <div className="flex items-center gap-2">
                      <AudioListenButton
                        text={example.phrase}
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
                            phrase: example.phrase,
                            pronunciationGuide: example.pronunciationGuide,
                            englishMeaning: example.englishMeaning,
                            note: `${drill.patternName}: ${drill.intuition}`,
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
          </div>

          {/* 4 Interactive Drills (Fill-in-the-Blank + Word-Order Builder) */}
          {completedAll ? (
            <motion.div
              initial={{opacity: 0, y: 8}}
              animate={{opacity: 1, y: 0}}
              className="p-8 rounded-3xl bg-white border border-emerald-200 shadow-[0_4px_20px_rgba(16,185,129,0.08)] text-center space-y-4"
            >
              <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-stone-900">Grammar Lab Complete</h3>
                <p className="text-sm text-stone-500 mt-1">
                  You completed all {drill.challenges.length} interactive drills ({correctCount}/
                  {drill.challenges.length} spot-on).
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-semibold text-emerald-700">
                <Zap className="w-4 h-4" />
                <span>+20 XP Awarded</span>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => void loadDrill(true)}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Practice Next Pattern
                </button>
              </div>
            </motion.div>
          ) : currentChallenge ? (
            <form
              onSubmit={handleCheckChallenge}
              className="p-6 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-indigo-600">
                  Drill {challengeIdx + 1} of {drill.challenges.length} ·{' '}
                  {isWordOrder ? 'Sentence Reordering' : 'Fill in the Blank'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowHint((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-indigo-600 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{showHint ? 'Hide hint' : 'Hint'}</span>
                </button>
              </div>

              <div>
                <h3 className="text-base font-bold text-stone-900">
                  {currentChallenge.promptEnglish}
                </h3>

                {!isWordOrder && currentChallenge.sentenceWithBlank && (
                  <div className="mt-2.5 p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 text-base font-medium text-stone-900 leading-relaxed">
                    {renderBlankSentence(currentChallenge.sentenceWithBlank)}
                  </div>
                )}

                {showHint && (
                  <p className="mt-2 text-xs text-indigo-600">Hint: {currentChallenge.hint}</p>
                )}
              </div>

              {isWordOrder ? (
                <div className="space-y-3">
                  {/* Assembled Sentence Tray */}
                  <div className="min-h-[56px] p-3 rounded-2xl bg-stone-50 border border-stone-200 flex flex-wrap items-center gap-2">
                    {selectedChunkIndices.length === 0 ? (
                      <span className="text-xs text-stone-400">
                        Tap word blocks below in natural {activeLanguage.name} order...
                      </span>
                    ) : (
                      selectedChunkIndices.map((chunkIdx, pos) => (
                        <button
                          key={`${chunkIdx}-${pos}`}
                          type="button"
                          disabled={checkedStatus !== 'idle'}
                          onClick={() =>
                            setSelectedChunkIndices((prev) => prev.filter((_, i) => i !== pos))
                          }
                          className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold shadow-sm cursor-pointer disabled:cursor-default"
                        >
                          {currentChallenge.scrambledChunks[chunkIdx]}
                        </button>
                      ))
                    )}
                  </div>

                  {/* Available Scrambled Blocks */}
                  <div className="flex flex-wrap gap-2">
                    {currentChallenge.scrambledChunks.map((chunk, idx) => {
                      const alreadyPicked = selectedChunkIndices.includes(idx);
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={alreadyPicked || checkedStatus !== 'idle'}
                          onClick={() => setSelectedChunkIndices((prev) => [...prev, idx])}
                          className={`px-3.5 py-2 rounded-xl border text-sm font-medium transition-colors cursor-pointer disabled:cursor-default ${
                            alreadyPicked
                              ? 'bg-stone-100 border-stone-200 text-stone-300'
                              : 'bg-white hover:bg-indigo-50 border-stone-200 hover:border-indigo-300 text-stone-800'
                          }`}
                        >
                          {chunk}
                        </button>
                      );
                    })}
                  </div>

                  {checkedStatus === 'idle' && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={selectedChunkIndices.length === 0}
                        onClick={() => setSelectedChunkIndices([])}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-40 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Clear</span>
                      </button>

                      <button
                        type="submit"
                        disabled={selectedChunkIndices.length === 0}
                        className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Send className="w-4 h-4" />
                        <span>Check Order</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={answerInput}
                    disabled={checkedStatus !== 'idle'}
                    onChange={(e) => setAnswerInput(e.target.value)}
                    placeholder={`Type or speak the missing ${activeLanguage.name} word(s)...`}
                    className="flex-1 h-11 px-4 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white disabled:opacity-70"
                  />

                  {checkedStatus === 'idle' && isSpeechRecognitionSupported() && (
                    <button
                      type="button"
                      onClick={handleToggleMic}
                      className={`min-h-[44px] px-4 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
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
                      <span>{isRecording ? 'Stop' : 'Speak'}</span>
                    </button>
                  )}

                  {checkedStatus === 'idle' && (
                    <button
                      type="submit"
                      disabled={!answerInput.trim()}
                      className="min-h-[44px] px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Send className="w-4 h-4" />
                      <span>Check</span>
                    </button>
                  )}
                </div>
              )}

              {micError && <p className="text-xs text-amber-700">{micError}</p>}

              {checkedStatus !== 'idle' && (
                <motion.div
                  initial={{opacity: 0, y: 4}}
                  animate={{opacity: 1, y: 0}}
                  className={`p-4 rounded-2xl border space-y-3 ${
                    checkedStatus === 'correct'
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : 'bg-amber-50/70 border-amber-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div
                        className={`text-xs font-semibold ${
                          checkedStatus === 'correct' ? 'text-emerald-700' : 'text-amber-800'
                        }`}
                      >
                        {checkedStatus === 'correct' ? 'Spot on!' : 'Review the target structure'}
                      </div>
                      <div className="text-base font-bold text-stone-900 mt-1">
                        {fullCorrectDisplaySentence}
                      </div>
                      <div className="text-xs font-mono text-indigo-600 mt-0.5">
                        {currentChallenge.pronunciationGuide}
                      </div>
                      <p className="text-xs text-stone-600 mt-1.5">{currentChallenge.explanation}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <AudioListenButton
                        text={fullCorrectDisplaySentence}
                        langCode={activeLanguage.code}
                        languageName={activeLanguage.name}
                        voiceName={voiceName}
                        size="sm"
                      />
                      <button
                        type="button"
                        disabled={isSaved(fullCorrectDisplaySentence)}
                        onClick={() =>
                          onSaveMistake({
                            phrase: fullCorrectDisplaySentence,
                            pronunciationGuide: currentChallenge.pronunciationGuide,
                            englishMeaning: currentChallenge.promptEnglish,
                            note: currentChallenge.explanation,
                            source: 'pronunciation',
                          })
                        }
                        className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                          isSaved(fullCorrectDisplaySentence)
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-700'
                        }`}
                      >
                        {isSaved(fullCorrectDisplaySentence) ? (
                          <BookmarkCheck className="w-3.5 h-3.5" />
                        ) : (
                          <Bookmark className="w-3.5 h-3.5" />
                        )}
                        <span>{isSaved(fullCorrectDisplaySentence) ? 'Saved' : 'Save'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleNextChallenge}
                      className="min-h-[40px] px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
                    >
                      {challengeIdx + 1 < drill.challenges.length
                        ? 'Next Drill'
                        : 'Finish Grammar Lab'}
                    </button>
                  </div>
                </motion.div>
              )}
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
