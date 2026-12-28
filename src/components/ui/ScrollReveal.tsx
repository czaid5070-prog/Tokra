// Bidirectional IntersectionObserver Scroll-Reveal (300ms calibrated glide, never leaves cards blank)
import React, { useEffect, useRef, useState } from 'react';

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  ready?: boolean;
  /** Default false = bidirectional reveal when scrolling down or back up; true = reveal once */
  once?: boolean;
  as?: 'div' | 'section' | 'article' | 'footer';
  id?: string;
  ariaLabel?: string;
}

export const ScrollReveal: React.FC<ScrollRevealProps> = ({
  children,
  className = '',
  delayMs = 0,
  ready = true,
  once = false,
  as = 'div',
  id,
  ariaLabel,
}) => {
  const ref = useRef<HTMLElement | null>(null);
  const [revealed, setRevealed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    if (
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return true;
    }
    if (typeof IntersectionObserver === 'undefined') return true;
    return false;
  });

  useEffect(() => {
    if (!ready) return;
    if (once && revealed) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }

    const node = ref.current;
    if (!node) return;

    // Immediately show elements currently intersecting viewport so fast scroll never leaves blanks
    const rect = node.getBoundingClientRect();
    const inViewportNow = rect.bottom > 0 && rect.top < window.innerHeight * 0.98;
    if (inViewportNow) {
      setRevealed(true);
      if (once) return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true);
            if (once) {
              observer.disconnect();
              break;
            }
          } else if (!once) {
            // Only reset once element is clearly outside viewport
            const r = entry.boundingClientRect;
            if (r.bottom < -40 || r.top > window.innerHeight + 40) {
              setRevealed(false);
            }
          }
        }
      },
      {
        threshold: 0.08,
        rootMargin: '40px 0px -12px 0px',
      }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [ready, once, revealed]);

  const Component = as;
  const style: React.CSSProperties | undefined =
    delayMs > 0 ? { transitionDelay: `${Math.min(delayMs, 240)}ms` } : undefined;

  return (
    <Component
      ref={ref as React.RefObject<never>}
      id={id}
      aria-label={ariaLabel}
      style={style}
      className={`tokra-reveal ${revealed ? 'tokra-reveal-visible' : ''} ${className}`.trim()}
    >
      {children}
    </Component>
  );
};

export default ScrollReveal;
