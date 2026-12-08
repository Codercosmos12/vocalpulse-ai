import {useEffect, useRef, useState, type ChangeEvent} from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Trash2,
  Upload,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {motion} from 'motion/react';
import {VOICE_PERSONAS} from '../data/languages';
import {getProficiencyLadder} from '../data/proficiency';
import type {
  LanguageOption,
  ProficiencyLevel,
  VisitorProfileMeta,
  VoicePersonaName,
} from '../types/language';
import type {ApiKeyStatus} from '../utils/apiClient';
import {
  exportVisitorProgressJson,
  importVisitorProgressJson,
  loadCustomGeminiApiKey,
  resetVisitorProgressData,
  saveCustomGeminiApiKey,
  updateVisitorDisplayName,
} from '../utils/storage';
import {AudioListenButton} from './AudioListenButton';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeLanguage: LanguageOption;
  level: ProficiencyLevel;
  onChangeLevel: (level: ProficiencyLevel) => void;
  voiceName: VoicePersonaName;
  onChangeVoiceName: (voice: VoicePersonaName) => void;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  onOpenOnboarding: () => void;
  visitorMeta: VisitorProfileMeta;
  onUpdateVisitorMeta: (meta: VisitorProfileMeta) => void;
  onProgressImported: () => void;
  onResetVisitorData: () => void;
  apiKeyStatus: ApiKeyStatus;
  onApiKeyChanged: () => void;
}

const VOICE_PREVIEW_SAMPLE: Record<string, string> = {
  'en-US': "Hey! Ready whenever you are—let's chat naturally today.",
  'ja-JP': 'こんにちは！今日もリラックスして楽しく話しましょうね。',
  'zh-CN': '嗨！准备好了吗？我们今天轻松聊一聊吧。',
  'ko-KR': '안녕! 오늘도 편하게 친구처럼 이야기해 봐요.',
  'es-ES': '¡Hola! Cuando quieras empezamos a charlar de forma natural.',
  'fr-FR': 'Salut ! Quand tu veux, on discute tranquillement ensemble.',
  'de-DE': 'Hey! Wenn du bereit bist, quatschen wir einfach locker drauflos.',
};

export function SettingsModal({
  isOpen,
  onClose,
  activeLanguage,
  level,
  onChangeLevel,
  voiceName,
  onChangeVoiceName,
  autoSpeak,
  onToggleAutoSpeak,
  onOpenOnboarding,
  visitorMeta,
  onUpdateVisitorMeta,
  onProgressImported,
  onResetVisitorData,
  apiKeyStatus,
  onApiKeyChanged,
}: SettingsModalProps) {
  const [nameDraft, setNameDraft] = useState(visitorMeta.displayName);
  const [nameSavedFlash, setNameSavedFlash] = useState(false);

  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [hasSavedCustomKey, setHasSavedCustomKey] = useState(false);
  const [keyStatusMsg, setKeyStatusMsg] = useState<string | null>(null);

  const [dataNotice, setDataNotice] = useState<{type: 'success' | 'error'; text: string} | null>(
    null,
  );
  const [confirmingReset, setConfirmingReset] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNameDraft(visitorMeta.displayName);
    setNameSavedFlash(false);
    const savedKey = loadCustomGeminiApiKey();
    setApiKeyDraft(savedKey);
    setHasSavedCustomKey(Boolean(savedKey));
    setShowApiKey(false);
    setKeyStatusMsg(null);
    setDataNotice(null);
    setConfirmingReset(false);
  }, [isOpen, visitorMeta.displayName]);

  if (!isOpen) return null;

  const ladder = getProficiencyLadder(activeLanguage.code);
  const previewPhrase =
    VOICE_PREVIEW_SAMPLE[activeLanguage.code] ??
    `Hey! Let's practice ${activeLanguage.name} naturally together today.`;

  const handleSaveName = () => {
    const updated = updateVisitorDisplayName(nameDraft);
    setNameDraft(updated.displayName);
    onUpdateVisitorMeta(updated);
    setNameSavedFlash(true);
    window.setTimeout(() => setNameSavedFlash(false), 1800);
  };

  const handleSaveCustomKey = () => {
    const clean = apiKeyDraft.trim();
    saveCustomGeminiApiKey(clean);
    setHasSavedCustomKey(Boolean(clean));
    setKeyStatusMsg(
      clean
        ? 'Personal Gemini API key saved for this visitor profile.'
        : 'Personal key cleared. Using built-in demo key if available.',
    );
    onApiKeyChanged();
  };

  const handleClearCustomKey = () => {
    saveCustomGeminiApiKey('');
    setApiKeyDraft('');
    setHasSavedCustomKey(false);
    setKeyStatusMsg('Personal key cleared.');
    onApiKeyChanged();
  };

  const handleExportProgress = () => {
    const json = exportVisitorProgressJson();
    const blob = new Blob([json], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const safeSlug = visitorMeta.displayName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'guest-learner';
    const dateStamp = new Date().toISOString().slice(0, 10);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `vocalpulse-progress-${safeSlug}-${dateStamp}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setDataNotice({type: 'success', text: 'Progress backup downloaded as JSON.'});
  };

  const handleImportFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const result = importVisitorProgressJson(content);
      if (!result.ok) {
        setDataNotice({type: 'error', text: result.error});
        return;
      }
      setDataNotice({
        type: 'success',
        text: `Imported ${result.importedCount} progress records for ${result.displayName}.`,
      });
      onProgressImported();
    };
    reader.onerror = () => {
      setDataNotice({type: 'error', text: 'Unable to read the selected file.'});
    };
    reader.readAsText(file);
  };

  const handleConfirmReset = () => {
    resetVisitorProgressData();
    setConfirmingReset(false);
    setDataNotice({type: 'success', text: 'Your local visitor progress has been reset.'});
    onResetVisitorData();
  };

  const keySourceBadge = hasSavedCustomKey
    ? {label: 'Personal Key Active', tone: 'bg-indigo-50 border-indigo-200 text-indigo-700'}
    : apiKeyStatus.configured
      ? {label: 'Public Demo Key Active', tone: 'bg-emerald-50 border-emerald-200 text-emerald-700'}
      : {label: 'No Key Configured', tone: 'bg-amber-50 border-amber-200 text-amber-800'};

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-900/35 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <motion.div
        initial={{opacity: 0, y: 16, scale: 0.98}}
        animate={{opacity: 1, y: 0, scale: 1}}
        transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
        className="w-full sm:max-w-lg bg-white border border-stone-200 rounded-t-3xl sm:rounded-2xl shadow-2xl shadow-stone-900/15 max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-stone-200/80 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
              <Settings className="w-4 h-4" />
            </div>
            <div>
              <h2 id="settings-modal-title" className="text-lg font-semibold text-stone-900">
                Preferences &amp; Voice
              </h2>
              <p className="text-xs text-stone-500">
                Settings apply across Learn, Voice Friend, Academy, and Fluency Studio.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* Active Language Official Tier */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-stone-700">
                {activeLanguage.name} Official Tier ({ladder.scaleName})
              </label>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOnboarding();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-500 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Edit Learning Preferences</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {ladder.tiers.map((tier) => {
                const isSelected = level === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => onChangeLevel(tier.id)}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 border-indigo-300 text-stone-900'
                        : 'bg-stone-50/70 hover:bg-stone-100/80 border-stone-200/80 text-stone-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-stone-900">
                          {tier.fullLabel}
                        </span>
                        {tier.examTag && (
                          <span className="text-[11px] font-mono text-indigo-600 font-semibold">
                            {tier.examTag}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5">{tier.description}</div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Human Voice Persona */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-stone-700">
                Gemini Human Voice Persona
              </label>
              <AudioListenButton
                text={previewPhrase}
                langCode={activeLanguage.code}
                languageName={activeLanguage.name}
                voiceName={voiceName}
                label={`Preview ${voiceName}`}
                size="sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {VOICE_PERSONAS.map((persona) => {
                const isSelected = persona.id === voiceName;
                return (
                  <button
                    key={persona.id}
                    type="button"
                    onClick={() => onChangeVoiceName(persona.id)}
                    className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 border-indigo-300'
                        : 'bg-stone-50/70 hover:bg-stone-100/80 border-stone-200/80'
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
          </div>

          {/* Auto-Speak Voice Friend Replies */}
          <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                {autoSpeak ? (
                  <Volume2 className="w-4 h-4 text-indigo-600" />
                ) : (
                  <VolumeX className="w-4 h-4 text-stone-400" />
                )}
                <span>Auto-Speak Voice Friend Replies</span>
              </div>
              <p className="text-xs text-stone-500 mt-0.5">
                Automatically play human voice audio whenever AI Voice Friend replies.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={autoSpeak}
              onClick={onToggleAutoSpeak}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer shrink-0 ${
                autoSpeak
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-white border-stone-300 text-stone-600'
              }`}
            >
              {autoSpeak ? 'On' : 'Muted'}
            </button>
          </div>

          {/* Personal Gemini API Key (Optional Override) */}
          <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-indigo-600" />
                <span>Gemini API Key</span>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-md border text-[11px] font-semibold ${keySourceBadge.tone}`}
              >
                {keySourceBadge.label}
              </span>
            </div>

            <p className="text-xs text-stone-500 leading-relaxed">
              Uses the built-in public key automatically when configured, or paste your own free
              Gemini API key for this browser profile.
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[190px]">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="AIza... (optional personal key)"
                  aria-label="Personal Gemini API key"
                  className="w-full h-10 pl-3 pr-9 rounded-xl bg-white border border-stone-200 text-xs sm:text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((prev) => !prev)}
                  aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              <button
                type="button"
                onClick={handleSaveCustomKey}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                Save Key
              </button>

              {hasSavedCustomKey && (
                <button
                  type="button"
                  onClick={handleClearCustomKey}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-600 text-xs font-medium cursor-pointer transition-colors"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-500 font-medium"
              >
                <span>Get a free Gemini API key</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              {keyStatusMsg && <span className="text-indigo-700 font-medium">{keyStatusMsg}</span>}
            </div>
          </div>

          {/* Profile & Data (User-Scoped Isolation + Portability) */}
          <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <User className="w-4 h-4 text-indigo-600" />
                <span>Profile &amp; Data</span>
              </div>
              <span className="font-mono text-[11px] text-stone-400">
                ID: {visitorMeta.visitorId.slice(0, 8)}
              </span>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="visitor-profile-name" className="text-xs font-medium text-stone-600">
                Visitor Profile Name
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="visitor-profile-name"
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={handleSaveName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveName();
                  }}
                  maxLength={40}
                  placeholder="Guest Learner"
                  className="flex-1 h-10 px-3 rounded-xl bg-white border border-stone-200 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleSaveName}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5"
                >
                  {nameSavedFlash ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Saved</span>
                    </>
                  ) : (
                    <span>Save Name</span>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-white border border-stone-200/80">
              <div className="text-xs text-stone-600 space-y-0.5 min-w-0">
                <div className="font-semibold text-stone-800">Learning Preferences</div>
                <div className="text-[11px] text-stone-500 truncate">
                  Native: {visitorMeta.nativeLanguage} · {visitorMeta.dailyTargetMinutes} min/day ·{' '}
                  {visitorMeta.tutorVibe}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOnboarding();
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Edit Learning Preferences</span>
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFileChange}
              className="hidden"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleExportProgress}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>Export My Progress (JSON)</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>Import Progress</span>
              </button>

              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-stone-200 hover:border-rose-200 text-rose-600 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Reset My Data</span>
              </button>
            </div>

            {confirmingReset && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <span className="text-xs text-rose-800 font-medium">
                  Clear all local progress, XP, streaks, and Mistake Bank for this visitor profile?
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(false)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-xs font-medium text-stone-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmReset}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Confirm Reset</span>
                  </button>
                </div>
              </div>
            )}

            {dataNotice && (
              <div
                className={`p-2.5 rounded-xl border text-xs font-medium ${
                  dataNotice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}
              >
                {dataNotice.text}
              </div>
            )}

            <p className="text-[11px] text-stone-500 leading-relaxed">
              All languages, tiers, XP, streaks, transcripts, and Mistake Bank cards are isolated
              under your private visitor ID in this browser.
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-stone-200/80 bg-stone-50/70 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold cursor-pointer transition-colors"
          >
            Done
          </button>
        </div>
      </motion.div>
    </div>
  );
}
