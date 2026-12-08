import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import type {
  GradedStory,
  LanguageOption,
  MistakeItem,
  ProficiencyLevel,
  StoryWordToken,
  VoicePersonaName,
} from '../../types/language';
import {apiFetch} from '../../utils/apiClient';
import {isSpeechSynthesisSupported, speakPhrase, stopSpeaking} from '../../utils/speech';
import {
  appendSeenItems,
  loadSeenItems,
  loadSessionSetCache,
  pickNextVarietyTheme,
  saveSessionSetCache,
} from '../../utils/storage';
import {AudioListenButton} from '../AudioListenButton';
import {getTierMetadata} from '../../data/proficiency';

interface StoryReaderLabProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  voiceName: VoicePersonaName;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onAwardXp: (practicedPhrases: string[], xpReward: number) => void;
}

export function StoryReaderLab({
  activeLanguage,
  level,
  voiceName,
  savedPhrases,
  onSaveMistake,
  onAwardXp,
}: StoryReaderLabProps) {
  const [story, setStory] = useState<GradedStory | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seenStories, setSeenStories] = useState<string[]>(() =>
    loadSeenItems('story_reader', activeLanguage.code, level),
  );
  const lastThemeRef = useRef<string | undefined>(undefined);

  const [showGuide, setShowGuide] = useState(true);
  const [showEnglish, setShowEnglish] = useState(false);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number | null>(null);
  const [isReadingAll, setIsReadingAll] = useState(false);
  const [selectedWord, setSelectedWord] = useState<{
    token: StoryWordToken;
    sentenceText: string;
  } | null>(null);
  const [xpAwarded, setXpAwarded] = useState(false);

  const mountedRef = useRef(true);
  const readingSequenceRef = useRef(false);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );
  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const stopReadAlong = useCallback(() => {
    readingSequenceRef.current = false;
    stopSpeaking();
    setIsReadingAll(false);
    setActiveSentenceIdx(null);
  }, []);

  const loadStory = useCallback(
    async (isRefresh = false) => {
      const existingSeen = loadSeenItems('story_reader', activeLanguage.code, level);
      setSeenStories(existingSeen);

      if (!isRefresh) {
        const cached = loadSessionSetCache<GradedStory>('story_reader', activeLanguage.code, level);
        if (cached && Array.isArray(cached.sentences) && cached.sentences.length > 0) {
          setStory(cached);
          setError(null);
          setLoading(false);
          return;
        }
      }

      const {categoryFocus, variationSeed} = pickNextVarietyTheme(lastThemeRef.current);
      lastThemeRef.current = categoryFocus;

      stopReadAlong();
      setLoading(true);
      setError(null);
      setSelectedWord(null);
      setXpAwarded(false);

      try {
        const res = await apiFetch('/api/studio-story', {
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
          throw new Error(data.error || 'Could not generate a graded story.');
        }
        if (mountedRef.current) {
          const loaded = data as GradedStory;
          setStory(loaded);
          saveSessionSetCache('story_reader', activeLanguage.code, level, loaded);
          if (loaded.title) {
            setSeenStories(appendSeenItems('story_reader', activeLanguage.code, level, [loaded.title]));
          }
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Unable to load story.');
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [activeLanguage.code, activeLanguage.name, level, stopReadAlong],
  );

  useEffect(() => {
    mountedRef.current = true;
    stopReadAlong();
    setError(null);
    setSelectedWord(null);
    setXpAwarded(false);
    setSeenStories(loadSeenItems('story_reader', activeLanguage.code, level));
    const cached = loadSessionSetCache<GradedStory>('story_reader', activeLanguage.code, level);
    if (cached && Array.isArray(cached.sentences) && cached.sentences.length > 0) {
      setStory(cached);
    } else {
      setStory(null);
    }
    return () => {
      mountedRef.current = false;
      readingSequenceRef.current = false;
      stopSpeaking();
    };
  }, [activeLanguage.code, level, stopReadAlong]);

  const awardStoryXp = useCallback(
    (loadedStory: GradedStory) => {
      if (xpAwarded) return;
      setXpAwarded(true);
      onAwardXp(
        loadedStory.sentences.slice(0, 4).map((s) => s.text),
        20,
      );
    },
    [onAwardXp, xpAwarded],
  );

  const playSentenceAtIndex = useCallback(
    (loadedStory: GradedStory, index: number, continueAfter: boolean) => {
      const sentence = loadedStory.sentences[index];
      if (!sentence || !isSpeechSynthesisSupported()) {
        stopReadAlong();
        return;
      }

      setActiveSentenceIdx(index);
      const rate = getTierMetadata(activeLanguage.code, level).ttsRate;

      void speakPhrase(sentence.text, activeLanguage.code, {
        rate,
        voiceName,
        languageName: activeLanguage.name,
        onStart: () => {
          if (mountedRef.current) setActiveSentenceIdx(index);
        },
        onEnd: () => {
          if (!mountedRef.current) return;
          if (continueAfter && readingSequenceRef.current) {
            const nextIdx = index + 1;
            if (nextIdx < loadedStory.sentences.length) {
              playSentenceAtIndex(loadedStory, nextIdx, true);
            } else {
              readingSequenceRef.current = false;
              setIsReadingAll(false);
              setActiveSentenceIdx(null);
              awardStoryXp(loadedStory);
            }
          } else {
            setActiveSentenceIdx((curr) => (curr === index ? null : curr));
          }
        },
        onError: () => {
          if (!mountedRef.current) return;
          readingSequenceRef.current = false;
          setIsReadingAll(false);
          setActiveSentenceIdx(null);
        },
      });
    },
    [activeLanguage.code, activeLanguage.name, awardStoryXp, level, stopReadAlong, voiceName],
  );

  const handleToggleReadStory = () => {
    if (!story) return;
    if (isReadingAll) {
      stopReadAlong();
      return;
    }
    readingSequenceRef.current = true;
    setIsReadingAll(true);
    playSentenceAtIndex(story, 0, true);
  };

  return (
    <div className="space-y-5">
      {/* Controls Bar */}
      <div className="p-4 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!story || loading}
            onClick={handleToggleReadStory}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 transition-colors ${
              isReadingAll
                ? 'bg-rose-500 hover:bg-rose-400 text-white'
                : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm shadow-indigo-600/20'
            }`}
          >
            {isReadingAll ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-white" />}
            <span>{isReadingAll ? 'Stop Read-Along' : 'Read Story Aloud'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
              showGuide
                ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                : 'bg-stone-50 border-stone-200 text-stone-600'
            }`}
          >
            {showGuide ? `Hide ${activeLanguage.guideLabel}` : `Show ${activeLanguage.guideLabel}`}
          </button>

          <button
            type="button"
            onClick={() => setShowEnglish((v) => !v)}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
              showEnglish
                ? 'bg-stone-900 border-stone-900 text-white'
                : 'bg-stone-50 border-stone-200 text-stone-600'
            }`}
          >
            {showEnglish ? 'Hide Translations' : 'Show Translations'}
          </button>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadStory(Boolean(story))}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${loading ? 'animate-spin' : ''}`} />
          <span>
            {loading ? 'Generating fresh set...' : story ? 'New Story' : 'Generate Story'}
          </span>
        </button>
      </div>

      {error && story && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadStory(true)}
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
            Writing a fresh {level} {activeLanguage.name} scene...
          </p>
        </div>
      ) : error && !story ? (
        <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadStory(false)}
            className="px-4 py-2 rounded-xl bg-white border border-amber-200 text-xs font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      ) : !story ? (
        <div className="p-10 rounded-3xl bg-white border border-stone-200/90 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <BookOpen className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              Ready for a {level} {activeLanguage.name} Story
            </h3>
            <p className="text-xs text-stone-500 mt-1 max-w-md">
              Generate an interactive read-along story with tap-any-word translations, saved locally in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadStory(false)}
            className="min-h-[42px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Generate Story
          </button>
        </div>
      ) : story ? (
        <div className="space-y-5">
          {/* Story Card */}
          <div className="p-6 sm:p-8 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-100">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>
                    {story.setTitle || `Graded Story · ${level}`}
                    {seenStories.length > 0 && (
                      <span className="ml-1.5 text-stone-400 font-mono tabular-nums font-normal">
                        ({seenStories.length} stories)
                      </span>
                    )}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-stone-900 mt-1">{story.title}</h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  {story.setDescription || story.sceneContext}
                </p>
              </div>
              <span className="text-xs text-stone-400 shrink-0">Tap any word to translate & save</span>
            </div>

            <div className="space-y-3">
              {story.sentences.map((sentence, idx) => {
                const isActive = activeSentenceIdx === idx;
                const sentenceSaved = isSaved(sentence.text);

                return (
                  <div
                    key={sentence.id || idx}
                    className={`p-4 rounded-2xl border transition-all ${
                      isActive
                        ? 'bg-indigo-50/70 border-indigo-300 shadow-sm'
                        : 'bg-stone-50/60 border-stone-200/70 hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0 space-y-1.5">
                        {/* Tappable word tokens */}
                        <div className="text-base sm:text-lg font-semibold text-stone-900 leading-relaxed flex flex-wrap gap-x-1 gap-y-1">
                          {sentence.words && sentence.words.length > 0 ? (
                            sentence.words.map((token, wIdx) => {
                              const isPicked =
                                selectedWord?.token.surface === token.surface &&
                                selectedWord?.sentenceText === sentence.text;
                              return (
                                <button
                                  key={wIdx}
                                  type="button"
                                  onClick={() =>
                                    setSelectedWord({token, sentenceText: sentence.text})
                                  }
                                  className={`px-1 py-0.5 rounded-md transition-colors cursor-pointer ${
                                    isPicked
                                      ? 'bg-indigo-600 text-white'
                                      : 'hover:bg-indigo-100/80 hover:text-indigo-800'
                                  }`}
                                >
                                  {token.surface}
                                </button>
                              );
                            })
                          ) : (
                            <span>{sentence.text}</span>
                          )}
                        </div>

                        {showGuide && sentence.pronunciationGuide && (
                          <div className="text-xs font-mono text-indigo-600">
                            {sentence.pronunciationGuide}
                          </div>
                        )}

                        {showEnglish && sentence.englishTranslation && (
                          <div className="text-xs text-stone-500">{sentence.englishTranslation}</div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            readingSequenceRef.current = false;
                            setIsReadingAll(false);
                            playSentenceAtIndex(story, idx, false);
                          }}
                          title="Shadow-read this sentence"
                          aria-label="Shadow-read sentence"
                          className={`min-h-[36px] px-2.5 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-white hover:bg-stone-100 border-stone-200 text-indigo-600'
                          }`}
                        >
                          <Volume2 className="w-4 h-4" />
                          <span className="hidden sm:inline">{isActive ? 'Shadowing...' : 'Shadow'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={sentenceSaved}
                          onClick={() =>
                            onSaveMistake({
                              phrase: sentence.text,
                              pronunciationGuide: sentence.pronunciationGuide,
                              englishMeaning: sentence.englishTranslation,
                              note: `Story: ${story.title}`,
                              source: 'pronunciation',
                            })
                          }
                          aria-label="Save sentence"
                          className={`min-h-[36px] min-w-[36px] rounded-xl border flex items-center justify-center cursor-pointer disabled:cursor-default transition-colors ${
                            sentenceSaved
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-500'
                          }`}
                        >
                          {sentenceSaved ? (
                            <BookmarkCheck className="w-4 h-4" />
                          ) : (
                            <Bookmark className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Complete Action */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-stone-500">
                {xpAwarded ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Story completed · +20 XP earned</span>
                  </span>
                ) : (
                  <span>Finish reading or shadow the full story aloud to earn +20 XP.</span>
                )}
              </div>

              {!xpAwarded && (
                <button
                  type="button"
                  onClick={() => awardStoryXp(story)}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Zap className="w-4 h-4" />
                  <span>Mark Scene Complete (+20 XP)</span>
                </button>
              )}
            </div>
          </div>

          {/* Instant Tap-Word Translation & Shadow-Read Popover Card */}
          <AnimatePresence>
            {selectedWord && (
              <motion.div
                initial={{opacity: 0, y: 8}}
                animate={{opacity: 1, y: 0}}
                exit={{opacity: 0, y: 6}}
                className="p-5 rounded-2xl bg-white border border-indigo-200 shadow-[0_8px_28px_rgba(79,70,229,0.1)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-xl font-bold text-stone-900">
                      {selectedWord.token.surface}
                    </span>
                    <span className="text-xs font-mono text-indigo-600">
                      {selectedWord.token.reading}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-stone-800">
                    “{selectedWord.token.meaning}”
                  </div>
                  {selectedWord.token.note && (
                    <div className="text-xs text-stone-500">{selectedWord.token.note}</div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <AudioListenButton
                    text={selectedWord.token.surface}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    label="Hear Word"
                    size="sm"
                  />
                  <AudioListenButton
                    text={selectedWord.sentenceText}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    label="Shadow Sentence"
                    variant="primary"
                    size="sm"
                  />
                  <button
                    type="button"
                    disabled={isSaved(selectedWord.token.surface)}
                    onClick={() =>
                      onSaveMistake({
                        phrase: selectedWord.token.surface,
                        pronunciationGuide: selectedWord.token.reading,
                        englishMeaning: selectedWord.token.meaning,
                        note: selectedWord.token.note || `From story: ${story.title}`,
                        exampleSentence: selectedWord.sentenceText,
                        source: 'pronunciation',
                      })
                    }
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default ${
                      isSaved(selectedWord.token.surface)
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-700'
                    }`}
                  >
                    {isSaved(selectedWord.token.surface) ? (
                      <BookmarkCheck className="w-3.5 h-3.5" />
                    ) : (
                      <Bookmark className="w-3.5 h-3.5" />
                    )}
                    <span>{isSaved(selectedWord.token.surface) ? 'Saved' : 'Save Word'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedWord(null)}
                    aria-label="Close word popover"
                    className="min-h-[36px] min-w-[36px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-500 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : null}
    </div>
  );
}
