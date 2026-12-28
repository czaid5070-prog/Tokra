// Flat 60-30-10 Staff Background Order Alerts (Web Push) Toggle + Test Alert
// Mount STRICTLY inside /admin (Settings) and /rider (Header) — NEVER on Buyer Storefront.
import React, { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, Loader2, Send } from 'lucide-react';
import {
  disableStaffPushNotifications,
  enableStaffPushNotifications,
  getStaffPushState,
  triggerStaffPushTest,
} from '../lib/pushNotifications';

interface StaffPushAlertsControlProps {
  roleLabel?: string;
  compact?: boolean;
}

export const StaffPushAlertsControl: React.FC<StaffPushAlertsControlProps> = ({
  roleLabel = 'Order Alerts (Push Notifications)',
  compact = false,
}) => {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [supported, setSupported] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const refreshState = useCallback(async () => {
    setLoading(true);
    try {
      const st = await getStaffPushState();
      setSupported(st.supported);
      setConfigured(st.configured);
      setPermission(st.permission);
      setSubscribed(st.subscribed && st.permission === 'granted');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  const handleToggle = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      if (subscribed) {
        const res = await disableStaffPushNotifications();
        setSubscribed(false);
        setFeedback({ kind: 'ok', text: res.message });
      } else {
        const res = await enableStaffPushNotifications();
        if (res.ok) {
          setSubscribed(true);
          setPermission('granted');
          setFeedback({ kind: 'ok', text: res.message });
        } else {
          setFeedback({ kind: 'err', text: res.message });
        }
      }
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update push alert status.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await triggerStaffPushTest();
      setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to send test alert.',
      });
    } finally {
      setTesting(false);
    }
  };

  if (compact) {
    return (
      <div className="space-y-1.5" data-testid="staff-push-alerts">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void handleToggle()}
            className={`min-h-[34px] px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition ${
              subscribed
                ? 'bg-[#EBF2EC] text-[#2E7D32]'
                : 'border border-[#E4DFD3] text-[#1E2420] hover:border-[#2E7D32]'
            } disabled:opacity-50`}
          >
            {busy || loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : subscribed ? (
              <Bell className="w-3.5 h-3.5 text-[#2E7D32]" />
            ) : (
              <BellOff className="w-3.5 h-3.5 text-[#5B635D]" />
            )}
            <span>{subscribed ? 'Order Alerts: ON' : 'Enable Order Alerts'}</span>
          </button>

          {subscribed && (
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTest()}
              className="min-h-[34px] px-3 rounded-full border border-[#E4DFD3] text-[#1E2420] hover:border-[#2E7D32] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-3 h-3 text-[#2E7D32]" />
              <span>{testing ? 'Sending...' : 'Send Test Alert'}</span>
            </button>
          )}
        </div>

        {feedback && (
          <p
            className={`text-[11px] font-medium ${
              feedback.kind === 'ok' ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="staff-push-alerts">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[#1E2420] inline-flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-[#2E7D32] shrink-0" />
            <span className="truncate">{roleLabel}</span>
          </p>
          <p className="text-xs text-[#5B635D] mt-0.5">
            {!supported
              ? 'Not supported in this browser. On iPhone, install to Home Screen first.'
              : !configured
              ? 'Configure VAPID keys on Cloudflare Worker to activate real-time background alerts.'
              : permission === 'denied'
              ? 'Notifications are blocked in browser settings. Re-allow them to enable alerts.'
              : subscribed
              ? 'Active — instant alerts even when the browser or phone screen is locked.'
              : 'Receive instant background alerts for new orders, cancellations, and deliveries.'}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={subscribed}
          aria-label={roleLabel}
          disabled={loading || busy}
          onClick={() => void handleToggle()}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 disabled:opacity-50 ${
            subscribed ? 'bg-[#2E7D32]' : 'bg-[#CFC8B8]'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 rounded-full bg-[#F8F6F0] tokra-toggle-thumb ${
              subscribed ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={testing || loading}
          onClick={() => void handleTest()}
          className="min-h-[36px] px-4 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-xs font-bold text-[#1E2420] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
        >
          {testing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2E7D32]" />
          ) : (
            <Send className="w-3.5 h-3.5 text-[#2E7D32]" />
          )}
          <span>{testing ? 'Sending...' : 'Send Test Alert'}</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`border-l-2 pl-3 py-1 text-xs font-semibold ${
            feedback.kind === 'ok'
              ? 'border-[#2E7D32] text-[#2E7D32]'
              : 'border-[#A63A3A] text-[#A63A3A]'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
};

export default StaffPushAlertsControl;
