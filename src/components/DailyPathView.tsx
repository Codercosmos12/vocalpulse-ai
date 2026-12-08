import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Compass,
  Crown,
  Flame,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import {DAILY_PATH_STEPS} from '../data/languages';
import {getDailyXpTarget, getProficiencyLadder, getTierMetadata} from '../data/proficiency';
import type {
  DailyStepDefinition,
  DailyStepId,
  LanguageLearningProfile,
  LanguageOption,
  LanguageProgress,
  LanguageRoadmap,
  MistakeItem,
  ProficiencyLevel,
  RoadmapUnit,
  UnitCheatSheet,
  VisitorProfileMeta,
  VoicePersonaName,
} from '../types/language';
import {apiFetch} from '../utils/apiClient';
import {
  appendSeenItems,
  loadCachedRoadmap,
  loadPersistentSetCache,
  loadSeenItems,
  pickNextVarietyTheme,
  saveCachedRoadmap,
  savePersistentSetCache,
} from '../utils/storage';
import {AudioListenButton} from './AudioListenButton';

interface DailyPathViewProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  onChangeLevel: (level: ProficiencyLevel) => void;
  voiceName: VoicePersonaName;
  learningProfile: LanguageLearningProfile | null;
  visitorMeta?: VisitorProfileMeta;
  progress: LanguageProgress;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onStartStep: (step: DailyStepDefinition) => void;
  onOpenMistakeBank: () => void;
  onOpenOnboarding: () => void;
  onOpenCelebration?: () => void;
}

export function DailyPathView({
  activeLanguage,
  level,
  onChangeLevel,
  voiceName,
  learningProfile,
  visitorMeta,
  progress,
  savedPhrases,
  onSaveMistake,
  onStartStep,
  onOpenMistakeBank,
  onOpenOnboarding,
  onOpenCelebration,
}: DailyPathViewProps) {
  const ladder = useMemo(
    () => getProficiencyLadder(activeLanguage.code),
    [activeLanguage.code],
  );
  const tierMeta = useMemo(
    () => getTierMetadata(activeLanguage.code, level),
    [activeLanguage.code, level],
  );

  const activeGoal = learningProfile?.learningGoal ?? 'Daily Speaking Fluency';
  const activeDailyMinutes =
    visitorMeta?.dailyTargetMinutes ?? learningProfile?.dailyTargetMinutes ?? 10;
  const dailyXpTarget = getDailyXpTarget(activeDailyMinutes);
  const todayXp = progress.todayXp ?? 0;
  const visitorDisplayName = visitorMeta?.displayName || 'Guest Learner';

  const [roadmap, setRoadmap] = useState<LanguageRoadmap | null>(() =>
    loadCachedRoadmap(activeLanguage.code, level),
  );
  const [roadmapLoading, setRoadmapLoading] = useState(false);
  const [roadmapError, setRoadmapError] = useState<string | null>(null);
  const [seenUnits, setSeenUnits] = useState<string[]>(() =>
    loadSeenItems('roadmap', activeLanguage.code, level),
  );
  const lastThemeRef = useRef<string | undefined>(undefined);

  // Unit Cheat-Sheet Modal state
  const [cheatSheetUnit, setCheatSheetUnit] = useState<RoadmapUnit | null>(null);
  const [cheatSheetCache, setCheatSheetCache] = useState<Record<string, UnitCheatSheet>>({});
  const [cheatSheetLoading, setCheatSheetLoading] = useState(false);
  const [cheatSheetError, setCheatSheetError] = useState<string | null>(null);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );
  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const fetchRoadmap = useCallback(
    async (forceRefresh = false) => {
      const existingSeen = loadSeenItems('roadmap', activeLanguage.code, level);
      setSeenUnits(existingSeen);

      if (!forceRefresh) {
        const cached = loadCachedRoadmap(activeLanguage.code, level);
        if (cached && cached.goalLabel === activeGoal) {
          setRoadmap(cached);
          setRoadmapError(null);
          return;
        }
      }

      const {categoryFocus, variationSeed} = pickNextVarietyTheme(lastThemeRef.current);
      lastThemeRef.current = categoryFocus;

      setRoadmapLoading(true);
      setRoadmapError(null);

      try {
        const response = await apiFetch('/api/roadmap', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            languageName: activeLanguage.name,
            languageCode: activeLanguage.code,
            level,
            scaleName: ladder.scaleName,
            learningGoal: activeGoal,
            dailyTargetMinutes: activeDailyMinutes,
            excludeItems: forceRefresh ? existingSeen : [],
            isRefresh: forceRefresh,
            categoryFocus,
            variationSeed,
          }),
        });
        const data = await response.json();
        if (!response.ok || !Array.isArray(data.units) || data.units.length === 0) {
          throw new Error(data.error || 'Could not build personalized roadmap.');
        }
        const loaded = data as LanguageRoadmap;
        saveCachedRoadmap(activeLanguage.code, level, loaded);
        setRoadmap(loaded);
        const unitTitles = loaded.units.map((u) => u.title).filter(Boolean);
        if (unitTitles.length > 0) {
          setSeenUnits(appendSeenItems('roadmap', activeLanguage.code, level, unitTitles));
        }
      } catch (err) {
        setRoadmapError(
          err instanceof Error ? err.message : 'Unable to load multi-unit roadmap right now.',
        );
      } finally {
        setRoadmapLoading(false);
      }
    },
    [
      activeDailyMinutes,
      activeGoal,
      activeLanguage.code,
      activeLanguage.name,
      ladder.scaleName,
      level,
    ],
  );

  useEffect(() => {
    setCheatSheetUnit(null);
    setRoadmapError(null);
    setSeenUnits(loadSeenItems('roadmap', activeLanguage.code, level));
    const cached = loadCachedRoadmap(activeLanguage.code, level);
    if (cached && (!cached.goalLabel || cached.goalLabel === activeGoal)) {
      setRoadmap(cached);
    } else {
      setRoadmap(null);
    }
  }, [activeGoal, activeLanguage.code, level]);

  const openUnitCheatSheet = async (unit: RoadmapUnit) => {
    setCheatSheetUnit(unit);
    setCheatSheetError(null);
    const cacheKey = `${activeLanguage.code}_${level}_${unit.id}`;
    if (cheatSheetCache[cacheKey]) {
      return;
    }

    const persistentSheet = loadPersistentSetCache<UnitCheatSheet>(
      `cheatsheet_${unit.id}`,
      activeLanguage.code,
      level,
    );
    if (persistentSheet) {
      setCheatSheetCache((prev) => ({...prev, [cacheKey]: persistentSheet}));
      return;
    }

    setCheatSheetLoading(true);
    try {
      const response = await apiFetch('/api/unit-cheatsheet', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          languageCode: activeLanguage.code,
          level,
          unitTitle: unit.title,
          grammarFocus: unit.grammarFocus,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not load unit cheat-sheet.');
      }
      const loadedSheet = data as UnitCheatSheet;
      savePersistentSetCache(`cheatsheet_${unit.id}`, activeLanguage.code, level, loadedSheet);
      setCheatSheetCache((prev) => ({...prev, [cacheKey]: loadedSheet}));
    } catch (err) {
      setCheatSheetError(
        err instanceof Error ? err.message : 'Unable to load grammar & vocab cheat-sheet.',
      );
    } finally {
      setCheatSheetLoading(false);
    }
  };

  const completedTodaySet = new Set<DailyStepId>(progress.todayCompletedSteps);
  const completedTodayCount = completedTodaySet.size;
  const dailyStepsTotal = DAILY_PATH_STEPS.length;
  const completionPct = Math.round((completedTodayCount / dailyStepsTotal) * 100);

  const completedNodesSet = useMemo(
    () => new Set(progress.completedNodeIds ?? []),
    [progress.completedNodeIds],
  );

  const allRoadmapSteps: DailyStepDefinition[] = useMemo(() => {
    if (!roadmap?.units?.length) {
      return DAILY_PATH_STEPS;
    }
    const list: DailyStepDefinition[] = [];
    for (const unit of roadmap.units) {
      for (const node of unit.nodes) {
        list.push({
          id: node.stepId,
          stepNumber: node.nodeNumber,
          title: node.title,
          subtitle: node.subtitle,
          focus: node.focus,
          durationLabel: node.durationLabel,
          xpReward: node.xpReward,
          unitId: unit.id,
          unitTitle: unit.title,
          nodeId: node.id,
          isBossCheckpoint: node.isBossCheckpoint,
        });
      }
    }
    return list.length > 0 ? list : DAILY_PATH_STEPS;
  }, [roadmap]);

  const nextStepToLaunch = useMemo(() => {
    const firstIncompleteNode = allRoadmapSteps.find(
      (s) => s.nodeId && !completedNodesSet.has(s.nodeId),
    );
    if (firstIncompleteNode) return firstIncompleteNode;
    return (
      allRoadmapSteps.find((s) => !completedTodaySet.has(s.id)) ??
      allRoadmapSteps[0] ??
      DAILY_PATH_STEPS[0]
    );
  }, [allRoadmapSteps, completedNodesSet, completedTodaySet]);

  const ringRadius = 34;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const xpPct = Math.min(100, Math.round((todayXp / Math.max(1, dailyXpTarget)) * 100));
  const ringOffset = ringCircumference - (xpPct / 100) * ringCircumference;

  const activeCheatSheet = cheatSheetUnit
    ? cheatSheetCache[`${activeLanguage.code}_${level}_${cheatSheetUnit.id}`]
    : undefined;

  return (
    <div className="space-y-7">
      {/* Page Intro + Primary Action */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-600 tracking-wide">
            Welcome back, {visitorDisplayName} · {activeLanguage.name} · {tierMeta.fullLabel}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight mt-1 text-balance">
            {activeLanguage.name} Learning Path
          </h1>
          <p className="text-sm text-stone-500 mt-1.5 max-w-2xl">
            {tierMeta.description} Goal: <strong className="text-stone-700">{activeGoal}</strong> (
            {activeDailyMinutes} min · {dailyXpTarget} XP/day).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenOnboarding}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors"
          >
            <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
            <span>Edit Learning Preferences</span>
          </button>

          <motion.button
            type="button"
            whileHover={{y: -1}}
            whileTap={{scale: 0.97}}
            onClick={() => onStartStep(nextStepToLaunch)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow-sm shadow-indigo-600/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>
              {nextStepToLaunch.unitTitle
                ? `Continue: ${nextStepToLaunch.title}`
                : `Continue Step ${nextStepToLaunch.stepNumber}`}
            </span>
          </motion.button>
        </div>
      </div>

      {/* Native Proficiency Ladder Tier Switcher Strip */}
      <div className="p-3.5 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-stone-600">
          <Compass className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>
            <strong className="text-stone-900">{ladder.scaleName}</strong> Tier:
          </span>
        </div>

        <div
          role="group"
          aria-label={`${ladder.scaleName} proficiency tier`}
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200/80"
        >
          {ladder.tiers.map((t) => {
            const active = t.id === level;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeLevel(t.id)}
                title={t.fullLabel}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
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

      {/* Main 2-Column Responsive Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Multi-Unit Interactive Roadmap */}
        <div className="lg:col-span-7 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="text-xs font-semibold text-stone-700">
                {roadmap?.setTitle
                  ? roadmap.setTitle
                  : roadmap?.units?.length
                    ? `${roadmap.units.length}-Unit ${tierMeta.shortLabel} Curriculum`
                    : `${tierMeta.shortLabel} Daily Path`}
              </span>
              {roadmap?.setDescription && (
                <p className="text-xs text-stone-500 mt-0.5">
                  {roadmap.setDescription}
                  {seenUnits.length > 0 && (
                    <span className="ml-2 text-stone-400 font-mono tabular-nums">
                      ({seenUnits.length} units explored)
                    </span>
                  )}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void fetchRoadmap(Boolean(roadmap))}
              disabled={roadmapLoading}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-500 cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${roadmapLoading ? 'animate-spin' : ''}`} />
              <span>
                {roadmapLoading
                  ? 'Generating fresh set...'
                  : roadmap
                    ? 'Refresh Units'
                    : 'Generate AI Units'}
              </span>
            </button>
          </div>

          {roadmapError && roadmap && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{roadmapError}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchRoadmap(true)}
                disabled={roadmapLoading}
                className="px-3 py-1.5 rounded-lg bg-white border border-amber-200 font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
              >
                Retry Now
              </button>
            </div>
          )}

          {roadmapLoading && !roadmap ? (
            <div className="p-12 rounded-2xl bg-white border border-stone-200/90 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
              <h2 className="text-base font-semibold text-stone-900 mt-4">
                Crafting your {tierMeta.fullLabel} {activeLanguage.name} roadmap
              </h2>
              <p className="text-xs text-stone-500 mt-1 max-w-sm">
                Tailoring units with grammar checkpoints and unit boss quizzes for {activeGoal}...
              </p>
            </div>
          ) : roadmapError && !roadmap ? (
            <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-medium text-amber-900">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{roadmapError}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchRoadmap(false)}
                className="px-4 py-2 rounded-xl bg-white border border-amber-200 text-xs font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
              >
                Retry Now
              </button>
            </div>
          ) : roadmap?.units?.length ? (
            <div className="space-y-6">
              {roadmap.units.map((unit) => {
                const unitNodesDone = unit.nodes.filter((n) => completedNodesSet.has(n.id)).length;
                const isUnitCleared =
                  (progress.completedUnitIds ?? []).includes(unit.id) ||
                  unitNodesDone === unit.nodes.length;

                return (
                  <section
                    key={unit.id}
                    className="p-5 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_12px_rgba(28,25,23,0.03)] space-y-5"
                  >
                    {/* Unit Header */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-stone-100">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600">
                          <span>Unit {unit.unitNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-stone-500">
                            {unitNodesDone}/{unit.nodes.length} completed
                          </span>
                          {isUnitCleared && (
                            <span className="text-emerald-600 font-semibold">· Cleared</span>
                          )}
                        </div>
                        <h2 className="text-lg font-bold text-stone-900 mt-1">{unit.title}</h2>
                        <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                          {unit.subtitle}
                        </p>
                        <div className="text-xs text-stone-600 mt-2">
                          <span className="font-semibold text-stone-700">Grammar focus:</span>{' '}
                          {unit.grammarFocus}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void openUnitCheatSheet(unit)}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors self-start"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Grammar &amp; Vocab Cheat-Sheet</span>
                      </button>
                    </div>

                    {/* Vertical Lesson Nodes + Checkpoint Boss */}
                    <div className="space-y-3">
                      {unit.nodes.map((node, idx) => {
                        const isCompleted = completedNodesSet.has(node.id);
                        const isLast = idx === unit.nodes.length - 1;
                        const stepPayload: DailyStepDefinition = {
                          id: node.stepId,
                          stepNumber: node.nodeNumber,
                          title: node.title,
                          subtitle: node.subtitle,
                          focus: node.focus,
                          durationLabel: node.durationLabel,
                          xpReward: node.xpReward,
                          unitId: unit.id,
                          unitTitle: unit.title,
                          nodeId: node.id,
                          isBossCheckpoint: node.isBossCheckpoint,
                        };

                        return (
                          <div key={node.id} className="relative flex gap-3.5">
                            <div className="flex flex-col items-center shrink-0">
                              <div
                                className={`w-10 h-10 rounded-2xl flex items-center justify-center font-mono text-xs font-bold border transition-colors ${
                                  isCompleted
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : node.isBossCheckpoint
                                      ? 'bg-amber-50 border-amber-300 text-amber-700'
                                      : 'bg-stone-50 border-stone-200 text-stone-700'
                                }`}
                              >
                                {isCompleted ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                ) : node.isBossCheckpoint ? (
                                  <Crown className="w-4 h-4 text-amber-600" />
                                ) : (
                                  <span>0{node.nodeNumber}</span>
                                )}
                              </div>
                              {!isLast && (
                                <div
                                  className={`w-px flex-1 my-1.5 ${
                                    isCompleted ? 'bg-emerald-300/70' : 'bg-stone-200'
                                  }`}
                                />
                              )}
                            </div>

                            <motion.button
                              type="button"
                              whileHover={{y: -1}}
                              whileTap={{scale: 0.99}}
                              onClick={() => onStartStep(stepPayload)}
                              className={`flex-1 text-left p-4 rounded-2xl border transition-all cursor-pointer group flex items-center justify-between gap-3 ${
                                node.isBossCheckpoint
                                  ? isCompleted
                                    ? 'bg-emerald-50/40 border-emerald-200'
                                    : 'bg-amber-50/50 border-amber-200 hover:border-amber-400'
                                  : isCompleted
                                    ? 'bg-stone-50/60 border-stone-200/80 hover:border-stone-300'
                                    : 'bg-white border-stone-200/90 hover:border-indigo-300'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-[11px] text-stone-500 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`font-semibold ${
                                      node.isBossCheckpoint ? 'text-amber-700' : 'text-stone-600'
                                    }`}
                                  >
                                    {node.isBossCheckpoint
                                      ? 'Unit Checkpoint Boss'
                                      : `Lesson ${node.nodeNumber}`}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{node.durationLabel}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums text-indigo-600 font-semibold">
                                    +{node.xpReward} XP
                                  </span>
                                </div>
                                <h3 className="text-sm sm:text-base font-semibold text-stone-900 mt-0.5 group-hover:text-indigo-600 transition-colors">
                                  {node.title}
                                </h3>
                                <p className="text-xs text-stone-500 mt-0.5 line-clamp-2">
                                  {node.subtitle}
                                </p>
                              </div>

                              <div className="min-h-[36px] min-w-[36px] rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-center text-stone-500 group-hover:bg-indigo-600 group-hover:border-indigo-600 group-hover:text-white transition-colors shrink-0">
                                {isCompleted ? (
                                  <RotateCcw className="w-3.5 h-3.5" />
                                ) : (
                                  <ArrowRight className="w-3.5 h-3.5" />
                                )}
                              </div>
                            </motion.button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            /* Starter 4-step path ready immediately with optional on-demand AI multi-unit generation */
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-indigo-700">
                    Custom {tierMeta.shortLabel} Multi-Unit Roadmap
                  </div>
                  <p className="text-xs text-stone-600 mt-0.5">
                    Start any core step below right now, or generate a custom 2-unit curriculum with boss quizzes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchRoadmap(false)}
                  disabled={roadmapLoading}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  Generate Multi-Unit Path
                </button>
              </div>

              {DAILY_PATH_STEPS.map((step) => {
                const isCompleted = completedTodaySet.has(step.id);
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => onStartStep(step)}
                    className="w-full p-5 rounded-2xl bg-white border border-stone-200/90 hover:border-indigo-300 text-left flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div>
                      <div className="text-xs text-stone-500">
                        Step {step.stepNumber} · {step.durationLabel} · +{step.xpReward} XP
                        {isCompleted ? ' · Completed' : ''}
                      </div>
                      <h2 className="text-base font-semibold text-stone-900 mt-1">{step.title}</h2>
                      <p className="text-xs text-stone-500 mt-0.5">{step.subtitle}</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-indigo-600 shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Active Language Focus Summary */}
        <aside className="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
          <div className="p-6 rounded-2xl bg-white border border-stone-200/90 shadow-[0_2px_12px_rgba(28,25,23,0.03)]">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs text-stone-500">
                  Today&apos;s XP goal ({activeDailyMinutes} min/day)
                </p>
                <h3 className="text-lg font-semibold text-stone-900 mt-0.5">
                  {activeLanguage.name} · {tierMeta.shortLabel}
                </h3>
                <p className="text-sm text-stone-500 mt-1">
                  {todayXp >= dailyXpTarget
                    ? `Daily ${dailyXpTarget} XP target complete! (${completedTodayCount}/${dailyStepsTotal} drills today)`
                    : `${dailyXpTarget - todayXp} XP left for today’s goal · ${completedTodayCount}/${dailyStepsTotal} drills done`}
                </p>
                {todayXp >= dailyXpTarget && onOpenCelebration && (
                  <button
                    type="button"
                    onClick={onOpenCelebration}
                    className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 hover:text-amber-600 cursor-pointer"
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>View Celebration</span>
                  </button>
                )}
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
                    className="text-stone-100"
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
                    initial={false}
                    animate={{strokeDashoffset: ringOffset}}
                    transition={{duration: 0.6, ease: [0.16, 1, 0.3, 1]}}
                    className={todayXp >= dailyXpTarget ? 'text-emerald-600' : 'text-indigo-600'}
                  />
                </svg>
                <div className="absolute text-center leading-tight">
                  <div className="font-mono text-xs font-bold tabular-nums text-stone-900">
                    {todayXp}/{dailyXpTarget}
                  </div>
                  <div className="text-[9px] font-semibold text-stone-400">XP</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 mt-6 pt-5 border-t border-stone-100">
              <div>
                <div className="text-xs text-stone-500 flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Total XP</span>
                </div>
                <motion.div
                  key={progress.xp}
                  initial={{scale: 1.08, color: '#4f46e5'}}
                  animate={{scale: 1, color: '#1c1917'}}
                  transition={{duration: 0.35}}
                  className="text-xl font-bold font-mono tabular-nums text-stone-900 mt-1"
                >
                  {progress.xp}
                </motion.div>
              </div>

              <div>
                <div className="text-xs text-stone-500 flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-orange-500" />
                  <span>Streak</span>
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-stone-900 mt-1">
                  {progress.streak} {progress.streak === 1 ? 'day' : 'days'}
                </div>
              </div>

              <div>
                <div className="text-xs text-stone-500">Sessions</div>
                <div className="text-xl font-bold font-mono tabular-nums text-stone-900 mt-1">
                  {progress.totalLessonsCompleted}
                </div>
              </div>
            </div>
          </div>

          <motion.div
            whileHover={{y: -1}}
            className="p-5 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex items-center justify-between gap-4"
          >
            <div className="min-w-0">
              <div className="text-sm font-semibold text-stone-900">
                {activeLanguage.name} Mistake Bank
              </div>
              <p className="text-xs text-stone-500 mt-0.5">
                {progress.mistakeBank.length === 0
                  ? 'Bookmark tricky phrases during drills or voice chats.'
                  : `${progress.mistakeBank.length} saved ${
                      progress.mistakeBank.length === 1 ? 'phrase' : 'phrases'
                    } ready for review.`}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenMistakeBank}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Open Bank
            </button>
          </motion.div>
        </aside>
      </div>

      {/* Unit Grammar & Vocab Cheat-Sheet Modal */}
      {cheatSheetUnit && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Unit Grammar and Vocabulary Cheat-Sheet"
        >
          <motion.div
            initial={{opacity: 0, y: 16, scale: 0.98}}
            animate={{opacity: 1, y: 0, scale: 1}}
            className="w-full sm:max-w-2xl bg-white border border-stone-200 rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-stone-200/80 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-indigo-600">
                  {activeLanguage.name} · {tierMeta.fullLabel} · Unit {cheatSheetUnit.unitNumber}
                </div>
                <h2 className="text-lg font-bold text-stone-900 truncate">
                  {cheatSheetUnit.title} Cheat-Sheet
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCheatSheetUnit(null)}
                aria-label="Close cheat-sheet"
                className="min-h-[38px] min-w-[38px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {cheatSheetLoading ? (
                <div className="py-12 flex flex-col items-center justify-center text-center">
                  <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
                  <p className="text-sm text-stone-600 mt-3">
                    Preparing Unit {cheatSheetUnit.unitNumber} grammar &amp; vocab guide...
                  </p>
                </div>
              ) : cheatSheetError ? (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p>{cheatSheetError}</p>
                  <button
                    type="button"
                    onClick={() => void openUnitCheatSheet(cheatSheetUnit)}
                    className="px-3.5 py-1.5 rounded-lg bg-white border border-amber-200 font-semibold text-amber-900 hover:bg-amber-100/50 cursor-pointer shrink-0"
                  >
                    Retry Now
                  </button>
                </div>
              ) : activeCheatSheet ? (
                <>
                  <p className="text-sm text-stone-600 leading-relaxed">{activeCheatSheet.summary}</p>

                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-stone-900">Key Grammar Rules</h3>
                    {activeCheatSheet.grammarRules.map((rule, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold text-stone-900">{rule.title}</span>
                          <span className="text-xs font-mono text-indigo-600 font-semibold">
                            {rule.formula}
                          </span>
                        </div>
                        <p className="text-xs text-stone-600 leading-relaxed">{rule.explanation}</p>
                        <div className="p-3 rounded-xl bg-white border border-stone-200/80 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-stone-900">
                              {rule.exampleNative}
                            </div>
                            <div className="text-xs font-mono text-indigo-600 mt-0.5">
                              {rule.exampleGuide}
                            </div>
                            <div className="text-xs text-stone-500 mt-0.5">
                              {rule.exampleEnglish}
                            </div>
                          </div>
                          <AudioListenButton
                            text={rule.exampleNative}
                            langCode={activeLanguage.code}
                            languageName={activeLanguage.name}
                            voiceName={voiceName}
                            size="sm"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-stone-900">Essential Unit Vocabulary</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {activeCheatSheet.keyVocabulary.map((vocab, idx) => {
                        const saved = isSaved(vocab.phrase);
                        return (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl bg-stone-50 border border-stone-200/80 flex flex-col justify-between gap-2.5"
                          >
                            <div>
                              <div className="text-sm font-bold text-stone-900">{vocab.phrase}</div>
                              <div className="text-xs font-mono text-indigo-600 mt-0.5">
                                {vocab.pronunciationGuide}
                              </div>
                              <div className="text-xs text-stone-700 mt-1">
                                {vocab.englishMeaning}
                              </div>
                              <div className="text-[11px] text-stone-500 mt-0.5">
                                {vocab.usageNote}
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <AudioListenButton
                                text={vocab.phrase}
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
                                    phrase: vocab.phrase,
                                    pronunciationGuide: vocab.pronunciationGuide,
                                    englishMeaning: vocab.englishMeaning,
                                    note: `${cheatSheetUnit.title}: ${vocab.usageNote}`,
                                    source: 'daily_path',
                                  })
                                }
                                className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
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

                  <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/80">
                    <div className="text-xs font-semibold text-amber-800">Common Pitfall</div>
                    <p className="text-xs text-stone-700 mt-1 leading-relaxed">
                      {activeCheatSheet.commonPitfall}
                    </p>
                  </div>
                </>
              ) : null}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
