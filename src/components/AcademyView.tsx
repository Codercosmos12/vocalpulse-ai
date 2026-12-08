import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Ear,
  Grid2x2,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import {
  BATCHIM_RULES,
  ENGLISH_PHONICS_CARDS,
  HANGUL_FINALS,
  HANGUL_INITIALS,
  HANGUL_MEDIALS,
  HIRAGANA_ROWS,
  KATAKANA_ROWS,
  MANDARIN_TONE_GROUPS,
  PINYIN_INITIALS_TRAPS,
  composeHangulSyllable,
  type KanaGlyph,
} from '../data/academyData';
import {getAcademyTabConfig, getProficiencyLadder, getTierMetadata} from '../data/proficiency';
import type {
  AcademyCharacterItem,
  AcademyPack,
  LanguageOption,
  MistakeItem,
  ProficiencyLevel,
  VoicePersonaName,
} from '../types/language';
import {apiFetch} from '../utils/apiClient';
import {speakPhrase, stopSpeaking} from '../utils/speech';
import {
  appendSeenItems,
  loadSeenItems,
  loadSessionSetCache,
  pickNextVarietyTheme,
  saveSessionSetCache,
} from '../utils/storage';
import {AudioListenButton} from './AudioListenButton';

interface AcademyViewProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  onChangeLevel: (level: ProficiencyLevel) => void;
  voiceName: VoicePersonaName;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onAwardXp: (practicedPhrases: string[], xpReward: number) => void;
}

const HANGUL_QUICK_PRESETS: Array<{
  label: string;
  initIdx: number;
  medIdx: number;
  finIdx: number;
}> = [
  {label: '가 (ga)', initIdx: 0, medIdx: 0, finIdx: 0},
  {label: '나 (na)', initIdx: 2, medIdx: 0, finIdx: 0},
  {label: '다 (da)', initIdx: 3, medIdx: 0, finIdx: 0},
  {label: '한 (han)', initIdx: 18, medIdx: 0, finIdx: 4},
  {label: '글 (geul)', initIdx: 0, medIdx: 18, finIdx: 8},
];

export function AcademyView({
  activeLanguage,
  level,
  onChangeLevel,
  voiceName,
  savedPhrases,
  onSaveMistake,
  onAwardXp,
}: AcademyViewProps) {
  const academyConfig = useMemo(
    () => getAcademyTabConfig(activeLanguage.code, activeLanguage.name),
    [activeLanguage.code, activeLanguage.name],
  );
  const ladder = useMemo(
    () => getProficiencyLadder(activeLanguage.code),
    [activeLanguage.code],
  );
  const tierMeta = useMemo(
    () => getTierMetadata(activeLanguage.code, level),
    [activeLanguage.code, level],
  );

  // Dynamic AI pack (Kanji / Hanzi / Batchim / Script / Phonics + Interactive Quiz)
  const [pack, setPack] = useState<AcademyPack | null>(null);
  const [packLoading, setPackLoading] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);
  const [seenItems, setSeenItems] = useState<string[]>(() =>
    loadSeenItems(`academy_${academyConfig.kind}`, activeLanguage.code, level),
  );
  const lastThemeRef = useRef<string | undefined>(undefined);

  // Sub-tabs tailored per academy kind
  const [kanaSubTab, setKanaSubTab] = useState<'hiragana' | 'katakana' | 'kanji' | 'quiz'>('hiragana');
  const [selectedKana, setSelectedKana] = useState<KanaGlyph>(HIRAGANA_ROWS[0].glyphs[0]!);

  const [hangulSubTab, setHangulSubTab] = useState<'composer' | 'jamo' | 'batchim' | 'quiz'>('composer');
  const [initIdx, setInitIdx] = useState(0);
  const [medIdx, setMedIdx] = useState(0);
  const [finIdx, setFinIdx] = useState(0);

  const [mandarinSubTab, setMandarinSubTab] = useState<'tones' | 'initials' | 'hanzi' | 'quiz'>('tones');
  const [toneGroupIdx, setToneGroupIdx] = useState(0);
  const [blindToneIdx, setBlindToneIdx] = useState<number | null>(null);
  const [blindGuessIdx, setBlindGuessIdx] = useState<number | null>(null);

  const [genericSubTab, setGenericSubTab] = useState<'cards' | 'quiz'>('cards');

  // Shared 4-question Quiz State
  const [quizIdx, setQuizIdx] = useState(0);
  const [selectedQuizOpt, setSelectedQuizOpt] = useState<number | null>(null);
  const [quizChecked, setQuizChecked] = useState(false);
  const [quizCorrectCount, setQuizCorrectCount] = useState(0);
  const [quizDone, setQuizDone] = useState(false);
  const [quizXpAwarded, setQuizXpAwarded] = useState(false);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );
  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const fetchAcademyPack = useCallback(
    async (isRefresh = false) => {
      const tabKey = `academy_${academyConfig.kind}`;
      const existingSeen = loadSeenItems(tabKey, activeLanguage.code, level);
      setSeenItems(existingSeen);

      if (!isRefresh) {
        const cached = loadSessionSetCache<AcademyPack>(tabKey, activeLanguage.code, level);
        if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
          setPack(cached);
          setPackError(null);
          setPackLoading(false);
          return;
        }
      }

      const {categoryFocus, variationSeed} = pickNextVarietyTheme(lastThemeRef.current);
      lastThemeRef.current = categoryFocus;

      setPackLoading(true);
      setPackError(null);
      setQuizIdx(0);
      setSelectedQuizOpt(null);
      setQuizChecked(false);
      setQuizCorrectCount(0);
      setQuizDone(false);
      setQuizXpAwarded(false);

      try {
        const response = await apiFetch('/api/academy-items', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            languageName: activeLanguage.name,
            languageCode: activeLanguage.code,
            level,
            academyKind: academyConfig.kind,
            excludeItems: isRefresh ? existingSeen : [],
            isRefresh,
            categoryFocus,
            variationSeed,
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Could not load writing & sound lab cards.');
        }
        const loaded = data as AcademyPack;
        setPack(loaded);
        saveSessionSetCache(tabKey, activeLanguage.code, level, loaded);
        const generatedTokens = (loaded.items ?? [])
          .map((item) => item.symbol || item.exampleWord)
          .filter(Boolean);
        if (generatedTokens.length > 0) {
          setSeenItems(appendSeenItems(tabKey, activeLanguage.code, level, generatedTokens));
        }
      } catch (err) {
        setPackError(err instanceof Error ? err.message : 'Unable to load academy module.');
      } finally {
        setPackLoading(false);
      }
    },
    [academyConfig.kind, activeLanguage.code, activeLanguage.name, level],
  );

  useEffect(() => {
    stopSpeaking();
    setKanaSubTab('hiragana');
    setHangulSubTab('composer');
    setMandarinSubTab('tones');
    setGenericSubTab('cards');
    setBlindToneIdx(null);
    setBlindGuessIdx(null);
    setPackError(null);

    const tabKey = `academy_${academyConfig.kind}`;
    setSeenItems(loadSeenItems(tabKey, activeLanguage.code, level));
    const cached = loadSessionSetCache<AcademyPack>(tabKey, activeLanguage.code, level);
    if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
      setPack(cached);
    } else {
      setPack(null);
    }
    return () => {
      stopSpeaking();
    };
  }, [academyConfig.kind, activeLanguage.code, level]);

  const playSound = (text: string, slow = false) => {
    if (!text.trim()) return;
    void speakPhrase(text, activeLanguage.code, {
      rate: slow ? Math.max(0.72, tierMeta.ttsRate - 0.16) : tierMeta.ttsRate,
      voiceName,
      languageName: activeLanguage.name,
    });
  };

  const composedHangul = useMemo(
    () => composeHangulSyllable(initIdx, medIdx, finIdx),
    [finIdx, initIdx, medIdx],
  );

  const activeToneGroup = MANDARIN_TONE_GROUPS[toneGroupIdx] ?? MANDARIN_TONE_GROUPS[0];

  const handleStartBlindToneTest = () => {
    const randomIdx = Math.floor(Math.random() * activeToneGroup.tones.length);
    setBlindToneIdx(randomIdx);
    setBlindGuessIdx(null);
    const chosen = activeToneGroup.tones[randomIdx];
    if (chosen) playSound(chosen.hanzi);
  };

  const handleSaveAcademyItem = (item: AcademyCharacterItem) => {
    onSaveMistake({
      phrase: item.exampleWord || item.symbol,
      pronunciationGuide: item.exampleReading || item.reading,
      englishMeaning: item.exampleMeaning || item.meaningOrRule,
      note: `${item.categoryTag}: ${item.meaningOrRule} · ${item.strokeOrArticulationTip}`,
      exampleSentence: item.exampleWord,
      examplePronunciation: item.exampleReading,
      exampleMeaning: item.exampleMeaning,
      source: 'pronunciation',
    });
  };

  const renderQuizPanel = () => {
    if (packLoading) {
      return (
        <div className="p-12 rounded-2xl bg-white border border-stone-200 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
          <p className="text-sm text-stone-600 mt-3">
            Building {tierMeta.shortLabel} audio &amp; reading quiz...
          </p>
        </div>
      );
    }

    if (packError) {
      return (
        <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{packError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchAcademyPack(Boolean(pack))}
            className="px-4 py-2 rounded-xl bg-white border border-amber-200 text-xs font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      );
    }

    if (!pack || pack.quizQuestions.length === 0) {
      return (
        <div className="p-8 rounded-2xl bg-white border border-stone-200/90 text-center space-y-4">
          <div className="w-11 h-11 mx-auto rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              {tierMeta.shortLabel} Sound &amp; Recognition Quiz
            </h3>
            <p className="text-xs text-stone-500 mt-1 max-w-md mx-auto">
              Generate a fresh set of 6 study cards and a 3-question audio quiz saved right in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchAcademyPack(false)}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Generate Study Cards &amp; Quiz
          </button>
        </div>
      );
    }

    if (quizDone) {
      return (
        <div className="p-8 rounded-2xl bg-white border border-stone-200/90 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-stone-900">Academy Check Complete</h3>
            <p className="text-sm text-stone-500 mt-1">
              Score: <strong className="text-stone-900">{quizCorrectCount}/{pack.quizQuestions.length}</strong> · +15 XP awarded
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setQuizIdx(0);
              setSelectedQuizOpt(null);
              setQuizChecked(false);
              setQuizCorrectCount(0);
              setQuizDone(false);
              setQuizXpAwarded(false);
            }}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
          >
            Practice Quiz Again
          </button>
        </div>
      );
    }

    const q = pack.quizQuestions[quizIdx];
    return (
      <div className="p-6 rounded-2xl bg-white border border-stone-200/90 shadow-[0_2px_12px_rgba(28,25,23,0.03)] space-y-5">
        <div className="flex items-center justify-between text-xs text-stone-500">
          <span className="font-semibold text-indigo-600">
            Sound &amp; Recognition Check · {tierMeta.shortLabel}
          </span>
          <span className="font-mono tabular-nums">
            {quizIdx + 1}/{pack.quizQuestions.length}
          </span>
        </div>

        <div className="p-4 rounded-xl bg-stone-50 border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-stone-900">{q.prompt}</h3>
            <div className="text-sm font-mono text-indigo-600 mt-1">{q.displayHint}</div>
          </div>
          <AudioListenButton
            text={q.audioText}
            langCode={activeLanguage.code}
            languageName={activeLanguage.name}
            voiceName={voiceName}
            label="Play Audio"
            variant="primary"
            size="sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {q.options.map((opt, idx) => {
            const isSelected = selectedQuizOpt === idx;
            const isCorrect = idx === q.correctOptionIndex;
            let styleClass = 'bg-white hover:bg-stone-50 border-stone-200 text-stone-800';
            if (!quizChecked && isSelected) {
              styleClass = 'bg-indigo-50 border-indigo-500 text-stone-900';
            } else if (quizChecked) {
              if (isCorrect) styleClass = 'bg-emerald-50 border-emerald-300 text-emerald-900';
              else if (isSelected) styleClass = 'bg-rose-50 border-rose-300 text-rose-900';
              else styleClass = 'bg-stone-50 border-stone-200/60 text-stone-400';
            }

            return (
              <button
                key={idx}
                type="button"
                disabled={quizChecked}
                onClick={() => setSelectedQuizOpt(idx)}
                className={`min-h-[48px] px-4 py-2.5 rounded-xl border text-left text-sm font-medium flex items-center justify-between gap-2 cursor-pointer disabled:cursor-default transition-colors ${styleClass}`}
              >
                <span>{opt}</span>
                {quizChecked && isCorrect && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
              </button>
            );
          })}
        </div>

        {quizChecked && (
          <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 text-xs text-stone-600">
            {q.explanation}
          </div>
        )}

        <div className="flex justify-end">
          {!quizChecked ? (
            <button
              type="button"
              disabled={selectedQuizOpt === null}
              onClick={() => {
                if (selectedQuizOpt === null) return;
                setQuizChecked(true);
                if (selectedQuizOpt === q.correctOptionIndex) {
                  setQuizCorrectCount((c) => c + 1);
                }
              }}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold cursor-pointer disabled:cursor-not-allowed"
            >
              Check Answer
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (quizIdx + 1 < pack.quizQuestions.length) {
                  setQuizIdx((i) => i + 1);
                  setSelectedQuizOpt(null);
                  setQuizChecked(false);
                } else {
                  if (!quizXpAwarded) {
                    setQuizXpAwarded(true);
                    onAwardXp(
                      pack.quizQuestions.map((item) => item.audioText).slice(0, 4),
                      15,
                    );
                  }
                  setQuizDone(true);
                }
              }}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
            >
              {quizIdx + 1 < pack.quizQuestions.length ? 'Next Question' : 'Finish & Claim +15 XP'}
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderCharacterCardsPanel = (badgeLabel: string) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-stone-900">
            {pack?.setTitle ?? pack?.headline ?? `${badgeLabel} · ${tierMeta.fullLabel}`}
          </h2>
          <p className="text-xs text-stone-500 mt-0.5">
            {pack?.setDescription ??
              pack?.overview ??
              'Tap audio to hear authentic Gemini human pronunciation.'}
            {seenItems.length > 0 && (
              <span className="ml-2 text-stone-400 font-mono tabular-nums">
                ({seenItems.length} practiced)
              </span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchAcademyPack(Boolean(pack))}
          disabled={packLoading}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-stone-50 border border-stone-200 text-xs font-semibold text-indigo-600 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${packLoading ? 'animate-spin' : ''}`} />
          <span>{packLoading ? 'Generating fresh set...' : pack ? 'New Set' : 'Generate Set'}</span>
        </button>
      </div>

      {packError && pack && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{packError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchAcademyPack(true)}
            disabled={packLoading}
            className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      )}

      {packLoading ? (
        <div className="p-12 rounded-2xl bg-white border border-stone-200 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
          <p className="text-sm text-stone-600 mt-3">
            Generating fresh {tierMeta.shortLabel} {activeLanguage.name} cards...
          </p>
        </div>
      ) : packError && !pack ? (
        <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{packError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchAcademyPack(false)}
            className="px-4 py-2 rounded-xl bg-white border border-amber-200 font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      ) : !pack ? (
        <div className="p-8 rounded-2xl bg-white border border-stone-200/90 text-center space-y-4">
          <div className="w-11 h-11 mx-auto rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              Ready for {tierMeta.shortLabel} {badgeLabel} Cards
            </h3>
            <p className="text-xs text-stone-500 mt-1 max-w-md mx-auto">
              Generate 6 study cards tailored to {tierMeta.fullLabel}. Once created, they stay saved offline in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchAcademyPack(false)}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Generate Study Cards
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(pack?.items ?? []).map((item) => {
            const targetKey = item.exampleWord || item.symbol;
            const saved = isSaved(targetKey);
            return (
              <div
                key={item.id}
                className="p-5 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-semibold text-indigo-600">
                        {item.categoryTag}
                      </div>
                      <div className="text-2xl font-bold text-stone-900 mt-0.5">{item.symbol}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-mono font-semibold text-indigo-600">
                        {item.reading}
                      </div>
                      {item.secondaryReading && (
                        <div className="text-[11px] font-mono text-stone-500 mt-0.5">
                          {item.secondaryReading}
                        </div>
                      )}
                    </div>
                  </div>

                  <p className="text-sm font-medium text-stone-800">{item.meaningOrRule}</p>
                  <p className="text-xs text-stone-500 leading-relaxed">
                    {item.strokeOrArticulationTip}
                  </p>

                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/80">
                    <div className="text-sm font-semibold text-stone-900">{item.exampleWord}</div>
                    <div className="text-xs font-mono text-indigo-600 mt-0.5">
                      {item.exampleReading}
                    </div>
                    <div className="text-xs text-stone-500 mt-0.5">{item.exampleMeaning}</div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-stone-100">
                  <AudioListenButton
                    text={item.exampleWord || item.symbol}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    label="Listen"
                    variant="primary"
                    size="sm"
                  />

                  <button
                    type="button"
                    disabled={saved}
                    onClick={() => handleSaveAcademyItem(item)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default ${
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
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-7">
      {/* Header + Tier Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-600">
            {activeLanguage.name} · {activeLanguage.nativeName} · {tierMeta.fullLabel}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight mt-1 text-balance">
            {academyConfig.title}
          </h1>
          <p className="text-sm text-stone-500 mt-1.5 max-w-2xl">{academyConfig.subtitle}</p>
        </div>

        <div
          role="group"
          aria-label="Official proficiency tier"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-stone-100 border border-stone-200/80 shrink-0 self-start lg:self-auto"
        >
          {ladder.tiers.map((t) => {
            const active = t.id === level;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeLevel(t.id)}
                title={t.description}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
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
      </div>

      {/* 1. JAPANESE: KANA & KANJI ACADEMY */}
      {academyConfig.kind === 'kana_kanji' && (
        <div className="space-y-6">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200/80">
            {[
              {id: 'hiragana' as const, label: 'Hiragana Chart', icon: Grid2x2},
              {id: 'katakana' as const, label: 'Katakana Chart', icon: Grid2x2},
              {id: 'kanji' as const, label: `${tierMeta.shortLabel} Kanji Cards`, icon: Layers},
              {id: 'quiz' as const, label: 'Audio Quiz (+15 XP)', icon: Zap},
            ].map((tab) => {
              const Icon = tab.icon;
              const active = kanaSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setKanaSubTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                    active
                      ? 'bg-white text-indigo-600 shadow-sm'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {(kanaSubTab === 'hiragana' || kanaSubTab === 'katakana') && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 p-5 rounded-2xl bg-white border border-stone-200/90 space-y-2.5">
                {(kanaSubTab === 'hiragana' ? HIRAGANA_ROWS : KATAKANA_ROWS).map((row) => (
                  <div key={row.rowLabel} className="grid grid-cols-6 gap-2 items-center">
                    <span className="text-[11px] font-mono text-stone-400 font-semibold">
                      {row.rowLabel}
                    </span>
                    {row.glyphs.map((glyph, idx) =>
                      glyph ? (
                        <button
                          key={glyph.kana}
                          type="button"
                          onClick={() => {
                            setSelectedKana(glyph);
                            playSound(glyph.kana.split(' / ')[0] ?? glyph.kana);
                          }}
                          className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                            selectedKana.kana === glyph.kana
                              ? 'bg-indigo-50 border-indigo-400 shadow-sm'
                              : 'bg-stone-50/70 hover:bg-white border-stone-200/80 hover:border-indigo-300'
                          }`}
                        >
                          <div className="text-xl font-bold text-stone-900">{glyph.kana}</div>
                          <div className="text-[11px] font-mono text-indigo-600 mt-0.5">
                            {glyph.romaji}
                          </div>
                        </button>
                      ) : (
                        <div key={idx} />
                      ),
                    )}
                  </div>
                ))}
              </div>

              <div className="lg:col-span-4 p-6 rounded-2xl bg-white border border-stone-200/90 shadow-[0_2px_12px_rgba(28,25,23,0.03)] space-y-4">
                <div className="text-xs font-semibold text-indigo-600">Selected Character</div>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-5xl font-bold text-stone-900">{selectedKana.kana}</div>
                    <div className="text-base font-mono font-semibold text-indigo-600 mt-2">
                      Romaji: {selectedKana.romaji}
                    </div>
                  </div>
                  <AudioListenButton
                    text={selectedKana.kana.split(' / ')[0] ?? selectedKana.kana}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    label="Hear Sound"
                    variant="primary"
                  />
                </div>
                <div className="p-4 rounded-xl bg-stone-50 border border-stone-200/80">
                  <div className="text-xs font-semibold text-stone-700">Memory Hook</div>
                  <p className="text-sm text-stone-600 mt-1 leading-relaxed">
                    {selectedKana.mnemonic}
                  </p>
                </div>
              </div>
            </div>
          )}

          {kanaSubTab === 'kanji' && renderCharacterCardsPanel('JLPT Kanji')}
          {kanaSubTab === 'quiz' && renderQuizPanel()}
        </div>
      )}

      {/* 2. KOREAN: HANGUL & SYLLABLE LAB */}
      {academyConfig.kind === 'hangul' && (
        <div className="space-y-6">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200/80">
            {[
              {id: 'composer' as const, label: 'Live Syllable Builder', icon: Sparkles},
              {id: 'jamo' as const, label: 'Consonants & Vowels', icon: Grid2x2},
              {id: 'batchim' as const, label: 'Batchim & Rules', icon: Layers},
              {id: 'quiz' as const, label: 'Sound Quiz (+15 XP)', icon: Zap},
            ].map((tab) => {
              const Icon = tab.icon;
              const active = hangulSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHangulSubTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                    active
                      ? 'bg-white text-indigo-600 shadow-sm'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {hangulSubTab === 'composer' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 p-6 rounded-2xl bg-white border border-stone-200/90 shadow-[0_2px_12px_rgba(28,25,23,0.03)] space-y-5 text-center">
                <div className="text-xs font-semibold text-indigo-600">
                  Live Unicode Hangul Syllable Block
                </div>
                <motion.div
                  key={composedHangul.syllable}
                  initial={{scale: 0.94, opacity: 0.7}}
                  animate={{scale: 1, opacity: 1}}
                  className="w-36 h-36 mx-auto rounded-3xl bg-stone-50 border-2 border-indigo-200 flex items-center justify-center text-7xl font-bold text-stone-900"
                >
                  {composedHangul.syllable}
                </motion.div>

                <div>
                  <div className="text-lg font-mono font-bold text-indigo-600">
                    [{composedHangul.romanization}]
                  </div>
                  <div className="text-xs text-stone-500 mt-1">
                    {HANGUL_INITIALS[initIdx]?.jamo} + {HANGUL_MEDIALS[medIdx]?.jamo}
                    {finIdx > 0
                      ? ` + ${HANGUL_FINALS.find((f) => f.index === finIdx)?.jamo}`
                      : ''}
                  </div>
                </div>

                <div className="flex justify-center gap-2">
                  <AudioListenButton
                    text={composedHangul.syllable}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    label="Speak Block"
                    variant="primary"
                  />
                </div>

                <div className="pt-3 border-t border-stone-100 space-y-2 text-left">
                  <div className="text-xs font-semibold text-stone-500">Quick Presets</div>
                  <div className="flex flex-wrap gap-1.5">
                    {HANGUL_QUICK_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setInitIdx(preset.initIdx);
                          setMedIdx(preset.medIdx);
                          setFinIdx(preset.finIdx);
                          const built = composeHangulSyllable(
                            preset.initIdx,
                            preset.medIdx,
                            preset.finIdx,
                          );
                          playSound(built.syllable);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-stone-50 hover:bg-indigo-50 border border-stone-200 hover:border-indigo-300 text-xs font-semibold text-stone-800 cursor-pointer transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 space-y-4">
                <div className="p-4 rounded-2xl bg-white border border-stone-200/90 space-y-2.5">
                  <div className="text-xs font-semibold text-stone-700">
                    1. Initial Consonant (Choseong)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {HANGUL_INITIALS.map((item, idx) => (
                      <button
                        key={item.jamo}
                        type="button"
                        onClick={() => setInitIdx(idx)}
                        className={`min-w-[44px] px-2.5 py-2 rounded-xl border text-center cursor-pointer transition-colors ${
                          initIdx === idx
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-stone-50 hover:bg-white border-stone-200 text-stone-800'
                        }`}
                      >
                        <div className="text-base font-bold leading-none">{item.jamo}</div>
                        <div className="text-[10px] font-mono mt-1 opacity-80">{item.romaji}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-stone-200/90 space-y-2.5">
                  <div className="text-xs font-semibold text-stone-700">2. Vowel (Jungseong)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {HANGUL_MEDIALS.map((item, idx) => (
                      <button
                        key={item.jamo}
                        type="button"
                        onClick={() => setMedIdx(idx)}
                        className={`min-w-[44px] px-2.5 py-2 rounded-xl border text-center cursor-pointer transition-colors ${
                          medIdx === idx
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-stone-50 hover:bg-white border-stone-200 text-stone-800'
                        }`}
                      >
                        <div className="text-base font-bold leading-none">{item.jamo}</div>
                        <div className="text-[10px] font-mono mt-1 opacity-80">{item.romaji}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-stone-200/90 space-y-2.5">
                  <div className="text-xs font-semibold text-stone-700">
                    3. Final Batchim (Jongseong)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {HANGUL_FINALS.map((item) => (
                      <button
                        key={item.index}
                        type="button"
                        onClick={() => setFinIdx(item.index)}
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                          finIdx === item.index
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : 'bg-stone-50 hover:bg-white border-stone-200 text-stone-800'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {hangulSubTab === 'jamo' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-5 rounded-2xl bg-white border border-stone-200/90 space-y-3">
                <h2 className="text-sm font-bold text-stone-900">19 Consonants (Tap to hear)</h2>
                <div className="grid grid-cols-2 gap-2">
                  {HANGUL_INITIALS.map((c) => (
                    <button
                      key={c.jamo}
                      type="button"
                      onClick={() => playSound(`${c.jamo}아`)}
                      className="p-3 rounded-xl bg-stone-50 hover:bg-indigo-50/70 border border-stone-200/80 text-left cursor-pointer transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-lg font-bold text-stone-900">{c.jamo}</span>
                        <span className="text-xs font-mono text-indigo-600 font-semibold">
                          {c.romaji}
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-500 mt-1">{c.tip}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white border border-stone-200/90 space-y-3">
                <h2 className="text-sm font-bold text-stone-900">21 Vowels (Tap to hear)</h2>
                <div className="grid grid-cols-2 gap-2">
                  {HANGUL_MEDIALS.map((v) => (
                    <button
                      key={v.jamo}
                      type="button"
                      onClick={() => playSound(String.fromCharCode(0xac00 + 11 * 588 + HANGUL_MEDIALS.indexOf(v) * 28))}
                      className="p-3 rounded-xl bg-stone-50 hover:bg-indigo-50/70 border border-stone-200/80 text-left cursor-pointer transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-lg font-bold text-stone-900">{v.jamo}</span>
                        <span className="text-xs font-mono text-indigo-600 font-semibold">
                          {v.romaji}
                        </span>
                      </div>
                      <div className="text-[11px] text-stone-500 mt-1">{v.tip}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {hangulSubTab === 'batchim' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {BATCHIM_RULES.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-5 rounded-2xl bg-white border border-stone-200/90 space-y-3"
                  >
                    <div className="text-sm font-bold text-stone-900">{rule.title}</div>
                    <p className="text-xs text-stone-600 leading-relaxed">{rule.rule}</p>
                    <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/80 space-y-1">
                      <div className="text-base font-bold text-stone-900">{rule.exampleWord}</div>
                      <div className="text-xs font-mono text-indigo-600">{rule.spelledSound}</div>
                      <div className="text-xs text-stone-500">{rule.meaning}</div>
                    </div>
                    <AudioListenButton
                      text={rule.exampleWord.split(' / ')[0] ?? rule.exampleWord}
                      langCode={activeLanguage.code}
                      languageName={activeLanguage.name}
                      voiceName={voiceName}
                      size="sm"
                    />
                  </div>
                ))}
              </div>
              {renderCharacterCardsPanel('TOPIK Hangul Sound Rules')}
            </div>
          )}

          {hangulSubTab === 'quiz' && renderQuizPanel()}
        </div>
      )}

      {/* 3. MANDARIN: PINYIN, 4 TONES + NEUTRAL & HANZI LAB */}
      {academyConfig.kind === 'pinyin_hanzi' && (
        <div className="space-y-6">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200/80">
            {[
              {id: 'tones' as const, label: '4-Tone + Neutral Trainer', icon: Volume2},
              {id: 'initials' as const, label: 'Initials & Finals', icon: Grid2x2},
              {id: 'hanzi' as const, label: `${tierMeta.shortLabel} Hanzi & Radicals`, icon: Layers},
              {id: 'quiz' as const, label: 'Tone & Hanzi Quiz (+15 XP)', icon: Zap},
            ].map((tab) => {
              const Icon = tab.icon;
              const active = mandarinSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMandarinSubTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                    active
                      ? 'bg-white text-indigo-600 shadow-sm'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {mandarinSubTab === 'tones' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-stone-200">
                  {MANDARIN_TONE_GROUPS.map((g, idx) => (
                    <button
                      key={g.baseSound}
                      type="button"
                      onClick={() => {
                        setToneGroupIdx(idx);
                        setBlindToneIdx(null);
                        setBlindGuessIdx(null);
                      }}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        toneGroupIdx === idx
                          ? 'bg-indigo-600 text-white'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      {g.baseSound}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleStartBlindToneTest}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Ear className="w-4 h-4 text-indigo-300" />
                  <span>Blind Tone Ear Test</span>
                </button>
              </div>

              {blindToneIdx !== null && (
                <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-indigo-800">
                      Listen &amp; tap which tone you heard for &ldquo;{activeToneGroup.baseSound}&rdquo;:
                    </span>
                    <button
                      type="button"
                      onClick={() => playSound(activeToneGroup.tones[blindToneIdx]?.hanzi ?? '')}
                      className="px-3 py-1.5 rounded-lg bg-white border border-indigo-200 text-xs font-semibold text-indigo-700 cursor-pointer"
                    >
                      Replay Tone
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {activeToneGroup.tones.map((t, idx) => {
                      const guessed = blindGuessIdx === idx;
                      const isAnswer = blindToneIdx === idx;
                      let cls = 'bg-white border-stone-200 text-stone-800 hover:border-indigo-400';
                      if (blindGuessIdx !== null) {
                        if (isAnswer) cls = 'bg-emerald-50 border-emerald-400 text-emerald-900';
                        else if (guessed) cls = 'bg-rose-50 border-rose-300 text-rose-900';
                      }
                      return (
                        <button
                          key={t.toneNumber}
                          type="button"
                          onClick={() => setBlindGuessIdx(idx)}
                          className={`px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${cls}`}
                        >
                          {t.toneName} ({t.pinyin})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {activeToneGroup.tones.map((tone) => (
                  <div
                    key={tone.toneNumber}
                    className="p-4 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="text-[11px] font-semibold text-indigo-600">
                        {tone.toneName}
                      </div>
                      <div className="text-3xl font-bold text-stone-900 mt-1">{tone.hanzi}</div>
                      <div className="text-base font-mono font-bold text-indigo-600 mt-1">
                        {tone.pinyin}
                      </div>
                      <div className="text-xs text-stone-500 mt-1">{tone.meaning}</div>
                      <div className="text-[11px] font-mono text-stone-400 mt-1">
                        {tone.contourText}
                      </div>
                    </div>

                    <AudioListenButton
                      text={tone.hanzi}
                      langCode={activeLanguage.code}
                      languageName={activeLanguage.name}
                      voiceName={voiceName}
                      label="Hear Tone"
                      size="sm"
                      variant="primary"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {mandarinSubTab === 'initials' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {PINYIN_INITIALS_TRAPS.map((item) => (
                <div
                  key={item.symbol}
                  className="p-5 rounded-2xl bg-white border border-stone-200/90 space-y-2.5"
                >
                  <div className="text-xl font-mono font-bold text-indigo-600">{item.symbol}</div>
                  <p className="text-xs text-stone-600 leading-relaxed">{item.soundTip}</p>
                  <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/80 text-sm font-semibold text-stone-900">
                    {item.example}
                  </div>
                  <AudioListenButton
                    text={item.example.split(' ')[1] ?? item.example}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    size="sm"
                  />
                </div>
              ))}
            </div>
          )}

          {mandarinSubTab === 'hanzi' && renderCharacterCardsPanel('HSK Hanzi')}
          {mandarinSubTab === 'quiz' && renderQuizPanel()}
        </div>
      )}

      {/* 4. ENGLISH / LATIN PHONICS OR NON-LATIN SCRIPT & ALPHABET */}
      {(academyConfig.kind === 'phonics' || academyConfig.kind === 'script_alphabet') && (
        <div className="space-y-6">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200/80">
            <button
              type="button"
              onClick={() => setGenericSubTab('cards')}
              className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                genericSubTab === 'cards'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>
                {academyConfig.kind === 'phonics'
                  ? 'Connected Speech & Phonics'
                  : `${activeLanguage.name} Script Cards`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setGenericSubTab('quiz')}
              className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                genericSubTab === 'quiz'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Sound Check (+15 XP)</span>
            </button>
          </div>

          {genericSubTab === 'cards' && (
            <div className="space-y-6">
              {activeLanguage.code.startsWith('en') && (
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-stone-500">
                    Core English Sound Foundations
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {ENGLISH_PHONICS_CARDS.map((card) => {
                      const saved = isSaved(card.exampleWord);
                      return (
                        <div
                          key={card.id}
                          className="p-4 rounded-2xl bg-white border border-stone-200/90 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold text-indigo-600">
                              {card.categoryTag}
                            </div>
                            <div className="text-base font-bold text-stone-900">{card.symbol}</div>
                            <div className="text-xs font-mono text-stone-500">{card.reading}</div>
                            <p className="text-xs text-stone-600 leading-relaxed">
                              {card.meaningOrRule}
                            </p>
                            <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200/70 text-xs font-medium text-stone-800">
                              {card.exampleWord}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <AudioListenButton
                              text={card.exampleWord}
                              langCode={activeLanguage.code}
                              languageName={activeLanguage.name}
                              voiceName={voiceName}
                              size="sm"
                              variant="primary"
                            />
                            <button
                              type="button"
                              disabled={saved}
                              onClick={() => handleSaveAcademyItem(card)}
                              className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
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
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {renderCharacterCardsPanel(
                academyConfig.kind === 'phonics'
                  ? `${activeLanguage.name} Phonics`
                  : `${activeLanguage.name} Script`,
              )}
            </div>
          )}

          {genericSubTab === 'quiz' && renderQuizPanel()}
        </div>
      )}
    </div>
  );
}
