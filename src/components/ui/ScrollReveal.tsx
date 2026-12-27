// Lightweight Essentia-style IntersectionObserver Scroll-Reveal (triggers once, respects reduced motion)
import React, { useEffect, useRef, useState } from 'react';

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  ready?: boolean;
  as?: 'div' | 'section' | 'article' | 'footer';
  id?: string;
  ariaLabel?: string;
}

export const ScrollReveal: React.FC<ScrollRevealProps> = ({
  children,
  className = '',
  delayMs = 0,
  ready = true,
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
    if (revealed || !ready) return;
    const node = ref.current;
    if (!node) return;

    // Immediately reveal elements already within viewport once ready
    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.96) {
      const raf = window.requestAnimationFrame(() => setRevealed(true));
      return () => window.cancelAnimationFrame(raf);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true);
            observer.disconnect();
            break;
          }
        }
      },
      {
        threshold: 0.06,
        rootMargin: '0px 0px -20px 0px',
      }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [revealed, ready]);

  const Component = as;
  const style: React.CSSProperties | undefined =
    delayMs > 0 ? { transitionDelay: `${Math.min(delayMs, 360)}ms` } : undefined;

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
