import React, { useEffect, useRef, useState } from 'react';

export type TurnstileStatus = 'disabled' | 'loading' | 'ready' | 'expired' | 'retrying' | 'error';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          size?: 'normal' | 'compact' | 'flexible';
          retry?: 'auto' | 'never';
          'retry-interval'?: number;
          'refresh-expired'?: 'auto' | 'manual' | 'never';
          'refresh-timeout'?: 'auto' | 'manual' | 'never';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'timeout-callback'?: () => void;
          'error-callback'?: (errorCode?: string | number) => boolean | void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

let turnstileScriptPromise: Promise<void> | null = null;
const MAX_SILENT_AUTO_RETRIES = 4;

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
      }, 12000);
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
    }, 12000);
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
  onStatusChange?: (status: TurnstileStatus) => void;
  resetKey?: number;
  className?: string;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  onToken,
  onStatusChange,
  resetKey = 0,
  className = '',
}) => {
  const siteKey = getTurnstileSiteKey();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryCountRef = useRef(0);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const [status, setStatus] = useState<TurnstileStatus>(siteKey ? 'loading' : 'disabled');
  const [localRetry, setLocalRetry] = useState(0);

  const updateStatus = (next: TurnstileStatus) => {
    setStatus(next);
    onStatusChangeRef.current?.(next);
  };

  useEffect(() => {
    if (!siteKey) {
      updateStatus('disabled');
      return;
    }

    let cancelled = false;
    retryCountRef.current = 0;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    updateStatus('loading');
    onTokenRef.current('');

    const scheduleSilentReset = (reason: 'expired' | 'retrying') => {
      if (cancelled) return;
      onTokenRef.current('');

      if (reason === 'expired') {
        updateStatus('expired');
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.reset(widgetIdRef.current);
            return;
          } catch {
            // Fall through to full re-render
          }
        }
      }

      if (retryCountRef.current >= MAX_SILENT_AUTO_RETRIES) {
        updateStatus('error');
        return;
      }

      retryCountRef.current += 1;
      updateStatus('retrying');
      const delayMs = Math.min(2000 + retryCountRef.current * 500, 3500);
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        if (cancelled) return;
        if (widgetIdRef.current && window.turnstile) {
          try {
            window.turnstile.reset(widgetIdRef.current);
            return;
          } catch {
            // Fall back to fresh mount
          }
        }
        setLocalRetry((r) => r + 1);
      }, delayMs);
    };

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
          retry: 'auto',
          'retry-interval': 2500,
          'refresh-expired': 'auto',
          'refresh-timeout': 'auto',
          callback: (token: string) => {
            if (cancelled) return;
            retryCountRef.current = 0;
            if (retryTimerRef.current !== null) {
              window.clearTimeout(retryTimerRef.current);
              retryTimerRef.current = null;
            }
            updateStatus('ready');
            onTokenRef.current(token);
          },
          'expired-callback': () => {
            scheduleSilentReset('expired');
          },
          'timeout-callback': () => {
            scheduleSilentReset('retrying');
          },
          'error-callback': () => {
            scheduleSilentReset('retrying');
            return true;
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          scheduleSilentReset('retrying');
        }
      });

    return () => {
      cancelled = true;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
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
    <div className={`flex flex-col items-center ${className}`}>
      <div ref={containerRef} />
      {(status === 'expired' || status === 'retrying') && (
        <p className="mt-1 text-center text-[11px] font-medium text-[#5B635D]">
          {status === 'expired' ? 'Refreshing security check...' : 'Verifying connection...'}
        </p>
      )}
      {status === 'error' && (
        <div className="mt-1.5 text-center text-[11px] text-[#1E2420] bg-[#F1EDE4] border border-[#E4DFD3] rounded-lg px-2.5 py-1.5">
          Slow network paused verification.{' '}
          <button
            type="button"
            onClick={() => {
              retryCountRef.current = 0;
              setLocalRetry((r) => r + 1);
            }}
            className="font-bold underline hover:text-[#2E7D32]"
          >
            Tap to retry
          </button>
        </div>
      )}
    </div>
  );
};

export default TurnstileWidget;
