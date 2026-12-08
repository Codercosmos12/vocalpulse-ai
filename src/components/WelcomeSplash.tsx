import {motion} from 'motion/react';

const WAVE_BARS = [
  {height: 18, delay: 0},
  {height: 32, delay: 0.1},
  {height: 44, delay: 0.2},
  {height: 28, delay: 0.3},
  {height: 38, delay: 0.15},
  {height: 22, delay: 0.25},
];

export function WelcomeSplash() {
  return (
    <motion.div
      initial={{opacity: 1}}
      exit={{opacity: 0, scale: 1.02}}
      transition={{duration: 0.42, ease: [0.16, 1, 0.3, 1]}}
      className="fixed inset-0 z-50 bg-stone-50 flex flex-col items-center justify-center px-6"
      aria-label="Loading VocalPulse AI"
    >
      <motion.div
        initial={{opacity: 0, y: 10}}
        animate={{opacity: 1, y: 0}}
        transition={{duration: 0.45, ease: [0.16, 1, 0.3, 1]}}
        className="flex flex-col items-center"
      >
        {/* Pulsing Soundwave Emblem */}
        <div className="relative w-20 h-20 rounded-3xl bg-white border border-stone-200/80 shadow-[0_8px_30px_rgba(79,70,229,0.12)] flex items-center justify-center gap-1.5">
          {WAVE_BARS.map((bar, idx) => (
            <motion.span
              key={idx}
              className="w-1.5 rounded-full bg-gradient-to-b from-indigo-500 to-rose-400"
              initial={{height: 10}}
              animate={{height: [12, bar.height, 14]}}
              transition={{
                duration: 0.85,
                repeat: Infinity,
                repeatType: 'reverse',
                delay: bar.delay,
                ease: 'easeInOut',
              }}
            />
          ))}
        </div>

        <h1 className="mt-6 text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
          VocalPulse <span className="text-indigo-600">AI</span>
        </h1>
        <p className="mt-1.5 text-sm text-stone-500">
          Personal Speaking Studio
        </p>
      </motion.div>
    </motion.div>
  );
}
