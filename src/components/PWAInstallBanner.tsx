// v4 - English-only PWA install support
import React, { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { ModalPortal, useBodyScrollLock } from './ui/ModalPortal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const BANNER_DISMISSED_KEY = 'tokra_pwa_banner_dismissed_v1';

let latestDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptSubscribers = new Set<(ev: BeforeInstallPromptEvent | null) => void>();
let listenerAttached = false;

function ensureGlobalPromptListener() {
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

// Attach early on module load before React mounts so beforeinstallprompt is never missed
ensureGlobalPromptListener();

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(latestDeferredPrompt);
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

const IOSInstallGuideModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  useBodyScrollLock(open);
  if (!open) return null;
  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 p-4 tokra-backdrop-in no-print"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="relative z-[10000] w-full max-w-sm rounded-2xl bg-white border border-[#E5E7EB] p-6 space-y-4 tokra-sheet-in">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-[#111827]">Install on iPhone / iPad</h3>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="p-2 rounded-lg text-gray-500 hover:bg-gray-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm text-gray-600 leading-relaxed">
            1. Tap the Share button in Safari. 2. Scroll down and tap &quot;Add to Home Screen&quot;.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-[#0D6E3E] py-2.5 text-sm font-semibold text-white hover:bg-[#0A5A32]"
          >
            OK
          </button>
        </div>
      </div>
    </ModalPortal>
  );
};

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSModal, setShowIOSModal] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1B7F4B] px-3 py-2 text-xs font-semibold text-white hover:bg-[#15663C] transition whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSModal(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-[#1A201C] hover:bg-stone-50 transition whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[#1B7F4B]" />
          <span>Install App</span>
        </button>
        <IOSInstallGuideModal open={showIOSModal} onClose={() => setShowIOSModal(false)} />
      </>
    );
  }

  return null;
};

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(BANNER_DISMISSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  if (isInstalled || dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(BANNER_DISMISSED_KEY, 'true');
    } catch {
      // ignore storage restrictions
    }
  };

  return (
    <>
      <div className="my-2.5 bg-emerald-50/80 border border-emerald-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-[#1B7F4B] text-white flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[#1A201C]">Install Tokra App</p>
            <p className="text-[11px] sm:text-xs text-[#5C665F]">
              {isInstallable
                ? 'Save to your home screen for 1-tap fresh produce ordering.'
                : isIOS
                ? 'Add to your iPhone Home Screen for fast 1-tap ordering.'
                : 'Tip: Open your browser menu (⋮) and tap "Install app" or "Add to Home screen".'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#1B7F4B] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#15663C] transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install App</span>
            </button>
          )}
          {!isInstallable && isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSModal(true)}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#1B7F4B] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#15663C] transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install App</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:bg-white/80 hover:text-[#1A201C]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <IOSInstallGuideModal open={showIOSModal} onClose={() => setShowIOSModal(false)} />
    </>
  );
};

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
      className="bg-amber-600 text-white text-xs font-semibold px-4 py-2 text-center no-print"
    >
      {browserOffline
        ? 'You are currently offline. Check your internet connection — cached products are shown.'
        : 'Connection issue detected. Reconnecting to Tokra servers...'}
    </div>
  );
};
