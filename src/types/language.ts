export type AppTab = 'daily_path' | 'voice_friend' | 'academy' | 'pronunciation' | 'mistake_bank';

export type DailyStepId = 'warmup' | 'phrasing' | 'builder' | 'speaking';

export type ProficiencyLevel = string;

export interface ProficiencyTier {
  id: string;
  shortLabel: string;
  fullLabel: string;
  examTag?: string;
  rank: number;
  description: string;
  aiCalibration: string;
  ttsRate: number;
}

export interface LanguageProficiencyLadder {
  scaleName: string;
  scaleDescription: string;
  tiers: ProficiencyTier[];
}

export type LearningGoal =
  | 'Daily Speaking Fluency'
  | 'Career & Tech Interviews'
  | 'Travel & Culture'
  | 'Media, Anime & Reading';

export type DailyTargetMinutes = 5 | 10 | 15 | 30;

export type TutorVibe =
  | 'Warm & Encouraging Friend'
  | 'Direct & Detailed Coach'
  | 'Playful & Energetic';

export type FocusTopic =
  | 'Daily Casual Conversation'
  | 'Job & Tech Interviews'
  | 'Travel & Survival'
  | 'Pronunciation & Accent'
  | 'Reading & Characters'
  | 'Anime / Media';

export interface LanguageLearningProfile {
  languageCode: string;
  completedOnboarding: boolean;
  startingTier: string;
  learningGoal: LearningGoal;
  dailyTargetMinutes: DailyTargetMinutes;
  updatedAt: string;
}

export interface VisitorProfileMeta {
  visitorId: string;
  displayName: string;
  nativeLanguage: string;
  focusGoals: FocusTopic[];
  tutorVibe: TutorVibe;
  dailyTargetMinutes: DailyTargetMinutes;
  preferencesConfigured: boolean;
  quickStartCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export type VoicePersonaName = 'Zephyr' | 'Puck' | 'Kore' | 'Fenrir' | 'Charon';

export interface VoicePersonaOption {
  id: VoicePersonaName;
  label: string;
  descriptor: string;
}

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  shortTag: string;
  guideLabel: string;
  isDefaultPinned?: boolean;
}

export type FlashcardSource = 'voice_friend' | 'pronunciation' | 'daily_path' | 'custom';

export type ReviewRating = 'again' | 'good' | 'mastered';

export interface MistakeItem {
  id: string;
  phrase: string;
  pronunciationGuide: string;
  englishMeaning: string;
  note: string;
  addedAt: string;
  mastered: boolean;
  originalPhrase?: string;
  exampleSentence?: string;
  examplePronunciation?: string;
  exampleMeaning?: string;
  source?: FlashcardSource;
  nextReviewAt?: string;
  intervalDays?: number;
  reviewCount?: number;
  lastReviewedAt?: string;
}

export interface EnrichedPhraseResult {
  originalInput: string;
  naturalPhrase: string;
  pronunciationGuide: string;
  englishMeaning: string;
  whyNatural: string;
  exampleSentence: string;
  examplePronunciation: string;
  exampleMeaning: string;
}

export interface LanguageProgress {
  languageCode: string;
  xp: number;
  streak: number;
  lastActiveDate: string | null;
  completedDate: string;
  todayCompletedSteps: DailyStepId[];
  completedNodeIds: string[];
  completedUnitIds: string[];
  totalLessonsCompleted: number;
  recentPhrases: string[];
  mistakeBank: MistakeItem[];
  reviewHistory?: Record<string, number>;
  todayXp?: number;
  todayXpDate?: string;
  goalCelebratedDate?: string;
}

export interface DailyStepDefinition {
  id: DailyStepId;
  stepNumber: number;
  title: string;
  subtitle: string;
  focus: string;
  durationLabel: string;
  xpReward: number;
  unitId?: string;
  unitTitle?: string;
  nodeId?: string;
  isBossCheckpoint?: boolean;
}

export interface RoadmapLessonNode {
  id: string;
  stepId: DailyStepId;
  nodeNumber: number;
  title: string;
  subtitle: string;
  focus: string;
  durationLabel: string;
  xpReward: number;
  isBossCheckpoint: boolean;
}

export interface RoadmapUnit {
  id: string;
  unitNumber: number;
  title: string;
  subtitle: string;
  grammarFocus: string;
  keyOutcomes: string[];
  nodes: RoadmapLessonNode[];
}

export interface LanguageRoadmap {
  tierId: string;
  scaleName: string;
  goalLabel: string;
  setTitle?: string;
  setDescription?: string;
  units: RoadmapUnit[];
}

export interface UnitCheatSheet {
  unitTitle: string;
  tierLabel: string;
  summary: string;
  grammarRules: Array<{
    title: string;
    formula: string;
    explanation: string;
    exampleNative: string;
    exampleGuide: string;
    exampleEnglish: string;
  }>;
  keyVocabulary: Array<{
    phrase: string;
    pronunciationGuide: string;
    englishMeaning: string;
    usageNote: string;
  }>;
  commonPitfall: string;
}

export interface PlacementQuestion {
  id: string;
  tierTarget: string;
  prompt: string;
  nativeSnippet: string;
  pronunciationGuide: string;
  options: string[];
  correctOptionIndex: number;
}

export interface PlacementEvaluation {
  recommendedTier: string;
  summary: string;
  strengthNote: string;
}

export type AcademyKind =
  | 'kana_kanji'
  | 'hangul'
  | 'pinyin_hanzi'
  | 'script_alphabet'
  | 'phonics';

export interface AcademyTabConfig {
  kind: AcademyKind;
  desktopLabel: string;
  mobileLabel: string;
  title: string;
  subtitle: string;
}

export interface AcademyCharacterItem {
  id: string;
  symbol: string;
  reading: string;
  secondaryReading?: string;
  meaningOrRule: string;
  strokeOrArticulationTip: string;
  exampleWord: string;
  exampleReading: string;
  exampleMeaning: string;
  categoryTag: string;
}

export interface AcademyQuizQuestion {
  id: string;
  prompt: string;
  audioText: string;
  displayHint: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
}

export interface AcademyPack {
  headline: string;
  overview: string;
  setTitle?: string;
  setDescription?: string;
  items: AcademyCharacterItem[];
  quizQuestions: AcademyQuizQuestion[];
}

export type QuestionType = 'multiple_choice' | 'sentence_order' | 'speaking_prompt';

export interface LessonQuestion {
  id: string;
  questionType: QuestionType;
  prompt: string;
  targetPhrase: string;
  pronunciationGuide: string;
  englishMeaning: string;
  culturalTip: string;
  phoneticFocus: string;
  options: string[];
  correctOptionIndex: number;
  expectedChunks: string[];
}

export interface GeneratedLesson {
  lessonTitle: string;
  lessonSummary: string;
  questions: LessonQuestion[];
}

export interface ShadowPhrase {
  id: string;
  contextLabel: string;
  phrase: string;
  pronunciationGuide: string;
  englishMeaning: string;
}

export type WordMatchStatus = 'matched' | 'close' | 'missed';

export interface ShadowWordResult {
  word: string;
  status: WordMatchStatus;
  heardAs: string;
}

export interface ShadowScoreResult {
  clarityScore: number;
  overallPraise: string;
  wordResults: ShadowWordResult[];
  tongueAndStressTip: string;
}

export interface NativePhrasingAlternative {
  tier: 'Casual Friend' | 'Everyday Natural' | 'Confident Pro' | string;
  phrase: string;
  pronunciationGuide: string;
  englishNuance: string;
}

export interface NativePhrasingResult {
  whyTextbook: string;
  alternatives: NativePhrasingAlternative[];
}

export interface VoiceCorrectionAlternative {
  phrase: string;
  pronunciationGuide: string;
  nuance: string;
}

export interface VoiceCorrection {
  reason: string;
  naturalAlternatives: VoiceCorrectionAlternative[];
}

export interface VocabHighlight {
  word: string;
  pronunciationGuide: string;
  meaning: string;
}

export interface VoiceChatMessage {
  id: string;
  role: 'ai' | 'user';
  text: string;
  pronunciationGuide?: string;
  englishMeaning?: string;
  hasCorrection?: boolean;
  correction?: VoiceCorrection | null;
  vocabularyHighlight?: VocabHighlight | null;
}

export interface VoiceSessionSummary {
  fluencyScore: number;
  xpAwarded?: number;
  summaryFeedback: string;
  keyCorrections: Array<{
    original: string;
    naturalPhrase: string;
    pronunciationGuide: string;
    englishMeaning: string;
    reason: string;
  }>;
  newVocabulary: VocabHighlight[];
}

export type VoiceFriendMode = 'free_chat' | 'roleplay_mission';

export interface VoiceChatSnapshot {
  languageCode: string;
  mode: VoiceFriendMode;
  scenarioId: string;
  missionId: string;
  messages: VoiceChatMessage[];
  updatedAt: string;
}

export interface MissionObjective {
  id: string;
  label: string;
  completed: boolean;
}

export interface RoleplayMissionOption {
  id: string;
  title: string;
  subtitle: string;
  context: string;
  aiRole: string;
  durationHint: string;
  objectives: Array<{id: string; label: string}>;
}

export type StudioModuleId =
  | 'shadow_score'
  | 'native_fixer'
  | 'dictation_lab'
  | 'story_reader'
  | 'grammar_explorer'
  | 'idioms_explorer'
  | 'speed_reflex';

export interface DictationLine {
  speaker?: string;
  text: string;
  pronunciationGuide: string;
  englishMeaning: string;
}

export interface DictationComprehensionQuestion {
  id: string;
  question: string;
  options: string[];
  correctOptionIndex: number;
  explanation: string;
}

export interface DictationExercise {
  id: string;
  mode: 'sentence' | 'dialogue';
  topicLabel: string;
  setTitle?: string;
  setDescription?: string;
  fullText: string;
  pronunciationGuide: string;
  englishMeaning: string;
  lines: DictationLine[];
  listeningTip: string;
  comprehensionQuestions: DictationComprehensionQuestion[];
}

export interface StoryWordToken {
  surface: string;
  reading: string;
  meaning: string;
  note: string;
}

export interface StorySentence {
  id: string;
  text: string;
  pronunciationGuide: string;
  englishTranslation: string;
  words: StoryWordToken[];
}

export interface GradedStory {
  id: string;
  title: string;
  sceneContext: string;
  setTitle?: string;
  setDescription?: string;
  sentences: StorySentence[];
}

export interface GrammarChallenge {
  id: string;
  drillType: 'fill_blank' | 'word_order';
  promptEnglish: string;
  sentenceWithBlank: string;
  hint: string;
  expectedAnswer: string;
  acceptableVariants: string[];
  scrambledChunks: string[];
  expectedChunks: string[];
  pronunciationGuide: string;
  explanation: string;
}

export interface GrammarExample {
  phrase: string;
  pronunciationGuide: string;
  englishMeaning: string;
}

export interface GrammarDrill {
  id: string;
  grammarFocus: string;
  patternName: string;
  patternFormula: string;
  intuition: string;
  setTitle?: string;
  setDescription?: string;
  examples: GrammarExample[];
  challenges: GrammarChallenge[];
}

export interface IdiomItem {
  id: string;
  tag: string;
  expression: string;
  pronunciationGuide: string;
  textbookEquivalent: string;
  naturalMeaning: string;
  culturalContext: string;
  exampleSentence: string;
  examplePronunciation: string;
  exampleMeaning: string;
}

export interface DailyIdiomsPack {
  id: string;
  themeLabel: string;
  setTitle?: string;
  setDescription?: string;
  items: IdiomItem[];
}

export interface ReflexPromptItem {
  id: string;
  situationTag: string;
  promptText: string;
  pronunciationGuide: string;
  englishHint: string;
  sampleNaturalReplies: string[];
}

export interface ReflexScoreResult {
  naturalnessScore: number;
  speedRating: string;
  feedback: string;
  betterReply: {
    phrase: string;
    pronunciationGuide: string;
    englishMeaning: string;
  };
}
