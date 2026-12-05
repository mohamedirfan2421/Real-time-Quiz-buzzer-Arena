import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';
import { playSplashWaveSound, unlockAudio } from '../utils/sound.ts';

const SPLASH_LOGO_SRC = '/assets/aistudio/1-scaled_b9632814.jpg';

interface SplashScreenProps {
  visible: boolean;
  muted: boolean;
  onFinish: () => void;
}

export function SplashScreen({ visible, muted, onFinish }: SplashScreenProps) {
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      onFinish();
    }, 2350);
    return () => window.clearTimeout(timer);
  }, [visible, onFinish]);

  function handleSkip() {
    unlockAudio();
    playSplashWaveSound(muted);
    onFinish();
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="pragatix-splash"
          initial={{ opacity: 1 }}
          exit={{
            opacity: 0,
            scale: 1.04,
            transition: { duration: 0.45, ease: [0.16, 1, 0.3, 1] },
          }}
          onClick={handleSkip}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') handleSkip();
          }}
          aria-label="Enter PragatiX Buzzer"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#060B1A] text-white cursor-pointer select-none"
        >
          {/* Deep PragatiX Radial Backdrop Glow */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(19,46,122,0.55)_0%,rgba(249,115,22,0.12)_38%,rgba(6,11,26,1)_78%)] pointer-events-none"
          />

          {/* Flowing Layered Bottom Waves */}
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-56 pointer-events-none overflow-hidden">
            <motion.svg
              viewBox="0 0 1440 320"
              preserveAspectRatio="none"
              initial={{ x: 0, opacity: 0 }}
              animate={{ x: [-40, 0, -40], opacity: 0.35 }}
              transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute bottom-0 left-0 w-[115%] h-44 text-[#132E7A]"
            >
              <path
                fill="currentColor"
                d="M0,192L60,176C120,160,240,128,360,138.7C480,149,600,203,720,213.3C840,224,960,192,1080,165.3C1200,139,1320,117,1380,106.7L1440,96L1440,320L1380,320C1320,320,1200,320,1080,320C960,320,840,320,720,320C600,320,480,320,360,320C240,320,120,320,60,320L0,320Z"
              />
            </motion.svg>

            <motion.svg
              viewBox="0 0 1440 320"
              preserveAspectRatio="none"
              initial={{ x: -20, opacity: 0 }}
              animate={{ x: [0, -50, 0], opacity: 0.24 }}
              transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute bottom-0 left-0 w-[120%] h-32 text-orange-500"
            >
              <path
                fill="currentColor"
                d="M0,224L80,213.3C160,203,320,181,480,186.7C640,192,800,224,960,229.3C1120,235,1280,213,1360,202.7L1440,192L1440,320L1360,320C1280,320,1120,320,960,320C800,320,640,320,480,320C320,320,160,320,80,320L0,320Z"
              />
            </motion.svg>
          </div>

          {/* Center Kinetic Wave Rings + Institution Logo */}
          <div className="relative flex flex-col items-center justify-center px-6 w-full max-w-xl">
            <div className="relative flex items-center justify-center w-full">
              {/* Expanding Concentric Sonic Waves */}
              {[0, 0.4, 0.8].map((delay, idx) => (
                <motion.span
                  key={idx}
                  aria-hidden="true"
                  initial={{ scale: 0.72, opacity: 0.75 }}
                  animate={{ scale: 1.55, opacity: 0 }}
                  transition={{
                    duration: 1.9,
                    delay,
                    repeat: Infinity,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className={`absolute w-56 h-56 sm:w-72 sm:h-72 rounded-full border-2 pointer-events-none ${
                    idx % 2 === 0 ? 'border-orange-400/55' : 'border-blue-400/45'
                  }`}
                />
              ))}

              {/* Crisp Uncropped Institution Banner Card */}
              <motion.div
                initial={{ scale: 0.82, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                className="relative w-full max-w-md sm:max-w-lg rounded-3xl bg-white px-4 py-4 sm:px-7 sm:py-5 shadow-[0_0_55px_rgba(249,115,22,0.32)] border-2 border-white/95 overflow-hidden flex items-center justify-center"
              >
                <img
                  src={SPLASH_LOGO_SRC}
                  alt="J.J. College of Engineering and Technology"
                  referrerPolicy="no-referrer"
                  className="w-full h-auto object-contain"
                />
              </motion.div>
            </div>

            {/* Kinetic Title Reveal */}
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
              className="mt-7 text-center space-y-1.5"
            >
              <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
                Pragati<span className="text-orange-400">X</span> Buzzer
              </h1>
              <p className="text-sm sm:text-base font-medium text-blue-200/85 tracking-wide">
                Real-Time Quiz Buzzer Arena
              </p>
            </motion.div>

            {/* Animated Signal Sweep Bar */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.4 }}
              className="mt-8 w-44 h-1 rounded-full bg-white/10 overflow-hidden"
            >
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 1.9, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: 'left' }}
                className="h-full w-full bg-gradient-to-r from-blue-400 via-orange-400 to-orange-500"
              />
            </motion.div>

            <motion.span
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.6 }}
              transition={{ delay: 0.7 }}
              className="mt-3 text-xs text-slate-300"
            >
              Tap anywhere to continue
            </motion.span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
