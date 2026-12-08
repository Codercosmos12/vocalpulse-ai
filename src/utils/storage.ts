import {PINNED_DEFAULT_LANGUAGES} from '../data/languages';
import {
  getDefaultTierForLanguage,
  normalizeProficiencyLevel,
} from '../data/proficiency';
import type {
  DailyStepId,
  DailyTargetMinutes,
  FocusTopic,
  LanguageLearningProfile,
  LanguageOption,
  LanguageProgress,
  LanguageRoadmap,
  MistakeItem,
  ProficiencyLevel,
  ReviewRating,
  TutorVibe,
  VisitorProfileMeta,
  VoiceChatSnapshot,
  VoicePersonaName,
} from '../types/language';

const VISITOR_ID_KEY = 'vocalpulse_visitor_id';
const USER_NAMESPACE_PREFIX = 'vocalpulse_user_';

const PINNED_LANGUAGES_SUFFIX = 'pinned_languages';
const ACTIVE_LANGUAGE_SUFFIX = 'active_language';
const PROGRESS_SUFFIX_PREFIX = 'progress_';
const LEVEL_SUFFIX_PREFIX = 'level_';
const PROFILE_SUFFIX_PREFIX = 'profile_';
const ROADMAP_SUFFIX_PREFIX = 'roadmap_';
const VOICE_PERSONA_SUFFIX = 'voice_persona';
const AUTO_SPEAK_SUFFIX = 'auto_speak';
const SEEN_ITEMS_SUFFIX_PREFIX = 'seen_';
const VISITOR_META_SUFFIX = 'visitor_meta';
const CUSTOM_GEMINI_KEY_SUFFIX = 'custom_gemini_key';
const VOICE_CHAT_SUFFIX_PREFIX = 'voice_chat_';

let memoryVisitorIdFallback: string | null = null;

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_ID_KEY);
    if (existing && existing.trim().length >= 8) {
      return existing.trim();
    }
    const created = generateUuid();
    localStorage.setItem(VISITOR_ID_KEY, created);
    return created;
  } catch {
    if (!memoryVisitorIdFallback) {
      memoryVisitorIdFallback = generateUuid();
    }
    return memoryVisitorIdFallback;
  }
}

function getVisitorPrefix(): string {
  return `${USER_NAMESPACE_PREFIX}${getVisitorId()}_`;
}

function visitorKey(suffix: string): string {
  return `${getVisitorPrefix()}${suffix}`;
}

const DEFAULT_FOCUS_GOALS: FocusTopic[] = ['Daily Casual Conversation'];

function sanitizeDailyTargetMinutes(val: unknown): DailyTargetMinutes {
  if (val === 5 || val === 10 || val === 15 || val === 30) return val;
  return 10;
}

function sanitizeTutorVibe(val: unknown): TutorVibe {
  if (
    val === 'Warm & Encouraging Friend' ||
    val === 'Direct & Detailed Coach' ||
    val === 'Playful & Energetic'
  ) {
    return val;
  }
  return 'Warm & Encouraging Friend';
}

function sanitizeFocusGoals(val: unknown): FocusTopic[] {
  if (!Array.isArray(val)) return DEFAULT_FOCUS_GOALS;
  const allowed = new Set<FocusTopic>([
    'Daily Casual Conversation',
    'Job & Tech Interviews',
    'Travel & Survival',
    'Pronunciation & Accent',
    'Reading & Characters',
    'Anime / Media',
  ]);
  const clean = val.filter((item): item is FocusTopic => allowed.has(item as FocusTopic));
  return clean.length > 0 ? clean : DEFAULT_FOCUS_GOALS;
}

function createDefaultVisitorMeta(visitorId: string, nowIso: string): VisitorProfileMeta {
  return {
    visitorId,
    displayName: 'Guest Learner',
    nativeLanguage: 'English',
    focusGoals: DEFAULT_FOCUS_GOALS,
    tutorVibe: 'Warm & Encouraging Friend',
    dailyTargetMinutes: 10,
    preferencesConfigured: false,
    quickStartCompleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function loadVisitorMeta(): VisitorProfileMeta {
  const visitorId = getVisitorId();
  const nowIso = new Date().toISOString();
  try {
    const raw = localStorage.getItem(visitorKey(VISITOR_META_SUFFIX));
    if (!raw) {
      const initial = createDefaultVisitorMeta(visitorId, nowIso);
      localStorage.setItem(visitorKey(VISITOR_META_SUFFIX), JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<VisitorProfileMeta>;
    return {
      visitorId,
      displayName:
        typeof parsed.displayName === 'string' && parsed.displayName.trim()
          ? parsed.displayName.trim()
          : 'Guest Learner',
      nativeLanguage:
        typeof parsed.nativeLanguage === 'string' && parsed.nativeLanguage.trim()
          ? parsed.nativeLanguage.trim()
          : 'English',
      focusGoals: sanitizeFocusGoals(parsed.focusGoals),
      tutorVibe: sanitizeTutorVibe(parsed.tutorVibe),
      dailyTargetMinutes: sanitizeDailyTargetMinutes(parsed.dailyTargetMinutes),
      preferencesConfigured: Boolean(parsed.preferencesConfigured ?? parsed.quickStartCompleted),
      quickStartCompleted: Boolean(parsed.quickStartCompleted),
      createdAt: parsed.createdAt ?? nowIso,
      updatedAt: parsed.updatedAt ?? nowIso,
    };
  } catch {
    return createDefaultVisitorMeta(visitorId, nowIso);
  }
}

export function saveVisitorMeta(meta: VisitorProfileMeta): VisitorProfileMeta {
  const clean: VisitorProfileMeta = {
    ...meta,
    visitorId: getVisitorId(),
    displayName: meta.displayName.trim() || 'Guest Learner',
    nativeLanguage: meta.nativeLanguage?.trim() || 'English',
    focusGoals: sanitizeFocusGoals(meta.focusGoals),
    tutorVibe: sanitizeTutorVibe(meta.tutorVibe),
    dailyTargetMinutes: sanitizeDailyTargetMinutes(meta.dailyTargetMinutes),
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(visitorKey(VISITOR_META_SUFFIX), JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function updateVisitorDisplayName(displayName: string): VisitorProfileMeta {
  const current = loadVisitorMeta();
  return saveVisitorMeta({
    ...current,
    displayName: displayName.trim() || 'Guest Learner',
  });
}

export function markVisitorQuickStartCompleted(): VisitorProfileMeta {
  const current = loadVisitorMeta();
  if (current.quickStartCompleted && current.preferencesConfigured) return current;
  return saveVisitorMeta({
    ...current,
    preferencesConfigured: true,
    quickStartCompleted: true,
  });
}

export function loadCustomGeminiApiKey(): string {
  try {
    return (localStorage.getItem(visitorKey(CUSTOM_GEMINI_KEY_SUFFIX)) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveCustomGeminiApiKey(apiKey: string): void {
  try {
    const clean = apiKey.trim();
    if (!clean) {
      localStorage.removeItem(visitorKey(CUSTOM_GEMINI_KEY_SUFFIX));
    } else {
      localStorage.setItem(visitorKey(CUSTOM_GEMINI_KEY_SUFFIX), clean);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadVoiceChatTranscript(languageCode: string): VoiceChatSnapshot | null {
  try {
    const raw = localStorage.getItem(visitorKey(`${VOICE_CHAT_SUFFIX_PREFIX}${languageCode}`));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VoiceChatSnapshot>;
    if (!parsed || !Array.isArray(parsed.messages) || parsed.messages.length === 0) {
      return null;
    }
    return {
      languageCode,
      mode: parsed.mode === 'roleplay_mission' ? 'roleplay_mission' : 'free_chat',
      scenarioId: typeof parsed.scenarioId === 'string' ? parsed.scenarioId : 'casual_chat',
      missionId: typeof parsed.missionId === 'string' ? parsed.missionId : 'cafe_order',
      messages: parsed.messages,
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveVoiceChatTranscript(snapshot: VoiceChatSnapshot): void {
  try {
    if (!snapshot.messages.length) {
      localStorage.removeItem(visitorKey(`${VOICE_CHAT_SUFFIX_PREFIX}${snapshot.languageCode}`));
      return;
    }
    localStorage.setItem(
      visitorKey(`${VOICE_CHAT_SUFFIX_PREFIX}${snapshot.languageCode}`),
      JSON.stringify({
        ...snapshot,
        messages: snapshot.messages.slice(-60),
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearVoiceChatTranscript(languageCode: string): void {
  try {
    localStorage.removeItem(visitorKey(`${VOICE_CHAT_SUFFIX_PREFIX}${languageCode}`));
  } catch {
    // Ignore
  }
}

export function loadAutoSpeakPreference(): boolean {
  try {
    const raw = localStorage.getItem(visitorKey(AUTO_SPEAK_SUFFIX));
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveAutoSpeakPreference(enabled: boolean): void {
  try {
    localStorage.setItem(visitorKey(AUTO_SPEAK_SUFFIX), String(enabled));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLanguageLevel(languageCode: string): ProficiencyLevel {
  try {
    const key = visitorKey(`${LEVEL_SUFFIX_PREFIX}${languageCode}`);
    const saved = localStorage.getItem(key);
    const normalized = normalizeProficiencyLevel(languageCode, saved);
    if (saved && saved !== normalized) {
      localStorage.setItem(key, normalized);
    }
    return normalized;
  } catch {
    return getDefaultTierForLanguage(languageCode);
  }
}

export function saveLanguageLevel(languageCode: string, level: ProficiencyLevel): void {
  try {
    const normalized = normalizeProficiencyLevel(languageCode, level);
    localStorage.setItem(visitorKey(`${LEVEL_SUFFIX_PREFIX}${languageCode}`), normalized);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLearningProfile(languageCode: string): LanguageLearningProfile | null {
  try {
    const raw = localStorage.getItem(visitorKey(`${PROFILE_SUFFIX_PREFIX}${languageCode}`));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LanguageLearningProfile>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      languageCode,
      completedOnboarding: Boolean(parsed.completedOnboarding),
      startingTier: normalizeProficiencyLevel(languageCode, parsed.startingTier),
      learningGoal: parsed.learningGoal ?? 'Daily Speaking Fluency',
      dailyTargetMinutes: sanitizeDailyTargetMinutes(parsed.dailyTargetMinutes),
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveLearningProfile(profile: LanguageLearningProfile): void {
  try {
    localStorage.setItem(
      visitorKey(`${PROFILE_SUFFIX_PREFIX}${profile.languageCode}`),
      JSON.stringify(profile),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedRoadmap(languageCode: string, tierId: string): LanguageRoadmap | null {
  try {
    const raw = localStorage.getItem(visitorKey(`${ROADMAP_SUFFIX_PREFIX}${languageCode}_${tierId}`));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LanguageRoadmap;
    if (!parsed || !Array.isArray(parsed.units) || parsed.units.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedRoadmap(
  languageCode: string,
  tierId: string,
  roadmap: LanguageRoadmap,
): void {
  try {
    localStorage.setItem(
      visitorKey(`${ROADMAP_SUFFIX_PREFIX}${languageCode}_${tierId}`),
      JSON.stringify(roadmap),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadVoicePersona(): VoicePersonaName {
  try {
    const key = visitorKey(VOICE_PERSONA_SUFFIX);
    const saved = localStorage.getItem(key);
    if (saved === 'Aoede') {
      localStorage.setItem(key, 'Zephyr');
      return 'Zephyr';
    }
    if (
      saved === 'Zephyr' ||
      saved === 'Puck' ||
      saved === 'Kore' ||
      saved === 'Fenrir' ||
      saved === 'Charon'
    ) {
      return saved;
    }
    return 'Zephyr';
  } catch {
    return 'Zephyr';
  }
}

export function saveVoicePersona(voiceName: VoicePersonaName): void {
  try {
    localStorage.setItem(visitorKey(VOICE_PERSONA_SUFFIX), voiceName);
  } catch {
    // Ignore storage quota errors
  }
}

export function getLocalDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getYesterdayDateString(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getLocalDateString(d);
}

export function loadPinnedLanguages(): LanguageOption[] {
  try {
    const raw = localStorage.getItem(visitorKey(PINNED_LANGUAGES_SUFFIX));
    if (!raw) return PINNED_DEFAULT_LANGUAGES;
    const parsed = JSON.parse(raw) as LanguageOption[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return PINNED_DEFAULT_LANGUAGES;
    }
    return parsed;
  } catch {
    return PINNED_DEFAULT_LANGUAGES;
  }
}

export function savePinnedLanguages(languages: LanguageOption[]): void {
  try {
    localStorage.setItem(visitorKey(PINNED_LANGUAGES_SUFFIX), JSON.stringify(languages));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveLanguageCode(pinned: LanguageOption[]): string {
  try {
    const saved = localStorage.getItem(visitorKey(ACTIVE_LANGUAGE_SUFFIX));
    if (saved && pinned.some((lang) => lang.code === saved)) {
      return saved;
    }
    return pinned[0]?.code ?? 'en-US';
  } catch {
    return pinned[0]?.code ?? 'en-US';
  }
}

export function saveActiveLanguageCode(code: string): void {
  try {
    localStorage.setItem(visitorKey(ACTIVE_LANGUAGE_SUFFIX), code);
  } catch {
    // Ignore storage quota errors
  }
}

function createEmptyProgress(languageCode: string): LanguageProgress {
  const today = getLocalDateString();
  return {
    languageCode,
    xp: 0,
    streak: 0,
    lastActiveDate: null,
    completedDate: today,
    todayCompletedSteps: [],
    completedNodeIds: [],
    completedUnitIds: [],
    totalLessonsCompleted: 0,
    recentPhrases: [],
    mistakeBank: [],
    reviewHistory: {},
    todayXp: 0,
    todayXpDate: today,
    goalCelebratedDate: '',
  };
}

export function loadLanguageProgress(languageCode: string): LanguageProgress {
  const today = getLocalDateString();
  const yesterday = getYesterdayDateString();

  try {
    const raw = localStorage.getItem(visitorKey(`${PROGRESS_SUFFIX_PREFIX}${languageCode}`));
    if (!raw) return createEmptyProgress(languageCode);

    const parsed = JSON.parse(raw) as Partial<LanguageProgress>;
    const lastActive = parsed.lastActiveDate ?? null;

    // Preserve streak if user practiced today or yesterday; reset if gap > 1 day
    const effectiveStreak =
      lastActive === today || lastActive === yesterday ? (parsed.streak ?? 0) : 0;

    // Daily mission steps reset cleanly each new calendar day
    const todaySteps =
      parsed.completedDate === today && Array.isArray(parsed.todayCompletedSteps)
        ? parsed.todayCompletedSteps
        : [];

    const todayXp =
      parsed.todayXpDate === today && typeof parsed.todayXp === 'number' ? parsed.todayXp : 0;

    const rawHistory =
      parsed.reviewHistory && typeof parsed.reviewHistory === 'object' ? parsed.reviewHistory : {};
    const sanitizedHistory: Record<string, number> = {};
    for (const [dateKey, count] of Object.entries(rawHistory)) {
      if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
        sanitizedHistory[dateKey] = count;
      }
    }

    return {
      languageCode,
      xp: typeof parsed.xp === 'number' ? parsed.xp : 0,
      streak: effectiveStreak,
      lastActiveDate: lastActive,
      completedDate: today,
      todayCompletedSteps: todaySteps,
      completedNodeIds: Array.isArray(parsed.completedNodeIds) ? parsed.completedNodeIds : [],
      completedUnitIds: Array.isArray(parsed.completedUnitIds) ? parsed.completedUnitIds : [],
      totalLessonsCompleted:
        typeof parsed.totalLessonsCompleted === 'number' ? parsed.totalLessonsCompleted : 0,
      recentPhrases: Array.isArray(parsed.recentPhrases) ? parsed.recentPhrases : [],
      mistakeBank: Array.isArray(parsed.mistakeBank) ? parsed.mistakeBank : [],
      reviewHistory: sanitizedHistory,
      todayXp,
      todayXpDate: today,
      goalCelebratedDate:
        typeof parsed.goalCelebratedDate === 'string' ? parsed.goalCelebratedDate : '',
    };
  } catch {
    return createEmptyProgress(languageCode);
  }
}

export function saveLanguageProgress(progress: LanguageProgress): void {
  try {
    localStorage.setItem(
      visitorKey(`${PROGRESS_SUFFIX_PREFIX}${progress.languageCode}`),
      JSON.stringify(progress),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function recordCompletedStep(
  current: LanguageProgress,
  stepId: DailyStepId,
  practicedPhrases: string[],
  xpReward = 25,
  roadmapMeta?: {nodeId?: string; unitId?: string; isBossCheckpoint?: boolean},
): LanguageProgress {
  const today = getLocalDateString();
  const yesterday = getYesterdayDateString();

  let nextStreak = current.streak;
  if (current.lastActiveDate !== today) {
    if (current.lastActiveDate === yesterday) {
      nextStreak = Math.max(1, current.streak + 1);
    } else {
      nextStreak = 1;
    }
  } else if (nextStreak === 0) {
    nextStreak = 1;
  }

  const existingTodaySteps = current.completedDate === today ? current.todayCompletedSteps : [];
  const updatedSteps: DailyStepId[] = existingTodaySteps.includes(stepId)
    ? existingTodaySteps
    : [...existingTodaySteps, stepId];

  const existingNodes = current.completedNodeIds ?? [];
  const updatedNodes =
    roadmapMeta?.nodeId && !existingNodes.includes(roadmapMeta.nodeId)
      ? [...existingNodes, roadmapMeta.nodeId]
      : existingNodes;

  const existingUnits = current.completedUnitIds ?? [];
  const updatedUnits =
    roadmapMeta?.isBossCheckpoint &&
    roadmapMeta?.unitId &&
    !existingUnits.includes(roadmapMeta.unitId)
      ? [...existingUnits, roadmapMeta.unitId]
      : existingUnits;

  const mergedPhrases = Array.from(
    new Set([...practicedPhrases.filter(Boolean), ...current.recentPhrases]),
  ).slice(0, 12);

  const existingTodayXp =
    current.todayXpDate === today && typeof current.todayXp === 'number' ? current.todayXp : 0;

  const updated: LanguageProgress = {
    ...current,
    xp: current.xp + xpReward,
    streak: nextStreak,
    lastActiveDate: today,
    completedDate: today,
    todayCompletedSteps: updatedSteps,
    completedNodeIds: updatedNodes,
    completedUnitIds: updatedUnits,
    totalLessonsCompleted: current.totalLessonsCompleted + 1,
    recentPhrases: mergedPhrases,
    todayXp: existingTodayXp + xpReward,
    todayXpDate: today,
  };

  saveLanguageProgress(updated);
  return updated;
}

export function recordVoiceSessionXp(
  current: LanguageProgress,
  practicedPhrases: string[],
  xpReward = 40,
): LanguageProgress {
  const today = getLocalDateString();
  const yesterday = getYesterdayDateString();

  let nextStreak = current.streak;
  if (current.lastActiveDate !== today) {
    if (current.lastActiveDate === yesterday) {
      nextStreak = Math.max(1, current.streak + 1);
    } else {
      nextStreak = 1;
    }
  } else if (nextStreak === 0) {
    nextStreak = 1;
  }

  const mergedPhrases = Array.from(
    new Set([...practicedPhrases.filter(Boolean), ...current.recentPhrases]),
  ).slice(0, 12);

  const existingTodayXp =
    current.todayXpDate === today && typeof current.todayXp === 'number' ? current.todayXp : 0;

  const updated: LanguageProgress = {
    ...current,
    xp: current.xp + xpReward,
    streak: nextStreak,
    lastActiveDate: today,
    completedDate: today,
    totalLessonsCompleted: current.totalLessonsCompleted + 1,
    recentPhrases: mergedPhrases,
    todayXp: existingTodayXp + xpReward,
    todayXpDate: today,
  };

  saveLanguageProgress(updated);
  return updated;
}

export function markDailyGoalCelebrated(current: LanguageProgress): LanguageProgress {
  const today = getLocalDateString();
  if (current.goalCelebratedDate === today) return current;
  const updated: LanguageProgress = {
    ...current,
    goalCelebratedDate: today,
  };
  saveLanguageProgress(updated);
  return updated;
}

export function isCardDueToday(item: MistakeItem, nowMs = Date.now()): boolean {
  if (item.nextReviewAt) {
    const dueMs = Date.parse(item.nextReviewAt);
    if (!Number.isNaN(dueMs)) {
      return dueMs <= nowMs;
    }
  }
  return !item.mastered;
}

export function addMistakeToProgress(
  current: LanguageProgress,
  entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>,
): LanguageProgress {
  const duplicate = current.mistakeBank.some(
    (item) => item.phrase.trim().toLowerCase() === entry.phrase.trim().toLowerCase(),
  );
  if (duplicate) return current;

  const nowIso = new Date().toISOString();
  const newItem: MistakeItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    phrase: entry.phrase,
    pronunciationGuide: entry.pronunciationGuide,
    englishMeaning: entry.englishMeaning,
    note: entry.note,
    originalPhrase: entry.originalPhrase,
    exampleSentence: entry.exampleSentence,
    examplePronunciation: entry.examplePronunciation,
    exampleMeaning: entry.exampleMeaning,
    source: entry.source,
    nextReviewAt: entry.nextReviewAt ?? nowIso,
    intervalDays: entry.intervalDays ?? 0,
    reviewCount: entry.reviewCount ?? 0,
    addedAt: nowIso,
    mastered: false,
  };

  const updated: LanguageProgress = {
    ...current,
    mistakeBank: [newItem, ...current.mistakeBank],
  };
  saveLanguageProgress(updated);
  return updated;
}

export function toggleMistakeMasteredInProgress(current: LanguageProgress, id: string): LanguageProgress {
  const now = new Date();
  const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = now.toISOString();

  const updated: LanguageProgress = {
    ...current,
    mistakeBank: current.mistakeBank.map((item) => {
      if (item.id !== id) return item;
      const nextMastered = !item.mastered;
      return {
        ...item,
        mastered: nextMastered,
        intervalDays: nextMastered ? 7 : 0,
        nextReviewAt: nextMastered ? sevenDaysLater : nowIso,
        lastReviewedAt: nowIso,
      };
    }),
  };
  saveLanguageProgress(updated);
  return updated;
}

export function rateMistakeCardInProgress(
  current: LanguageProgress,
  id: string,
  rating: ReviewRating,
): LanguageProgress {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const todayKey = getLocalDateString(new Date(now));

  const intervalDays = rating === 'mastered' ? 7 : rating === 'good' ? 2 : 0;
  const nextReviewAt =
    intervalDays === 0
      ? nowIso
      : new Date(now + intervalDays * 24 * 60 * 60 * 1000).toISOString();

  const existingHistory = current.reviewHistory ?? {};
  const nextHistory: Record<string, number> = {
    ...existingHistory,
    [todayKey]: (existingHistory[todayKey] ?? 0) + 1,
  };

  const cutoff = now - 30 * 24 * 60 * 60 * 1000;
  for (const key of Object.keys(nextHistory)) {
    const parsedTime = Date.parse(`${key}T00:00:00`);
    if (!Number.isNaN(parsedTime) && parsedTime < cutoff) {
      delete nextHistory[key];
    }
  }

  const updated: LanguageProgress = {
    ...current,
    mistakeBank: current.mistakeBank.map((item) => {
      if (item.id !== id) return item;
      return {
        ...item,
        mastered: rating === 'mastered',
        intervalDays,
        nextReviewAt,
        lastReviewedAt: nowIso,
        reviewCount: (item.reviewCount ?? 0) + 1,
      };
    }),
    reviewHistory: nextHistory,
  };

  saveLanguageProgress(updated);
  return updated;
}

export function getLast7DaysReviewSummary(reviewHistory?: Record<string, number>): {
  totalReviews7d: number;
  activeDays7d: number;
  dailyCounts: Array<{date: string; shortLabel: string; count: number}>;
} {
  const history = reviewHistory ?? {};
  const dailyCounts: Array<{date: string; shortLabel: string; count: number}> = [];
  let totalReviews7d = 0;
  let activeDays7d = 0;

  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const dateKey = getLocalDateString(d);
    const shortLabel = d.toLocaleDateString('en-US', {weekday: 'narrow'});
    const count = history[dateKey] ?? 0;
    dailyCounts.push({date: dateKey, shortLabel, count});
    totalReviews7d += count;
    if (count > 0) activeDays7d += 1;
  }

  return {totalReviews7d, activeDays7d, dailyCounts};
}

export function recordReviewSessionXp(
  current: LanguageProgress,
  practicedPhrases: string[],
  xpReward = 15,
): LanguageProgress {
  return recordVoiceSessionXp(current, practicedPhrases, xpReward);
}

export function recordStudioPracticeXp(
  current: LanguageProgress,
  practicedPhrases: string[],
  xpReward = 20,
): LanguageProgress {
  return recordVoiceSessionXp(current, practicedPhrases, xpReward);
}

export function removeMistakeFromProgress(current: LanguageProgress, id: string): LanguageProgress {
  const updated: LanguageProgress = {
    ...current,
    mistakeBank: current.mistakeBank.filter((item) => item.id !== id),
  };
  saveLanguageProgress(updated);
  return updated;
}

const MAX_SEEN_ITEMS = 60;

export const VARIETY_CATEGORIES = [
  'Numbers, Quantities & Prices',
  'Core Action Verbs & Daily Movements',
  'Time, Calendar & Schedules',
  'People, Family & Social Roles',
  'Places, Neighborhood & Transit',
  'Food, Drinks & Ordering Out',
  'Descriptive Adjectives & Qualities',
  'Emotions, Reactions & Opinions',
  'Travel, Directions & Unexpected Moments',
  'Work, Tech & Everyday Errands',
];

function buildSeenKey(tabKey: string, languageCode: string, level: string): string {
  const cleanTab = tabKey.toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const cleanLang = languageCode.toLowerCase().replace(/[^a-z0-9-]/g, '_');
  const cleanLevel = level.toLowerCase().replace(/[^a-z0-9]/g, '_');
  return visitorKey(`${SEEN_ITEMS_SUFFIX_PREFIX}${cleanTab}_${cleanLang}_${cleanLevel}`);
}

export function loadSeenItems(tabKey: string, languageCode: string, level: string): string[] {
  try {
    const raw = localStorage.getItem(buildSeenKey(tabKey, languageCode, level));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(-MAX_SEEN_ITEMS);
  } catch {
    return [];
  }
}

export function appendSeenItems(
  tabKey: string,
  languageCode: string,
  level: string,
  newItems: string[],
): string[] {
  const existing = loadSeenItems(tabKey, languageCode, level);
  const seenSet = new Set(existing.map((s) => s.trim().toLowerCase()));
  const merged = [...existing];
  for (const raw of newItems) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seenSet.has(key)) {
      seenSet.add(key);
      merged.push(clean);
    }
  }
  const capped = merged.slice(-MAX_SEEN_ITEMS);
  try {
    localStorage.setItem(buildSeenKey(tabKey, languageCode, level), JSON.stringify(capped));
  } catch {
    // Ignore storage quota errors
  }
  return capped;
}

export function pickNextVarietyTheme(previousTheme?: string): {
  categoryFocus: string;
  variationSeed: number;
} {
  const candidates = previousTheme
    ? VARIETY_CATEGORIES.filter((c) => c !== previousTheme)
    : VARIETY_CATEGORIES;
  const idx = Math.floor(Math.random() * candidates.length);
  const categoryFocus = candidates[idx] ?? VARIETY_CATEGORIES[0];
  const variationSeed = Math.floor(100000 + Math.random() * 900000);
  return {categoryFocus, variationSeed};
}

function buildPersistentSetKey(tabKey: string, languageCode: string, level: string): string {
  const cleanTab = tabKey.toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const cleanLang = languageCode.toLowerCase().replace(/[^a-z0-9-]/g, '_');
  const cleanLevel = level.toLowerCase().replace(/[^a-z0-9]/g, '_');
  return visitorKey(`cache_set_${cleanTab}_${cleanLang}_${cleanLevel}`);
}

export function loadPersistentSetCache<T>(tabKey: string, languageCode: string, level: string): T | null {
  try {
    const key = buildPersistentSetKey(tabKey, languageCode, level);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function savePersistentSetCache<T>(
  tabKey: string,
  languageCode: string,
  level: string,
  value: T,
): void {
  const key = buildPersistentSetKey(tabKey, languageCode, level);
  const serialized = JSON.stringify(value);
  try {
    localStorage.setItem(key, serialized);
  } catch {
    // Evict older cache_set_ entries for this visitor if localStorage quota is tight
    try {
      const cachePrefix = visitorKey('cache_set_');
      const keysToEvict: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const existingKey = localStorage.key(i);
        if (existingKey && existingKey.startsWith(cachePrefix) && existingKey !== key) {
          keysToEvict.push(existingKey);
        }
      }
      for (const oldKey of keysToEvict.slice(0, 6)) {
        localStorage.removeItem(oldKey);
      }
      localStorage.setItem(key, serialized);
    } catch {
      // Ignore storage quota errors
    }
  }
}

export function loadSessionSetCache<T>(tabKey: string, languageCode: string, level: string): T | null {
  return loadPersistentSetCache<T>(tabKey, languageCode, level);
}

export function saveSessionSetCache<T>(
  tabKey: string,
  languageCode: string,
  level: string,
  value: T,
): void {
  savePersistentSetCache<T>(tabKey, languageCode, level, value);
}

function clearVisitorSessionCache(): void {
  try {
    const prefix = getVisitorPrefix();
    const cachePrefix = `${prefix}cache_set_`;
    const localToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(cachePrefix)) localToRemove.push(k);
    }
    for (const k of localToRemove) {
      localStorage.removeItem(k);
    }
    if (typeof sessionStorage !== 'undefined') {
      const sessionToRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(prefix)) sessionToRemove.push(k);
      }
      for (const k of sessionToRemove) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

export interface ExportedProgressBundle {
  app: 'VocalPulse AI';
  formatVersion: 1;
  exportedAt: string;
  visitorId: string;
  displayName: string;
  data: Record<string, string>;
}

export function exportVisitorProgressJson(): string {
  const meta = loadVisitorMeta();
  const prefix = getVisitorPrefix();
  const data: Record<string, string> = {};

  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const fullKey = localStorage.key(i);
      if (!fullKey || !fullKey.startsWith(prefix)) continue;
      const suffix = fullKey.slice(prefix.length);
      if (!suffix || suffix === CUSTOM_GEMINI_KEY_SUFFIX) continue;
      const val = localStorage.getItem(fullKey);
      if (val !== null) {
        data[suffix] = val;
      }
    }
  } catch {
    // Ignore storage access errors
  }

  const bundle: ExportedProgressBundle = {
    app: 'VocalPulse AI',
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    visitorId: meta.visitorId,
    displayName: meta.displayName,
    data,
  };
  return JSON.stringify(bundle, null, 2);
}

export function importVisitorProgressJson(rawJson: string): {
  ok: true;
  displayName: string;
  importedCount: number;
} | {
  ok: false;
  error: string;
} {
  try {
    const parsed = JSON.parse(rawJson) as Partial<ExportedProgressBundle>;
    if (
      !parsed ||
      parsed.app !== 'VocalPulse AI' ||
      !parsed.data ||
      typeof parsed.data !== 'object' ||
      Array.isArray(parsed.data)
    ) {
      return {ok: false, error: 'This file is not a valid VocalPulse AI progress backup.'};
    }

    const prefix = getVisitorPrefix();
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const fullKey = localStorage.key(i);
      if (!fullKey || !fullKey.startsWith(prefix)) continue;
      const suffix = fullKey.slice(prefix.length);
      if (suffix === CUSTOM_GEMINI_KEY_SUFFIX) continue;
      keysToDelete.push(fullKey);
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k);
    }

    let importedCount = 0;
    for (const [suffix, value] of Object.entries(parsed.data)) {
      if (!suffix || suffix === CUSTOM_GEMINI_KEY_SUFFIX || typeof value !== 'string') continue;
      localStorage.setItem(visitorKey(suffix), value);
      importedCount += 1;
    }

    const currentMeta = loadVisitorMeta();
    const restoredName =
      typeof parsed.displayName === 'string' && parsed.displayName.trim()
        ? parsed.displayName.trim()
        : currentMeta.displayName;
    const savedMeta = saveVisitorMeta({
      ...currentMeta,
      displayName: restoredName,
      preferencesConfigured: true,
      quickStartCompleted: true,
    });
    clearVisitorSessionCache();

    return {ok: true, displayName: savedMeta.displayName, importedCount};
  } catch {
    return {ok: false, error: 'Could not read JSON file. Please check the file format.'};
  }
}

export function resetVisitorProgressData(): VisitorProfileMeta {
  const prefix = getVisitorPrefix();
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const fullKey = localStorage.key(i);
      if (!fullKey || !fullKey.startsWith(prefix)) continue;
      const suffix = fullKey.slice(prefix.length);
      if (suffix === CUSTOM_GEMINI_KEY_SUFFIX) continue;
      keysToDelete.push(fullKey);
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }

  clearVisitorSessionCache();
  const nowIso = new Date().toISOString();
  return saveVisitorMeta({
    ...createDefaultVisitorMeta(getVisitorId(), nowIso),
    preferencesConfigured: true,
    quickStartCompleted: true,
  });
}
