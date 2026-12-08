import {useMemo, useState, type FormEvent} from 'react';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  Circle,
  Download,
  Flame,
  Layers,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import type {
  EnrichedPhraseResult,
  FlashcardSource,
  LanguageOption,
  MistakeItem,
  ProficiencyLevel,
  ReviewRating,
  VoicePersonaName,
} from '../types/language';
import {apiFetch} from '../utils/apiClient';
import {getLast7DaysReviewSummary, getLocalDateString, isCardDueToday} from '../utils/storage';
import {AudioListenButton} from './AudioListenButton';
import {FlashcardReviewModal} from './FlashcardReviewModal';

interface MistakeBankViewProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  voiceName: VoicePersonaName;
  streak: number;
  xp: number;
  items: MistakeItem[];
  reviewHistory?: Record<string, number>;
  onAddItem: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onToggleMastered: (id: string) => void;
  onRateCard: (id: string, rating: ReviewRating) => void;
  onCompleteReviewSession: (reviewedPhrases: string[], xpReward: number) => void;
  onDeleteItem: (id: string) => void;
  onGoToDailyPath: () => void;
}

type BankFilter = 'all' | 'review' | 'mastered';

const SOURCE_NAMES: Record<FlashcardSource, string> = {
  voice_friend: 'Voice Friend',
  pronunciation: 'Pronunciation Lab',
  daily_path: 'Daily Path',
  custom: 'Custom Phrase',
};

function formatScheduleHint(item: MistakeItem): string {
  if (isCardDueToday(item)) {
    return item.reviewCount && item.reviewCount > 0 ? 'Due for review' : 'Due today';
  }
  if (item.nextReviewAt) {
    const diffMs = Date.parse(item.nextReviewAt) - Date.now();
    const diffDays = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    return item.mastered ? `Mastered · ${diffDays}d` : `Review in ${diffDays}d`;
  }
  return item.mastered ? 'Mastered' : 'Due today';
}

export function MistakeBankView({
  activeLanguage,
  level,
  voiceName,
  streak,
  xp,
  items,
  reviewHistory,
  onAddItem,
  onToggleMastered,
  onRateCard,
  onCompleteReviewSession,
  onDeleteItem,
  onGoToDailyPath,
}: MistakeBankViewProps) {
  const [filter, setFilter] = useState<BankFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // + Add Custom Phrase state
  const [showAddForm, setShowAddForm] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [enrichLoading, setEnrichLoading] = useState(false);
  const [enrichError, setEnrichError] = useState<string | null>(null);

  const [originalPhrase, setOriginalPhrase] = useState('');
  const [phrase, setPhrase] = useState('');
  const [pronunciationGuide, setPronunciationGuide] = useState('');
  const [englishMeaning, setEnglishMeaning] = useState('');
  const [note, setNote] = useState('');
  const [exampleSentence, setExampleSentence] = useState('');
  const [examplePronunciation, setExamplePronunciation] = useState('');
  const [exampleMeaning, setExampleMeaning] = useState('');

  // 3D Flashcard Review Modal state
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewDeck, setReviewDeck] = useState<MistakeItem[]>([]);

  const dueItems = useMemo(() => items.filter((item) => isCardDueToday(item)), [items]);
  const masteredCount = useMemo(() => items.filter((i) => i.mastered).length, [items]);
  const weeklySummary = useMemo(() => getLast7DaysReviewSummary(reviewHistory), [reviewHistory]);

  const filteredItems = useMemo(() => {
    const base =
      filter === 'review'
        ? items.filter((item) => isCardDueToday(item))
        : filter === 'mastered'
          ? items.filter((item) => item.mastered)
          : items;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;

    return base.filter((item) => {
      return (
        item.phrase.toLowerCase().includes(q) ||
        item.pronunciationGuide.toLowerCase().includes(q) ||
        item.englishMeaning.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q) ||
        (item.originalPhrase?.toLowerCase().includes(q) ?? false) ||
        (item.exampleSentence?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [filter, items, searchQuery]);

  const resetAddForm = () => {
    setAiInput('');
    setEnrichError(null);
    setOriginalPhrase('');
    setPhrase('');
    setPronunciationGuide('');
    setEnglishMeaning('');
    setNote('');
    setExampleSentence('');
    setExamplePronunciation('');
    setExampleMeaning('');
  };

  const handleAutoFillWithAi = async () => {
    const cleanInput = aiInput.trim();
    if (!cleanInput || enrichLoading) return;

    setEnrichLoading(true);
    setEnrichError(null);

    try {
      const response = await apiFetch('/api/enrich-phrase', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          languageCode: activeLanguage.code,
          level,
          inputPhrase: cleanInput,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Could not auto-fill phrase right now.');
      }

      const enriched = data as EnrichedPhraseResult;
      setOriginalPhrase(enriched.originalInput || cleanInput);
      setPhrase(enriched.naturalPhrase || '');
      setPronunciationGuide(enriched.pronunciationGuide || '');
      setEnglishMeaning(enriched.englishMeaning || '');
      setNote(enriched.whyNatural || '');
      setExampleSentence(enriched.exampleSentence || '');
      setExamplePronunciation(enriched.examplePronunciation || '');
      setExampleMeaning(enriched.exampleMeaning || '');
    } catch (err) {
      console.error('[VocalPulse MistakeBank Enrich]', err);
      setEnrichError(err instanceof Error ? err.message : 'Unable to auto-fill phrase.');
    } finally {
      setEnrichLoading(false);
    }
  };

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!phrase.trim() || !englishMeaning.trim()) return;

    onAddItem({
      phrase: phrase.trim(),
      pronunciationGuide: pronunciationGuide.trim() || 'Self-noted pronunciation',
      englishMeaning: englishMeaning.trim(),
      note: note.trim(),
      originalPhrase: originalPhrase.trim() || aiInput.trim() || undefined,
      exampleSentence: exampleSentence.trim() || undefined,
      examplePronunciation: examplePronunciation.trim() || undefined,
      exampleMeaning: exampleMeaning.trim() || undefined,
      source: 'custom',
    });

    resetAddForm();
    setShowAddForm(false);
  };

  const handleStartReviewSession = () => {
    if (items.length === 0) return;
    const deck = dueItems.length > 0 ? dueItems : items;
    setReviewDeck(deck);
    setReviewOpen(true);
  };

  const handleExportDeck = () => {
    const payload = {
      app: 'VocalPulse AI',
      exportedAt: new Date().toISOString(),
      language: {
        code: activeLanguage.code,
        name: activeLanguage.name,
        nativeName: activeLanguage.nativeName,
      },
      snapshot: {
        totalSavedPhrases: items.length,
        masteredCount,
        dueTodayCount: dueItems.length,
        dailyStreakDays: streak,
        xp,
        reviewsLast7Days: weeklySummary.totalReviews7d,
        activeReviewDays7d: weeklySummary.activeDays7d,
      },
      cards: items,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vocalpulse-${activeLanguage.code}-study-deck-${getLocalDateString()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-7">
      {/* Page Header & Studio CTAs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-600">
            {activeLanguage.name} · {activeLanguage.nativeName} · Spaced-Repetition Studio
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight mt-1 text-balance">
            Mistake Bank
          </h1>
          <p className="text-sm text-stone-500 mt-1.5 max-w-xl">
            Saved corrections, natural phrasing upgrades, and spaced-repetition flashcards strictly for {activeLanguage.name}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <motion.button
            type="button"
            whileTap={{scale: 0.97}}
            onClick={() => {
              if (showAddForm) {
                resetAddForm();
              }
              setShowAddForm((v) => !v);
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 shadow-[0_1px_2px_rgba(28,25,23,0.04)] text-stone-800 text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4 text-indigo-600" />
            <span>{showAddForm ? 'Close' : '+ Add Custom Phrase'}</span>
          </motion.button>

          <motion.button
            type="button"
            whileHover={items.length > 0 ? {y: -1} : undefined}
            whileTap={items.length > 0 ? {scale: 0.97} : undefined}
            disabled={items.length === 0}
            onClick={handleStartReviewSession}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold shadow-sm shadow-indigo-600/20 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Layers className="w-4 h-4" />
            <span>
              {dueItems.length > 0
                ? `Start Review Session (${dueItems.length})`
                : items.length > 0
                  ? `Practice Deck (${items.length})`
                  : 'Start Review Session'}
            </span>
          </motion.button>
        </div>
      </div>

      {/* Weekly Progress & Fluency Snapshot Card */}
      <div className="p-5 rounded-2xl bg-white border border-stone-200/90 shadow-[0_2px_12px_rgba(28,25,23,0.03)] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 flex-1">
          <div>
            <div className="text-xs text-stone-500">Total Saved Phrases</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-stone-900 mt-1">
              {items.length}
            </div>
          </div>

          <div>
            <div className="text-xs text-stone-500 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Mastered</span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 mt-1">
              {masteredCount}
            </div>
          </div>

          <div>
            <div className="text-xs text-stone-500 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-orange-500" />
              <span>Daily Streak</span>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-stone-900 mt-1">
              {streak} <span className="text-xs font-sans font-medium text-stone-500">{streak === 1 ? 'day' : 'days'}</span>
            </div>
          </div>

          <div>
            <div className="text-xs text-stone-500">7-Day Reviews</div>
            <div className="flex items-end justify-between gap-3 mt-1">
              <div className="text-2xl font-bold font-mono tabular-nums text-indigo-600 leading-none">
                {weeklySummary.totalReviews7d}
              </div>
              <div
                className="flex items-end gap-1 h-7"
                aria-label={`${weeklySummary.totalReviews7d} card reviews across ${weeklySummary.activeDays7d} active days in the last 7 days`}
              >
                {weeklySummary.dailyCounts.map((day) => {
                  const barHeightClass =
                    day.count === 0
                      ? 'h-1.5 bg-stone-200'
                      : day.count <= 2
                        ? 'h-2.5 bg-indigo-400'
                        : day.count <= 5
                          ? 'h-4 bg-indigo-500'
                          : 'h-5.5 bg-indigo-600';
                  return (
                    <div
                      key={day.date}
                      title={`${day.date}: ${day.count} ${day.count === 1 ? 'review' : 'reviews'}`}
                      className="flex flex-col items-center gap-0.5"
                    >
                      <div className={`w-1.5 rounded-full transition-all ${barHeightClass}`} />
                      <span className="text-[9px] font-medium text-stone-400 leading-none">
                        {day.shortLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 pt-4 lg:pt-0 border-t lg:border-t-0 lg:border-l border-stone-100 lg:pl-6 shrink-0">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleExportDeck}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-stone-50 hover:bg-stone-100 disabled:opacity-50 border border-stone-200 text-stone-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Download className="w-4 h-4 text-indigo-600" />
            <span>Export Study Deck (JSON)</span>
          </button>
        </div>
      </div>

      {/* + Add Custom Phrase with Gemini 3.8 Auto-Fill */}
      <AnimatePresence>
        {showAddForm && (
          <motion.form
            initial={{opacity: 0, y: -8}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -6}}
            transition={{duration: 0.18}}
            onSubmit={handleAddSubmit}
            className="p-5 sm:p-6 rounded-2xl bg-white border border-indigo-200/80 shadow-[0_6px_24px_rgba(79,70,229,0.06)] space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-stone-900">
                  Add Custom {activeLanguage.name} Phrase
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Enter any phrase or stiff sentence and let AI generate the native script, {activeLanguage.guideLabel}, and a practical example.
                </p>
              </div>
              {phrase.trim() && (
                <AudioListenButton
                  text={phrase}
                  langCode={activeLanguage.code}
                  languageName={activeLanguage.name}
                  voiceName={voiceName}
                  label="Preview Audio"
                  size="sm"
                />
              )}
            </div>

            {/* AI Auto-Fill Bar */}
            <div className="p-3.5 rounded-xl bg-indigo-50/50 border border-indigo-100 flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAutoFillWithAi();
                  }
                }}
                placeholder={`Enter any phrase in English or ${activeLanguage.name} (e.g. "Could you give me a little discount?")`}
                className="flex-1 h-11 px-3.5 rounded-xl bg-white border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                disabled={enrichLoading || !aiInput.trim()}
                onClick={handleAutoFillWithAi}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                {enrichLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Auto-Filling...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Auto-Fill with AI</span>
                  </>
                )}
              </button>
            </div>

            {enrichError && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>{enrichError}</span>
                </div>
                <button
                  type="button"
                  disabled={enrichLoading || !aiInput.trim()}
                  onClick={() => void handleAutoFillWithAi()}
                  className="min-h-[32px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
                >
                  Retry Now
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
                placeholder={`Natural native phrasing (${activeLanguage.name})`}
                required
                className="h-11 px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
              />
              <input
                type="text"
                value={pronunciationGuide}
                onChange={(e) => setPronunciationGuide(e.target.value)}
                placeholder={`${activeLanguage.guideLabel}`}
                className="h-11 px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm font-mono text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
              />
              <input
                type="text"
                value={englishMeaning}
                onChange={(e) => setEnglishMeaning(e.target.value)}
                placeholder="English meaning"
                required
                className="h-11 px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
              />
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Why it sounds natural / usage note"
                className="h-11 px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
              />
              <input
                type="text"
                value={exampleSentence}
                onChange={(e) => setExampleSentence(e.target.value)}
                placeholder="Example sentence in native script (optional)"
                className="h-11 px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
              />
              <input
                type="text"
                value={exampleMeaning}
                onChange={(e) => setExampleMeaning(e.target.value)}
                placeholder="Example sentence meaning (optional)"
                className="h-11 px-3.5 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  resetAddForm();
                  setShowAddForm(false);
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!phrase.trim() || !englishMeaning.trim()}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold cursor-pointer disabled:cursor-not-allowed"
              >
                Save Flashcard
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Filter Pills + Live Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/60 border border-stone-200/80 self-start">
          {(
            [
              {id: 'all', label: `All Saved (${items.length})`},
              {id: 'review', label: `Needs Review (${dueItems.length})`},
              {id: 'mastered', label: `Mastered (${masteredCount})`},
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search phrases, meanings..."
            className="w-full h-10 pl-9 pr-9 rounded-xl bg-white border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-stone-400 hover:text-stone-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Saved Cards Grid */}
      {filteredItems.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white/80 border border-stone-200/80 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <BookMarked className="w-5 h-5" />
          </div>
          <h2 className="text-base font-semibold text-stone-900 mt-4">
            {items.length === 0
              ? `No saved ${activeLanguage.name} cards yet`
              : searchQuery.trim()
                ? 'No matching flashcards found'
                : filter === 'review'
                  ? 'All caught up for today'
                  : 'No cards in this filter yet'}
          </h2>
          <p className="text-sm text-stone-500 mt-1 max-w-md mx-auto">
            {items.length === 0
              ? 'Save any phrase from Daily Path, AI Voice Friend, or Pronunciation & Speak, or add a custom phrase above.'
              : searchQuery.trim()
                ? 'Try searching a different keyword or clear the search bar.'
                : 'Switch filters above or add a new phrase to practice.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={onGoToDailyPath}
              className="mt-5 min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
            >
              Go to Daily Path
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const due = isCardDueToday(item);
            return (
              <motion.div
                key={item.id}
                whileHover={{y: -2}}
                transition={{type: 'spring', stiffness: 400, damping: 30}}
                className={`p-5 rounded-2xl border transition-colors flex flex-col justify-between gap-4 shadow-[0_1px_4px_rgba(28,25,23,0.03)] ${
                  item.mastered
                    ? 'bg-emerald-50/40 border-emerald-200/80'
                    : 'bg-white border-stone-200/90'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-stone-400 flex flex-wrap items-center gap-1.5">
                        <span>{item.source ? SOURCE_NAMES[item.source] : 'Saved Card'}</span>
                        <span aria-hidden="true">·</span>
                        <span className={due ? 'text-amber-600 font-semibold' : 'text-emerald-600'}>
                          {formatScheduleHint(item)}
                        </span>
                      </div>
                      {item.originalPhrase &&
                        item.originalPhrase.trim().toLowerCase() !==
                          item.phrase.trim().toLowerCase() && (
                          <div className="text-xs text-stone-400 line-through mt-1 break-words">
                            {item.originalPhrase}
                          </div>
                        )}
                      <div className="text-lg font-bold text-stone-900 mt-1 break-words">
                        {item.phrase}
                      </div>
                      <div className="text-xs font-mono text-indigo-600 mt-0.5">
                        {item.pronunciationGuide}
                      </div>
                    </div>
                    <AudioListenButton
                      text={item.phrase}
                      langCode={activeLanguage.code}
                      languageName={activeLanguage.name}
                      voiceName={voiceName}
                      size="sm"
                    />
                  </div>

                  <div className="text-sm text-stone-700">{item.englishMeaning}</div>
                  {item.note && (
                    <p className="text-xs text-stone-500 leading-relaxed">{item.note}</p>
                  )}

                  {item.exampleSentence && (
                    <div className="p-3 rounded-xl bg-stone-50 border border-stone-200/80 space-y-0.5">
                      <div className="text-xs font-semibold text-stone-800 break-words">
                        {item.exampleSentence}
                      </div>
                      {item.examplePronunciation && (
                        <div className="text-[11px] font-mono text-indigo-600">
                          {item.examplePronunciation}
                        </div>
                      )}
                      {item.exampleMeaning && (
                        <div className="text-[11px] text-stone-500">{item.exampleMeaning}</div>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleMastered(item.id)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      item.mastered
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-stone-100 hover:bg-stone-200 text-stone-700'
                    }`}
                  >
                    {item.mastered ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Circle className="w-3.5 h-3.5" />
                    )}
                    <span>{item.mastered ? 'Mastered' : 'Mark Mastered'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    aria-label={`Delete ${item.phrase}`}
                    className="min-h-[36px] min-w-[36px] rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* 3D Spaced-Repetition Flashcard Review Studio */}
      {reviewOpen && (
        <FlashcardReviewModal
          activeLanguage={activeLanguage}
          voiceName={voiceName}
          deck={reviewDeck}
          onClose={() => setReviewOpen(false)}
          onRateCard={onRateCard}
          onCompleteSession={onCompleteReviewSession}
        />
      )}
    </div>
  );
}
