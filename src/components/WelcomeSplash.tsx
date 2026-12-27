// Smart "Welcome / Welcome Back" Intro Splash Screen (Buyer Storefront ONLY)
// Uses existing official /tokra-icon.png untouched, pure CSS keyframes, and localStorage + sessionStorage
import React, { useEffect, useRef, useState } from 'react';
import {
  resolveWelcomeIntroState,
  TOKRA_INTRO_SHOWN_SESSION_KEY,
  TOKRA_VISITED_STORAGE_KEY,
  type WelcomeIntroResolution,
} from '../utils/welcomeIntro';

function readInitialResolution(): WelcomeIntroResolution {
  if (typeof window === 'undefined') {
    return { shouldShow: false, variant: 'skip', headline: '', subline: null };
  }
  let sessionShown: string | null = null;
  let hasVisited: string | null = null;
  try {
    sessionShown = window.sessionStorage.getItem(TOKRA_INTRO_SHOWN_SESSION_KEY);
    hasVisited = window.localStorage.getItem(TOKRA_VISITED_STORAGE_KEY);
  } catch {
    // Storage may be unavailable in restricted contexts; fall back to skipping splash
    return { shouldShow: false, variant: 'skip', headline: '', subline: null };
  }
  return resolveWelcomeIntroState({
    pathname: window.location.pathname,
    search: window.location.search,
    sessionShown,
    hasVisited,
  });
}

export const WelcomeSplash: React.FC = () => {
  const [resolution] = useState<WelcomeIntroResolution>(() => readInitialResolution());
  const [phase, setPhase] = useState<'visible' | 'exiting' | 'gone'>(() =>
    resolution.shouldShow ? 'visible' : 'gone'
  );
  const dismissedRef = useRef(false);

  useEffect(() => {
    if (!resolution.shouldShow) return;

    // Persist visited & per-session flags immediately so navigation never replays splash
    try {
      window.localStorage.setItem(TOKRA_VISITED_STORAGE_KEY, '1');
      window.sessionStorage.setItem(TOKRA_INTRO_SHOWN_SESSION_KEY, '1');
    } catch {
      // Ignore storage quota / privacy mode errors
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const holdMs = prefersReduced ? 400 : 1800;
    const exitMs = prefersReduced ? 120 : 450;

    let exitTimer: number | null = null;
    let unmountTimer: number | null = null;
    let raf1 = 0;
    let raf2 = 0;

    // Start countdown strictly AFTER the splash has painted on screen
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        exitTimer = window.setTimeout(() => {
          if (!dismissedRef.current) {
            setPhase('exiting');
          }
        }, holdMs);

        unmountTimer = window.setTimeout(() => {
          dismissedRef.current = true;
          setPhase('gone');
        }, holdMs + exitMs);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      if (exitTimer !== null) window.clearTimeout(exitTimer);
      if (unmountTimer !== null) window.clearTimeout(unmountTimer);
    };
  }, [resolution.shouldShow]);

  if (phase === 'gone' || !resolution.shouldShow) return null;

  const handleEarlyDismiss = () => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setPhase('exiting');
    window.setTimeout(() => setPhase('gone'), 220);
  };

  const isExiting = phase === 'exiting';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={
        resolution.subline ? `${resolution.headline}. ${resolution.subline}` : resolution.headline
      }
      data-testid="tokra-welcome-splash"
      data-variant={resolution.variant}
      onClick={handleEarlyDismiss}
      className={`fixed inset-0 z-[10001] bg-white flex flex-col items-center justify-center px-6 select-none no-print ${
        isExiting ? 'tokra-splash-exit pointer-events-none' : 'tokra-splash-enter'
      }`}
    >
      <div className="flex flex-col items-center text-center max-w-md w-full">
        {/* Existing Official Tokra Logo Asset (100% Untouched) */}
        <img
          src="/tokra-icon.png"
          alt="Tokra"
          width={76}
          height={76}
          className="w-[76px] h-[76px] object-contain select-none tokra-splash-logo"
        />
        <span className="mt-2 text-[10px] font-bold tracking-[0.26em] text-[#0D6E3E]/85 leading-none tokra-splash-logo">
          FRESH &amp; CLEAN
        </span>

        {/* Primary Forest-Green Greeting */}
        <h1 className="mt-6 text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#0D6E3E] leading-tight tokra-splash-headline">
          {resolution.headline}
        </h1>

        {/* Returning Visitor Warm Subline (120ms staggered fade-in) */}
        {resolution.subline && (
          <p className="mt-1.5 text-sm sm:text-[15px] font-medium text-[#374151] tokra-splash-subline">
            {resolution.subline}
          </p>
        )}

        {/* Minimal 2px Forest-Green Gliding Progress Accent Bar */}
        <div
          aria-hidden="true"
          className="mt-7 w-36 h-[2px] rounded-full bg-[#E5E7EB] overflow-hidden"
        >
          <div className="h-full w-full bg-[#0D6E3E] origin-left tokra-splash-progress" />
        </div>
      </div>
    </div>
  );
};

export default WelcomeSplash;
