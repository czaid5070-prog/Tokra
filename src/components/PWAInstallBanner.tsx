// v3 - PWA install support with 1-tap install prompt, iOS guide, and non-intrusive first-visit helper banner
import React, { useEffect, useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const BANNER_DISMISSED_KEY = 'tazasabzi_pwa_banner_dismissed_v1';

// Module-level shared listener so header button and storefront banner stay synced without double event listeners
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
  const { lang } = useLanguage();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#1A201C]">
            {lang === 'ur' ? 'آئی فون پر انسٹال کریں' : 'Install on iPhone / iPad'}
          </h3>
          <button
            type="button"
            aria-label={lang === 'ur' ? 'بند کریں' : 'Close'}
            onClick={onClose}
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-[#5C665F] leading-relaxed">
          {lang === 'ur'
            ? '1. سفاری براؤزر میں شیئر (Share) بٹن دبائیں۔ 2. نیچے جا کر "Add to Home Screen" منتخب کریں۔'
            : '1. Tap the Share button in Safari. 2. Scroll down and tap "Add to Home Screen".'}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="w-full rounded-xl bg-[#15803d] py-2.5 text-sm font-semibold text-white hover:bg-[#166534]"
        >
          {lang === 'ur' ? 'ٹھیک ہے' : 'OK'}
        </button>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useLanguage();
  const [showIOSModal, setShowIOSModal] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-xl bg-[#15803d] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534] transition whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{t.installApp}</span>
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
          <Download className="w-3.5 h-3.5 text-[#15803d]" />
          <span>{t.installApp}</span>
        </button>
        <IOSInstallGuideModal open={showIOSModal} onClose={() => setShowIOSModal(false)} />
      </>
    );
  }

  return null;
};

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { lang, t } = useLanguage();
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
      <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-[#15803d] text-white flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-[#1A201C]">
              {lang === 'ur' ? 'تازہ سبزی موبائل ایپ انسٹال کریں' : 'Install TazaSabzi App'}
            </p>
            <p className="text-[11px] sm:text-xs text-[#5C665F]">
              {isInstallable
                ? lang === 'ur'
                  ? 'ایک کلک میں ہوم اسکرین پر محفوظ کریں اور تیز آرڈر کریں۔'
                  : 'Save to your home screen for 1-tap fresh mandi ordering.'
                : isIOS
                ? lang === 'ur'
                  ? 'آئی فون پر ہوم اسکرین میں شامل کرنے کے لیے نیچے دیکھیں۔'
                  : 'Add to your iPhone Home Screen for fast 1-tap ordering.'
                : lang === 'ur'
                ? 'اگر انسٹال بٹن نظر نہ آئے تو براؤزر مینو (⋮) سے "Install app" یا "Add to Home screen" منتخب کریں۔'
                : 'Tip: If the prompt is hidden, open your browser menu (⋮) and tap "Install app" or "Add to Home screen".'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#15803d] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#166534] transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.installApp}</span>
            </button>
          )}
          {!isInstallable && isIOS && (
            <button
              type="button"
              onClick={() => setShowIOSModal(true)}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#15803d] text-white text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[#166534] transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.installApp}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={lang === 'ur' ? 'بند کریں' : 'Dismiss'}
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

export const OfflineIndicator: React.FC = () => {
  const { t } = useLanguage();
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="bg-amber-600 text-white text-xs font-medium px-4 py-2 flex items-center justify-center gap-2">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>{t.offlineBanner}</span>
    </div>
  );
};
