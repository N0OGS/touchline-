import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { TouchlineLogo } from './TouchlineLogo';
import { getLaunchSplashDurationMs } from '../../utils/launchSplash';

interface LaunchSplashProps {
  /** Use 'absolute' inside simulated phone frames, 'fixed' for normal viewport */
  positioning?: 'fixed' | 'absolute';
  onFinish: () => void;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const LaunchSplash: React.FC<LaunchSplashProps> = ({
  positioning = 'fixed',
  onFinish,
}) => {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    const totalMs = getLaunchSplashDurationMs(prefersReducedMotion);
    const exitLeadMs = prefersReducedMotion ? 160 : 340;

    const exitTimer = window.setTimeout(() => {
      setIsExiting(true);
    }, Math.max(120, totalMs - exitLeadMs));

    const finishTimer = window.setTimeout(() => {
      onFinish();
    }, totalMs);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(finishTimer);
    };
  }, [prefersReducedMotion, onFinish]);

  const handleDismissEarly = () => {
    if (isExiting) return;
    setIsExiting(true);
    window.setTimeout(() => {
      onFinish();
    }, 220);
  };

  return (
    <motion.div
      data-testid="launch-splash"
      role="dialog"
      aria-label="Touchline Coach launching"
      initial={{ opacity: 1 }}
      animate={isExiting ? { opacity: 0, scale: prefersReducedMotion ? 1 : 1.02 } : { opacity: 1, scale: 1 }}
      transition={{ duration: prefersReducedMotion ? 0.16 : 0.34, ease: EASE_OUT_EXPO }}
      className={`${positioning} inset-0 z-[100] bg-black text-white flex flex-col items-center justify-center overflow-hidden select-none px-6 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]`}
    >
      {/* Subtle Architectural Tactical Pitch Hairlines (Pure Monochrome Compositor-Only Motion) */}
      <motion.div
        aria-hidden="true"
        initial={prefersReducedMotion ? { opacity: 0.12 } : { opacity: 0, scale: 0.88 }}
        animate={{ opacity: 0.14, scale: 1 }}
        transition={{ duration: 0.85, ease: EASE_OUT_EXPO }}
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <svg
          viewBox="0 0 400 400"
          className="w-[min(86vw,440px)] h-[min(86vw,440px)] text-white"
          fill="none"
        >
          {/* Center circle */}
          <circle cx="200" cy="200" r="142" stroke="currentColor" strokeWidth="1" strokeDasharray="3 5" />
          <circle cx="200" cy="200" r="96" stroke="currentColor" strokeWidth="1" />
          {/* Halfway line */}
          <line x1="12" y1="200" x2="388" y2="200" stroke="currentColor" strokeWidth="0.85" />
          {/* Center spot */}
          <circle cx="200" cy="200" r="2.5" fill="currentColor" />
        </svg>
      </motion.div>

      {/* Center Brand Emblem & Wordmark Reveal */}
      <div className="relative z-10 flex flex-col items-center text-center max-w-xs w-full">
        {/* Monochrome Halo Glow */}
        <motion.div
          aria-hidden="true"
          initial={prefersReducedMotion ? { opacity: 0.14 } : { opacity: 0, scale: 0.72 }}
          animate={{ opacity: 0.18, scale: 1 }}
          transition={{ duration: 0.7, ease: EASE_OUT_EXPO }}
          className="absolute -top-6 w-36 h-36 rounded-full bg-white/15 blur-2xl pointer-events-none"
        />

        {/* Framed Approved C & Football Logo */}
        <motion.div
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.78, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.56, ease: EASE_OUT_EXPO }}
          className="relative p-1.5 rounded-[28px] border border-white/20 bg-neutral-950 shadow-2xl"
        >
          <TouchlineLogo size={88} className="block" />
        </motion.div>

        {/* Wordmark */}
        <motion.div
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.52, delay: prefersReducedMotion ? 0 : 0.18, ease: EASE_OUT_EXPO }}
          className="mt-6 flex flex-col items-center"
        >
          <h1 className="text-2xl sm:text-[28px] font-black uppercase tracking-[0.26em] text-white leading-none pl-[0.26em]">
            Touchline
          </h1>

          {/* Precision Monochrome Sweep Rule */}
          <div className="w-28 h-[1.5px] bg-white/15 rounded-full overflow-hidden my-3">
            <motion.div
              initial={prefersReducedMotion ? { scaleX: 1 } : { scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{
                duration: prefersReducedMotion ? 0 : 0.85,
                delay: prefersReducedMotion ? 0 : 0.24,
                ease: EASE_OUT_EXPO,
              }}
              style={{ transformOrigin: 'left center' }}
              className="w-full h-full bg-white"
            />
          </div>

          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-neutral-400 pl-[0.24em]">
            Coach · Pitch-Side System
          </p>
        </motion.div>
      </div>

      {/* Unobtrusive Skip / Tap-Through Affordance */}
      <motion.button
        type="button"
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.75 }}
        transition={{ delay: prefersReducedMotion ? 0 : 0.35, duration: 0.25 }}
        onClick={handleDismissEarly}
        aria-label="Skip Launch Animation"
        className="absolute bottom-[max(env(safe-area-inset-bottom,0px)+1.5rem,1.75rem)] right-6 min-h-[44px] min-w-[56px] px-3.5 py-2 rounded-full border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] text-[11px] font-bold uppercase tracking-widest text-neutral-300 hover:text-white transition-colors cursor-pointer"
      >
        Skip
      </motion.button>
    </motion.div>
  );
};
