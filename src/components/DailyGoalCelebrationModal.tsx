import {useEffect} from 'react';
import {CheckCircle2, Flame, Trophy, X, Zap} from 'lucide-react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';
import type {DailyTargetMinutes, LanguageOption} from '../types/language';

interface DailyGoalCelebrationModalProps {
  isOpen: boolean;
  displayName: string;
  activeLanguage: LanguageOption;
  streak: number;
  todayXp: number;
  dailyXpTarget: number;
  dailyTargetMinutes: DailyTargetMinutes;
  totalXp: number;
  onClose: () => void;
  onViewDailyPath?: () => void;
}

interface ConfettiPiece {
  id: number;
  x: number;
  y: number;
  rotate: number;
  scale: number;
  color: string;
  shape: 'rect' | 'circle' | 'diamond';
  delay: number;
}

const CONFETTI_PIECES: ConfettiPiece[] = [
  {id: 1, x: -168, y: -115, rotate: -48, scale: 1, color: '#4f46e5', shape: 'rect', delay: 0.02},
  {id: 2, x: -130, y: -158, rotate: 32, scale: 0.9, color: '#f59e0b', shape: 'diamond', delay: 0.05},
  {id: 3, x: -78, y: -176, rotate: -22, scale: 1.1, color: '#10b981', shape: 'circle', delay: 0.03},
  {id: 4, x: -24, y: -185, rotate: 64, scale: 0.95, color: '#f43f5e', shape: 'rect', delay: 0.07},
  {id: 5, x: 32, y: -182, rotate: -55, scale: 1.05, color: '#0ea5e9', shape: 'diamond', delay: 0.04},
  {id: 6, x: 86, y: -170, rotate: 42, scale: 1, color: '#f59e0b', shape: 'rect', delay: 0.08},
  {id: 7, x: 138, y: -148, rotate: -34, scale: 0.9, color: '#10b981', shape: 'circle', delay: 0.06},
  {id: 8, x: 172, y: -108, rotate: 52, scale: 1.05, color: '#4f46e5', shape: 'diamond', delay: 0.03},
  {id: 9, x: -182, y: -42, rotate: 76, scale: 0.85, color: '#0ea5e9', shape: 'circle', delay: 0.09},
  {id: 10, x: 184, y: -48, rotate: -68, scale: 0.95, color: '#f43f5e', shape: 'rect', delay: 0.07},
  {id: 11, x: -156, y: 24, rotate: 28, scale: 0.9, color: '#10b981', shape: 'diamond', delay: 0.1},
  {id: 12, x: 162, y: 18, rotate: -40, scale: 0.85, color: '#f59e0b', shape: 'circle', delay: 0.09},
  {id: 13, x: -110, y: -90, rotate: 110, scale: 0.8, color: '#f43f5e', shape: 'circle', delay: 0.12},
  {id: 14, x: 112, y: -88, rotate: -95, scale: 0.85, color: '#4f46e5', shape: 'rect', delay: 0.11},
];

export function DailyGoalCelebrationModal({
  isOpen,
  displayName,
  activeLanguage,
  streak,
  todayXp,
  dailyXpTarget,
  dailyTargetMinutes,
  totalXp,
  onClose,
  onViewDailyPath,
}: DailyGoalCelebrationModalProps) {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const trimmedName = displayName.trim();
  const showPersonalName = trimmedName.length > 0 && trimmedName !== 'Guest Learner';
  const completionPct = Math.min(100, Math.round((todayXp / Math.max(1, dailyXpTarget)) * 100));
  const bonusXp = Math.max(0, todayXp - dailyXpTarget);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[70] bg-stone-900/45 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="daily-celebration-title"
          onClick={onClose}
        >
          <motion.div
            initial={prefersReducedMotion ? {opacity: 0} : {opacity: 0, scale: 0.92, y: 18}}
            animate={prefersReducedMotion ? {opacity: 1} : {opacity: 1, scale: 1, y: 0}}
            exit={prefersReducedMotion ? {opacity: 0} : {opacity: 0, scale: 0.96, y: 10}}
            transition={{duration: 0.24, ease: [0.16, 1, 0.3, 1]}}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md bg-white border border-stone-200 rounded-3xl shadow-2xl shadow-stone-900/20 overflow-visible"
          >
            {/* Festive confetti burst radiating behind the medal */}
            {!prefersReducedMotion && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-14 -translate-x-1/2 -translate-y-1/2 z-0"
              >
                {CONFETTI_PIECES.map((piece) => (
                  <motion.span
                    key={piece.id}
                    initial={{x: 0, y: 0, opacity: 0, scale: 0.3, rotate: 0}}
                    animate={{
                      x: piece.x,
                      y: [0, piece.y - 16, piece.y + 18],
                      opacity: [0, 1, 1, 0],
                      scale: [0.3, piece.scale, piece.scale * 0.85],
                      rotate: piece.rotate,
                    }}
                    transition={{
                      duration: 1.55,
                      delay: piece.delay,
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    style={{backgroundColor: piece.color}}
                    className={`absolute block ${
                      piece.shape === 'circle'
                        ? 'w-2.5 h-2.5 rounded-full'
                        : piece.shape === 'diamond'
                          ? 'w-2.5 h-2.5 rounded-[2px]'
                          : 'w-3 h-1.5 rounded-[2px]'
                    }`}
                  />
                ))}
              </div>
            )}

            {/* Close button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close celebration"
              className="absolute top-4 right-4 z-20 min-h-[40px] min-w-[40px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="relative z-10 px-6 pt-8 pb-6 text-center space-y-6">
              {/* Trophy Emblem */}
              <div className="flex flex-col items-center">
                <motion.div
                  initial={prefersReducedMotion ? false : {scale: 0.72, rotate: -8}}
                  animate={{scale: 1, rotate: 0}}
                  transition={{type: 'spring', stiffness: 320, damping: 18, delay: 0.05}}
                  className="relative w-20 h-20 rounded-2xl bg-gradient-to-br from-amber-50 via-amber-100/80 to-indigo-50 border border-amber-200/90 flex items-center justify-center shadow-sm"
                >
                  <Trophy className="w-9 h-9 text-amber-600" />
                  <span className="absolute -bottom-2 -right-2 w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-sm border-2 border-white">
                    <CheckCircle2 className="w-4 h-4" />
                  </span>
                </motion.div>

                <p className="mt-5 text-xs font-semibold text-indigo-600 tracking-wide">
                  {activeLanguage.name} · Daily Target Complete
                </p>

                <h2
                  id="daily-celebration-title"
                  className="mt-1.5 text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight text-balance"
                >
                  {showPersonalName ? `Way to go, ${trimmedName}!` : 'Daily Goal Complete!'}
                </h2>

                <p className="mt-2 text-sm text-stone-600 leading-relaxed max-w-sm">
                  You completed your {dailyTargetMinutes}-minute daily target ({dailyXpTarget} XP).
                  Every session locks in real speaking confidence.
                </p>
              </div>

              {/* Streak & Daily XP Highlights */}
              <div className="grid grid-cols-2 gap-3 text-left">
                <div className="p-4 rounded-2xl bg-amber-50/75 border border-amber-200/80 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
                    <Flame className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Current Streak</span>
                  </div>
                  <div className="text-2xl font-bold text-stone-900 tabular-nums">
                    {streak} {streak === 1 ? 'Day' : 'Days'}
                  </div>
                  <div className="text-xs text-stone-500">Active today</div>
                </div>

                <div className="p-4 rounded-2xl bg-indigo-50/75 border border-indigo-200/80 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-800">
                    <Zap className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>Earned Today</span>
                  </div>
                  <div className="text-2xl font-bold text-stone-900 tabular-nums">
                    {todayXp} XP
                  </div>
                  <div className="text-xs text-stone-500 tabular-nums">
                    {bonusXp > 0
                      ? `+${bonusXp} bonus · ${totalXp} total`
                      : `Goal: ${dailyXpTarget} XP · ${totalXp} total`}
                  </div>
                </div>
              </div>

              {/* 100% Goal Bar */}
              <div className="space-y-1.5 text-left">
                <div className="flex items-center justify-between text-xs text-stone-600">
                  <span className="font-medium text-stone-700">Daily XP Progress</span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-700">
                    {todayXp}/{dailyXpTarget} XP · {completionPct}%
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-stone-100 overflow-hidden">
                  <motion.div
                    initial={prefersReducedMotion ? {width: '100%'} : {width: '18%'}}
                    animate={{width: '100%'}}
                    transition={{duration: 0.65, ease: [0.16, 1, 0.3, 1]}}
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-emerald-500"
                  />
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold shadow-sm shadow-indigo-600/20 cursor-pointer transition-colors whitespace-nowrap"
                >
                  Keep Practicing
                </button>
                {onViewDailyPath && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewDailyPath();
                    }}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-semibold cursor-pointer transition-colors whitespace-nowrap"
                  >
                    View Daily Path
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
