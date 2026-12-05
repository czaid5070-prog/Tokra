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

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

/**
 * Plays a subtle, pleasant Web Audio chime without external sound files.
 * Urgent orders play a distinct ascending double-chime.
 */
export function playOrderAlertSound(isUrgent: boolean): void {
  if (getAlertsMuted()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = isUrgent ? [659.25, 880, 1046.5, 880, 1046.5] : [587.33, 880];
    const step = isUrgent ? 0.13 : 0.14;
    const peakGain = isUrgent ? 0.18 : 0.12;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isUrgent ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * step);

      const start = now + idx * step;
      const end = start + 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    });
  } catch {
    // ignore Web Audio restrictions if browser hasn't received user gesture yet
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
  const body =
    lang === 'ur'
      ? `${order.customerName} (${order.colonyName}) — کل: ${formatRs(order.total)}`
      : `${order.customerName} · ${order.colonyName} · ${formatRs(order.total)}`;

  try {
    new Notification(title, {
      body,
      tag: `tazasabzi-order-${order.id}`,
      requireInteraction: Boolean(order.isUrgent),
    });
  } catch {
    // ignore notification errors inside sandboxed iframes
  }
}
