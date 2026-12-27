// Smart "Welcome / Welcome Back" Intro Splash Screen (Buyer Storefront ONLY)
// Luxury Matte Deep Charcoal (#111827) editorial typography, untouched /tokra-icon.png,
// waits for BOTH minimum 4000ms display AND Storefront load readiness (max 8000ms fallback).
import React, { useEffect, useRef, useState } from 'react';
import {
  resolveWelcomeIntroState,
  TOKRA_INTRO_SHOWN_SESSION_KEY,
  TOKRA_VISITED_STORAGE_KEY,
  type WelcomeIntroResolution,
} from '../utils/welcomeIntro';

export interface WelcomeSplashProps {
  /** True once storefront products/settings and hero banner have finished loading */
  storefrontReady?: boolean;
  /** Called once splash exits (or immediately if skipped) to trigger Storefront entrance animations */
  onComplete?: () => void;
}

export function readInitialWelcomeResolution(): WelcomeIntroResolution {
  if (typeof window === 'undefined') {
    return { shouldShow: false, variant: 'skip', headline: '', subline: null };
  }
  let sessionShown: string | null = null;
  let hasVisited: string | null = null;
  try {
    sessionShown = window.sessionStorage.getItem(TOKRA_INTRO_SHOWN_SESSION_KEY);
    hasVisited = window.localStorage.getItem(TOKRA_VISITED_STORAGE_KEY);
  } catch {
    return { shouldShow: false, variant: 'skip', headline: '', subline: null };
  }
  return resolveWelcomeIntroState({
    pathname: window.location.pathname,
    search: window.location.search,
    sessionShown,
    hasVisited,
  });
}

export const WelcomeSplash: React.FC<WelcomeSplashProps> = ({
  storefrontReady = true,
  onComplete,
}) => {
  const [resolution] = useState<WelcomeIntroResolution>(() => readInitialWelcomeResolution());
  const [phase, setPhase] = useState<'visible' | 'exiting' | 'gone'>(() =>
    resolution.shouldShow ? 'visible' : 'gone'
  );
  const [minTimeDone, setMinTimeDone] = useState(false);
  const [maxFallbackHit, setMaxFallbackHit] = useState(false);

  const dismissedRef = useRef(false);
  const completedCallbackSentRef = useRef(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const notifyCompleteOnce = () => {
    if (completedCallbackSentRef.current) return;
    completedCallbackSentRef.current = true;
    onCompleteRef.current?.();
  };

  // If splash is skipped for this route/session, signal entrance readiness immediately
  useEffect(() => {
    if (!resolution.shouldShow) {
      notifyCompleteOnce();
    }
  }, [resolution.shouldShow]);

  // Start minimum 4000ms timer + 8000ms max safety timeout strictly AFTER first paint
  useEffect(() => {
    if (!resolution.shouldShow) return;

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

    const minHoldMs = prefersReduced ? 500 : 4000;
    const maxFallbackMs = prefersReduced ? 2000 : 8000;

    let minTimer: number | null = null;
    let maxTimer: number | null = null;
    let raf1 = 0;
    let raf2 = 0;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        minTimer = window.setTimeout(() => {
          setMinTimeDone(true);
        }, minHoldMs);

        maxTimer = window.setTimeout(() => {
          setMaxFallbackHit(true);
        }, maxFallbackMs);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      if (minTimer !== null) window.clearTimeout(minTimer);
      if (maxTimer !== null) window.clearTimeout(maxTimer);
    };
  }, [resolution.shouldShow]);

  // Trigger smooth 550ms upward exit once BOTH minimum 4s AND storefrontReady are met (or 8s fallback)
  useEffect(() => {
    if (!resolution.shouldShow || dismissedRef.current) return;
    const readyToExit = (minTimeDone && storefrontReady) || maxFallbackHit;
    if (!readyToExit) return;

    dismissedRef.current = true;
    setPhase('exiting');

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const exitDurationMs = prefersReduced ? 100 : 550;

    const finishTimer = window.setTimeout(() => {
      setPhase('gone');
      notifyCompleteOnce();
    }, exitDurationMs);

    return () => {
      window.clearTimeout(finishTimer);
    };
  }, [resolution.shouldShow, minTimeDone, storefrontReady, maxFallbackHit]);

  if (phase === 'gone' || !resolution.shouldShow) return null;

  const handleEarlyDismiss = () => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setPhase('exiting');
    window.setTimeout(() => {
      setPhase('gone');
      notifyCompleteOnce();
    }, 320);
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
      data-phase={phase}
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
          width={80}
          height={80}
          className="w-[80px] h-[80px] object-contain select-none tokra-splash-logo"
        />
        <span className="mt-2 text-[10px] font-bold tracking-[0.26em] text-[#0D6E3E]/85 leading-none tokra-splash-logo">
          FRESH &amp; CLEAN
        </span>

        {/* Luxury Editorial Matte Deep Charcoal (#111827) Greeting */}
        <h1 className="mt-6 text-2xl sm:text-[30px] font-bold tracking-tight text-[#111827] leading-tight tokra-splash-headline">
          {resolution.headline}
        </h1>

        {/* Returning Visitor Warm Muted Slate Italic Subline (250ms staggered fade-in) */}
        {resolution.subline && (
          <p className="mt-2 text-sm sm:text-[15px] italic font-normal text-[#6B7280] tracking-[0.01em] tokra-splash-subline">
            {resolution.subline}
          </p>
        )}

        {/* Minimal 2px Charcoal/Sage Smooth Loading Progress Line */}
        <div
          aria-hidden="true"
          className="mt-8 w-40 h-[2px] rounded-full bg-[#E5E7EB] overflow-hidden"
        >
          <div className="h-full w-full bg-gradient-to-r from-[#111827] via-[#374151] to-[#6B8E7B] origin-left tokra-splash-progress" />
        </div>
      </div>
    </div>
  );
};

export default WelcomeSplash;
