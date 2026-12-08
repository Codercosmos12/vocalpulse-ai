import {useCallback, useEffect, useMemo, useState} from 'react';
import {KeyRound, X} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {AcademyView} from './components/AcademyView';
import {AddLanguageModal} from './components/AddLanguageModal';
import {DailyGoalCelebrationModal} from './components/DailyGoalCelebrationModal';
import {DailyPathView} from './components/DailyPathView';
import {MiniLessonRunner} from './components/MiniLessonRunner';
import {MistakeBankView} from './components/MistakeBankView';
import {MobileBottomNav} from './components/MobileBottomNav';
import {OnboardingModal, type PersonalizationWizardResult} from './components/OnboardingModal';
import {PronunciationView} from './components/PronunciationView';
import {SettingsModal} from './components/SettingsModal';
import {TopHeader} from './components/TopHeader';
import {VoiceFriendView} from './components/VoiceFriendView';
import {WelcomeSplash} from './components/WelcomeSplash';
import {
  getAcademyTabConfig,
  getDailyXpTarget,
  mapFocusGoalsToLearningGoal,
} from './data/proficiency';
import type {
  AppTab,
  DailyStepDefinition,
  LanguageLearningProfile,
  LanguageOption,
  LanguageProgress,
  MistakeItem,
  ProficiencyLevel,
  ReviewRating,
  VisitorProfileMeta,
  VoicePersonaName,
} from './types/language';
import {
  API_KEY_STATUS_EVENT,
  checkApiKeyStatus,
  getClientResolvedKeyInfo,
  type ApiKeyStatus,
} from './utils/apiClient';
import {
  addMistakeToProgress,
  getLocalDateString,
  loadActiveLanguageCode,
  loadAutoSpeakPreference,
  loadLanguageLevel,
  loadLanguageProgress,
  loadLearningProfile,
  loadPinnedLanguages,
  loadVisitorMeta,
  loadVoicePersona,
  markDailyGoalCelebrated,
  rateMistakeCardInProgress,
  recordCompletedStep,
  recordReviewSessionXp,
  recordStudioPracticeXp,
  recordVoiceSessionXp,
  removeMistakeFromProgress,
  saveActiveLanguageCode,
  saveAutoSpeakPreference,
  saveLanguageLevel,
  saveLearningProfile,
  savePinnedLanguages,
  saveVisitorMeta,
  saveVoicePersona,
  toggleMistakeMasteredInProgress,
} from './utils/storage';

export default function App() {
  const [showWelcomeSplash, setShowWelcomeSplash] = useState(true);
  const [visitorMeta, setVisitorMeta] = useState<VisitorProfileMeta>(() => loadVisitorMeta());
  const [storageRevision, setStorageRevision] = useState(0);

  const [pinnedLanguages, setPinnedLanguages] = useState<LanguageOption[]>(() =>
    loadPinnedLanguages(),
  );
  const [activeCode, setActiveCode] = useState<string>(() =>
    loadActiveLanguageCode(loadPinnedLanguages()),
  );
  const [progress, setProgress] = useState<LanguageProgress>(() =>
    loadLanguageProgress(loadActiveLanguageCode(loadPinnedLanguages())),
  );
  const [voiceName, setVoiceName] = useState<VoicePersonaName>(() => loadVoicePersona());
  const [autoSpeak, setAutoSpeak] = useState<boolean>(() => loadAutoSpeakPreference());
  const [level, setLevel] = useState<ProficiencyLevel>(() => loadLanguageLevel(activeCode));
  const [learningProfile, setLearningProfile] = useState<LanguageLearningProfile | null>(() =>
    loadLearningProfile(activeCode),
  );

  const [activeTab, setActiveTab] = useState<AppTab>('daily_path');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState<boolean>(
    () => !loadVisitorMeta().preferencesConfigured,
  );
  const [activeStep, setActiveStep] = useState<DailyStepDefinition | null>(null);
  const [celebrationOpen, setCelebrationOpen] = useState(false);

  const [apiKeyStatus, setApiKeyStatus] = useState<ApiKeyStatus>(() => {
    const clientInfo = getClientResolvedKeyInfo();
    return {
      configured: clientInfo.source !== 'none',
      source: clientInfo.source,
    };
  });
  const [apiBannerDismissed, setApiBannerDismissed] = useState(false);
  const [showApiBanner, setShowApiBanner] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowWelcomeSplash(false);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const refreshApiKeyStatus = useCallback(async () => {
    const status = await checkApiKeyStatus();
    setApiKeyStatus(status);
    setShowApiBanner(!status.configured);
    if (status.configured) {
      setApiBannerDismissed(false);
    }
  }, []);

  useEffect(() => {
    void refreshApiKeyStatus();

    const handleKeyEvent = (event: Event) => {
      const customEvent = event as CustomEvent<ApiKeyStatus>;
      if (customEvent.detail) {
        setApiKeyStatus(customEvent.detail);
        setShowApiBanner(!customEvent.detail.configured);
        if (!customEvent.detail.configured) {
          setApiBannerDismissed(false);
        }
      }
    };

    window.addEventListener(API_KEY_STATUS_EVENT, handleKeyEvent);
    return () => window.removeEventListener(API_KEY_STATUS_EVENT, handleKeyEvent);
  }, [refreshApiKeyStatus]);

  const activeLanguage = useMemo(() => {
    return pinnedLanguages.find((l) => l.code === activeCode) ?? pinnedLanguages[0];
  }, [activeCode, pinnedLanguages]);

  const academyTab = useMemo(
    () => getAcademyTabConfig(activeLanguage.code, activeLanguage.name),
    [activeLanguage.code, activeLanguage.name],
  );

  const activeDailyMinutes =
    visitorMeta.dailyTargetMinutes ?? learningProfile?.dailyTargetMinutes ?? 10;
  const dailyXpTarget = getDailyXpTarget(activeDailyMinutes);

  useEffect(() => {
    if (!activeLanguage) return;
    saveActiveLanguageCode(activeLanguage.code);
    setProgress(loadLanguageProgress(activeLanguage.code));
    setLevel(loadLanguageLevel(activeLanguage.code));
    setLearningProfile(loadLearningProfile(activeLanguage.code));
    setActiveStep(null);
    setCelebrationOpen(false);
  }, [activeLanguage, storageRevision]);

  useEffect(() => {
    if (showWelcomeSplash || onboardingModalOpen || settingsModalOpen) return;
    const today = getLocalDateString();
    const todayXp = progress.todayXpDate === today ? (progress.todayXp ?? 0) : 0;
    if (todayXp >= dailyXpTarget && progress.goalCelebratedDate !== today) {
      setProgress((prev) => markDailyGoalCelebrated(prev));
      setCelebrationOpen(true);
    }
  }, [
    dailyXpTarget,
    onboardingModalOpen,
    progress.goalCelebratedDate,
    progress.todayXp,
    progress.todayXpDate,
    settingsModalOpen,
    showWelcomeSplash,
  ]);

  const rehydrateFromVisitorStorage = useCallback(() => {
    const nextMeta = loadVisitorMeta();
    const nextPinned = loadPinnedLanguages();
    const nextCode = loadActiveLanguageCode(nextPinned);
    setVisitorMeta(nextMeta);
    setPinnedLanguages(nextPinned);
    setActiveCode(nextCode);
    setProgress(loadLanguageProgress(nextCode));
    setLevel(loadLanguageLevel(nextCode));
    setLearningProfile(loadLearningProfile(nextCode));
    setVoiceName(loadVoicePersona());
    setAutoSpeak(loadAutoSpeakPreference());
    setActiveStep(null);
    setOnboardingModalOpen(!nextMeta.preferencesConfigured);
    setStorageRevision((r) => r + 1);
  }, []);

  const handleQuickDemoSkip = () => {
    const updatedMeta = saveVisitorMeta({
      ...visitorMeta,
      preferencesConfigured: true,
      quickStartCompleted: true,
    });
    setVisitorMeta(updatedMeta);

    const englishCode = 'en-US';
    const demoTier: ProficiencyLevel = 'B1';
    saveActiveLanguageCode(englishCode);
    saveLanguageLevel(englishCode, demoTier);
    const nextProfile: LanguageLearningProfile = {
      languageCode: englishCode,
      completedOnboarding: true,
      startingTier: demoTier,
      learningGoal: 'Daily Speaking Fluency',
      dailyTargetMinutes: 10,
      updatedAt: new Date().toISOString(),
    };
    saveLearningProfile(nextProfile);

    setActiveCode(englishCode);
    setLevel(demoTier);
    setLearningProfile(nextProfile);
    setOnboardingModalOpen(false);
  };

  const handleChangeVoiceName = (nextVoice: VoicePersonaName) => {
    setVoiceName(nextVoice);
    saveVoicePersona(nextVoice);
  };

  const handleToggleAutoSpeak = () => {
    setAutoSpeak((prev) => {
      const next = !prev;
      saveAutoSpeakPreference(next);
      return next;
    });
  };

  const handleChangeLevel = (nextLevel: ProficiencyLevel) => {
    setLevel(nextLevel);
    if (activeLanguage) {
      saveLanguageLevel(activeLanguage.code, nextLevel);
    }
  };

  const handleSavePersonalization = (result: PersonalizationWizardResult) => {
    const updatedMeta = saveVisitorMeta({
      ...visitorMeta,
      displayName: result.displayName,
      nativeLanguage: result.nativeLanguage,
      focusGoals: result.focusGoals,
      tutorVibe: result.tutorVibe,
      dailyTargetMinutes: result.dailyTargetMinutes,
      preferencesConfigured: true,
      quickStartCompleted: true,
    });
    setVisitorMeta(updatedMeta);
    handleChangeVoiceName(result.voiceName);

    const nextProfile: LanguageLearningProfile = {
      languageCode: result.targetLanguageCode,
      completedOnboarding: true,
      startingTier: result.startingTier,
      learningGoal: mapFocusGoalsToLearningGoal(result.focusGoals),
      dailyTargetMinutes: result.dailyTargetMinutes,
      updatedAt: new Date().toISOString(),
    };
    saveActiveLanguageCode(result.targetLanguageCode);
    saveLanguageLevel(result.targetLanguageCode, result.startingTier);
    saveLearningProfile(nextProfile);

    setActiveCode(result.targetLanguageCode);
    setLevel(result.startingTier);
    setLearningProfile(nextProfile);
    setOnboardingModalOpen(false);
  };

  const handleCloseOnboarding = () => {
    if (!visitorMeta.preferencesConfigured) {
      const updatedMeta = saveVisitorMeta({
        ...visitorMeta,
        preferencesConfigured: true,
        quickStartCompleted: true,
      });
      setVisitorMeta(updatedMeta);
    }
    setOnboardingModalOpen(false);
  };

  const handleSelectLanguage = (code: string) => {
    setActiveCode(code);
  };

  const handleAddAndSelectLanguage = (language: LanguageOption) => {
    setPinnedLanguages((prev) => {
      const exists = prev.some((item) => item.code.toLowerCase() === language.code.toLowerCase());
      const next = exists ? prev : [...prev, language];
      savePinnedLanguages(next);
      return next;
    });
    setActiveCode(language.code);
  };

  const handleUnpinLanguage = (code: string) => {
    setPinnedLanguages((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((item) => item.code !== code);
      savePinnedLanguages(next);
      if (activeCode === code && next[0]) {
        setActiveCode(next[0].code);
      }
      return next;
    });
  };

  const handleSaveMistake = (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => {
    setProgress((prev) => addMistakeToProgress(prev, entry));
  };

  const handleToggleMastered = (id: string) => {
    setProgress((prev) => toggleMistakeMasteredInProgress(prev, id));
  };

  const handleRateCard = (id: string, rating: ReviewRating) => {
    setProgress((prev) => rateMistakeCardInProgress(prev, id, rating));
  };

  const handleCompleteReviewSession = (reviewedPhrases: string[], xpReward: number) => {
    setProgress((prev) => recordReviewSessionXp(prev, reviewedPhrases, xpReward));
  };

  const handleDeleteMistake = (id: string) => {
    setProgress((prev) => removeMistakeFromProgress(prev, id));
  };

  const handleCompleteLesson = (practicedPhrases: string[], xpReward: number) => {
    if (!activeStep) return;
    setProgress((prev) =>
      recordCompletedStep(prev, activeStep.id, practicedPhrases, xpReward, {
        nodeId: activeStep.nodeId,
        unitId: activeStep.unitId,
        isBossCheckpoint: activeStep.isBossCheckpoint,
      }),
    );
  };

  const handleCompleteVoiceSession = (practicedPhrases: string[], xpReward: number) => {
    setProgress((prev) => recordVoiceSessionXp(prev, practicedPhrases, xpReward));
  };

  const handleAwardStudioXp = (practicedPhrases: string[], xpReward: number) => {
    setProgress((prev) => recordStudioPracticeXp(prev, practicedPhrases, xpReward));
  };

  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 flex flex-col">
      <AnimatePresence>{showWelcomeSplash && <WelcomeSplash />}</AnimatePresence>

      <TopHeader
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        academyTab={academyTab}
        activeLanguage={activeLanguage}
        pinnedLanguages={pinnedLanguages}
        xp={progress.xp}
        streak={progress.streak}
        mistakeCount={progress.mistakeBank.length}
        onSelectLanguage={handleSelectLanguage}
        onUnpinLanguage={handleUnpinLanguage}
        onOpenAddLanguage={() => setAddModalOpen(true)}
        onOpenSettings={() => setSettingsModalOpen(true)}
      />

      {showApiBanner && !apiBannerDismissed && (
        <div className="bg-amber-50 border-b border-amber-200/90 px-4 py-2.5">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-900">
              <KeyRound className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                {apiKeyStatus.message ||
                  'No Gemini API key detected. Open Settings to paste a free Gemini API key and activate AI voice & lessons.'}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSettingsModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-amber-900 hover:bg-amber-800 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                Open Settings
              </button>
              <button
                type="button"
                onClick={() => setApiBannerDismissed(true)}
                aria-label="Dismiss API key notice"
                className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-7 pb-24 lg:pb-12">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeTab}-${storageRevision}`}
            initial={{opacity: 0, y: 6}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -4}}
            transition={{duration: 0.16, ease: [0.16, 1, 0.3, 1]}}
          >
            {activeTab === 'daily_path' && (
              <DailyPathView
                activeLanguage={activeLanguage}
                level={level}
                onChangeLevel={handleChangeLevel}
                voiceName={voiceName}
                learningProfile={learningProfile}
                visitorMeta={visitorMeta}
                progress={progress}
                savedPhrases={progress.mistakeBank}
                onSaveMistake={handleSaveMistake}
                onStartStep={(step) => setActiveStep(step)}
                onOpenMistakeBank={() => setActiveTab('mistake_bank')}
                onOpenOnboarding={() => setOnboardingModalOpen(true)}
                onOpenCelebration={() => setCelebrationOpen(true)}
              />
            )}

            {activeTab === 'voice_friend' && (
              <VoiceFriendView
                activeLanguage={activeLanguage}
                level={level}
                onChangeLevel={handleChangeLevel}
                voiceName={voiceName}
                onChangeVoiceName={handleChangeVoiceName}
                autoSpeak={autoSpeak}
                onToggleAutoSpeak={handleToggleAutoSpeak}
                visitorMeta={visitorMeta}
                savedPhrases={progress.mistakeBank}
                onSaveMistake={handleSaveMistake}
                onCompleteSession={handleCompleteVoiceSession}
              />
            )}

            {activeTab === 'academy' && (
              <AcademyView
                activeLanguage={activeLanguage}
                level={level}
                onChangeLevel={handleChangeLevel}
                voiceName={voiceName}
                savedPhrases={progress.mistakeBank}
                onSaveMistake={handleSaveMistake}
                onAwardXp={handleAwardStudioXp}
              />
            )}

            {activeTab === 'pronunciation' && (
              <PronunciationView
                activeLanguage={activeLanguage}
                level={level}
                onChangeLevel={handleChangeLevel}
                voiceName={voiceName}
                savedPhrases={progress.mistakeBank}
                onSaveMistake={handleSaveMistake}
                onAwardXp={handleAwardStudioXp}
                visitorMeta={visitorMeta}
              />
            )}

            {activeTab === 'mistake_bank' && (
              <MistakeBankView
                activeLanguage={activeLanguage}
                level={level}
                voiceName={voiceName}
                streak={progress.streak}
                xp={progress.xp}
                items={progress.mistakeBank}
                reviewHistory={progress.reviewHistory}
                onAddItem={handleSaveMistake}
                onToggleMastered={handleToggleMastered}
                onRateCard={handleRateCard}
                onCompleteReviewSession={handleCompleteReviewSession}
                onDeleteItem={handleDeleteMistake}
                onGoToDailyPath={() => setActiveTab('daily_path')}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        academyTab={academyTab}
        mistakeCount={progress.mistakeBank.length}
      />

      <AddLanguageModal
        isOpen={addModalOpen}
        pinnedLanguages={pinnedLanguages}
        onClose={() => setAddModalOpen(false)}
        onAddAndSelectLanguage={handleAddAndSelectLanguage}
      />

      <SettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        activeLanguage={activeLanguage}
        level={level}
        onChangeLevel={handleChangeLevel}
        voiceName={voiceName}
        onChangeVoiceName={handleChangeVoiceName}
        autoSpeak={autoSpeak}
        onToggleAutoSpeak={handleToggleAutoSpeak}
        onOpenOnboarding={() => setOnboardingModalOpen(true)}
        visitorMeta={visitorMeta}
        onUpdateVisitorMeta={setVisitorMeta}
        onProgressImported={rehydrateFromVisitorStorage}
        onResetVisitorData={rehydrateFromVisitorStorage}
        apiKeyStatus={apiKeyStatus}
        onApiKeyChanged={() => void refreshApiKeyStatus()}
      />

      <OnboardingModal
        isOpen={!showWelcomeSplash && onboardingModalOpen}
        activeLanguage={activeLanguage}
        pinnedLanguages={pinnedLanguages}
        currentLevel={level}
        voiceName={voiceName}
        visitorMeta={visitorMeta}
        existingProfile={learningProfile}
        onSelectLanguage={handleSelectLanguage}
        onOpenAddLanguage={() => setAddModalOpen(true)}
        onQuickDemoSkip={handleQuickDemoSkip}
        onClose={handleCloseOnboarding}
        onSavePersonalization={handleSavePersonalization}
      />

      {activeStep && (
        <MiniLessonRunner
          step={activeStep}
          activeLanguage={activeLanguage}
          level={level}
          learningGoal={learningProfile?.learningGoal}
          visitorMeta={visitorMeta}
          voiceName={voiceName}
          recentPhrases={progress.recentPhrases}
          savedPhrases={progress.mistakeBank}
          onClose={() => setActiveStep(null)}
          onSaveMistake={handleSaveMistake}
          onCompleteLesson={handleCompleteLesson}
        />
      )}

      <DailyGoalCelebrationModal
        isOpen={celebrationOpen}
        displayName={visitorMeta.displayName}
        activeLanguage={activeLanguage}
        streak={progress.streak}
        todayXp={progress.todayXp ?? 0}
        dailyXpTarget={dailyXpTarget}
        dailyTargetMinutes={activeDailyMinutes}
        totalXp={progress.xp}
        onClose={() => setCelebrationOpen(false)}
        onViewDailyPath={
          activeTab !== 'daily_path' || activeStep !== null
            ? () => {
                setActiveStep(null);
                setActiveTab('daily_path');
              }
            : undefined
        }
      />
    </div>
  );
}
