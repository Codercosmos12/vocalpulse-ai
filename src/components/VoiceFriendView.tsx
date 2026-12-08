import {useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {
  ArrowLeft,
  AudioLines,
  Award,
  Bookmark,
  BookmarkCheck,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Coffee,
  Compass,
  Film,
  Hotel,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  Play,
  Send,
  ShoppingBag,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ROLEPLAY_MISSIONS,
  VOICE_PERSONAS,
  VOICE_SCENARIOS,
  type VoiceScenarioOption,
} from '../data/languages';
import {getProficiencyLadder, getTierMetadata} from '../data/proficiency';
import type {
  LanguageOption,
  MissionObjective,
  MistakeItem,
  ProficiencyLevel,
  RoleplayMissionOption,
  VisitorProfileMeta,
  VoiceChatMessage,
  VoiceChatSnapshot,
  VoiceFriendMode,
  VoicePersonaName,
  VoiceSessionSummary,
} from '../types/language';
import {apiFetch} from '../utils/apiClient';
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakPhrase,
  startContinuousSpeechRecognition,
  stopSpeaking,
  type ContinuousRecognitionController,
} from '../utils/speech';
import {
  clearVoiceChatTranscript,
  loadAutoSpeakPreference,
  loadVisitorMeta,
  loadVoiceChatTranscript,
  saveAutoSpeakPreference,
  saveVoiceChatTranscript,
} from '../utils/storage';
import {AudioListenButton} from './AudioListenButton';

const MAX_RECORDING_SECONDS = 600;

function formatRecordingTime(totalSeconds: number): string {
  const clamped = Math.max(0, Math.min(MAX_RECORDING_SECONDS, Math.floor(totalSeconds)));
  const mins = String(Math.floor(clamped / 60)).padStart(2, '0');
  const secs = String(clamped % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

interface VoiceFriendViewProps {
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  onChangeLevel: (level: ProficiencyLevel) => void;
  voiceName: VoicePersonaName;
  onChangeVoiceName: (voice: VoicePersonaName) => void;
  autoSpeak?: boolean;
  onToggleAutoSpeak?: () => void;
  visitorMeta?: VisitorProfileMeta;
  savedPhrases: MistakeItem[];
  onSaveMistake: (entry: Omit<MistakeItem, 'id' | 'addedAt' | 'mastered'>) => void;
  onCompleteSession: (practicedPhrases: string[], xpReward: number) => void;
}

const SCENARIO_ICONS: Record<string, typeof MessageCircle> = {
  casual_chat: MessageCircle,
  tech_interview: Briefcase,
  coffee_travel: Coffee,
  culture_anime: Film,
  free_talk: Sparkles,
};

const MISSION_ICONS: Record<string, typeof Target> = {
  cafe_order: Coffee,
  tech_internship: Briefcase,
  market_negotiation: ShoppingBag,
  transit_directions: Compass,
  hotel_checkin: Hotel,
};

type SessionPhase = 'setup' | 'active' | 'recap';

export function VoiceFriendView({
  activeLanguage,
  level,
  onChangeLevel,
  voiceName,
  onChangeVoiceName,
  autoSpeak: controlledAutoSpeak,
  onToggleAutoSpeak,
  visitorMeta,
  savedPhrases,
  onSaveMistake,
  onCompleteSession,
}: VoiceFriendViewProps) {
  const [phase, setPhase] = useState<SessionPhase>('setup');
  const [voiceMode, setVoiceMode] = useState<VoiceFriendMode>('free_chat');
  const [selectedScenario, setSelectedScenario] = useState<VoiceScenarioOption>(VOICE_SCENARIOS[0]);
  const [selectedMission, setSelectedMission] = useState<RoleplayMissionOption>(ROLEPLAY_MISSIONS[0]);
  const [missionObjectives, setMissionObjectives] = useState<MissionObjective[]>(() =>
    ROLEPLAY_MISSIONS[0].objectives.map((o) => ({...o, completed: false})),
  );
  const [missionBonusAwarded, setMissionBonusAwarded] = useState(false);

  const [messages, setMessages] = useState<VoiceChatMessage[]>([]);
  const [expandedCorrections, setExpandedCorrections] = useState<Record<string, boolean>>({});
  const [textDraft, setTextDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [isSpeakingAi, setIsSpeakingAi] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [localAutoSpeak, setLocalAutoSpeak] = useState<boolean>(() => loadAutoSpeakPreference());
  const autoSpeak = controlledAutoSpeak ?? localAutoSpeak;
  const [micError, setMicError] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [failedChatAction, setFailedChatAction] = useState<
    {type: 'start'} | {type: 'message'; text: string; userMsgId: string} | null
  >(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState<{
    finalText: string;
    interimText: string;
    fullText: string;
  }>({finalText: '', interimText: '', fullText: ''});

  const [recapLoading, setRecapLoading] = useState(false);
  const [recapData, setRecapData] = useState<VoiceSessionSummary | null>(null);
  const [recapError, setRecapError] = useState<string | null>(null);
  const [savedTranscript, setSavedTranscript] = useState<VoiceChatSnapshot | null>(() =>
    loadVoiceChatTranscript(activeLanguage.code),
  );
  const [personaMenuOpen, setPersonaMenuOpen] = useState(false);

  const micControllerRef = useRef<ContinuousRecognitionController | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const personaMenuRef = useRef<HTMLDivElement>(null);
  const hasAwardedSessionXpRef = useRef(false);

  const userMessages = useMemo(
    () => messages.filter((m) => m.role === 'user' && m.text.trim().length > 0),
    [messages],
  );
  const hasUserTurns = userMessages.length > 0;

  const stopRecordingTimer = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  };

  const abortActiveRecording = () => {
    stopRecordingTimer();
    micControllerRef.current?.cancel();
    micControllerRef.current = null;
    setIsListeningMic(false);
    setRecordingSeconds(0);
    setLiveTranscript({finalText: '', interimText: '', fullText: ''});
  };

  useEffect(() => {
    if (!personaMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (personaMenuRef.current && !personaMenuRef.current.contains(event.target as Node)) {
        setPersonaMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPersonaMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [personaMenuOpen]);

  const savedSet = useMemo(
    () => new Set(savedPhrases.map((m) => m.phrase.trim().toLowerCase())),
    [savedPhrases],
  );

  useEffect(() => {
    abortActiveRecording();
    stopSpeaking();
    setIsSpeakingAi(false);
    setSpeakingMessageId(null);
    setPhase('setup');
    setMessages([]);
    setExpandedCorrections({});
    setMissionBonusAwarded(false);
    setMissionObjectives(selectedMission.objectives.map((o) => ({...o, completed: false})));
    setRecapData(null);
    setRecapError(null);
    setChatError(null);
    setFailedChatAction(null);
    setMicError('');
    setSavedTranscript(loadVoiceChatTranscript(activeLanguage.code));
  }, [activeLanguage.code]);

  useEffect(() => {
    if (phase !== 'active' || messages.length === 0) return;
    const snapshot: VoiceChatSnapshot = {
      languageCode: activeLanguage.code,
      mode: voiceMode,
      scenarioId: selectedScenario.id,
      missionId: selectedMission.id,
      messages,
      updatedAt: new Date().toISOString(),
    };
    saveVoiceChatTranscript(snapshot);
    setSavedTranscript(snapshot);
  }, [phase, messages, activeLanguage.code, voiceMode, selectedScenario.id, selectedMission.id]);

  useEffect(() => {
    return () => {
      stopRecordingTimer();
      micControllerRef.current?.cancel();
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({behavior: 'smooth'});
  }, [messages, isSending, isListeningMic]);

  const speakAiReply = (text: string, messageId: string, overrideVoice?: VoicePersonaName) => {
    if (!autoSpeak || !isSpeechSynthesisSupported() || !text.trim()) return;
    const rate = getTierMetadata(activeLanguage.code, level).ttsRate;
    try {
      void speakPhrase(text, activeLanguage.code, {
        rate,
        voiceName: overrideVoice ?? voiceName,
        languageName: activeLanguage.name,
        onLoading: () => {
          setIsSpeakingAi(true);
          setSpeakingMessageId(messageId);
        },
        onStart: () => {
          setIsSpeakingAi(true);
          setSpeakingMessageId(messageId);
        },
        onEnd: () => {
          setIsSpeakingAi(false);
          setSpeakingMessageId((curr) => (curr === messageId ? null : curr));
        },
        onError: () => {
          setIsSpeakingAi(false);
          setSpeakingMessageId((curr) => (curr === messageId ? null : curr));
        },
      }).catch((err) => {
        console.error('[VocalPulse VoiceFriend TTS]', err);
        setIsSpeakingAi(false);
        setSpeakingMessageId((curr) => (curr === messageId ? null : curr));
      });
    } catch (err) {
      console.error('[VocalPulse VoiceFriend TTS]', err);
      setIsSpeakingAi(false);
      setSpeakingMessageId((curr) => (curr === messageId ? null : curr));
    }
  };

  const handleStartSession = async (
    scenarioOverride?: VoiceScenarioOption,
    missionOverride?: RoleplayMissionOption,
    modeOverride?: VoiceFriendMode,
  ) => {
    const activeMode = modeOverride ?? voiceMode;
    const scenario = scenarioOverride ?? selectedScenario;
    const mission = missionOverride ?? selectedMission;
    const freshObjectives: MissionObjective[] = mission.objectives.map((o) => ({
      ...o,
      completed: false,
    }));

    setVoiceMode(activeMode);
    setSelectedScenario(scenario);
    setSelectedMission(mission);
    setMissionObjectives(freshObjectives);
    setMissionBonusAwarded(false);
    setPhase('active');
    setMessages([]);
    setExpandedCorrections({});
    setRecapData(null);
    setRecapError(null);
    clearVoiceChatTranscript(activeLanguage.code);
    setSavedTranscript(null);
    hasAwardedSessionXpRef.current = false;
    setChatError(null);
    setFailedChatAction(null);
    setMicError('');
    setIsSending(true);

    const resolvedMeta = visitorMeta ?? loadVisitorMeta();
    const visitorPreferences = {
      displayName: resolvedMeta.displayName,
      nativeLanguage: resolvedMeta.nativeLanguage,
      focusGoals: resolvedMeta.focusGoals,
      tutorVibe: resolvedMeta.tutorVibe,
    };

    try {
      const response = await apiFetch('/api/voice-chat', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          languageCode: activeLanguage.code,
          level,
          mode: activeMode,
          aiRole: activeMode === 'roleplay_mission' ? mission.aiRole : undefined,
          scenarioTitle: activeMode === 'roleplay_mission' ? mission.title : scenario.title,
          scenarioContext: activeMode === 'roleplay_mission' ? mission.context : scenario.context,
          missionObjectives: activeMode === 'roleplay_mission' ? freshObjectives : undefined,
          history: [],
          userMessage: '',
          visitorPreferences,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        console.error('[VocalPulse VoiceFriend Start Error Payload]', response.status, data);
        throw new Error(data.error || 'Could not start voice session.');
      }
      if (typeof data.aiReply !== 'string' || !data.aiReply.trim()) {
        throw new Error('Voice Friend returned an empty reply.');
      }

      const aiMsg: VoiceChatMessage = {
        id: `ai-${Date.now()}`,
        role: 'ai',
        text: data.aiReply,
        pronunciationGuide: data.aiPronunciationGuide,
        englishMeaning: data.aiEnglishMeaning,
        vocabularyHighlight: data.vocabularyHighlight,
      };
      setMessages([aiMsg]);
      setIsSending(false);
      try {
        speakAiReply(aiMsg.text, aiMsg.id);
      } catch (ttsErr) {
        console.error('[VocalPulse VoiceFriend Start TTS]', ttsErr);
      }
    } catch (err) {
      console.error('[VocalPulse VoiceFriend Start]', err);
      setFailedChatAction({type: 'start'});
      setChatError(err instanceof Error ? err.message : 'Unable to start voice conversation.');
    } finally {
      setIsSending(false);
    }
  };

  const sendUserMessage = async (rawText: string, retryUserMsgId?: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;

    stopSpeaking();
    setIsSpeakingAi(false);
    setSpeakingMessageId(null);
    setChatError(null);
    setFailedChatAction(null);
    setTextDraft('');

    const userMsgId = retryUserMsgId ?? `user-${Date.now()}`;
    const historySnapshot = messages
      .filter((m) => m.id !== userMsgId)
      .map((m) => ({role: m.role, text: m.text}));

    if (!retryUserMsgId) {
      const pendingUserMsg: VoiceChatMessage = {
        id: userMsgId,
        role: 'user',
        text: trimmed,
      };
      setMessages((prev) => [...prev, pendingUserMsg]);
    }
    setIsSending(true);

    const resolvedMeta = visitorMeta ?? loadVisitorMeta();
    const visitorPreferences = {
      displayName: resolvedMeta.displayName,
      nativeLanguage: resolvedMeta.nativeLanguage,
      focusGoals: resolvedMeta.focusGoals,
      tutorVibe: resolvedMeta.tutorVibe,
    };

    try {
      const response = await apiFetch('/api/voice-chat', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          languageCode: activeLanguage.code,
          level,
          mode: voiceMode,
          aiRole: voiceMode === 'roleplay_mission' ? selectedMission.aiRole : undefined,
          scenarioTitle:
            voiceMode === 'roleplay_mission' ? selectedMission.title : selectedScenario.title,
          scenarioContext:
            voiceMode === 'roleplay_mission' ? selectedMission.context : selectedScenario.context,
          missionObjectives: voiceMode === 'roleplay_mission' ? missionObjectives : undefined,
          history: historySnapshot,
          userMessage: trimmed,
          visitorPreferences,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        console.error('[VocalPulse VoiceFriend Reply Error Payload]', response.status, data);
        throw new Error(data.error || 'Could not process reply.');
      }
      if (typeof data.aiReply !== 'string' || !data.aiReply.trim()) {
        throw new Error('Voice Friend returned an empty reply.');
      }

      const hasCorrection = Boolean(
        data.hasCorrection &&
          Array.isArray(data.naturalAlternatives) &&
          data.naturalAlternatives.length > 0,
      );

      const aiMsgId = `ai-${Date.now()}`;
      setMessages((prev) => {
        const updatedWithCorrection = prev.map((m) =>
          m.id === userMsgId
            ? {
                ...m,
                hasCorrection,
                correction: hasCorrection
                  ? {
                      reason: data.correctionReason,
                      naturalAlternatives: data.naturalAlternatives.slice(0, 2),
                    }
                  : null,
              }
            : m,
        );

        const aiReplyMsg: VoiceChatMessage = {
          id: aiMsgId,
          role: 'ai',
          text: data.aiReply,
          pronunciationGuide: data.aiPronunciationGuide,
          englishMeaning: data.aiEnglishMeaning,
          vocabularyHighlight: data.vocabularyHighlight,
        };

        return [...updatedWithCorrection, aiReplyMsg];
      });

      if (hasCorrection) {
        setExpandedCorrections((prev) => ({...prev, [userMsgId]: true}));
      }

      if (
        voiceMode === 'roleplay_mission' &&
        Array.isArray(data.completedObjectiveIds) &&
        data.completedObjectiveIds.length > 0
      ) {
        const doneSet = new Set<string>(data.completedObjectiveIds as string[]);
        const nextObjectives = missionObjectives.map((obj) => ({
          ...obj,
          completed: obj.completed || doneSet.has(obj.id),
        }));
        setMissionObjectives(nextObjectives);

        const allDone = nextObjectives.length > 0 && nextObjectives.every((obj) => obj.completed);
        if (allDone && !missionBonusAwarded) {
          setMissionBonusAwarded(true);
          const practiced = [
            ...messages.filter((m) => m.role === 'ai').map((m) => m.text),
            data.aiReply as string,
          ].slice(0, 6);
          onCompleteSession(practiced, 50);
        }
      }

      setIsSending(false);
      try {
        speakAiReply(data.aiReply, aiMsgId);
      } catch (ttsErr) {
        console.error('[VocalPulse VoiceFriend Reply TTS]', ttsErr);
      }
    } catch (err) {
      console.error('[VocalPulse VoiceFriend Reply]', err);
      setFailedChatAction({type: 'message', text: trimmed, userMsgId});
      setChatError(err instanceof Error ? err.message : 'Unable to send message right now.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSendRecordingNow = () => {
    if (!isListeningMic) return;
    micControllerRef.current?.stop();
  };

  const handleCancelRecording = () => {
    if (!isListeningMic) return;
    micControllerRef.current?.cancel();
  };

  const handleToggleMic = () => {
    if (isListeningMic) {
      if (liveTranscript.fullText.trim()) {
        handleSendRecordingNow();
      } else {
        handleCancelRecording();
      }
      return;
    }

    stopSpeaking();
    setIsSpeakingAi(false);
    setSpeakingMessageId(null);
    setMicError('');
    setRecordingSeconds(0);
    setLiveTranscript({finalText: '', interimText: '', fullText: ''});
    setIsListeningMic(true);

    stopRecordingTimer();
    recordingTimerRef.current = window.setInterval(() => {
      setRecordingSeconds((prev) => (prev < MAX_RECORDING_SECONDS ? prev + 1 : prev));
    }, 1000);

    const controller = startContinuousSpeechRecognition(
      activeLanguage.code,
      {
        onTranscriptUpdate: (snapshot) => {
          setLiveTranscript(snapshot);
        },
        onError: (msg) => setMicError(msg),
        onEnd: (reason, finalTranscript) => {
          stopRecordingTimer();
          micControllerRef.current = null;
          setIsListeningMic(false);
          setRecordingSeconds(0);
          setLiveTranscript({finalText: '', interimText: '', fullText: ''});

          if ((reason === 'manual' || reason === 'timeout') && finalTranscript.trim()) {
            void sendUserMessage(finalTranscript);
          } else if (reason === 'timeout') {
            setMicError('Reached the 10-minute recording limit with no speech detected.');
          }
        },
      },
      MAX_RECORDING_SECONDS * 1000,
    );
    micControllerRef.current = controller;
  };

  const handleTextSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendUserMessage(textDraft);
  };

  const handleEndSessionAndRecap = async () => {
    if (userMessages.length === 0) {
      setChatError('Say or type at least one sentence first so I can analyze your real conversation!');
      return;
    }

    abortActiveRecording();
    stopSpeaking();
    setIsSpeakingAi(false);
    setSpeakingMessageId(null);
    setChatError(null);

    const practicedPhrases = messages
      .filter((m) => m.role === 'ai')
      .map((m) => m.text)
      .slice(0, 6);

    const activeTitle =
      voiceMode === 'roleplay_mission' ? selectedMission.title : selectedScenario.title;

    setPhase('recap');
    setRecapLoading(true);
    setRecapError(null);
    setRecapData(null);

    const resolvedMeta = visitorMeta ?? loadVisitorMeta();
    const visitorPreferences = {
      displayName: resolvedMeta.displayName,
      nativeLanguage: resolvedMeta.nativeLanguage,
      focusGoals: resolvedMeta.focusGoals,
      tutorVibe: resolvedMeta.tutorVibe,
    };

    try {
      const response = await apiFetch('/api/voice-recap', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          languageName: activeLanguage.name,
          level,
          scenarioTitle: activeTitle,
          messages: messages.map((m) => ({
            role: m.role,
            text: m.text,
            correction: m.correction ?? undefined,
          })),
          visitorPreferences,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Could not analyze your conversation right now.');
      }
      if (typeof data.fluencyScore !== 'number') {
        throw new Error('Recap response was incomplete. Please try again.');
      }

      const earnedXp =
        typeof data.xpAwarded === 'number' && data.xpAwarded > 0
          ? data.xpAwarded
          : Math.max(
              10,
              Math.min(
                60,
                userMessages.length * 10 + Math.round((data.fluencyScore / 100) * 15),
              ),
            );

      const summary: VoiceSessionSummary = {
        ...(data as VoiceSessionSummary),
        xpAwarded: earnedXp,
      };
      setRecapData(summary);

      if (!hasAwardedSessionXpRef.current) {
        hasAwardedSessionXpRef.current = true;
        onCompleteSession(practicedPhrases, earnedXp);
      }
    } catch (err) {
      console.error('[VocalPulse VoiceFriend Recap]', err);
      setRecapData(null);
      setRecapError(
        err instanceof Error
          ? err.message
          : 'Could not analyze your conversation right now. Please try again.',
      );
    } finally {
      setRecapLoading(false);
    }
  };

  const isSaved = (phrase: string) => savedSet.has(phrase.trim().toLowerCase());

  const activePersona =
    VOICE_PERSONAS.find((p) => p.id === voiceName) ?? VOICE_PERSONAS[0];

  const VoicePersonaDropdown = () => (
    <div className="relative" ref={personaMenuRef}>
      <motion.button
        type="button"
        whileTap={{scale: 0.97}}
        onClick={() => setPersonaMenuOpen((prev) => !prev)}
        aria-expanded={personaMenuOpen}
        aria-haspopup="listbox"
        className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 rounded-full bg-white hover:bg-stone-50 border border-stone-200 hover:border-indigo-300 shadow-[0_1px_2px_rgba(28,25,23,0.04)] text-xs sm:text-sm font-medium text-stone-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        <AudioLines className="w-4 h-4 text-indigo-600 shrink-0" />
        <span className="font-semibold text-stone-900">{activePersona.label}</span>
        <span className="hidden sm:inline text-stone-400">·</span>
        <span className="hidden sm:inline text-xs text-stone-500">{activePersona.descriptor}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-stone-400 transition-transform duration-150 ${
            personaMenuOpen ? 'rotate-180' : ''
          }`}
        />
      </motion.button>

      <AnimatePresence>
        {personaMenuOpen && (
          <motion.div
            initial={{opacity: 0, y: 6, scale: 0.98}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 4, scale: 0.98}}
            transition={{duration: 0.16, ease: [0.16, 1, 0.3, 1]}}
            role="listbox"
            aria-label="Voice Persona"
            className="absolute right-0 mt-2 w-72 rounded-2xl bg-white/95 backdrop-blur-xl border border-stone-200 shadow-xl shadow-stone-900/10 p-1.5 z-50"
          >
            <div className="px-2.5 py-1.5 text-xs font-medium text-stone-400">
              Human Voice Persona
            </div>
            <div className="space-y-1">
              {VOICE_PERSONAS.map((persona) => {
                const isSelected = persona.id === voiceName;
                return (
                  <button
                    key={persona.id}
                    type="button"
                    onClick={() => {
                      onChangeVoiceName(persona.id);
                      setPersonaMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 border border-indigo-200/80'
                        : 'hover:bg-stone-100/80 border border-transparent'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-stone-900">{persona.label}</div>
                      <div className="text-xs text-stone-500 truncate">{persona.descriptor}</div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  const ladder = useMemo(
    () => getProficiencyLadder(activeLanguage.code),
    [activeLanguage.code],
  );
  const tierMeta = useMemo(
    () => getTierMetadata(activeLanguage.code, level),
    [activeLanguage.code, level],
  );

  const DifficultyLevelSwitcher = () => (
    <div
      role="group"
      aria-label={`${ladder.scaleName} difficulty tier`}
      className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-full bg-stone-100 border border-stone-200/80 shrink-0"
    >
      {ladder.tiers.map((t) => {
        const active = level === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeLevel(t.id)}
            title={t.fullLabel}
            className={`px-2.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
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
  );

  // SETUP SCREEN
  if (phase === 'setup') {
    const activeStartLabel =
      voiceMode === 'roleplay_mission' ? 'Start Roleplay Mission' : 'Start Voice Chat';

    return (
      <div className="space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-indigo-600">
              {activeLanguage.name} · {activeLanguage.nativeName} · Real-Time Speaking Partner
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight mt-1 text-balance">
              AI Voice Friend
            </h1>
            <p className="text-sm text-stone-500 mt-1.5 max-w-2xl">
              Speak hands-free in Free Chat or complete goal-driven Roleplay Missions with live objective tracking.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <DifficultyLevelSwitcher />
            <VoicePersonaDropdown />
            {savedTranscript && savedTranscript.messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const foundScenario =
                    VOICE_SCENARIOS.find((s) => s.id === savedTranscript.scenarioId) ??
                    VOICE_SCENARIOS[0];
                  const foundMission =
                    ROLEPLAY_MISSIONS.find((m) => m.id === savedTranscript.missionId) ??
                    ROLEPLAY_MISSIONS[0];
                  setVoiceMode(savedTranscript.mode);
                  setSelectedScenario(foundScenario);
                  setSelectedMission(foundMission);
                  setMessages(savedTranscript.messages);
                  setPhase('active');
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <span>Resume Chat ({savedTranscript.messages.length})</span>
              </button>
            )}
            <motion.button
              type="button"
              whileHover={{y: -1}}
              whileTap={{scale: 0.97}}
              onClick={() => handleStartSession()}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow-sm shadow-indigo-600/20 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Play className="w-4 h-4 fill-white" />
              <span>{activeStartLabel}</span>
            </motion.button>
          </div>
        </div>

        {/* Mode Toggle: Free Chat vs Roleplay Missions + Active Level Guidance Strip */}
        <div className="p-4 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 border border-stone-200/80 self-start">
            <button
              type="button"
              onClick={() => setVoiceMode('free_chat')}
              className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                voiceMode === 'free_chat'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Free Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setVoiceMode('roleplay_mission')}
              className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                voiceMode === 'roleplay_mission'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span>Roleplay Missions</span>
            </button>
          </div>

          <p className="text-xs text-stone-500">
            <span className="font-semibold text-stone-800 mr-1.5">{tierMeta.fullLabel}:</span>
            {tierMeta.description}
          </p>
        </div>

        {voiceMode === 'free_chat' ? (
          /* 5 Free Chat Scenario Cards */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {VOICE_SCENARIOS.map((scenario) => {
              const Icon = SCENARIO_ICONS[scenario.id] ?? MessageCircle;
              const isSelected = selectedScenario.id === scenario.id;
              return (
                <motion.button
                  key={scenario.id}
                  type="button"
                  whileHover={{y: -2}}
                  whileTap={{scale: 0.99}}
                  transition={{type: 'spring', stiffness: 400, damping: 30}}
                  onClick={() => setSelectedScenario(scenario)}
                  className={`p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'bg-white border-indigo-400 shadow-[0_8px_24px_rgba(79,70,229,0.1)]'
                      : 'bg-white border-stone-200/90 hover:border-indigo-300 shadow-[0_1px_3px_rgba(28,25,23,0.03)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
                        isSelected
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-stone-50 border-stone-200 text-indigo-600'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-xs text-stone-400">{scenario.durationHint}</span>
                  </div>

                  <div>
                    <h2 className="text-base font-semibold text-stone-900">{scenario.title}</h2>
                    <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                      {scenario.subtitle}
                    </p>
                  </div>
                </motion.button>
              );
            })}
          </div>
        ) : (
          /* 5 Goal-Driven Roleplay Missions */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {ROLEPLAY_MISSIONS.map((mission) => {
              const Icon = MISSION_ICONS[mission.id] ?? Target;
              const isSelected = selectedMission.id === mission.id;
              return (
                <motion.button
                  key={mission.id}
                  type="button"
                  whileHover={{y: -2}}
                  whileTap={{scale: 0.99}}
                  transition={{type: 'spring', stiffness: 400, damping: 30}}
                  onClick={() => setSelectedMission(mission)}
                  className={`p-5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-4 ${
                    isSelected
                      ? 'bg-white border-indigo-400 shadow-[0_8px_24px_rgba(79,70,229,0.1)]'
                      : 'bg-white border-stone-200/90 hover:border-indigo-300 shadow-[0_1px_3px_rgba(28,25,23,0.03)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
                        isSelected
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-stone-50 border-stone-200 text-indigo-600'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-lg">
                      +50 XP
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    <div>
                      <h2 className="text-base font-semibold text-stone-900">{mission.title}</h2>
                      <p className="text-xs text-stone-500 mt-1 leading-relaxed">
                        {mission.subtitle}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-stone-100 space-y-1">
                      {mission.objectives.slice(0, 3).map((obj) => (
                        <div
                          key={obj.id}
                          className="text-[11px] text-stone-500 flex items-center gap-1.5"
                        >
                          <Circle className="w-3 h-3 text-stone-300 shrink-0" />
                          <span className="truncate">{obj.label}</span>
                        </div>
                      ))}
                      {mission.objectives.length > 3 && (
                        <div className="text-[11px] font-medium text-indigo-600">
                          +{mission.objectives.length - 3} more objective
                        </div>
                      )}
                    </div>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // SESSION SUMMARY RECAP SCREEN
  if (phase === 'recap') {
    const score = recapData?.fluencyScore ?? 0;
    const ringRadius = 38;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringOffset = ringCircumference - (score / 100) * ringCircumference;

    return (
      <motion.div
        initial={{opacity: 0, y: 10}}
        animate={{opacity: 1, y: 0}}
        className="max-w-3xl mx-auto space-y-6"
      >
        <div className="p-6 sm:p-8 rounded-3xl bg-white border border-stone-200/90 shadow-[0_8px_30px_rgba(28,25,23,0.05)] space-y-7">
          {recapLoading ? (
            <div className="py-14 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
              <h2 className="text-lg font-semibold text-stone-900 mt-4">
                Putting together your session recap
              </h2>
              <p className="text-sm text-stone-500 mt-1">
                Reviewing your real transcript, natural phrasing highlights, and vocabulary...
              </p>
            </div>
          ) : recapError ? (
            <div className="py-10 flex flex-col items-center justify-center text-center space-y-4">
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-800 max-w-md">
                {recapError}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setRecapError(null);
                    setPhase('active');
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-medium cursor-pointer"
                >
                  Back to Chat
                </button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.98}}
                  onClick={handleEndSessionAndRecap}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold cursor-pointer transition-colors"
                >
                  Retry Now
                </motion.button>
              </div>
            </div>
          ) : recapData ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-6 border-b border-stone-200/80">
                <div>
                  <div className="text-xs font-medium text-emerald-600">
                    Session Complete ·{' '}
                    {voiceMode === 'roleplay_mission'
                      ? selectedMission.title
                      : selectedScenario.title}{' '}
                    · {level}
                  </div>
                  <h1 className="text-2xl font-bold text-stone-900 mt-1">
                    {activeLanguage.name} Conversation Recap
                  </h1>
                  <p className="text-sm text-stone-600 mt-2 max-w-lg leading-relaxed">
                    {recapData.summaryFeedback}
                  </p>
                  <div className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-indigo-600 font-mono tabular-nums">
                    <Zap className="w-4 h-4" />
                    <span>+{recapData.xpAwarded ?? 0} XP awarded</span>
                  </div>
                </div>

                <div className="flex flex-col items-center shrink-0 self-start sm:self-center">
                  <div className="relative w-24 h-24 flex items-center justify-center">
                    <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
                      <circle
                        cx="48"
                        cy="48"
                        r={ringRadius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="7"
                        className="text-stone-100"
                      />
                      <motion.circle
                        cx="48"
                        cy="48"
                        r={ringRadius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="7"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        initial={{strokeDashoffset: ringCircumference}}
                        animate={{strokeDashoffset: ringOffset}}
                        transition={{duration: 0.8, ease: [0.16, 1, 0.3, 1]}}
                        className="text-emerald-500"
                      />
                    </svg>
                    <div className="absolute text-center">
                      <div className="text-xl font-bold font-mono tabular-nums text-stone-900">
                        {score}
                      </div>
                      <div className="text-[10px] text-stone-400">Fluency</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-stone-900">Key Corrections</h2>
                {recapData.keyCorrections.length === 0 ? (
                  <p className="text-sm text-emerald-700 p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80 font-medium">
                    Zero mistakes detected — great job!
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {recapData.keyCorrections.map((item, idx) => {
                      const saved = isSaved(item.naturalPhrase);
                      return (
                        <div
                          key={idx}
                          className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs text-stone-400 line-through">{item.original}</div>
                            <div className="text-base font-semibold text-stone-900 mt-0.5">
                              {item.naturalPhrase}
                            </div>
                            <div className="text-xs font-mono text-indigo-600 mt-0.5">
                              {item.pronunciationGuide}
                            </div>
                            <div className="text-xs text-stone-500 mt-1">{item.reason}</div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <AudioListenButton
                              text={item.naturalPhrase}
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
                                  phrase: item.naturalPhrase,
                                  pronunciationGuide: item.pronunciationGuide,
                                  englishMeaning: item.englishMeaning,
                                  note: item.reason,
                                  originalPhrase: item.original,
                                  source: 'voice_friend',
                                })
                              }
                              className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-default ${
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
                )}
              </div>

              {recapData.newVocabulary.length > 0 && (
                <div className="space-y-3">
                  <h2 className="text-sm font-semibold text-stone-900">New Vocabulary Learned</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {recapData.newVocabulary.map((vocab, idx) => {
                      const saved = isSaved(vocab.word);
                      return (
                        <div
                          key={idx}
                          className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <div className="text-base font-semibold text-stone-900">{vocab.word}</div>
                            <div className="text-xs font-mono text-indigo-600 mt-0.5">
                              {vocab.pronunciationGuide}
                            </div>
                            <div className="text-xs text-stone-500 mt-1">{vocab.meaning}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <AudioListenButton
                              text={vocab.word}
                              langCode={activeLanguage.code}
                              languageName={activeLanguage.name}
                              voiceName={voiceName}
                              label="Hear"
                              size="sm"
                            />
                            <button
                              type="button"
                              disabled={saved}
                              onClick={() =>
                                onSaveMistake({
                                  phrase: vocab.word,
                                  pronunciationGuide: vocab.pronunciationGuide,
                                  englishMeaning: vocab.meaning,
                                  note: `Learned in ${
                                    voiceMode === 'roleplay_mission'
                                      ? selectedMission.title
                                      : selectedScenario.title
                                  }`,
                                  source: 'voice_friend',
                                })
                              }
                              className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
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
              )}

              <div className="pt-2 flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setPhase('setup')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-medium cursor-pointer"
                >
                  Change Scenario
                </button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.98}}
                  onClick={() => handleStartSession()}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
                >
                  Start New Session
                </motion.button>
              </div>
            </>
          ) : null}
        </div>
      </motion.div>
    );
  }

  // ACTIVE REAL-TIME VOICE CONVERSATION STUDIO
  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Studio Header Bar with Difficulty Level & Voice Persona Selectors */}
      <div className="p-4 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              abortActiveRecording();
              stopSpeaking();
              setIsSpeakingAi(false);
              setSpeakingMessageId(null);
              setPhase('setup');
            }}
            aria-label="Back to scenarios"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-stone-900 truncate">
              {voiceMode === 'roleplay_mission' ? selectedMission.title : selectedScenario.title}
            </div>
            <div className="text-xs text-stone-500">
              {activeLanguage.name} · {level}
              {voiceMode === 'roleplay_mission' ? ' · Roleplay Mission' : ''}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <DifficultyLevelSwitcher />
          <VoicePersonaDropdown />

          <button
            type="button"
            onClick={() => {
              if (autoSpeak) {
                stopSpeaking();
                setIsSpeakingAi(false);
                setSpeakingMessageId(null);
              }
              if (onToggleAutoSpeak) {
                onToggleAutoSpeak();
              } else {
                const next = !localAutoSpeak;
                setLocalAutoSpeak(next);
                saveAutoSpeakPreference(next);
              }
            }}
            className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              autoSpeak
                ? 'bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100'
                : 'bg-stone-100 border-stone-200 text-stone-500'
            }`}
          >
            {autoSpeak ? <Volume2 className="w-4 h-4 text-indigo-600" /> : <VolumeX className="w-4 h-4" />}
            <span className="hidden sm:inline">{autoSpeak ? 'Voice On' : 'Muted'}</span>
          </button>

          <motion.button
            type="button"
            whileTap={{scale: 0.97}}
            aria-disabled={!hasUserTurns}
            onClick={handleEndSessionAndRecap}
            className={`min-h-[36px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              hasUserTurns
                ? 'bg-rose-500 hover:bg-rose-400 text-white shadow-sm shadow-rose-500/20'
                : 'bg-stone-200 hover:bg-stone-300/80 text-stone-600'
            }`}
          >
            End Session &amp; Recap
          </motion.button>
        </div>
      </div>

      {/* Live Mission Objective Checklist (Roleplay Missions Mode) */}
      {voiceMode === 'roleplay_mission' && (
        <div className="p-4 sm:p-5 rounded-2xl bg-white border border-stone-200/90 shadow-[0_1px_4px_rgba(28,25,23,0.03)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
              <Target className="w-4 h-4" />
              <span>Mission Objectives</span>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums text-stone-600">
              {missionObjectives.filter((o) => o.completed).length} / {missionObjectives.length}{' '}
              completed
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {missionObjectives.map((obj) => (
              <div
                key={obj.id}
                className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 transition-colors ${
                  obj.completed
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900 font-medium'
                    : 'bg-stone-50 border-stone-200/70 text-stone-600'
                }`}
              >
                {obj.completed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-stone-300 shrink-0" />
                )}
                <span>{obj.label}</span>
              </div>
            ))}
          </div>

          <AnimatePresence>
            {missionBonusAwarded && (
              <motion.div
                initial={{opacity: 0, y: 4}}
                animate={{opacity: 1, y: 0}}
                className="p-3 rounded-xl bg-emerald-600 text-white flex flex-wrap items-center justify-between gap-2"
              >
                <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold">
                  <Award className="w-4 h-4" />
                  <span>Mission Complete! +50 XP bonus awarded</span>
                </div>
                <button
                  type="button"
                  onClick={handleEndSessionAndRecap}
                  className="px-3 py-1.5 rounded-lg bg-white text-emerald-700 text-xs font-semibold cursor-pointer hover:bg-emerald-50"
                >
                  View Recap
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Conversation Transcript */}
      <div className="p-4 sm:p-6 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] space-y-5 min-h-[320px] max-h-[460px] overflow-y-auto">
        {messages.map((msg) => {
          const isAi = msg.role === 'ai';
          const isExpanded = Boolean(expandedCorrections[msg.id]);

          return (
            <motion.div
              key={msg.id}
              initial={{opacity: 0, y: 6}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.2}}
              className={`flex flex-col ${isAi ? 'items-start' : 'items-end'}`}
            >
              <div
                className={`max-w-[88%] sm:max-w-[78%] rounded-2xl p-4 ${
                  isAi
                    ? 'bg-stone-50 border border-stone-200/80 text-stone-900'
                    : 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/15'
                }`}
              >
                <div className="text-sm sm:text-base font-medium leading-relaxed break-words">
                  {msg.text}
                </div>

                {isAi && msg.pronunciationGuide && (
                  <div className="text-xs font-mono text-indigo-600 mt-1.5">
                    {msg.pronunciationGuide}
                  </div>
                )}

                {isAi && msg.englishMeaning && (
                  <div className="text-xs text-stone-500 mt-1">{msg.englishMeaning}</div>
                )}

                {isAi && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <AudioListenButton
                      text={msg.text}
                      langCode={activeLanguage.code}
                      languageName={activeLanguage.name}
                      voiceName={voiceName}
                      size="sm"
                    />
                    {speakingMessageId === msg.id && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600">
                        <span className="relative flex h-2 w-2" aria-hidden="true">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-600" />
                        </span>
                        <span>Speaking...</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {!isAi && msg.hasCorrection && msg.correction && (
                <div className="mt-2 max-w-[88%] sm:max-w-[78%] w-full flex flex-col items-end">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCorrections((prev) => ({
                        ...prev,
                        [msg.id]: !prev[msg.id],
                      }))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100/80 border border-amber-200/90 text-amber-800 text-xs font-medium cursor-pointer transition-colors"
                  >
                    <span>Better Native Phrasing</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-150 ${
                        isExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div
                        initial={{opacity: 0, y: -4}}
                        animate={{opacity: 1, y: 0}}
                        exit={{opacity: 0, y: -4}}
                        transition={{duration: 0.16}}
                        className="mt-2 w-full p-4 rounded-2xl bg-amber-50/60 border border-amber-200/80 text-left space-y-3"
                      >
                        <p className="text-xs text-stone-700 leading-relaxed">
                          {msg.correction.reason}
                        </p>

                        <div className="space-y-2">
                          {msg.correction.naturalAlternatives.map((alt, altIdx) => {
                            const saved = isSaved(alt.phrase);
                            return (
                              <div
                                key={altIdx}
                                className="p-3 rounded-xl bg-white border border-stone-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                              >
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-stone-900">
                                    {alt.phrase}
                                  </div>
                                  <div className="text-xs font-mono text-indigo-600 mt-0.5">
                                    {alt.pronunciationGuide}
                                  </div>
                                  <div className="text-xs text-stone-500 mt-0.5">{alt.nuance}</div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <AudioListenButton
                                    text={alt.phrase}
                                    langCode={activeLanguage.code}
                                    languageName={activeLanguage.name}
                                    voiceName={voiceName}
                                    label="Hear"
                                    size="sm"
                                  />
                                  <button
                                    type="button"
                                    disabled={saved}
                                    onClick={() =>
                                      onSaveMistake({
                                        phrase: alt.phrase,
                                        pronunciationGuide: alt.pronunciationGuide,
                                        englishMeaning: alt.nuance,
                                        note: msg.correction?.reason || 'From AI Voice Friend',
                                        originalPhrase: msg.text,
                                        source: 'voice_friend',
                                      })
                                    }
                                    className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:cursor-default ${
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
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </motion.div>
          );
        })}

        {isSending && (
          <div className="flex items-start">
            <div className="px-4 py-3 rounded-2xl bg-stone-50 border border-stone-200/80 text-xs text-stone-500 inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 text-indigo-600 animate-spin" />
              <span>Thinking in {activeLanguage.name}...</span>
            </div>
          </div>
        )}

        {chatError && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex flex-wrap items-center justify-between gap-2.5">
            <span>{chatError}</span>
            {failedChatAction && (
              <button
                type="button"
                disabled={isSending}
                onClick={() => {
                  if (failedChatAction.type === 'start') {
                    void handleStartSession();
                  } else {
                    void sendUserMessage(failedChatAction.text, failedChatAction.userMsgId);
                  }
                }}
                className="min-h-[32px] px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
              >
                Retry Now
              </button>
            )}
          </div>
        )}

        <div ref={transcriptEndRef} />
      </div>

      {/* Soundwave Orb & Input Dock */}
      <div className="p-5 sm:p-6 rounded-3xl bg-white border border-stone-200/90 shadow-[0_2px_16px_rgba(28,25,23,0.03)] flex flex-col items-center gap-5">
        <div className="flex flex-col items-center">
          <div className="relative flex items-center justify-center">
            {(isListeningMic || isSpeakingAi) && (
              <>
                <motion.span
                  className={`absolute w-24 h-24 rounded-full ${
                    isListeningMic ? 'bg-rose-400/20' : 'bg-indigo-400/20'
                  }`}
                  initial={{scale: 0.9, opacity: 0.7}}
                  animate={{scale: 1.45, opacity: 0}}
                  transition={{duration: 1.4, repeat: Infinity, ease: 'easeOut'}}
                />
                <motion.span
                  className={`absolute w-24 h-24 rounded-full ${
                    isListeningMic ? 'bg-rose-400/25' : 'bg-indigo-400/25'
                  }`}
                  initial={{scale: 0.9, opacity: 0.7}}
                  animate={{scale: 1.25, opacity: 0}}
                  transition={{duration: 1.4, delay: 0.45, repeat: Infinity, ease: 'easeOut'}}
                />
              </>
            )}

            <motion.button
              type="button"
              whileHover={{scale: 1.04}}
              whileTap={{scale: 0.94}}
              disabled={isSending || !isSpeechRecognitionSupported()}
              onClick={handleToggleMic}
              aria-label={isListeningMic ? 'Stop listening' : `Speak in ${activeLanguage.name}`}
              className={`relative z-10 w-20 h-20 rounded-full flex items-center justify-center shadow-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                isListeningMic
                  ? 'bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-rose-500/30'
                  : isSpeakingAi
                    ? 'bg-gradient-to-br from-indigo-500 to-violet-500 text-white shadow-indigo-500/25'
                    : 'bg-gradient-to-br from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white shadow-indigo-600/25'
              }`}
            >
              {isListeningMic ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
            </motion.button>
          </div>

          <p className="mt-3 text-xs font-medium text-stone-600 text-center">
            {!isSpeechRecognitionSupported()
              ? 'Voice mic unavailable in this browser — use the text bar below.'
              : isListeningMic
                ? `Listening continuously in ${activeLanguage.name} — pause anytime to think`
                : isSending
                  ? 'Waiting for your friend...'
                  : isSpeakingAi
                    ? `${voiceName} speaking ${activeLanguage.name} aloud...`
                    : `Tap the orb to speak freely in ${activeLanguage.name} (up to 10 min)`}
          </p>
          {micError && <p className="mt-1 text-xs text-amber-700 text-center">{micError}</p>}
        </div>

        {/* Live Continuous Recording Timer, Transcript Preview, & Send Now / Cancel Controls */}
        <AnimatePresence>
          {isListeningMic && (
            <motion.div
              initial={{opacity: 0, y: 6}}
              animate={{opacity: 1, y: 0}}
              exit={{opacity: 0, y: 4}}
              transition={{duration: 0.16}}
              className="w-full max-w-xl p-4 rounded-2xl bg-stone-50 border border-stone-200/90 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-600">
                  <span className="relative flex h-2 w-2" aria-hidden="true">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500" />
                  </span>
                  <span>Live Recording</span>
                </div>
                <span className="font-mono text-xs font-semibold tabular-nums text-stone-600">
                  {formatRecordingTime(recordingSeconds)} / 10:00
                </span>
              </div>

              <div className="min-h-[56px] max-h-[120px] overflow-y-auto p-3 rounded-xl bg-white border border-stone-200/80 text-sm leading-relaxed">
                {liveTranscript.fullText ? (
                  <>
                    <span className="text-stone-900">{liveTranscript.finalText}</span>
                    {liveTranscript.finalText && liveTranscript.interimText ? ' ' : ''}
                    {liveTranscript.interimText && (
                      <span className="text-indigo-600/80 italic">{liveTranscript.interimText}</span>
                    )}
                  </>
                ) : (
                  <span className="text-stone-400 text-xs">
                    Speak naturally — your live transcript appears here as you talk...
                  </span>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCancelRecording}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
                <motion.button
                  type="button"
                  whileTap={{scale: 0.97}}
                  disabled={!liveTranscript.fullText.trim()}
                  onClick={handleSendRecordingNow}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-stone-200 disabled:text-stone-400 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors shadow-sm shadow-indigo-600/20"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Now</span>
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <form onSubmit={handleTextSubmit} className="w-full max-w-xl flex items-center gap-2">
          <input
            type="text"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            placeholder={`Or type a reply in ${activeLanguage.name}...`}
            disabled={isSending}
            className="flex-1 h-11 px-4 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 focus:bg-white transition-colors"
          />
          <motion.button
            type="submit"
            whileTap={{scale: 0.96}}
            disabled={isSending || !textDraft.trim()}
            aria-label="Send message"
            className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:bg-stone-200 disabled:text-stone-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </motion.button>
        </form>
      </div>
    </div>
  );
}
