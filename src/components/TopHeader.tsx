import {useEffect, useRef, useState} from 'react';
import {Check, ChevronDown, Flame, Globe, Plus, Settings, X, Zap} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import type {AcademyTabConfig, AppTab, LanguageOption} from '../types/language';

interface TopHeaderProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  academyTab: AcademyTabConfig;
  activeLanguage: LanguageOption;
  pinnedLanguages: LanguageOption[];
  xp: number;
  streak: number;
  mistakeCount: number;
  onSelectLanguage: (code: string) => void;
  onUnpinLanguage: (code: string) => void;
  onOpenAddLanguage: () => void;
  onOpenSettings: () => void;
}

export function TopHeader({
  activeTab,
  onSelectTab,
  academyTab,
  activeLanguage,
  pinnedLanguages,
  xp,
  streak,
  mistakeCount,
  onSelectLanguage,
  onUnpinLanguage,
  onOpenAddLanguage,
  onOpenSettings,
}: TopHeaderProps) {
  const navItems: {id: AppTab; label: string}[] = [
    {id: 'daily_path', label: 'Learn'},
    {id: 'voice_friend', label: 'AI Voice Friend'},
    {id: 'academy', label: academyTab.desktopLabel},
    {id: 'pronunciation', label: 'Fluency Studio'},
    {id: 'mistake_bank', label: 'Mistake Bank'},
  ];

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!switcherOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSwitcherOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [switcherOpen]);

  return (
    <header className="sticky top-0 z-40 h-14 bg-stone-50/85 backdrop-blur-xl border-b border-stone-200/80">
      <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('daily_path')}
          className="text-lg font-bold tracking-tight text-stone-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-md"
        >
          VocalPulse <span className="text-indigo-600">AI</span>
        </button>

        {/* Zone 2: Desktop clean navigation links */}
        <nav className="hidden lg:flex items-center gap-5 h-full" aria-label="Primary navigation">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative h-full inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:text-indigo-600 ${
                  isActive ? 'text-indigo-600' : 'text-stone-500 hover:text-stone-900'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'mistake_bank' && mistakeCount > 0 && (
                  <span className="font-mono text-xs tabular-nums text-stone-400">({mistakeCount})</span>
                )}
                {isActive && (
                  <motion.span
                    layoutId="desktop-nav-underline"
                    transition={{type: 'spring', stiffness: 450, damping: 35}}
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Language Switcher + XP & Streak */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {/* Streak counter */}
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-stone-200/90 shadow-[0_1px_2px_rgba(28,25,23,0.03)] text-xs font-semibold tabular-nums"
            title={`${activeLanguage.name} daily streak`}
          >
            <Flame className={`w-4 h-4 shrink-0 ${streak > 0 ? 'text-orange-500 fill-orange-400/25' : 'text-stone-400'}`} />
            <span className={streak > 0 ? 'text-stone-900' : 'text-stone-500'}>{streak}</span>
          </div>

          {/* XP badge */}
          <div
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-stone-200/90 shadow-[0_1px_2px_rgba(28,25,23,0.03)] text-xs font-semibold tabular-nums"
            title={`${activeLanguage.name} total XP`}
          >
            <Zap className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span className="text-stone-900">{xp}</span>
            <span className="text-stone-400 hidden sm:inline">XP</span>
          </div>

          {/* Universal language selector pill */}
          <div className="relative" ref={dropdownRef}>
            <motion.button
              type="button"
              whileTap={{scale: 0.97}}
              onClick={() => setSwitcherOpen((prev) => !prev)}
              aria-expanded={switcherOpen}
              aria-haspopup="listbox"
              className="inline-flex items-center gap-2 min-h-[38px] px-3 py-1.5 rounded-full bg-white hover:bg-stone-100/80 border border-stone-200 hover:border-indigo-300 shadow-[0_1px_2px_rgba(28,25,23,0.04)] text-sm font-medium text-stone-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Globe className="w-4 h-4 text-indigo-600 shrink-0" />
              <span className="font-mono text-xs text-indigo-600 font-semibold">{activeLanguage.shortTag}</span>
              <span className="hidden sm:inline max-w-[120px] truncate">{activeLanguage.name}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-stone-400 transition-transform duration-150 ${
                  switcherOpen ? 'rotate-180' : ''
                }`}
              />
            </motion.button>

            <AnimatePresence>
              {switcherOpen && (
                <motion.div
                  initial={{opacity: 0, y: 6, scale: 0.98}}
                  animate={{opacity: 1, y: 0, scale: 1}}
                  exit={{opacity: 0, y: 4, scale: 0.98}}
                  transition={{duration: 0.16, ease: [0.16, 1, 0.3, 1]}}
                  role="listbox"
                  aria-label="Pinned languages"
                  className="absolute right-0 mt-2 w-72 rounded-2xl bg-white/95 backdrop-blur-xl border border-stone-200 shadow-xl shadow-stone-900/10 p-2 z-50"
                >
                  <div className="px-2.5 py-1.5 flex items-center justify-between text-xs text-stone-500">
                    <span>Pinned languages</span>
                    <span className="font-mono tabular-nums">{pinnedLanguages.length} active</span>
                  </div>

                  <div className="mt-1 space-y-1 max-h-64 overflow-y-auto">
                    {pinnedLanguages.map((lang) => {
                      const isSelected = lang.code === activeLanguage.code;
                      return (
                        <div
                          key={lang.code}
                          className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition-colors ${
                            isSelected
                              ? 'bg-indigo-50 border border-indigo-200/80'
                              : 'hover:bg-stone-100/80 border border-transparent'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectLanguage(lang.code);
                              setSwitcherOpen(false);
                            }}
                            className="flex-1 flex items-center justify-between gap-2 text-left min-w-0 cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-8 h-8 rounded-lg flex items-center justify-center font-mono text-xs font-semibold shrink-0 border ${
                                  isSelected
                                    ? 'bg-white border-indigo-200 text-indigo-600'
                                    : 'bg-stone-100 border-stone-200/80 text-stone-700'
                                }`}
                              >
                                {lang.shortTag}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-stone-900 truncate">{lang.name}</div>
                                <div className="text-xs text-stone-500 truncate">
                                  {lang.nativeName} · {lang.code}
                                </div>
                              </div>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                          </button>

                          {pinnedLanguages.length > 1 && !lang.isDefaultPinned && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUnpinLanguage(lang.code);
                              }}
                              title={`Unpin ${lang.name}`}
                              className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-2 pt-2 border-t border-stone-200/80">
                    <button
                      type="button"
                      onClick={() => {
                        setSwitcherOpen(false);
                        onOpenAddLanguage();
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>+ Add Language</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Preferences and voice settings"
            title="Preferences & Voice"
            className="min-h-[38px] min-w-[38px] rounded-full bg-white hover:bg-stone-100/80 border border-stone-200 hover:border-indigo-300 shadow-[0_1px_2px_rgba(28,25,23,0.04)] text-stone-600 hover:text-indigo-600 flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
