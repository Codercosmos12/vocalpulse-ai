import {useEffect, useRef, useState} from 'react';
import {
  CheckCircle2,
  Mic,
  MicOff,
  RotateCcw,
  RotateCw,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import type {
  FlashcardSource,
  LanguageOption,
  MistakeItem,
  ReviewRating,
  VoicePersonaName,
} from '../types/language';
import {isSpeechRecognitionSupported, startSpeechRecognition, stopSpeaking} from '../utils/speech';
import {AudioListenButton} from './AudioListenButton';

interface FlashcardReviewModalProps {
  activeLanguage: LanguageOption;
  voiceName: VoicePersonaName;
  deck: MistakeItem[];
  onClose: () => void;
  onRateCard: (id: string, rating: ReviewRating) => void;
  onCompleteSession: (reviewedPhrases: string[], xpReward: number) => void;
}

const SOURCE_LABELS: Record<FlashcardSource, string> = {
  voice_friend: 'AI Voice Friend',
  pronunciation: 'Pronunciation & Speak',
  daily_path: 'Daily Path',
  custom: 'Custom Phrase',
};

function normalizeForComparison(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getBigrams(str: string): string[] {
  const compact = str.replace(/\s+/g, '');
  if (compact.length === 0) return [];
  if (compact.length === 1) return [compact];
  const bigrams: string[] = [];
  for (let i = 0; i < compact.length - 1; i += 1) {
    bigrams.push(compact.slice(i, i + 2));
  }
  return bigrams;
}

function computePairSimilarity(aRaw: string, bRaw: string): number {
  const a = normalizeForComparison(aRaw);
  const b = normalizeForComparison(bRaw);
  if (!a || !b) return 0;
  if (a === b) return 100;

  const bigramsA = getBigrams(a);
  const bigramsB = getBigrams(b);
  if (bigramsA.length === 0 || bigramsB.length === 0) return 0;

  const countsB = new Map<string, number>();
  for (const bg of bigramsB) {
    countsB.set(bg, (countsB.get(bg) ?? 0) + 1);
  }
  let overlap = 0;
  for (const bg of bigramsA) {
    const remaining = countsB.get(bg) ?? 0;
    if (remaining > 0) {
      overlap += 1;
      countsB.set(bg, remaining - 1);
    }
  }
  const diceScore = (2 * overlap) / (bigramsA.length + bigramsB.length);

  const wordsA = a.split(' ').filter(Boolean);
  const wordsB = new Set(b.split(' ').filter(Boolean));
  let wordScore = diceScore;
  if (wordsA.length > 1 && wordsB.size > 1) {
    const matchedWords = wordsA.filter((w) => wordsB.has(w)).length;
    wordScore = matchedWords / Math.max(wordsA.length, wordsB.size);
  }

  return Math.min(100, Math.round((diceScore * 0.65 + wordScore * 0.35) * 100));
}

function scoreSpokenAttempt(
  spoken: string,
  targetPhrase: string,
  pronunciationGuide?: string,
): {score: number; tier: 'great' | 'close' | 'retry'; label: string} {
  const targetScore = computePairSimilarity(spoken, targetPhrase);
  const guideScore = pronunciationGuide ? computePairSimilarity(spoken, pronunciationGuide) : 0;
  const score = Math.max(targetScore, guideScore);

  if (score >= 80) {
    return {score, tier: 'great', label: `Great Match · ${score}%`};
  }
  if (score >= 50) {
    return {score, tier: 'close', label: `Close · ${score}% — flip to check`};
  }
  return {score, tier: 'retry', label: `${score}% match — try again or flip`};
}

export function FlashcardReviewModal({
  activeLanguage,
  voiceName,
  deck,
  onClose,
  onRateCard,
  onCompleteSession,
}: FlashcardReviewModalProps) {
  const [reviewQueue, setReviewQueue] = useState<MistakeItem[]>(() => deck);
  const [requeuedIndices, setRequeuedIndices] = useState<Record<number, boolean>>({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [ratingsSummary, setRatingsSummary] = useState<Record<ReviewRating, number>>({
    again: 0,
    good: 0,
    mastered: 0,
  });

  const [isListeningMic, setIsListeningMic] = useState(false);
  const [spokenTranscript, setSpokenTranscript] = useState('');
  const [micMessage, setMicMessage] = useState('');
  const stopMicRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      stopMicRef.current?.();
      stopSpeaking();
    };
  }, []);

  const totalCards = reviewQueue.length;
  const currentCard = reviewQueue[currentIdx];
  const isRequeuedCard = Boolean(requeuedIndices[currentIdx]);
  const spokenEvaluation =
    spokenTranscript.trim() && currentCard
      ? scoreSpokenAttempt(spokenTranscript, currentCard.phrase, currentCard.pronunciationGuide)
      : null;

  const handleToggleMic = () => {
    if (isListeningMic) {
      stopMicRef.current?.();
      setIsListeningMic(false);
      return;
    }

    stopSpeaking();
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

  const handleRate = (rating: ReviewRating) => {
    if (!currentCard) return;

    stopMicRef.current?.();
    stopSpeaking();
    setIsListeningMic(false);

    onRateCard(currentCard.id, rating);
    setRatingsSummary((prev) => ({
      ...prev,
      [rating]: prev[rating] + 1,
    }));

    const nextQueue = rating === 'again' ? [...reviewQueue, currentCard] : reviewQueue;
    if (rating === 'again') {
      setReviewQueue(nextQueue);
      setRequeuedIndices((prev) => ({
        ...prev,
        [nextQueue.length - 1]: true,
      }));
    }

    if (currentIdx + 1 < nextQueue.length) {
      setIsFlipped(false);
      setSpokenTranscript('');
      setMicMessage('');
      setCurrentIdx((idx) => idx + 1);
    } else {
      const uniquePhrases = Array.from(new Set(nextQueue.map((c) => c.phrase)));
      onCompleteSession(uniquePhrases, 15);
      setCompleted(true);
    }
  };

  const progressPct = completed
    ? 100
    : totalCards === 0
      ? 0
      : Math.round(((currentIdx + (isFlipped ? 0.5 : 0)) / totalCards) * 100);

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${activeLanguage.name} Spaced-Repetition Flashcard Review`}
    >
      <motion.div
        initial={{opacity: 0, y: 14, scale: 0.98}}
        animate={{opacity: 1, y: 0, scale: 1}}
        transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
        className="w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-2xl bg-white sm:border sm:border-stone-200 sm:rounded-3xl shadow-2xl shadow-stone-900/15 flex flex-col overflow-hidden"
      >
        {/* Top Bar */}
        <div className="px-5 py-4 border-b border-stone-200/80 flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              stopMicRef.current?.();
              stopSpeaking();
              onClose();
            }}
            aria-label="Close review session"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between text-xs text-stone-500 mb-1.5">
              <span className="truncate font-medium text-stone-700">
                Flashcard Review · {activeLanguage.name}
              </span>
              {!completed && totalCards > 0 && (
                <span className="font-mono tabular-nums shrink-0">
                  {currentIdx + 1} / {totalCards}
                </span>
              )}
            </div>
            <div className="h-2 rounded-full bg-stone-100 overflow-hidden">
              <motion.div
                className="h-full bg-indigo-600 rounded-full"
                initial={false}
                animate={{width: `${progressPct}%`}}
                transition={{duration: 0.35, ease: [0.16, 1, 0.3, 1]}}
              />
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7">
          {completed || !currentCard ? (
            <div className="py-6 text-center space-y-6">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="w-7 h-7" />
              </div>

              <div>
                <h2 className="text-2xl font-bold text-stone-900">
                  Review Session Complete
                </h2>
                <p className="text-sm text-stone-500 mt-1">
                  You reviewed {deck.length} {deck.length === 1 ? 'card' : 'cards'} in {activeLanguage.name}.
                </p>
              </div>

              <div className="inline-flex flex-wrap items-center justify-center gap-6 px-6 py-4 rounded-2xl bg-stone-50 border border-stone-200/80">
                <div className="text-left">
                  <div className="text-xs text-stone-500">XP Earned</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-indigo-600 flex items-center gap-1">
                    <Zap className="w-4 h-4" />
                    <span>+15 XP</span>
                  </div>
                </div>
                <div className="h-8 w-px bg-stone-200" />
                <div className="text-left">
                  <div className="text-xs text-stone-500">Good (+2d)</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-stone-900">
                    {ratingsSummary.good}
                  </div>
                </div>
                <div className="h-8 w-px bg-stone-200" />
                <div className="text-left">
                  <div className="text-xs text-stone-500">Mastered (+7d)</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-emerald-600">
                    {ratingsSummary.mastered}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* 3D Flip Card Stage */}
              <div className="perspective-[1200px]">
                <motion.div
                  initial={false}
                  animate={{rotateY: isFlipped ? 180 : 0}}
                  transition={{duration: 0.5, ease: [0.16, 1, 0.3, 1]}}
                  className="grid transform-3d"
                >
                  {/* FRONT FACE */}
                  <div
                    onClick={() => setIsFlipped(true)}
                    className="col-start-1 row-start-1 backface-hidden rounded-3xl border border-stone-200/90 bg-gradient-to-b from-white to-stone-50/70 p-6 sm:p-8 shadow-[0_6px_28px_rgba(28,25,23,0.05)] flex flex-col justify-between gap-6 min-h-[320px] cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-indigo-600">
                        {currentCard.source ? SOURCE_LABELS[currentCard.source] : 'Saved Card'} · Recall Prompt
                        {isRequeuedCard ? ' (Re-queued)' : ''}
                      </span>
                      <span className="text-xs text-stone-400">Front</span>
                    </div>

                    <div className="text-center space-y-3 py-2">
                      <p className="text-xs text-stone-400">
                        {currentCard.originalPhrase
                          ? 'How would you say this naturally?'
                          : `Say this in ${activeLanguage.name}:`}
                      </p>
                      <h2 className="text-xl sm:text-2xl font-bold text-stone-900 leading-snug break-words">
                        {currentCard.originalPhrase || currentCard.englishMeaning}
                      </h2>
                      {currentCard.originalPhrase &&
                        currentCard.englishMeaning &&
                        currentCard.originalPhrase.trim().toLowerCase() !==
                          currentCard.englishMeaning.trim().toLowerCase() && (
                          <p className="text-sm text-stone-500">{currentCard.englishMeaning}</p>
                        )}
                    </div>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-col items-center gap-2.5 pt-2 border-t border-stone-200/70"
                    >
                      {isSpeechRecognitionSupported() ? (
                        <button
                          type="button"
                          onClick={handleToggleMic}
                          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                            isListeningMic
                              ? 'bg-rose-500 hover:bg-rose-400 text-white'
                              : 'bg-stone-900 hover:bg-stone-800 text-white'
                          }`}
                        >
                          {isListeningMic ? (
                            <>
                              <MicOff className="w-4 h-4" />
                              <span>Stop Listening</span>
                            </>
                          ) : (
                            <>
                              <Mic className="w-4 h-4 text-indigo-300" />
                              <span>Speak Aloud Check</span>
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="text-xs text-stone-400">
                          Think of the phrasing aloud, then flip to verify
                        </span>
                      )}

                      {spokenTranscript && (
                        <div className="flex flex-col items-center gap-1.5 text-center">
                          <div className="text-xs text-stone-600">
                            Heard:{' '}
                            <span className="font-semibold text-indigo-700">“{spokenTranscript}”</span>
                          </div>
                          {spokenEvaluation && (
                            <span
                              className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold border ${
                                spokenEvaluation.tier === 'great'
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  : spokenEvaluation.tier === 'close'
                                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                                    : 'bg-rose-50 border-rose-200 text-rose-700'
                              }`}
                            >
                              {spokenEvaluation.label}
                            </span>
                          )}
                        </div>
                      )}
                      {micMessage && <p className="text-xs text-amber-700 text-center">{micMessage}</p>}
                    </div>
                  </div>

                  {/* BACK FACE */}
                  <div
                    onClick={() => setIsFlipped(false)}
                    className="col-start-1 row-start-1 backface-hidden rotate-y-180 rounded-3xl border border-indigo-200/90 bg-white p-6 sm:p-8 shadow-[0_8px_30px_rgba(79,70,229,0.08)] flex flex-col justify-between gap-5 min-h-[320px] cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-emerald-600 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Natural {activeLanguage.name} Phrasing</span>
                      </span>
                      <div onClick={(e) => e.stopPropagation()}>
                        <AudioListenButton
                          text={currentCard.phrase}
                          langCode={activeLanguage.code}
                          languageName={activeLanguage.name}
                          voiceName={voiceName}
                          label="Listen"
                          variant="primary"
                          size="sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="text-2xl sm:text-3xl font-bold text-stone-900 leading-snug break-words">
                        {currentCard.phrase}
                      </div>
                      <div className="text-sm font-mono text-indigo-600">
                        {currentCard.pronunciationGuide}
                      </div>
                      <div className="text-sm text-stone-600">
                        “{currentCard.englishMeaning}”
                      </div>

                      {currentCard.note && (
                        <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80 text-xs text-stone-700 leading-relaxed">
                          <span className="font-semibold text-amber-900">Why it sounds natural: </span>
                          {currentCard.note}
                        </div>
                      )}

                      {currentCard.exampleSentence && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold text-stone-400">
                              Example Sentence
                            </div>
                            <div className="text-sm font-semibold text-stone-900 mt-0.5 break-words">
                              {currentCard.exampleSentence}
                            </div>
                            {currentCard.examplePronunciation && (
                              <div className="text-xs font-mono text-indigo-600 mt-0.5">
                                {currentCard.examplePronunciation}
                              </div>
                            )}
                            {currentCard.exampleMeaning && (
                              <div className="text-xs text-stone-500 mt-0.5">
                                {currentCard.exampleMeaning}
                              </div>
                            )}
                          </div>
                          <AudioListenButton
                            text={currentCard.exampleSentence}
                            langCode={activeLanguage.code}
                            languageName={activeLanguage.name}
                            voiceName={voiceName}
                            label="Hear"
                            size="sm"
                          />
                        </div>
                      )}
                    </div>

                    <div className="text-center text-xs text-stone-400 pt-1">
                      Tap card to flip back · Rate recall below
                    </div>
                  </div>
                </motion.div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-5 py-4 border-t border-stone-200/80 bg-stone-50/70">
          {completed || !currentCard ? (
            <div className="flex justify-end">
              <motion.button
                type="button"
                whileTap={{scale: 0.98}}
                onClick={onClose}
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                Back to Mistake Bank
              </motion.button>
            </div>
          ) : !isFlipped ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-stone-500 hidden sm:inline">
                Test yourself aloud before flipping
              </span>
              <motion.button
                type="button"
                whileTap={{scale: 0.98}}
                onClick={() => setIsFlipped(true)}
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <RotateCw className="w-4 h-4" />
                <span>Flip to Reveal Answer</span>
              </motion.button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-stone-500">
                <span>How well did you recall this phrasing?</span>
                <button
                  type="button"
                  onClick={() => setIsFlipped(false)}
                  className="inline-flex items-center gap-1 text-stone-500 hover:text-stone-800 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Flip back</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={() => handleRate('again')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
                >
                  Again (Review Soon)
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={() => handleRate('good')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
                >
                  Good (+2 Days)
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  onClick={() => handleRate('mastered')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold cursor-pointer transition-colors shadow-sm shadow-emerald-600/20"
                >
                  Mastered (+7 Days)
                </motion.button>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
