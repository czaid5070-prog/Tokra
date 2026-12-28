import React, { useEffect, useRef, useState } from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
    );
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      const timeoutId = window.setTimeout(() => {
        turnstileScriptPromise = null;
        reject(new Error('Turnstile script load timeout'));
      }, 10000);
      existing.addEventListener(
        'load',
        () => {
          window.clearTimeout(timeoutId);
          resolve();
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          window.clearTimeout(timeoutId);
          turnstileScriptPromise = null;
          reject(new Error('Failed to load Turnstile'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    const timeoutId = window.setTimeout(() => {
      turnstileScriptPromise = null;
      reject(new Error('Turnstile script load timeout'));
    }, 10000);
    script.onload = () => {
      window.clearTimeout(timeoutId);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      turnstileScriptPromise = null;
      reject(new Error('Failed to load Turnstile'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export function getTurnstileSiteKey(): string {
  const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  return (metaEnv?.VITE_TURNSTILE_SITE_KEY ?? '').trim();
}

interface TurnstileWidgetProps {
  onToken: (token: string) => void;
  resetKey?: number;
  className?: string;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({ onToken, resetKey = 0, className = '' }) => {
  const siteKey = getTurnstileSiteKey();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const [loadFailed, setLoadFailed] = useState(false);
  const [localRetry, setLocalRetry] = useState(0);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;
    setLoadFailed(false);
    onTokenRef.current('');

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore cleanup errors
          }
          widgetIdRef.current = null;
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: 'light',
          callback: (token: string) => {
            if (!cancelled) {
              setLoadFailed(false);
              onTokenRef.current(token);
            }
          },
          'expired-callback': () => {
            if (!cancelled) onTokenRef.current('');
          },
          'error-callback': () => {
            if (!cancelled) {
              onTokenRef.current('');
              setLoadFailed(true);
            }
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          onTokenRef.current('');
          setLoadFailed(true);
        }
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore cleanup errors
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, resetKey, localRetry]);

  if (!siteKey) return null;

  return (
    <div className={className}>
      <div ref={containerRef} />
      {loadFailed && (
        <div className="mt-1.5 text-center text-[11px] text-[#1E2420] bg-[#F1EDE4] border border-[#E4DFD3] rounded-lg px-2.5 py-1.5">
          Security check could not load.{' '}
          <button
            type="button"
            onClick={() => setLocalRetry((r) => r + 1)}
            className="font-bold underline hover:text-[#2E7D32]"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
};

export default TurnstileWidget;
