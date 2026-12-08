import {useEffect, useRef, useState} from 'react';
import {Loader2, Volume2} from 'lucide-react';
import {motion} from 'motion/react';
import type {VoicePersonaName} from '../types/language';
import {isSpeechSynthesisSupported, speakPhrase} from '../utils/speech';
import {loadVoicePersona} from '../utils/storage';

interface AudioListenButtonProps {
  text: string;
  langCode: string;
  languageName?: string;
  voiceName?: VoicePersonaName;
  label?: string;
  rate?: number;
  size?: 'sm' | 'md';
  variant?: 'primary' | 'subtle';
}

export function AudioListenButton({
  text,
  langCode,
  languageName,
  voiceName,
  label = 'Listen',
  rate = 1.0,
  size = 'md',
  variant = 'subtle',
}: AudioListenButtonProps) {
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const mountedRef = useRef(true);
  const supported = isSpeechSynthesisSupported();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleListen = () => {
    if (!supported || !text.trim() || audioState === 'loading') return;
    const resolvedVoice = voiceName ?? loadVoicePersona();

    void speakPhrase(text, langCode, {
      rate,
      voiceName: resolvedVoice,
      languageName,
      onLoading: () => {
        if (mountedRef.current) setAudioState('loading');
      },
      onStart: () => {
        if (mountedRef.current) setAudioState('playing');
      },
      onEnd: () => {
        if (mountedRef.current) setAudioState('idle');
      },
      onError: () => {
        if (mountedRef.current) setAudioState('idle');
      },
    });
  };

  const sizeClasses =
    size === 'sm' ? 'min-h-[36px] px-3 py-1.5 text-xs gap-1.5' : 'min-h-[44px] px-4 py-2 text-sm gap-2';

  const variantClasses =
    variant === 'primary'
      ? audioState === 'playing'
        ? 'bg-indigo-700 text-white font-semibold shadow-sm'
        : 'bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shadow-sm shadow-indigo-600/20'
      : audioState === 'playing'
        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
        : 'bg-white hover:bg-stone-100 text-stone-700 border border-stone-200/90 hover:border-indigo-300 shadow-[0_1px_2px_rgba(28,25,23,0.04)]';

  return (
    <motion.button
      type="button"
      whileTap={{scale: 0.96}}
      onClick={handleListen}
      disabled={!supported || !text.trim()}
      title={supported ? `Hear Gemini human audio (${langCode})` : 'Audio playback unavailable'}
      className={`inline-flex items-center justify-center rounded-xl font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${sizeClasses} ${variantClasses}`}
    >
      {audioState === 'loading' ? (
        <Loader2
          className={`w-4 h-4 shrink-0 animate-spin ${
            variant === 'primary' ? 'text-white' : 'text-indigo-600'
          }`}
        />
      ) : (
        <Volume2
          className={`w-4 h-4 shrink-0 ${
            variant === 'primary'
              ? 'text-white'
              : audioState === 'playing'
                ? 'text-indigo-600'
                : 'text-indigo-500'
          }`}
        />
      )}
      <span>
        {audioState === 'loading'
          ? 'Loading...'
          : audioState === 'playing'
            ? 'Speaking...'
            : label}
      </span>
    </motion.button>
  );
}
