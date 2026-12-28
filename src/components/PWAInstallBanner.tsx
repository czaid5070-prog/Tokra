// Staff-Only PWA Install Controls (Admin & Rider ONLY — ZERO prompts ever shown on Buyer Storefront)
import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let latestDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptSubscribers = new Set<(ev: BeforeInstallPromptEvent | null) => void>();
let listenerAttached = false;

export function ensureGlobalPromptListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    latestDeferredPrompt = e as BeforeInstallPromptEvent;
    promptSubscribers.forEach((cb) => cb(latestDeferredPrompt));
  });

  window.addEventListener('appinstalled', () => {
    latestDeferredPrompt = null;
    promptSubscribers.forEach((cb) => cb(null));
  });
}

// Intercept beforeinstallprompt globally on boot so Admin/Rider can trigger native install later
ensureGlobalPromptListener();

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    latestDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    ensureGlobalPromptListener();

    const checkStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    setIsInstalled(checkStandalone());

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onPromptUpdate = (ev: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(ev);
      if (ev === null && checkStandalone()) {
        setIsInstalled(true);
      }
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    promptSubscribers.add(onPromptUpdate);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      promptSubscribers.delete(onPromptUpdate);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    const promptEv = deferredPrompt ?? latestDeferredPrompt;
    if (!promptEv) return false;
    await promptEv.prompt();
    const { outcome } = await promptEv.userChoice;
    if (outcome === 'accepted') {
      latestDeferredPrompt = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
      promptSubscribers.forEach((cb) => cb(null));
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

/**
 * Staff-only flat PWA install trigger — mount STRICTLY inside /admin and /rider views.
 * Never render on Buyer Storefront.
 */
export const StaffPWAInstallControl: React.FC<{
  variant?: 'row' | 'compact';
}> = ({ variant = 'row' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showManualTip, setShowManualTip] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowManualTip((prev) => !prev);
    }
  };

  if (variant === 'compact') {
    return (
      <div className="flex flex-col items-end gap-1" data-testid="staff-pwa-install">
        <button
          type="button"
          onClick={() => void handleClick()}
          className="min-h-[34px] px-3 rounded-full border border-[#E4DFD3] text-[#1E2420] hover:border-[#2E7D32] hover:text-[#2E7D32] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-[#2E7D32]" />
          <span>Install Tokra App</span>
        </button>
        {(isIOS || showManualTip) && !isInstallable && (
          <p className="text-[11px] text-[#5B635D] text-right max-w-[240px]">
            {isIOS
              ? 'iOS Safari: Tap Share → Add to Home Screen.'
              : 'Open browser menu (⋮) → Install app / Add to Home Screen.'}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5" data-testid="staff-pwa-install">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-bold text-[#1E2420]">Install Tokra App</p>
          <p className="text-xs text-[#5B635D]">
            {isIOS
              ? 'iOS Safari: Tap Share → Add to Home Screen for instant app access & alerts.'
              : 'Install on this staff phone for 1-tap full-screen access and background order alerts.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleClick()}
          className="min-h-[36px] px-4 rounded-full bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install Tokra App</span>
        </button>
      </div>
      {showManualTip && !isInstallable && !isIOS && (
        <p className="text-[11px] text-[#5B635D]">
          Tip: Open your browser menu (⋮) and choose &quot;Install app&quot; or &quot;Add to Home Screen&quot;.
        </p>
      )}
    </div>
  );
};

// Never render customer-facing install banner on Buyer Storefront
export const PWAInstallBanner: React.FC = () => null;

export const OfflineIndicator: React.FC<{ apiOffline?: boolean }> = ({ apiOffline = false }) => {
  const [browserOffline, setBrowserOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [liveApiOffline, setLiveApiOffline] = useState<boolean>(false);

  useEffect(() => {
    const onOffline = () => setBrowserOffline(true);
    const onOnline = () => setBrowserOffline(false);
    const onApiOffline = () => setLiveApiOffline(true);
    const onApiOnline = () => setLiveApiOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('tokra:api-offline', onApiOffline);
    window.addEventListener('tokra:api-online', onApiOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('tokra:api-offline', onApiOffline);
      window.removeEventListener('tokra:api-online', onApiOnline);
    };
  }, []);

  if (!browserOffline && !apiOffline && !liveApiOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      className="bg-[#1E2420] text-[#F8F6F0] text-xs font-medium px-4 py-2 text-center no-print"
    >
      {browserOffline
        ? 'You are currently offline. Cached products are shown.'
        : 'Connection issue detected. Reconnecting to Tokra servers...'}
    </div>
  );
};
