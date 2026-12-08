import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import type {
  DailyIdiomsPack,
  LanguageOption,
  MistakeItem,
  ProficiencyLevel,
  VoicePersonaName,
} from '../../types/language';
import {apiFetch} from '../../utils/apiClient';
import {stopSpeaking} from '../../utils/speech';
import {
  appendSeenItems,
  loadSeenItems,
  loadSessionSetCache,
  pickNextVarietyTheme,
  saveSessionSetCache,
} from '../../utils/storage';
import {AudioListenButton} from '../AudioListenButton';

interface IdiomsExplorerLabProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  voiceName: VoicePersonaName;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onAwardXp: (practicedPhrases: string[], xpReward: number) => void;
}

export function IdiomsExplorerLab({
  activeLanguage,
  level,
  voiceName,
  savedPhrases,
  onSaveMistake,
  onAwardXp,
}: IdiomsExplorerLabProps) {
  const [pack, setPack] = useState<DailyIdiomsPack | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [xpAwarded, setXpAwarded] = useState(false);
  const [seenIdioms, setSeenIdioms] = useState<string[]>(() =>
    loadSeenItems('idioms', activeLanguage.code, level),
  );
  const lastThemeRef = useRef<string | undefined>(undefined);

  const mountedRef = useRef(true);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );
  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const loadPack = useCallback(
    async (isRefresh = false) => {
      const existingSeen = loadSeenItems('idioms', activeLanguage.code, level);
      setSeenIdioms(existingSeen);

      if (!isRefresh) {
        const cached = loadSessionSetCache<DailyIdiomsPack>('idioms', activeLanguage.code, level);
        if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
          setPack(cached);
          setError(null);
          setLoading(false);
          return;
        }
      }

      const {categoryFocus, variationSeed} = pickNextVarietyTheme(lastThemeRef.current);
      lastThemeRef.current = categoryFocus;

      stopSpeaking();
      setLoading(true);
      setError(null);
      setXpAwarded(false);

      try {
        const res = await apiFetch('/api/studio-idioms', {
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
          throw new Error(data.error || 'Could not load daily idioms pack.');
        }
        if (mountedRef.current) {
          const loaded = data as DailyIdiomsPack;
          setPack(loaded);
          saveSessionSetCache('idioms', activeLanguage.code, level, loaded);
          const expressions = (loaded.items ?? []).map((item) => item.expression).filter(Boolean);
          if (expressions.length > 0) {
            setSeenIdioms(appendSeenItems('idioms', activeLanguage.code, level, expressions));
          }
        }
      } catch (err) {
        if (mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Unable to load idioms pack.');
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [activeLanguage.code, activeLanguage.name, level],
  );

  useEffect(() => {
    mountedRef.current = true;
    stopSpeaking();
    setError(null);
    setXpAwarded(false);
    setSeenIdioms(loadSeenItems('idioms', activeLanguage.code, level));
    const cached = loadSessionSetCache<DailyIdiomsPack>('idioms', activeLanguage.code, level);
    if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
      setPack(cached);
    } else {
      setPack(null);
    }
    return () => {
      mountedRef.current = false;
      stopSpeaking();
    };
  }, [activeLanguage.code, level]);

  const handleMarkPracticed = () => {
    if (!pack || xpAwarded) return;
    setXpAwarded(true);
    onAwardXp(
      pack.items.slice(0, 5).map((item) => item.expression),
      20,
    );
  };

  return (
    <div className="space-y-5">
      <div className="p-4 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600">
            <MessageSquareQuote className="w-4 h-4" />
            <span>
              {pack
                ? pack.setTitle || `Daily Pack · ${pack.themeLabel}`
                : 'Daily Native Expressions Pack'}
            </span>
          </div>
          {pack?.setDescription && (
            <p className="text-xs text-stone-500 mt-0.5">
              {pack.setDescription}
              {seenIdioms.length > 0 && (
                <span className="ml-1.5 text-stone-400 font-mono tabular-nums">
                  ({seenIdioms.length} explored)
                </span>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pack && !xpAwarded && (
            <button
              type="button"
              onClick={handleMarkPracticed}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Mark Pack Practiced (+20 XP)</span>
            </button>
          )}
          {xpAwarded && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>+20 XP Awarded</span>
            </span>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadPack(Boolean(pack))}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-xs font-semibold text-stone-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-indigo-600 ${loading ? 'animate-spin' : ''}`} />
            <span>
              {loading
                ? 'Generating fresh set...'
                : pack
                  ? 'New Daily Pack (5)'
                  : 'Generate Daily Pack'}
            </span>
          </button>
        </div>
      </div>

      {error && pack && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPack(true)}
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
            Curating 5 fresh {activeLanguage.name} expressions &amp; fillers...
          </p>
        </div>
      ) : error && !pack ? (
        <div className="p-6 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPack(false)}
            className="px-4 py-2 rounded-xl bg-white border border-amber-200 text-xs font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
          >
            Retry Now
          </button>
        </div>
      ) : !pack ? (
        <div className="p-10 rounded-3xl bg-white border border-stone-200/90 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <MessageSquareQuote className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              Ready for 5 Real-Life {activeLanguage.name} Idioms
            </h3>
            <p className="text-xs text-stone-500 mt-1 max-w-md">
              Generate a {level} pack contrasting stiff textbook phrasing against how locals naturally talk.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPack(false)}
            className="min-h-[42px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold cursor-pointer"
          >
            Generate Daily Pack (5)
          </button>
        </div>
      ) : pack ? (
        <div className="space-y-4">
          {pack.items.map((item, idx) => {
            const saved = isSaved(item.expression);
            return (
              <motion.div
                key={item.id || idx}
                initial={{opacity: 0, y: 6}}
                animate={{opacity: 1, y: 0}}
                transition={{duration: 0.18, delay: idx * 0.04}}
                className="p-5 sm:p-6 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_14px_rgba(28,25,23,0.03)] space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <span className="inline-block px-2.5 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200/80 text-[11px] font-semibold text-indigo-700">
                      {item.tag}
                    </span>
                    <h3 className="text-xl sm:text-2xl font-bold text-stone-900 break-words pt-1">
                      {item.expression}
                    </h3>
                    <div className="text-xs font-mono text-indigo-600">
                      {item.pronunciationGuide}
                    </div>
                    <p className="text-sm font-medium text-stone-800 pt-0.5">
                      {item.naturalMeaning}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <AudioListenButton
                      text={item.expression}
                      langCode={activeLanguage.code}
                      languageName={activeLanguage.name}
                      voiceName={voiceName}
                      label="Hear Phrase"
                      variant="primary"
                      size="sm"
                    />
                    <button
                      type="button"
                      disabled={saved}
                      onClick={() =>
                        onSaveMistake({
                          phrase: item.expression,
                          pronunciationGuide: item.pronunciationGuide,
                          englishMeaning: item.naturalMeaning,
                          note: item.culturalContext,
                          originalPhrase: item.textbookEquivalent,
                          exampleSentence: item.exampleSentence,
                          examplePronunciation: item.examplePronunciation,
                          exampleMeaning: item.exampleMeaning,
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
                </div>

                {/* Textbook vs. Native Contrast + Cultural Context */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-2xl bg-amber-50/60 border border-amber-200/80 space-y-1">
                    <div className="text-[11px] font-semibold text-amber-800">
                      Instead of textbook
                    </div>
                    <div className="text-sm text-stone-500 line-through">
                      {item.textbookEquivalent}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-1">
                    <div className="text-[11px] font-semibold text-stone-500">
                      When locals use it
                    </div>
                    <p className="text-xs text-stone-700 leading-relaxed">{item.culturalContext}</p>
                  </div>
                </div>

                {/* Spoken Example */}
                <div className="p-4 rounded-2xl bg-stone-50/80 border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-stone-400">
                      In real conversation
                    </div>
                    <div className="text-sm sm:text-base font-semibold text-stone-900 mt-0.5 break-words">
                      {item.exampleSentence}
                    </div>
                    <div className="text-xs font-mono text-indigo-600 mt-0.5">
                      {item.examplePronunciation}
                    </div>
                    <div className="text-xs text-stone-500 mt-0.5">“{item.exampleMeaning}”</div>
                  </div>

                  <AudioListenButton
                    text={item.exampleSentence}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={voiceName}
                    label="Hear Example"
                    size="sm"
                  />
                </div>
              </motion.div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
