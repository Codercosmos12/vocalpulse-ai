import {useEffect, useState} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Globe,
  Loader2,
  Plus,
  Sparkles,
  User,
  Volume2,
  Zap,
} from 'lucide-react';
import {motion} from 'motion/react';
import {VOICE_PERSONAS} from '../data/languages';
import {
  DAILY_TARGETS,
  FOCUS_TOPICS,
  NATIVE_LANGUAGES,
  TUTOR_VIBES,
  getDefaultTierForLanguage,
  getProficiencyLadder,
} from '../data/proficiency';
import type {
  DailyTargetMinutes,
  FocusTopic,
  LanguageLearningProfile,
  LanguageOption,
  PlacementEvaluation,
  PlacementQuestion,
  ProficiencyLevel,
  TutorVibe,
  VisitorProfileMeta,
  VoicePersonaName,
} from '../types/language';
import {apiFetch} from '../utils/apiClient';
import {AudioListenButton} from './AudioListenButton';

export interface PersonalizationWizardResult {
  displayName: string;
  nativeLanguage: string;
  targetLanguageCode: string;
  startingTier: ProficiencyLevel;
  focusGoals: FocusTopic[];
  tutorVibe: TutorVibe;
  dailyTargetMinutes: DailyTargetMinutes;
  voiceName: VoicePersonaName;
}

interface OnboardingModalProps {
  isOpen: boolean;
  activeLanguage: LanguageOption;
  pinnedLanguages: LanguageOption[];
  currentLevel: ProficiencyLevel;
  voiceName: VoicePersonaName;
  visitorMeta: VisitorProfileMeta;
  existingProfile: LanguageLearningProfile | null;
  onSelectLanguage: (code: string) => void;
  onOpenAddLanguage: () => void;
  onQuickDemoSkip: () => void;
  onClose: () => void;
  onSavePersonalization: (result: PersonalizationWizardResult) => void;
}

const VOICE_SAMPLE_TEXT: Record<string, string> = {
  'en-US': "Hey! I'm excited to practice speaking with you today.",
  'ja-JP': 'こんにちは！今日も楽しく日本語を話しましょうね。',
  'zh-CN': '你好！今天我们一起轻松练习说中文吧。',
  'ko-KR': '안녕! 오늘도 편하게 친구처럼 이야기해 봐요.',
  'es-ES': '¡Hola! Qué gusto practicar español contigo hoy.',
  'fr-FR': 'Salut ! Ravi de pratiquer le français avec toi aujourd’hui.',
  'de-DE': 'Hallo! Schön, heute gemeinsam mit dir Deutsch zu sprechen.',
};

export function OnboardingModal({
  isOpen,
  activeLanguage,
  pinnedLanguages,
  currentLevel,
  voiceName,
  visitorMeta,
  existingProfile,
  onSelectLanguage,
  onOpenAddLanguage,
  onQuickDemoSkip,
  onClose,
  onSavePersonalization,
}: OnboardingModalProps) {
  const ladder = getProficiencyLadder(activeLanguage.code);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [nickname, setNickname] = useState(
    visitorMeta.displayName === 'Guest Learner' ? '' : visitorMeta.displayName,
  );
  const [nativeLanguage, setNativeLanguage] = useState(visitorMeta.nativeLanguage || 'English');
  const [selectedTier, setSelectedTier] = useState<string>(
    currentLevel || getDefaultTierForLanguage(activeLanguage.code),
  );
  const [focusGoals, setFocusGoals] = useState<FocusTopic[]>(
    visitorMeta.focusGoals?.length ? visitorMeta.focusGoals : ['Daily Casual Conversation'],
  );
  const [tutorVibe, setTutorVibe] = useState<TutorVibe>(
    visitorMeta.tutorVibe || 'Warm & Encouraging Friend',
  );
  const [selectedMinutes, setSelectedMinutes] = useState<DailyTargetMinutes>(
    visitorMeta.dailyTargetMinutes ?? existingProfile?.dailyTargetMinutes ?? 10,
  );
  const [selectedVoice, setSelectedVoice] = useState<VoicePersonaName>(voiceName || 'Zephyr');

  // Optional 3-question adaptive placement check inside Card 2
  const [placementMode, setPlacementMode] = useState<'pick' | 'quiz' | 'result'>('pick');
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<PlacementQuestion[]>([]);
  const [questionIdx, setQuestionIdx] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const [answersRecord, setAnswersRecord] = useState<
    Array<{tierTarget: string; correct: boolean; prompt: string}>
  >([]);
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<PlacementEvaluation | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setNickname(visitorMeta.displayName === 'Guest Learner' ? '' : visitorMeta.displayName);
    setNativeLanguage(visitorMeta.nativeLanguage || 'English');
    setSelectedTier(currentLevel || getDefaultTierForLanguage(activeLanguage.code));
    setFocusGoals(
      visitorMeta.focusGoals?.length ? visitorMeta.focusGoals : ['Daily Casual Conversation'],
    );
    setTutorVibe(visitorMeta.tutorVibe || 'Warm & Encouraging Friend');
    setSelectedMinutes(visitorMeta.dailyTargetMinutes ?? existingProfile?.dailyTargetMinutes ?? 10);
    setSelectedVoice(voiceName || 'Zephyr');
    setPlacementMode('pick');
    setQuizError(null);
    setQuestions([]);
    setQuestionIdx(0);
    setSelectedAnswer(null);
    setAnswersRecord([]);
    setEvaluation(null);
  }, [isOpen, visitorMeta, voiceName, existingProfile?.dailyTargetMinutes]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedTier(currentLevel || getDefaultTierForLanguage(activeLanguage.code));
    setPlacementMode('pick');
    setQuizError(null);
  }, [activeLanguage.code, currentLevel, isOpen]);

  if (!isOpen) return null;

  const toggleFocusGoal = (topic: FocusTopic) => {
    setFocusGoals((prev) => {
      if (prev.includes(topic)) {
        return prev.length > 1 ? prev.filter((item) => item !== topic) : prev;
      }
      return [...prev, topic];
    });
  };

  const startAdaptivePlacement = async () => {
    setPlacementMode('quiz');
    setQuizLoading(true);
    setQuizError(null);
    setQuestions([]);
    setQuestionIdx(0);
    setSelectedAnswer(null);
    setAnswersRecord([]);
    setEvaluation(null);

    try {
      const response = await apiFetch('/api/placement-questions', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          languageCode: activeLanguage.code,
          scaleName: ladder.scaleName,
          tierIds: ladder.tiers.map((t) => t.id),
        }),
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error(data.error || 'Could not load adaptive placement check.');
      }
      setQuestions(data.questions as PlacementQuestion[]);
    } catch (err) {
      setQuizError(
        err instanceof Error ? err.message : 'Unable to connect to placement generator.',
      );
    } finally {
      setQuizLoading(false);
    }
  };

  const handleSubmitPlacementAnswer = async () => {
    const q = questions[questionIdx];
    if (!q || selectedAnswer === null) return;

    const isCorrect = selectedAnswer === q.correctOptionIndex;
    const nextRecords = [
      ...answersRecord,
      {tierTarget: q.tierTarget, correct: isCorrect, prompt: q.prompt},
    ];
    setAnswersRecord(nextRecords);

    if (questionIdx + 1 < questions.length) {
      setQuestionIdx((i) => i + 1);
      setSelectedAnswer(null);
      return;
    }

    setEvaluating(true);
    setQuizError(null);
    try {
      const response = await apiFetch('/api/placement-evaluate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          languageCode: activeLanguage.code,
          scaleName: ladder.scaleName,
          tierIds: ladder.tiers.map((t) => t.id),
          results: nextRecords,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.recommendedTier) {
        throw new Error(data.error || 'Could not evaluate placement check.');
      }
      const evalResult = data as PlacementEvaluation;
      setEvaluation(evalResult);
      setSelectedTier(evalResult.recommendedTier);
      setPlacementMode('result');
    } catch (err) {
      const correctCount = nextRecords.filter((r) => r.correct).length;
      const fallbackIdx =
        correctCount === 0
          ? 0
          : correctCount === 1
            ? Math.min(1, ladder.tiers.length - 1)
            : correctCount === 2
              ? Math.min(3, ladder.tiers.length - 1)
              : Math.min(4, ladder.tiers.length - 1);
      const fallbackTier = ladder.tiers[fallbackIdx]?.id ?? ladder.tiers[0].id;
      setEvaluation({
        recommendedTier: fallbackTier,
        summary: `Based on ${correctCount}/${nextRecords.length} correct answers, ${fallbackTier} is a comfortable starting tier for your ${activeLanguage.name} path.`,
        strengthNote: 'You can adjust your tier anytime from Learn or Settings.',
      });
      setSelectedTier(fallbackTier);
      setPlacementMode('result');
      console.error('[VocalPulse PlacementFallback]', err);
    } finally {
      setEvaluating(false);
    }
  };

  const handleFinish = () => {
    onSavePersonalization({
      displayName: nickname.trim() || 'Guest Learner',
      nativeLanguage,
      targetLanguageCode: activeLanguage.code,
      startingTier: selectedTier,
      focusGoals,
      tutorVibe,
      dailyTargetMinutes: selectedMinutes,
      voiceName: selectedVoice,
    });
  };

  const currentPlacementQ = questions[questionIdx];
  const cardVoices = VOICE_PERSONAS.slice(0, 4);
  const voicePreviewText =
    VOICE_SAMPLE_TEXT[activeLanguage.code] ??
    `Hey ${nickname.trim() || 'there'}! Let's practice ${activeLanguage.name} naturally together.`;

  const stepHeadings: Record<1 | 2 | 3 | 4, {eyebrow: string; title: string}> = {
    1: {
      eyebrow: 'Card 1 of 4 · Personal Profile',
      title: 'Your Name & Native Language',
    },
    2: {
      eyebrow: 'Card 2 of 4 · Speaking Path',
      title: 'Target Language & Current Level',
    },
    3: {
      eyebrow: 'Card 3 of 4 · AI Coach Calibration',
      title: 'Main Focus & Speaking Style',
    },
    4: {
      eyebrow: 'Card 4 of 4 · Rhythm & Voice',
      title: 'Daily Goal & Voice Preference',
    },
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-modal-title"
    >
      <motion.div
        initial={{opacity: 0, y: 16, scale: 0.98}}
        animate={{opacity: 1, y: 0, scale: 1}}
        transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
        className="w-full sm:max-w-2xl bg-white border border-stone-200 rounded-t-3xl sm:rounded-2xl shadow-2xl shadow-stone-900/15 max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Header with Prominent Top-Right Skip / Quick Demo CTA */}
        <div className="px-5 py-4 border-b border-stone-200/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-indigo-600">
                Personalize Your Experience · {stepHeadings[step].eyebrow}
              </div>
              <h2 id="onboarding-modal-title" className="text-base sm:text-lg font-bold text-stone-900 truncate">
                {stepHeadings[step].title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={visitorMeta.preferencesConfigured ? onClose : onQuickDemoSkip}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 border border-stone-200/80 text-stone-700 text-xs font-semibold cursor-pointer shrink-0 transition-colors"
          >
            {visitorMeta.preferencesConfigured ? 'Close' : 'Skip for Now / Quick Demo'}
          </button>
        </div>

        {/* 4-Card Progress Indicator */}
        <div className="px-5 pt-3">
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 3, 4].map((s) => (
              <div
                key={s}
                className={`h-1.5 rounded-full transition-colors ${
                  s <= step ? 'bg-indigo-600' : 'bg-stone-100'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Card Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {step === 1 && (
            <div className="space-y-5">
              <div className="space-y-2">
                <label
                  htmlFor="onboarding-nickname"
                  className="text-xs font-semibold text-stone-700 flex items-center gap-1.5"
                >
                  <User className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Nickname or First Name (optional)</span>
                </label>
                <input
                  id="onboarding-nickname"
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  maxLength={40}
                  placeholder="Guest Learner (or type your name, e.g., Maya)"
                  className="w-full h-11 px-4 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-colors"
                />
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Your Native Language</span>
                  </div>
                  <p className="text-xs text-stone-500 mt-0.5">
                    AI explanations, phrasing notes, and translations will be written in your mother tongue.
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {NATIVE_LANGUAGES.map((lang) => {
                    const selected = nativeLanguage === lang.name;
                    return (
                      <button
                        key={lang.name}
                        type="button"
                        onClick={() => setNativeLanguage(lang.name)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          selected
                            ? 'bg-indigo-50 border-indigo-400 shadow-sm'
                            : 'bg-white hover:bg-stone-50 border-stone-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-stone-900 truncate">
                            {lang.name}
                          </div>
                          <div className="text-xs text-stone-500 truncate">{lang.nativeLabel}</div>
                        </div>
                        {selected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <>
              {placementMode === 'pick' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-stone-700">
                      Pick Your Primary Language to Practice
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {pinnedLanguages.map((lang) => {
                        const isLangActive = lang.code === activeLanguage.code;
                        return (
                          <button
                            key={lang.code}
                            type="button"
                            onClick={() => onSelectLanguage(lang.code)}
                            className={`min-h-[38px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                              isLangActive
                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                                : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-700'
                            }`}
                          >
                            <span className="font-mono text-[11px] opacity-85">{lang.shortTag}</span>
                            <span>{lang.name}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={onOpenAddLanguage}
                        className="min-h-[38px] px-3.5 py-2 rounded-xl border border-dashed border-stone-300 hover:border-indigo-300 bg-white text-xs sm:text-sm font-semibold text-indigo-600 inline-flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Custom Language</span>
                      </button>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-xs sm:text-sm font-semibold text-stone-900">
                        Not sure which {ladder.scaleName} tier fits you?
                      </div>
                      <p className="text-xs text-stone-600 mt-0.5">
                        Take an optional 3-question audio placement check.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={startAdaptivePlacement}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      Quick Placement Check
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-stone-600">
                      Select Your {activeLanguage.name} Starting Tier ({ladder.scaleName})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {ladder.tiers.map((tier) => {
                        const isSelected = selectedTier === tier.id;
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            onClick={() => setSelectedTier(tier.id)}
                            className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-start justify-between gap-2.5 ${
                              isSelected
                                ? 'bg-indigo-50 border-indigo-400 shadow-sm'
                                : 'bg-white hover:bg-stone-50 border-stone-200'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-bold text-stone-900">
                                  {tier.fullLabel}
                                </span>
                                {tier.examTag && (
                                  <span className="text-[11px] font-mono text-indigo-600 font-semibold">
                                    {tier.examTag}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                                {tier.description}
                              </p>
                            </div>
                            {isSelected && (
                              <Check className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {placementMode === 'quiz' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setPlacementMode('pick')}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-stone-900 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to tier list</span>
                    </button>
                    {!quizLoading && questions.length > 0 && (
                      <span className="text-xs font-mono text-indigo-600 font-semibold">
                        Question {questionIdx + 1} of {questions.length} · Measuring{' '}
                        {currentPlacementQ?.tierTarget}
                      </span>
                    )}
                  </div>

                  {quizLoading || evaluating ? (
                    <div className="py-12 flex flex-col items-center justify-center text-center">
                      <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
                      <p className="text-sm font-medium text-stone-700 mt-3">
                        {evaluating
                          ? `Calibrating your ${ladder.scaleName} placement...`
                          : `Preparing adaptive ${activeLanguage.name} placement check...`}
                      </p>
                    </div>
                  ) : quizError ? (
                    <div className="p-5 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-700 space-y-3">
                      <p>{quizError}</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={startAdaptivePlacement}
                          className="px-4 py-2 rounded-xl bg-white border border-rose-200 text-xs font-semibold cursor-pointer"
                        >
                          Retry Check
                        </button>
                        <button
                          type="button"
                          onClick={() => setPlacementMode('pick')}
                          className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold cursor-pointer"
                        >
                          Pick Manually
                        </button>
                      </div>
                    </div>
                  ) : currentPlacementQ ? (
                    <div className="space-y-4">
                      <div className="p-5 rounded-2xl bg-stone-50 border border-stone-200/90 space-y-3">
                        <div className="text-xs font-semibold text-indigo-600">
                          {currentPlacementQ.prompt}
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="text-xl font-bold text-stone-900">
                              {currentPlacementQ.nativeSnippet}
                            </div>
                            <div className="text-xs font-mono text-stone-500 mt-1">
                              {currentPlacementQ.pronunciationGuide}
                            </div>
                          </div>
                          <AudioListenButton
                            text={currentPlacementQ.nativeSnippet}
                            langCode={activeLanguage.code}
                            languageName={activeLanguage.name}
                            voiceName={selectedVoice}
                            size="sm"
                            variant="primary"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        {currentPlacementQ.options.map((opt, idx) => {
                          const active = selectedAnswer === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setSelectedAnswer(idx)}
                              className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl border text-left text-sm font-medium flex items-center gap-3 transition-colors cursor-pointer ${
                                active
                                  ? 'bg-indigo-50 border-indigo-500 text-stone-900'
                                  : 'bg-white hover:bg-stone-50 border-stone-200 text-stone-800'
                              }`}
                            >
                              <span className="w-6 h-6 rounded-md bg-stone-100 border border-stone-200 flex items-center justify-center font-mono text-xs text-stone-600 shrink-0">
                                {idx + 1}
                              </span>
                              <span>{opt}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={selectedAnswer === null}
                          onClick={handleSubmitPlacementAnswer}
                          className="min-h-[44px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
                        >
                          {questionIdx + 1 < questions.length ? 'Next Question' : 'See My Level'}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}

              {placementMode === 'result' && evaluation && (
                <div className="space-y-4">
                  <div className="p-6 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                    <div className="flex items-center gap-2 text-emerald-700 text-xs font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Recommended {ladder.scaleName} Placement</span>
                    </div>
                    <div className="text-2xl font-bold text-stone-900">
                      {ladder.tiers.find((t) => t.id === evaluation.recommendedTier)?.fullLabel ??
                        evaluation.recommendedTier}
                    </div>
                    <p className="text-sm text-stone-700 leading-relaxed">{evaluation.summary}</p>
                    <p className="text-xs text-emerald-800 font-medium">{evaluation.strengthNote}</p>
                  </div>

                  <div className="flex items-center justify-between text-xs text-stone-500">
                    <span>Want a different starting point?</span>
                    <button
                      type="button"
                      onClick={() => setPlacementMode('pick')}
                      className="font-semibold text-indigo-600 hover:text-indigo-500 cursor-pointer"
                    >
                      Adjust Tier Manually
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div>
                  <div className="text-xs font-semibold text-stone-700">
                    Main Focus Areas (select one or more)
                  </div>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Your Daily Path scenarios and AI Voice Friend topics adapt around these goals.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {FOCUS_TOPICS.map((topic) => {
                    const active = focusGoals.includes(topic);
                    return (
                      <button
                        key={topic}
                        type="button"
                        onClick={() => toggleFocusGoal(topic)}
                        className={`min-h-[38px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          active
                            ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
                            : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-700'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                        <span>{topic}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-stone-700">Preferred AI Tutor Vibe</div>
                <div className="grid grid-cols-1 gap-2.5">
                  {TUTOR_VIBES.map((vibe) => {
                    const selected = tutorVibe === vibe.id;
                    return (
                      <button
                        key={vibe.id}
                        type="button"
                        onClick={() => setTutorVibe(vibe.id)}
                        className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-start justify-between gap-3 ${
                          selected
                            ? 'bg-indigo-50 border-indigo-400 shadow-sm'
                            : 'bg-white hover:bg-stone-50 border-stone-200'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-bold text-stone-900">{vibe.id}</div>
                          <p className="text-xs text-stone-500 mt-0.5 leading-relaxed">
                            {vibe.description}
                          </p>
                        </div>
                        {selected && <Check className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Daily Study &amp; XP Goal</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {DAILY_TARGETS.map((target) => {
                    const isSelected = selectedMinutes === target.minutes;
                    return (
                      <button
                        key={target.minutes}
                        type="button"
                        onClick={() => setSelectedMinutes(target.minutes)}
                        className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-start justify-between gap-2 ${
                          isSelected
                            ? 'bg-indigo-50 border-indigo-400 shadow-sm'
                            : 'bg-white hover:bg-stone-50 border-stone-200'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                            <span>{target.label}</span>
                            <span className="text-xs font-mono text-indigo-600 font-semibold">
                              · {target.xpGoal} XP
                            </span>
                          </div>
                          <div className="text-xs text-stone-500 mt-0.5">{target.caption}</div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Gemini Human Voice Persona</span>
                  </div>
                  <AudioListenButton
                    text={voicePreviewText}
                    langCode={activeLanguage.code}
                    languageName={activeLanguage.name}
                    voiceName={selectedVoice}
                    label={`Preview ${selectedVoice}`}
                    size="sm"
                    variant="primary"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {cardVoices.map((persona) => {
                    const isSelected = selectedVoice === persona.id;
                    return (
                      <button
                        key={persona.id}
                        type="button"
                        onClick={() => setSelectedVoice(persona.id)}
                        className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-indigo-50 border-indigo-400 shadow-sm'
                            : 'bg-white hover:bg-stone-50 border-stone-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-stone-900">{persona.label}</div>
                          <div className="text-xs text-stone-500 truncate">{persona.descriptor}</div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 flex items-start gap-3">
                <Compass className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div className="text-xs text-stone-600 leading-relaxed">
                  Ready for <strong className="text-stone-900">{nickname.trim() || 'Guest Learner'}</strong>:
                  practicing <strong className="text-stone-900">{activeLanguage.name}</strong> ({selectedTier})
                  with <strong className="text-stone-900">{tutorVibe}</strong>, explanations in{' '}
                  <strong className="text-stone-900">{nativeLanguage}</strong>, and{' '}
                  <strong className="text-stone-900">{selectedMinutes} min/day</strong> goal.
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-stone-200/80 bg-stone-50/70 flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 4 ? 3 : s === 3 ? 2 : 1))}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-sm font-medium text-stone-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={visitorMeta.preferencesConfigured ? onClose : onQuickDemoSkip}
              className="min-h-[42px] px-3 py-2 text-xs font-medium text-stone-500 hover:text-stone-800 cursor-pointer"
            >
              {visitorMeta.preferencesConfigured ? 'Cancel' : 'Jump straight into English demo'}
            </button>
          )}

          {step < 4 ? (
            <button
              type="button"
              disabled={step === 2 && placementMode === 'quiz'}
              onClick={() => setStep((s) => (s === 1 ? 2 : s === 2 ? 3 : 4))}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="min-h-[44px] px-6 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors shadow-sm shadow-indigo-600/20"
            >
              <Zap className="w-4 h-4" />
              <span>Save &amp; Start Practicing</span>
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
