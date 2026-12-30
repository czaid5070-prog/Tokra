// Flat zero-dabba Admin "Site Health & Security" Page (Pages 29-30)
// UptimeRobot 30d + Live Monitors, Cloudflare D1 Health, Security Toggles, Storage/Backups/CSV Exports & System Diagnostics
import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  Gauge,
  Globe,
  HardDrive,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError } from '../../lib/apiService';
import {
  clearWatchdogSecurityLogsApi,
  exportCollectionDocs,
  fetchArchivedOrders,
  fetchFullBackupPayload,
  fetchWatchdogReport,
  revokeAllAdminSessions,
  runWatchdogSystemDiagnostic,
  saveSecurityControls,
  sendWatchdogReportNow,
} from '../../lib/adminApi';
import type {
  SiteSecurityControls,
  WatchdogDispatchStatus,
  WatchdogReportPayload,
} from '../../types';
import { downloadCsv, downloadJson, getTodayDateKey } from '../../utils/calculations';
import { formatShortDate } from '../../utils/labels';

interface AdminWatchdogProps {
  refreshNonce?: number;
  onOpenSettings?: () => void;
}

const FlatToggle: React.FC<{
  checked: boolean;
  disabled?: boolean;
  label: string;
  description: string;
  onChange: (next: boolean) => void;
}> = ({ checked, disabled, label, description, onChange }) => (
  <div className="py-3 flex items-center justify-between gap-3">
    <div className="min-w-0 flex-1">
      <p className="text-sm font-bold text-[#1E2420] truncate">{label}</p>
      <p className="text-xs text-[#5B635D] mt-0.5 truncate">{description}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 disabled:opacity-50 ${
        checked ? 'bg-[#2E7D32]' : 'bg-[#CFC8B8]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-[#F8F6F0] tokra-toggle-thumb ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  </div>
);

export const AdminWatchdog: React.FC<AdminWatchdogProps> = ({
  refreshNonce = 0,
  onOpenSettings,
}) => {
  const { triggerAdminRelogin } = useAuth();
  const todayKey = getTodayDateKey();

  const [report, setReport] = useState<WatchdogReportPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [sendingNow, setSendingNow] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<WatchdogDispatchStatus | null>(null);

  // Security controls & session revocation
  const [savingControls, setSavingControls] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);

  // Clear logs confirmation
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  // Export busy state
  const [exportBusy, setExportBusy] = useState<'json' | 'orders_exp' | 'customers' | null>(null);

  // Live full system diagnostic result
  const [runningDiagnostic, setRunningDiagnostic] = useState(false);
  const [diagnosticResult, setDiagnosticResult] = useState<{
    checkedAtPkt: string;
    checks: { name: string; ok: boolean; detail: string }[];
  } | null>(null);

  const loadReport = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);
      try {
        const data = await fetchWatchdogReport(isManualRefresh);
        setReport(data);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          triggerAdminRelogin();
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : 'Could not load Site Health & Security report.'
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [triggerAdminRelogin]
  );

  useEffect(() => {
    void loadReport(false);
  }, [loadReport, refreshNonce]);

  const handleSendReportNow = async () => {
    setSendingNow(true);
    setErrorMsg(null);
    setSendResult(null);
    try {
      const res = await sendWatchdogReportNow();
      setReport(res.report);
      setSendResult(res.delivery);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        triggerAdminRelogin();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to send 8 PM Watchdog report.');
      }
    } finally {
      setSendingNow(false);
    }
  };

  const handleToggleControl = async (patch: Partial<SiteSecurityControls>) => {
    setSavingControls(true);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      const updated = await saveSecurityControls(patch);
      setReport((prev) => (prev ? { ...prev, securityControls: updated.controls } : prev));
      setStatusNotice('Security & store controls updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save security control.');
    } finally {
      setSavingControls(false);
    }
  };

  const handleRevokeAllSessions = async () => {
    setRevokingSessions(true);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      await revokeAllAdminSessions();
      setConfirmRevoke(false);
      setStatusNotice('All other active admin sessions have been revoked.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke sessions.');
    } finally {
      setRevokingSessions(false);
    }
  };

  const handleClearBlockedLogs = async () => {
    setClearingLogs(true);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      await clearWatchdogSecurityLogsApi();
      setConfirmClearLogs(false);
      setStatusNotice('Blocked requests & security audit logs cleared.');
      await loadReport(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to clear security logs.');
    } finally {
      setClearingLogs(false);
    }
  };

  const handleRunDiagnostic = async () => {
    setRunningDiagnostic(true);
    setErrorMsg(null);
    try {
      const res = await runWatchdogSystemDiagnostic();
      setReport(res.report);
      const r = res.report;
      setDiagnosticResult({
        checkedAtPkt: r.generatedAtPkt,
        checks: [
          {
            name: 'Cloudflare Worker & D1 Database',
            ok: true,
            detail: `UP (${r.storageAndRecovery?.d1PingMs ?? 0} ms)`,
          },
          {
            name: 'UptimeRobot Monitors',
            ok: !r.uptimeRobot.configured || (r.uptimeRobot.available && r.uptimeRobot.monitorsDown === 0),
            detail: r.uptimeRobot.configured
              ? r.uptimeRobot.available
                ? r.uptimeRobot.statusHeadline
                : 'Feed unavailable'
              : 'Not configured',
          },
          {
            name: 'Brevo Email OTP',
            ok: r.channels.emailConfigured,
            detail: r.channels.emailConfigured ? 'Configured' : 'Missing secret',
          },
          {
            name: 'Turnstile & Rate Limiting',
            ok: Boolean(r.securityControls?.turnstileEnabled ?? true) && Boolean(r.securityControls?.rateLimitEnabled ?? true),
            detail: `${r.securityControls?.turnstileEnabled === false ? 'Turnstile Off' : 'Turnstile On'} · ${
              r.securityControls?.rateLimitEnabled === false ? 'Rate-Limit Off' : 'Rate-Limit On'
            }`,
          },
          {
            name: 'Server 500 Errors Today',
            ok: r.errorsAndRateLimits.server500Count === 0,
            detail: `${r.errorsAndRateLimits.server500Count} errors`,
          },
        ],
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'System diagnostic failed.');
    } finally {
      setRunningDiagnostic(false);
    }
  };

  const handleDownloadJsonBackup = async () => {
    setExportBusy('json');
    setErrorMsg(null);
    try {
      const payload = await fetchFullBackupPayload();
      downloadJson(`tokra-full-backup-${todayKey}.json`, payload);
      setStatusNotice('Full Store Backup (JSON) downloaded.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to download JSON backup.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleDownloadOrdersExpensesCsv = async () => {
    setExportBusy('orders_exp');
    setErrorMsg(null);
    try {
      const [activeOrders, archivedDays, expenses] = await Promise.all([
        exportCollectionDocs('orders', 5000),
        fetchArchivedOrders(),
        exportCollectionDocs('expenses', 5000),
      ]);
      const headers = ['Record Type', 'Date', 'Ref / Category', 'Party / Note', 'Status', 'Amount (Rs)'];
      const rows: (string | number | boolean)[][] = [];
      for (const o of activeOrders) {
        rows.push([
          'Order (Active)',
          String(o.date_key ?? ''),
          String(o.order_number ?? o.id ?? ''),
          String(o.customer_name ?? ''),
          String(o.status ?? ''),
          Number(o.total ?? 0),
        ]);
      }
      for (const day of archivedDays) {
        for (const o of day.orders ?? []) {
          rows.push([
            'Order (Archived)',
            day.dateKey,
            o.orderNumber || o.id,
            o.customerName,
            o.status || '',
            Number(o.total || 0),
          ]);
        }
      }
      for (const e of expenses) {
        rows.push([
          'Expense',
          String(e.date_key ?? ''),
          String(e.category ?? 'other'),
          String(e.note ?? ''),
          String(e.payment_method ?? 'cash'),
          -Math.abs(Number(e.amount ?? 0)),
        ]);
      }
      downloadCsv(`tokra-orders-expenses-${todayKey}.csv`, headers, rows);
      setStatusNotice(`Exported ${rows.length} order & expense rows to CSV.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export Orders & Expenses CSV.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleDownloadCustomersCsv = async () => {
    setExportBusy('customers');
    setErrorMsg(null);
    try {
      const custRows = await exportCollectionDocs('customers', 5000);
      const headers = ['Name', 'Phone', 'Username', 'Address', 'Orders', 'Lifetime Spend (Rs)', 'Blocked'];
      const rows: (string | number | boolean)[][] = custRows.map((c) => [
        String(c.name ?? ''),
        String(c.phone ?? ''),
        String(c.username ?? ''),
        String(c.last_house_no ?? ''),
        Number(c.total_orders ?? 0),
        Number(c.total_spent ?? 0),
        Number(c.blocked ?? 0) === 1 ? 'Yes' : 'No',
      ]);
      downloadCsv(`tokra-customers-${todayKey}.csv`, headers, rows);
      setStatusNotice(`Exported ${rows.length} customers to CSV.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export Customers CSV.');
    } finally {
      setExportBusy(null);
    }
  };

  if (loading && !report) {
    return (
      <div className="bg-[#F8F6F0] py-8 space-y-6 animate-pulse">
        <div className="h-14 bg-[#F1EDE4] rounded" />
        <div className="grid grid-cols-3 gap-3">
          <div className="h-16 bg-[#F1EDE4] rounded" />
          <div className="h-16 bg-[#F1EDE4] rounded" />
          <div className="h-16 bg-[#F1EDE4] rounded" />
        </div>
        <div className="h-40 bg-[#F1EDE4] rounded" />
      </div>
    );
  }

  const verdict = report?.verdict;
  const summary = report?.summary;
  const ur = report?.uptimeRobot;
  const perf = report?.performance;
  const errs = report?.errorsAndRateLimits;
  const sec = report?.security;
  const traffic = report?.trafficAndStorefront;
  const controls: SiteSecurityControls = report?.securityControls ?? {
    turnstileEnabled: true,
    rateLimitEnabled: true,
    maintenanceMode: false,
    maintenanceMessage: '',
  };
  const storage = report?.storageAndRecovery;

  const avg30dUptime =
    ur && ur.available && ur.monitors.length > 0
      ? (() => {
          const vals = ur.monitors
            .map((m) => m.uptime30dPercent ?? m.uptime7dPercent ?? m.uptime24hPercent)
            .filter((v): v is number => v !== null);
          if (vals.length === 0) return null;
          return Math.round((vals.reduce((s, n) => s + n, 0) / vals.length) * 100) / 100;
        })()
      : null;

  const verdictBadgeClass =
    verdict?.level === 'action_needed'
      ? 'bg-[#F9EFEF] text-[#A63A3A]'
      : verdict?.level === 'warning'
      ? 'bg-[#F1EDE4] text-[#1E2420]'
      : 'bg-[#EBF2EC] text-[#2E7D32]';

  const verdictDotClass =
    verdict?.level === 'action_needed'
      ? 'bg-[#A63A3A]'
      : verdict?.level === 'warning'
      ? 'bg-[#1E2420]'
      : 'bg-[#2E7D32]';

  return (
    <div className="bg-[#F8F6F0] pb-14">
      {/* Page Header */}
      <div className="pt-4 pb-3 border-b border-[#E4DFD3] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E7D32]">
              Tokra Admin
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <h2 className="text-[20px] sm:text-2xl font-extrabold tracking-tight text-[#1E2420]">
                Site Health &amp; Security
              </h2>
              {verdict && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${verdictBadgeClass}`}
                >
                  <span className={`h-2 w-2 rounded-full ${verdictDotClass}`} />
                  {verdict.label}
                </span>
              )}
            </div>
            <p className="text-xs text-[#5B635D] mt-0.5 truncate">
              {report?.generatedAtPkt || '—'} · Daily digest at{' '}
              <span className="font-semibold text-[#5B635D]">8:00 PM PKT</span>
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={refreshing || sendingNow}
              onClick={() => void loadReport(true)}
              className="min-h-[34px] px-3 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-xs font-bold text-[#1E2420] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[#2E7D32] ${refreshing ? 'animate-spin' : ''}`}
              />
              <span>Sync Now</span>
            </button>
            <button
              type="button"
              disabled={sendingNow}
              onClick={() => void handleSendReportNow()}
              className="min-h-[34px] px-3.5 rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingNow ? 'Sending...' : 'Send 8 PM Report'}</span>
            </button>
          </div>
        </div>

        {verdict && verdict.level !== 'operational' && verdict.reasons.length > 0 && (
          <p
            className={`text-xs font-semibold ${
              verdict.level === 'action_needed' ? 'text-[#A63A3A]' : 'text-[#1E2420]'
            }`}
          >
            {verdict.reasons.join(' · ')}
          </p>
        )}
      </div>

      {/* Page 29 Top 3-Column KPI Strip */}
      {summary && ur && (
        <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]">
          <div className="min-w-0 pr-2 sm:pr-5 py-3.5 sm:py-4">
            <p className="kpi-label">Uptime (30d)</p>
            <p
              className={`kpi-value ${
                ur.monitorsDown > 0
                  ? 'text-[#A63A3A]'
                  : ur.available
                  ? 'text-[#2E7D32]'
                  : 'text-[#5B635D]'
              }`}
            >
              {avg30dUptime !== null ? `${avg30dUptime}%` : ur.configured ? '—' : 'Off'}
            </p>
            <p className="text-[10px] text-[#5B635D] truncate mt-0.5">
              {ur.configured && ur.available
                ? `${ur.monitorsUp}/${ur.monitorsTotal} monitors up`
                : 'Add secret to enable'}
            </p>
          </div>

          <div className="min-w-0 px-2 sm:px-5 py-3.5 sm:py-4">
            <p className="kpi-label">Avg Response</p>
            <p className="kpi-value text-[#1E2420]">
              {storage?.d1PingMs != null
                ? `${storage.d1PingMs} ms`
                : perf?.storefrontAvgApiMs != null
                ? `${perf.storefrontAvgApiMs} ms`
                : '—'}
            </p>
            <p className="text-[10px] text-[#5B635D] truncate mt-0.5">Worker &amp; D1 ping</p>
          </div>

          <div className="min-w-0 pl-2 sm:pl-5 py-3.5 sm:py-4">
            <p className="kpi-label">Failed Logins</p>
            <p
              className={`kpi-value ${
                summary.failedAdminLoginsCount > 0 ? 'text-[#A63A3A]' : 'text-[#2E7D32]'
              }`}
            >
              {summary.failedAdminLoginsCount}
            </p>
            <p className="text-[10px] text-[#5B635D] truncate mt-0.5">
              {controls.rateLimitEnabled ? 'Rate-limit active' : 'Rate-limit off'}
            </p>
          </div>
        </div>
      )}

      {/* Alerts & Dispatch Status */}
      {errorMsg && (
        <div
          role="alert"
          className="mt-3 border-l-2 border-[#A63A3A] pl-3 py-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#A63A3A]"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="break-words">{errorMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="mt-3 border-l-2 border-[#2E7D32] pl-3 py-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#2E7D32] tokra-toast-in"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="break-words">{statusNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss status"
            className="shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {sendResult && (
        <div className="mt-3 border-l-2 border-[#2E7D32] pl-3 py-2 flex items-start justify-between gap-2 text-xs text-[#5B635D]">
          <div className="space-y-0.5 min-w-0 flex-1">
            <p className="font-bold text-[#2E7D32]">8 PM Report Dispatch Completed</p>
            <p className="break-words">
              Email:{' '}
              <strong>
                {!sendResult.emailConfigured
                  ? 'Not configured'
                  : sendResult.emailSent
                  ? `Sent to ${sendResult.emailRecipientMasked || 'admin'}`
                  : `Failed (${sendResult.emailError || 'error'})`}
              </strong>{' '}
              · Discord:{' '}
              <strong>
                {!sendResult.discordConfigured
                  ? 'Not configured'
                  : sendResult.discordSent
                  ? 'Delivered'
                  : `Failed (${sendResult.discordError || 'error'})`}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSendResult(null)}
            aria-label="Dismiss delivery"
            className="shrink-0"
          >
            <X className="h-3.5 w-3.5 text-[#5B635D]" />
          </button>
        </div>
      )}

      {report && ur && perf && errs && sec && traffic && (
        <div className="divide-y divide-[#E4DFD3]">
          {/* PAIR 1: UptimeRobot Live Monitors (Left) + Security & Store Controls (Right) */}
          <div className="lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]">
            {/* SECTION 1: UptimeRobot Live Monitors & Cloudflare Stack */}
            <section className="py-5 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3] space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5 min-w-0">
                  <Globe className="h-4 w-4 text-[#2E7D32] shrink-0" />
                  <span className="truncate">UptimeRobot &amp; Stack</span>
                </h3>
                {ur.configured && ur.available && (
                  <span
                    className={`text-xs font-bold shrink-0 whitespace-nowrap ${
                      ur.monitorsDown > 0 ? 'text-[#A63A3A]' : 'text-[#2E7D32]'
                    }`}
                  >
                    {ur.statusHeadline}
                  </span>
                )}
              </div>

              {/* Built-in Cloudflare Stack Checks */}
              <div className="divide-y divide-[#E4DFD3] border-y border-[#E4DFD3] text-xs">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#1E2420] truncate">Cloudflare D1 Database</p>
                    <p className="text-[11px] text-[#5B635D] truncate">
                      Live Worker → D1 query ping (/api/health)
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF2EC] px-2.5 py-0.5 font-bold text-[#2E7D32] tabular-nums shrink-0 whitespace-nowrap">
                    <span className="tokra-live-dot" aria-hidden="true" />
                    <span>UP · {storage?.d1PingMs ?? 0} ms</span>
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#1E2420] truncate">
                      Brevo Email OTP &amp; Turnstile
                    </p>
                    <p className="text-[11px] text-[#5B635D] truncate">
                      Email: {report.channels.emailConfigured ? 'Configured' : 'Missing'} · Discord:{' '}
                      {report.channels.discordConfigured ? 'Active' : 'Optional'}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-bold shrink-0 whitespace-nowrap ${
                      report.channels.emailConfigured
                        ? 'bg-[#EBF2EC] text-[#2E7D32]'
                        : 'bg-[#F1EDE4] text-[#1E2420]'
                    }`}
                  >
                    {report.channels.emailConfigured ? 'Ready' : 'Setup Needed'}
                  </span>
                </div>
              </div>

              {!ur.configured ? (
                <p className="text-xs text-[#5B635D]">
                  Configure <code className="font-semibold text-[#1E2420]">UPTIMEROBOT_API_KEY</code>{' '}
                  in Cloudflare Worker secrets for live 30-day Storefront and{' '}
                  <code className="font-semibold text-[#1E2420]">/api/health</code> monitors.
                </p>
              ) : !ur.available ? (
                <p className="border-l-2 border-[#1E2420] pl-3 py-1 text-xs text-[#1E2420]">
                  UptimeRobot feed temporarily unavailable ({ur.error || 'timeout'}). Local health
                  checks remain active.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="divide-y divide-[#E4DFD3]">
                    {ur.monitors.map((m) => (
                      <div
                        key={m.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#1E2420] truncate">
                              {m.friendlyName}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase shrink-0 whitespace-nowrap ${
                                m.statusLabel === 'UP'
                                  ? 'bg-[#EBF2EC] text-[#2E7D32]'
                                  : m.statusLabel === 'DOWN'
                                  ? 'bg-[#F9EFEF] text-[#A63A3A]'
                                  : 'bg-[#F1EDE4] text-[#1E2420]'
                              }`}
                            >
                              {m.statusLabel === 'UP' && (
                                <span className="tokra-live-dot" aria-hidden="true" />
                              )}
                              {m.statusLabel === 'DOWN' && (
                                <span className="tokra-alert-dot" aria-hidden="true" />
                              )}
                              <span>{m.statusLabel}</span>
                            </span>
                          </div>
                          <p className="text-xs text-[#5B635D] truncate">{m.displayUrl || m.url}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5B635D] tabular-nums shrink-0">
                          <span>
                            24h:{' '}
                            <strong>
                              {m.uptime24hPercent != null ? `${m.uptime24hPercent}%` : '—'}
                            </strong>
                          </span>
                          <span>
                            7d:{' '}
                            <strong>
                              {m.uptime7dPercent != null ? `${m.uptime7dPercent}%` : '—'}
                            </strong>
                          </span>
                          {m.uptime30dPercent != null && (
                            <span>
                              30d: <strong>{m.uptime30dPercent}%</strong>
                            </span>
                          )}
                          <span>
                            Ping:{' '}
                            <strong>
                              {m.avgResponseTimeMs != null ? `${m.avgResponseTimeMs} ms` : '—'}
                            </strong>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {ur.downtimeIncidents24h.length > 0 && (
                    <div className="border-l-2 border-[#A63A3A] pl-3 py-1 space-y-1.5 text-xs">
                      <p className="font-bold text-[#A63A3A]">Downtime Incidents (Last 24h)</p>
                      {ur.downtimeIncidents24h.map((inc, idx) => (
                        <div
                          key={`${inc.monitorId}-${idx}`}
                          className="flex flex-wrap justify-between gap-1"
                        >
                          <span className="font-semibold text-[#1E2420]">
                            {inc.monitorName} · {inc.reason}
                          </span>
                          <span className="text-[#5B635D] tabular-nums">
                            {inc.startedAtPkt} · {inc.durationLabel}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* SECTION 2: Security & Store Controls (Real D1 Persisted Toggles) */}
            <section className="py-5 lg:pl-7 space-y-2 min-w-0">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#2E7D32] shrink-0" />
                Security &amp; Store Controls
              </h3>

              <div className="divide-y divide-[#E4DFD3]">
                <FlatToggle
                  checked={controls.turnstileEnabled}
                  disabled={savingControls}
                  label="Turnstile Bot Protection"
                  description="Verify human users on login & checkout"
                  onChange={(v) => void handleToggleControl({ turnstileEnabled: v })}
                />
                <FlatToggle
                  checked={controls.rateLimitEnabled}
                  disabled={savingControls}
                  label="Login Rate Limiting"
                  description="Lock account after 5 failed attempts"
                  onChange={(v) => void handleToggleControl({ rateLimitEnabled: v })}
                />
                <FlatToggle
                  checked={controls.maintenanceMode}
                  disabled={savingControls}
                  label="Store Maintenance Mode"
                  description="Temporarily pause new buyer checkout"
                  onChange={(v) => void handleToggleControl({ maintenanceMode: v })}
                />

                <div className="py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#1E2420] truncate">Active Admin Sessions</p>
                    <p className="text-xs text-[#5B635D] truncate">
                      Invalidate admin tokens across all devices
                    </p>
                  </div>
                  {confirmRevoke ? (
                    <div className="inline-flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={revokingSessions}
                        onClick={() => void handleRevokeAllSessions()}
                        className="min-h-[32px] px-3 rounded-full bg-[#A63A3A] text-[#F8F6F0] text-xs font-bold whitespace-nowrap"
                      >
                        {revokingSessions ? 'Revoking...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRevoke(false)}
                        className="min-h-[32px] px-2.5 rounded-full border border-[#E4DFD3] text-xs font-semibold text-[#5B635D] whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRevoke(true)}
                      className="min-h-[32px] px-3 rounded-full border border-[#A63A3A] text-[#A63A3A] hover:bg-[#F9EFEF] text-xs font-bold shrink-0 whitespace-nowrap"
                    >
                      Revoke All
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* PAIR 2: Database & Storage Health (Left) + Data Backups & CSV Exports (Right) */}
          <div className={storage ? 'lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]' : ''}>
            {storage && (
              <section className="py-5 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3] space-y-3 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5 min-w-0">
                    <Database className="h-4 w-4 text-[#2E7D32] shrink-0" />
                    <span className="truncate">Database &amp; Storage Health</span>
                  </h3>
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() => void loadReport(true)}
                    className="text-xs font-bold text-[#2E7D32] hover:underline shrink-0 whitespace-nowrap"
                  >
                    Refresh Stats
                  </button>
                </div>

                <div className="divide-y divide-[#E4DFD3] text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#5B635D] min-w-0 truncate">
                      D1 Orders &amp; Items Storage
                    </span>
                    <span className="font-bold text-[#1E2420] tabular-nums shrink-0 whitespace-nowrap">
                      {storage.activeOrdersCount} orders · {storage.productsCount} items
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#5B635D] min-w-0 truncate">
                      Archived Orders Compression
                    </span>
                    <span className="font-bold text-[#1E2420] tabular-nums shrink-0 whitespace-nowrap">
                      {storage.archivedDaysCount} archived days
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#5B635D] min-w-0 truncate">
                      Khata &amp; Tijori Integrity
                    </span>
                    <span className="font-bold text-[#2E7D32] tabular-nums shrink-0 whitespace-nowrap">
                      {storage.khataEntriesCount} rows · {storage.fridaySettlementsCount} Fridays
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 4: Data Backups & CSV Exports */}
            <section className={`py-5 space-y-3 min-w-0 ${storage ? 'lg:pl-7' : ''}`}>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
                <HardDrive className="h-4 w-4 text-[#2E7D32] shrink-0" />
                Data Backups &amp; CSV Exports
              </h3>

              {storage && (
                <div className="flex items-center justify-between gap-3 text-xs pb-2 border-b border-[#E4DFD3]">
                  <span className="text-[#5B635D] min-w-0 truncate">
                    Gmail / Drive Auto-Backup
                  </span>
                  <span
                    className={`font-bold shrink-0 whitespace-nowrap ${
                      storage.backupWebhookConfigured ? 'text-[#2E7D32]' : 'text-[#5B635D]'
                    }`}
                  >
                    {storage.backupWebhookConfigured
                      ? storage.backupLastSentAt
                        ? `Active · ${storage.backupLastSentAt.slice(0, 10)}`
                        : 'Webhook configured'
                      : 'Not configured'}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => void handleDownloadJsonBackup()}
                  className="min-h-[38px] px-3.5 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-xs font-bold text-[#1E2420] inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  {exportBusy === 'json' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2E7D32] shrink-0" />
                  ) : (
                    <FileJson className="h-3.5 w-3.5 text-[#2E7D32] shrink-0" />
                  )}
                  <span>Full JSON Backup</span>
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => void handleDownloadOrdersExpensesCsv()}
                  className="min-h-[38px] px-3.5 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-xs font-bold text-[#1E2420] inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  {exportBusy === 'orders_exp' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2E7D32] shrink-0" />
                  ) : (
                    <FileSpreadsheet className="h-3.5 w-3.5 text-[#2E7D32] shrink-0" />
                  )}
                  <span>Orders &amp; Exp CSV</span>
                </button>
                <button
                  type="button"
                  disabled={exportBusy !== null}
                  onClick={() => void handleDownloadCustomersCsv()}
                  className="min-h-[38px] px-3.5 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-xs font-bold text-[#1E2420] inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  {exportBusy === 'customers' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2E7D32] shrink-0" />
                  ) : (
                    <Download className="h-3.5 w-3.5 text-[#2E7D32] shrink-0" />
                  )}
                  <span>Customers CSV</span>
                </button>
              </div>
            </section>
          </div>

          {/* PAIR 3: Admin Account & Recovery Health (Left) + Website Speed & API Performance (Right) */}
          <div className={storage ? 'lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]' : ''}>
            {storage && (
              <section className="py-5 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3] space-y-3 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] truncate">
                    Admin Account &amp; Recovery Health
                  </h3>
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#2E7D32] hover:underline shrink-0 whitespace-nowrap"
                    >
                      <span>Settings</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="divide-y divide-[#E4DFD3] text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#5B635D] font-semibold min-w-0 truncate">
                      Admin ({storage.adminUsername})
                    </span>
                    <span
                      className={`font-bold tabular-nums shrink-0 whitespace-nowrap ${
                        storage.recoveryCodesRemaining <= 2 ? 'text-[#A63A3A]' : 'text-[#2E7D32]'
                      }`}
                    >
                      {storage.recoveryCodesRemaining} / 8 recovery codes active
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[#5B635D] font-semibold min-w-0 truncate">
                      Rider Accounts Access
                    </span>
                    <span className="font-bold text-[#1E2420] tabular-nums shrink-0 whitespace-nowrap">
                      {storage.activeRidersCount} Active
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 6: Website Speed & API Performance */}
            <section className={`py-5 space-y-3 min-w-0 ${storage ? 'lg:pl-7' : ''}`}>
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
                <Gauge className="h-4 w-4 text-[#2E7D32] shrink-0" />
                Website Speed &amp; API Performance
              </h3>

              <div className="divide-y divide-[#E4DFD3] text-xs">
                <div className="py-2 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] min-w-0 truncate">Customer Page Load</span>
                  <span className="font-bold text-[#1E2420] tabular-nums shrink-0 whitespace-nowrap">
                    {perf.avgPageLoadSec !== null
                      ? `${perf.avgPageLoadSec.toFixed(2)}s (${perf.pageLoadSamples})`
                      : 'No samples yet'}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] min-w-0 truncate">Storefront API</span>
                  <span className="font-bold text-[#1E2420] tabular-nums shrink-0 whitespace-nowrap">
                    {perf.storefrontAvgApiMs !== null
                      ? `${perf.storefrontAvgApiMs} ms (${perf.storefrontApiSamples})`
                      : 'No calls yet'}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] min-w-0 truncate">Admin API</span>
                  <span className="font-bold text-[#1E2420] tabular-nums shrink-0 whitespace-nowrap">
                    {perf.adminAvgApiMs !== null
                      ? `${perf.adminAvgApiMs} ms (${perf.adminApiSamples})`
                      : 'No calls yet'}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between gap-3">
                  <span className="text-[#5B635D] min-w-0 truncate">Peak API Response Today</span>
                  <span className="font-bold text-[#1E2420] tabular-nums shrink-0 whitespace-nowrap">
                    {perf.peakApiMs !== null ? `${perf.peakApiMs} ms` : '—'}
                  </span>
                </div>
              </div>

              {perf.slowestEndpoints.length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#5B635D]">
                    Top 3 Slowest Endpoints Today
                  </p>
                  <div className="divide-y divide-[#E4DFD3] text-xs">
                    {perf.slowestEndpoints.map((ep) => (
                      <div
                        key={ep.route}
                        className="py-2 flex items-center justify-between gap-3"
                      >
                        <code className="text-[11px] font-semibold text-[#1E2420] truncate min-w-0 flex-1">
                          {ep.route}
                        </code>
                        <span className="text-[#5B635D] tabular-nums shrink-0 whitespace-nowrap">
                          avg <strong>{ep.avgMs} ms</strong> · {ep.calls} calls
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* PAIR 4: Blocked Requests & Auth Logs (Left) + Traffic & 7-Day History (Right) */}
          <div className="lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]">
            {/* SECTION 7: Blocked Requests, Errors & Security Logs */}
            <section className="py-5 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3] space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5 min-w-0">
                  <AlertOctagon className="h-4 w-4 text-[#2E7D32] shrink-0" />
                  <span className="truncate">Blocked Requests &amp; Auth Logs</span>
                </h3>

                {confirmClearLogs ? (
                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={clearingLogs}
                      onClick={() => void handleClearBlockedLogs()}
                      className="px-3 py-1 rounded-full bg-[#A63A3A] text-[#F8F6F0] text-[11px] font-bold whitespace-nowrap"
                    >
                      {clearingLogs ? 'Clearing...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearLogs(false)}
                      className="px-2.5 py-1 rounded-full border border-[#E4DFD3] text-[11px] font-semibold text-[#5B635D] whitespace-nowrap"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClearLogs(true)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#A63A3A] hover:underline shrink-0 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear Logs</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
                <span className="text-[#5B635D]">
                  500s:{' '}
                  <strong className={errs.server500Count > 0 ? 'text-[#A63A3A]' : 'text-[#2E7D32]'}>
                    {errs.server500Count}
                  </strong>
                </span>
                <span className="text-[#5B635D]">
                  429s: <strong>{errs.rateLimitBlocks}</strong>
                </span>
                <span className="text-[#5B635D]">
                  Sign-ins: <strong className="text-[#2E7D32]">{sec.adminLoginsToday.length}</strong>
                </span>
                <span className="text-[#5B635D]">
                  Lockouts:{' '}
                  <strong
                    className={
                      sec.adminLockoutCountToday > 0 ? 'text-[#A63A3A]' : 'text-[#1E2420]'
                    }
                  >
                    {sec.adminLockoutCountToday + sec.customerLockoutCountToday}
                  </strong>
                </span>
                <span className="text-[#5B635D]">
                  OTP: <strong>{sec.passwordResetRequestsCountToday}</strong>
                </span>
              </div>

              {errs.recentEvents.length === 0 &&
              sec.adminLoginsToday.length === 0 &&
              sec.failedAdminLoginsToday.length === 0 ? (
                <p className="text-xs text-[#2E7D32] font-medium">
                  No server errors, rate-limit blocks, or security alerts recorded today.
                </p>
              ) : (
                <div className="divide-y divide-[#E4DFD3] text-xs">
                  {errs.recentEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1 truncate">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold me-1.5 ${
                            ev.httpStatus === 500
                              ? 'bg-[#F9EFEF] text-[#A63A3A]'
                              : 'bg-[#F1EDE4] text-[#1E2420]'
                          }`}
                        >
                          {ev.httpStatus}
                        </span>
                        <code className="font-semibold text-[#1E2420]">{ev.normalizedRoute}</code>
                        {ev.message && <span className="text-[#5B635D] ms-1.5">· {ev.message}</span>}
                      </div>
                      <span className="text-[11px] text-[#5B635D] tabular-nums shrink-0 whitespace-nowrap">
                        {ev.timePkt}
                      </span>
                    </div>
                  ))}

                  {sec.failedAdminLoginsToday.map((ev, idx) => (
                    <div
                      key={`fail-${ev.id || idx}`}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <span className="text-[#A63A3A] font-semibold inline-flex items-center gap-1.5 min-w-0 flex-1 truncate">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          Failed login ({ev.username || 'unknown'}) · {ev.ip}
                        </span>
                      </span>
                      <span className="text-[11px] text-[#5B635D] tabular-nums shrink-0 whitespace-nowrap">
                        {ev.timePkt}
                      </span>
                    </div>
                  ))}

                  {sec.adminLoginsToday.map((ev, idx) => (
                    <div
                      key={`ok-${ev.id || idx}`}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <span className="text-[#1E2420] font-medium inline-flex items-center gap-1.5 min-w-0 flex-1 truncate">
                        <Activity className="h-3.5 w-3.5 text-[#2E7D32] shrink-0" />
                        <span className="truncate">
                          Admin sign-in ({ev.username}) · {ev.ip}
                        </span>
                      </span>
                      <span className="text-[11px] text-[#5B635D] tabular-nums shrink-0 whitespace-nowrap">
                        {ev.timePkt}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* SECTION 8: Lightweight Traffic & 7-Day Health History */}
            <section className="py-5 lg:pl-7 space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
                  <Eye className="h-4 w-4 text-[#2E7D32] shrink-0" />
                  Traffic &amp; 7-Day History
                </h3>
                <div className="flex items-center gap-3 text-xs text-[#5B635D] tabular-nums">
                  <span>
                    Visitors: <strong className="text-[#1E2420]">{traffic.uniqueVisitorsToday}</strong>
                  </span>
                  <span>
                    Views: <strong className="text-[#1E2420]">{traffic.pageViewsToday}</strong>
                  </span>
                  <span>
                    Signups: <strong className="text-[#2E7D32]">{traffic.newSignupsToday}</strong>
                  </span>
                </div>
              </div>

              {report.last7Days.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E4DFD3] text-[10px] font-bold uppercase tracking-wider text-[#5B635D]">
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 px-2 text-right">Visitors</th>
                        <th className="py-2 px-2 text-right">Load</th>
                        <th className="py-2 px-2 text-right">API</th>
                        <th className="py-2 px-2 text-right">500s</th>
                        <th className="py-2 pl-2 text-right">Failed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4DFD3]">
                      {report.last7Days.map((day) => (
                        <tr key={day.dateKey}>
                          <td className="py-2 pr-3 font-semibold text-[#1E2420] whitespace-nowrap">
                            {formatShortDate(day.dateKey)}
                          </td>
                          <td className="py-2 px-2 text-right text-[#5B635D]">
                            {day.uniqueVisitors}
                          </td>
                          <td className="py-2 px-2 text-right text-[#5B635D]">
                            {day.avgPageLoadSec !== null
                              ? `${day.avgPageLoadSec.toFixed(1)}s`
                              : '—'}
                          </td>
                          <td className="py-2 px-2 text-right text-[#5B635D]">
                            {day.avgApiResponseMs !== null ? `${day.avgApiResponseMs}ms` : '—'}
                          </td>
                          <td
                            className={`py-2 px-2 text-right font-bold ${
                              day.server500Count > 0 ? 'text-[#A63A3A]' : 'text-[#2E7D32]'
                            }`}
                          >
                            {day.server500Count}
                          </td>
                          <td className="py-2 pl-2 text-right text-[#5B635D]">
                            {day.failedAdminLogins}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* SECTION 9: Run Full System Diagnostic Check CTA */}
          <section className="py-5 space-y-3">
            <button
              type="button"
              disabled={runningDiagnostic}
              onClick={() => void handleRunDiagnostic()}
              className="w-full min-h-[44px] rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition disabled:opacity-60"
            >
              {runningDiagnostic ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              <span>
                {runningDiagnostic
                  ? 'Running System Diagnostics...'
                  : 'Run Full System Diagnostic Check'}
              </span>
            </button>

            {diagnosticResult && (
              <div className="border-t border-[#E4DFD3] pt-3 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-[#2E7D32]" />
                  Diagnostic Result · {diagnosticResult.checkedAtPkt}
                </p>
                <div className="divide-y divide-[#E4DFD3] text-xs">
                  {diagnosticResult.checks.map((c) => (
                    <div key={c.name} className="py-2 flex items-center justify-between gap-3">
                      <span className="font-semibold text-[#1E2420] min-w-0 truncate">{c.name}</span>
                      <span
                        className={`font-bold shrink-0 whitespace-nowrap ${
                          c.ok ? 'text-[#2E7D32]' : 'text-[#1E2420]'
                        }`}
                      >
                        {c.ok ? '✓ ' : '⚠ '}
                        {c.detail}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[#5B635D]">
              <span className="inline-flex items-center gap-1">
                <Mail className="h-3 w-3" />
                {report.channels.emailConfigured
                  ? `Brevo: ${report.channels.emailRecipientMasked || 'Configured'}`
                  : 'Brevo Email: Not set'}
              </span>
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="h-3 w-3" />
                {report.channels.discordConfigured
                  ? 'Discord Webhook: Active'
                  : 'Discord: Optional'}
              </span>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
