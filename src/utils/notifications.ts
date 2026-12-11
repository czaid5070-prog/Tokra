import type { Language, Order } from '../types';
import { formatRs } from './calculations';

const MUTE_STORAGE_KEY = 'tazasabzi_alerts_muted_v1';

export function getAlertsMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAlertsMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

let sharedAudioCtx: AudioContext | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function isOrderAudioUnlocked(): boolean {
  return sharedAudioCtx?.state === 'running';
}

/**
 * Unlocks Web Audio on the first user tap/click/keydown in web & installed PWAs.
 * Plays a 1-sample silent buffer so iOS Safari and Android Chrome allow future chimes.
 */
export async function unlockOrderAlertAudio(): Promise<boolean> {
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state === 'running') {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Plays a subtle, pleasant Web Audio chime without external sound files.
 * Urgent orders play a distinct ascending double-chime.
 * Returns true if the audio played, or false if muted or browser audio is still locked.
 */
export async function playOrderAlertSound(isUrgent: boolean, forcePlay = false): Promise<boolean> {
  if (!forcePlay && getAlertsMuted()) return false;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(isUrgent ? [180, 80, 180] : [140]);
      } catch {
        // ignore vibration restrictions
      }
    }

    const ctx = ensureAudioContext();
    if (!ctx) return false;

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      return false;
    }

    const now = ctx.currentTime + 0.01;
    const notes = isUrgent ? [659.25, 880, 1046.5, 880, 1046.5] : [587.33, 880];
    const step = isUrgent ? 0.13 : 0.14;
    const peakGain = isUrgent ? 0.22 : 0.15;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isUrgent ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * step);

      const start = now + idx * step;
      const end = start + 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    });

    return true;
  } catch {
    return false;
  }
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function triggerOrderBrowserNotification(order: Order, lang: Language = 'en'): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const speedLabel = order.isUrgent
    ? lang === 'ur'
      ? 'ارجنٹ آرڈر'
      : 'URGENT Order'
    : lang === 'ur'
    ? 'نارمل آرڈر'
    : 'Normal Order';

  const title = `${speedLabel} · ${order.orderNumber}`;
  const addressSnippet = order.houseNo ? order.houseNo.slice(0, 42) : '';
  const body =
    lang === 'ur'
      ? `${order.customerName}${addressSnippet ? ` (${addressSnippet})` : ''} — کل: ${formatRs(order.total)}`
      : `${order.customerName}${addressSnippet ? ` · ${addressSnippet}` : ''} · ${formatRs(order.total)}`;

  const options: NotificationOptions = {
    body,
    tag: `tazasabzi-order-${order.id}`,
    icon: '/pwa-192x192.png',
    requireInteraction: Boolean(order.isUrgent),
  };

  try {
    new Notification(title, options);
  } catch {
    // Android installed PWAs often require ServiceWorkerRegistration.showNotification
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, options))
        .catch(() => {});
    }
  }
}
