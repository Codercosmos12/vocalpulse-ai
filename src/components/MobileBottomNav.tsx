import {AudioLines, BookMarked, Compass, Languages, Sparkles} from 'lucide-react';
import type {AcademyTabConfig, AppTab} from '../types/language';

interface MobileBottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  academyTab: AcademyTabConfig;
  mistakeCount: number;
}

export function MobileBottomNav({
  activeTab,
  onSelectTab,
  academyTab,
  mistakeCount,
}: MobileBottomNavProps) {
  const mobileTabs: {id: AppTab; label: string; icon: typeof Compass}[] = [
    {id: 'daily_path', label: 'Learn', icon: Compass},
    {id: 'voice_friend', label: 'Voice', icon: AudioLines},
    {id: 'academy', label: academyTab.mobileLabel, icon: Languages},
    {id: 'pronunciation', label: 'Studio', icon: Sparkles},
    {id: 'mistake_bank', label: 'Mistakes', icon: BookMarked},
  ];

  return (
    <nav
      aria-label="Mobile tab navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-stone-50/90 backdrop-blur-xl border-t border-stone-200/80"
    >
      <div className="grid grid-cols-5 h-full max-w-lg mx-auto">
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`relative flex flex-col items-center justify-center min-h-[44px] transition-colors cursor-pointer active:scale-95 ${
                isActive ? 'text-indigo-600' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {tab.id === 'mistake_bank' && mistakeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 font-mono text-[10px] font-semibold tabular-nums text-indigo-600">
                    {mistakeCount > 99 ? '99+' : mistakeCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium mt-1 whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
