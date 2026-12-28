// Client-side Staff Web Push Notifications helper (Admin & Rider ONLY — NEVER loaded on Buyer Storefront)
import {
  fetchPushVapidPublicKey,
  sendPushTestAlert,
  subscribeStaffPush,
  unsubscribeStaffPush,
} from './apiService';

export function isPushNotificationSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (!existing) {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  }
  return navigator.serviceWorker.ready;
}

export async function getStaffPushState(): Promise<{
  supported: boolean;
  configured: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
}> {
  if (!isPushNotificationSupported()) {
    return { supported: false, configured: false, permission: 'unsupported', subscribed: false };
  }
  const permission = Notification.permission;
  let configured = false;
  let subscribed = false;
  try {
    const keyInfo = await fetchPushVapidPublicKey();
    configured = Boolean(keyInfo.configured && keyInfo.publicKey);
  } catch {
    configured = false;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (reg) {
      const sub = await reg.pushManager.getSubscription();
      subscribed = Boolean(sub && sub.endpoint);
    }
  } catch {
    subscribed = false;
  }
  return { supported: true, configured, permission, subscribed };
}

export async function enableStaffPushNotifications(): Promise<{ ok: boolean; message: string }> {
  if (!isPushNotificationSupported()) {
    return {
      ok: false,
      message: 'Push alerts require a modern browser (or installed Home Screen app on iPhone/iPad).',
    };
  }

  const keyInfo = await fetchPushVapidPublicKey();
  if (!keyInfo.configured || !keyInfo.publicKey) {
    return {
      ok: false,
      message: 'Push server keys (VAPID) are not configured yet on Cloudflare Worker.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      message: 'Notification permission was blocked. Enable notifications in browser/app settings.',
    };
  }

  const reg = await getReadyServiceWorkerRegistration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyInfo.publicKey) as BufferSource,
    });
  }

  const p256dh = arrayBufferToBase64Url(sub.getKey('p256dh'));
  const auth = arrayBufferToBase64Url(sub.getKey('auth'));
  if (!sub.endpoint || !p256dh || !auth) {
    return { ok: false, message: 'Browser returned an incomplete push subscription.' };
  }

  const deviceLabel = (navigator.userAgent || 'Staff Device').slice(0, 80);
  await subscribeStaffPush({
    endpoint: sub.endpoint,
    p256dh,
    auth,
    deviceLabel,
  });

  return { ok: true, message: 'Background order alerts enabled on this device.' };
}

export async function disableStaffPushNotifications(): Promise<{ ok: boolean; message: string }> {
  if (!isPushNotificationSupported()) {
    return { ok: true, message: 'Alerts disabled.' };
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => undefined);
      await unsubscribeStaffPush(endpoint).catch(() => undefined);
    }
  } catch {
    // ignore cleanup errors
  }
  return { ok: true, message: 'Order alerts disabled on this device.' };
}

export async function triggerStaffPushTest(): Promise<{ ok: boolean; message: string }> {
  const res = await sendPushTestAlert();
  if (!res.configured) {
    return { ok: false, message: 'VAPID keys are not configured on the server yet.' };
  }
  if (res.attempted === 0) {
    return { ok: false, message: 'Turn on Order Alerts first to register this device.' };
  }
  if (res.sent > 0) {
    return { ok: true, message: `Test alert dispatched to ${res.sent} subscribed device(s).` };
  }
  return { ok: false, message: 'Could not deliver test alert — try re-enabling alerts on this device.' };
}
