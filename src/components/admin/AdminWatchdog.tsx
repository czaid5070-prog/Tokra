// Strictly Read-Only Admin "Site Health & Security" Tab
// Executive-ready Website Health, Performance, UptimeRobot Monitors & Security Watchdog
import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Gauge,
  Globe,
  Lock,
  Mail,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError, fetchWatchdogReport, sendWatchdogReportNow } from '../../lib/apiService';
import type { WatchdogDispatchStatus, WatchdogReportPayload } from '../../types';
import { formatShortDate } from '../../utils/labels';

export const AdminWatchdog: React.FC = () => {
  const { triggerAdminRelogin } = useAuth();
  const [report, setReport] = useState<WatchdogReportPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [sendingNow, setSendingNow] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<WatchdogDispatchStatus | null>(null);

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
          setErrorMsg(err instanceof Error ? err.message : 'Could not load Site Health & Security report.');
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
  }, [loadReport]);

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

  if (loading && !report) {
    return (
      <div className="bg-white px-4 sm:px-6 py-8 space-y-6 animate-pulse">
        <div className="h-16 bg-gray-100 rounded-lg" />
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="h-14 bg-gray-100 rounded-lg" />
          <div className="h-14 bg-gray-100 rounded-lg" />
          <div className="h-14 bg-gray-100 rounded-lg" />
          <div className="h-14 bg-gray-100 rounded-lg" />
          <div className="h-14 bg-gray-100 rounded-lg hidden sm:block" />
        </div>
        <div className="h-44 bg-gray-100 rounded-lg" />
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

  const verdictBadgeClass =
    verdict?.level === 'action_needed'
      ? 'bg-red-50 text-red-700'
      : verdict?.level === 'warning'
      ? 'bg-amber-50 text-amber-800'
      : 'bg-emerald-50 text-[#1B7F4B]';

  const verdictDotClass =
    verdict?.level === 'action_needed'
      ? 'bg-red-600'
      : verdict?.level === 'warning'
      ? 'bg-amber-500'
      : 'bg-[#1B7F4B]';

  return (
    <div className="bg-white px-4 sm:px-6 py-5 pb-14 space-y-8 max-w-5xl">
      {/* 1. Overall Status Header & Actions */}
      <header className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900">
                Site Health &amp; Security
              </h2>
              {verdict && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${verdictBadgeClass}`}
                >
                  <span className={`h-2 w-2 rounded-full ${verdictDotClass}`} />
                  {verdict.label}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                <Lock className="h-3 w-3" />
                Read-Only
              </span>
            </div>

            <p className="text-xs text-slate-500">
              {report?.generatedAtPkt || '—'} · Automated digest daily at{' '}
              <span className="font-semibold text-slate-700">8:00 PM PKT</span>
            </p>

            {verdict && verdict.level !== 'operational' && verdict.reasons.length > 0 && (
              <div
                className={`text-xs font-medium leading-relaxed ${
                  verdict.level === 'action_needed' ? 'text-red-700' : 'text-amber-800'
                }`}
              >
                {verdict.reasons.join(' · ')}
              </div>
            )}

            {report && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                    report.channels.emailConfigured
                      ? 'bg-emerald-50/80 text-[#1B7F4B]'
                      : 'bg-gray-100 text-slate-500'
                  }`}
                >
                  <Mail className="h-3 w-3 shrink-0" />
                  <span>
                    {report.channels.emailConfigured
                      ? `Email: ${report.channels.emailRecipientMasked || 'Active'}`
                      : 'Email Not Configured'}
                  </span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                    report.channels.discordConfigured
                      ? 'bg-indigo-50/80 text-indigo-700'
                      : 'bg-gray-100 text-slate-500'
                  }`}
                >
                  <MessageSquare className="h-3 w-3 shrink-0" />
                  <span>
                    {report.channels.discordConfigured ? 'Discord Active' : 'Discord Optional'}
                  </span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                    !ur?.configured
                      ? 'bg-gray-100 text-slate-500'
                      : ur.monitorsDown > 0
                      ? 'bg-red-50 text-red-700'
                      : ur.available
                      ? 'bg-emerald-50/80 text-[#1B7F4B]'
                      : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  <Globe className="h-3 w-3 shrink-0" />
                  <span>
                    {!ur?.configured
                      ? 'UptimeRobot Optional'
                      : !ur.available
                      ? 'UptimeRobot Unavailable'
                      : ur.statusHeadline}
                  </span>
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={refreshing || sendingNow}
              onClick={() => void loadReport(true)}
              className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              disabled={sendingNow}
              onClick={() => void handleSendReportNow()}
              className="flex-1 sm:flex-none min-h-[40px] px-4 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sendingNow ? 'Sending...' : 'Send 8 PM Report Now'}</span>
            </button>
          </div>
        </div>

        {/* Banners */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg bg-red-50 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs font-semibold text-red-700"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="break-words">{errorMsg}</span>
            </span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss error"
              className="p-1 rounded hover:bg-red-100 shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {sendResult && (
          <div className="rounded-lg bg-emerald-50/80 px-3.5 py-3 flex items-start justify-between gap-3 text-xs text-slate-800">
            <div className="space-y-1 min-w-0">
              <p className="font-bold text-[#1B7F4B] inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Report Dispatch Completed</span>
              </p>
              <p className="text-slate-600 leading-relaxed">
                Email:{' '}
                <strong className="text-slate-900">
                  {!sendResult.emailConfigured
                    ? 'Not configured'
                    : sendResult.emailSent
                    ? `Sent to ${sendResult.emailRecipientMasked || 'admin'}`
                    : `Failed (${sendResult.emailError || 'error'})`}
                </strong>{' '}
                · Discord:{' '}
                <strong className="text-slate-900">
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
              aria-label="Dismiss delivery status"
              className="p-1 rounded hover:bg-emerald-100 text-slate-500 shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Compact Top Summary Row */}
        {summary && ur && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-4 gap-y-3 py-3.5 border-y border-gray-100">
            <div className="space-y-0.5 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Uptime
              </p>
              <p
                className={`text-sm font-extrabold tabular-nums truncate ${
                  ur.monitorsDown > 0
                    ? 'text-red-600'
                    : ur.available
                    ? 'text-[#1B7F4B]'
                    : 'text-slate-700'
                }`}
              >
                {summary.uptimeLabel}
              </p>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Avg Load
              </p>
              <p className="text-sm font-extrabold text-slate-900 tabular-nums">
                {summary.avgLoadLabel}
              </p>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Storefront API
              </p>
              <p className="text-sm font-extrabold text-slate-900 tabular-nums">
                {summary.storefrontApiLabel}
              </p>
            </div>

            <div className="space-y-0.5 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                500 Errors
              </p>
              <p
                className={`text-sm font-extrabold tabular-nums ${
                  summary.server500Count > 0 ? 'text-red-600' : 'text-[#1B7F4B]'
                }`}
              >
                {summary.server500Count}
              </p>
            </div>

            <div className="space-y-0.5 min-w-0 col-span-2 sm:col-span-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Failed Logins
              </p>
              <p
                className={`text-sm font-extrabold tabular-nums ${
                  summary.failedAdminLoginsCount > 0 ? 'text-amber-700' : 'text-[#1B7F4B]'
                }`}
              >
                {summary.failedAdminLoginsCount}
              </p>
            </div>
          </div>
        )}
      </header>

      {report && ur && perf && errs && sec && traffic && (
        <>
          {/* 2. UptimeRobot Monitors & Incidents */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-[#1B7F4B] shrink-0" />
                <span>UptimeRobot Monitors &amp; Incidents</span>
              </h3>
              {ur.configured && ur.available && (
                <span
                  className={`text-xs font-bold ${
                    ur.monitorsDown > 0
                      ? 'text-red-600'
                      : ur.monitorsPaused > 0
                      ? 'text-amber-700'
                      : 'text-[#1B7F4B]'
                  }`}
                >
                  {ur.statusHeadline}
                </span>
              )}
            </div>

            {!ur.configured ? (
              <p className="text-xs text-slate-500">
                External uptime monitoring is not configured. Add your read-only{' '}
                <code className="text-slate-700 font-semibold">UPTIMEROBOT_API_KEY</code> in
                Cloudflare Worker secrets to see live per-monitor uptime and downtime logs.
              </p>
            ) : !ur.available ? (
              <p className="text-xs text-amber-800 bg-amber-50/70 rounded-lg px-3 py-2.5">
                UptimeRobot feed is temporarily unavailable ({ur.error || 'request timed out'}).
                All local health metrics below remain active.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="divide-y divide-gray-100 border-t border-gray-100">
                  {ur.monitors.map((m) => (
                    <div
                      key={m.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{m.friendlyName}</span>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                              m.statusLabel === 'UP'
                                ? 'bg-emerald-50 text-[#1B7F4B]'
                                : m.statusLabel === 'DOWN'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {m.statusLabel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 truncate">{m.displayUrl || m.url}</p>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums shrink-0">
                        <span>
                          24h:{' '}
                          <strong className="text-slate-900">
                            {m.uptime24hPercent !== null ? `${m.uptime24hPercent}%` : '—'}
                          </strong>
                        </span>
                        <span>
                          7d:{' '}
                          <strong className="text-slate-900">
                            {m.uptime7dPercent !== null ? `${m.uptime7dPercent}%` : '—'}
                          </strong>
                        </span>
                        <span>
                          Ping:{' '}
                          <strong className="text-slate-900">
                            {m.avgResponseTimeMs !== null ? `${m.avgResponseTimeMs} ms` : '—'}
                          </strong>
                          {m.latestResponseTimeMs !== null &&
                            m.latestResponseTimeMs !== m.avgResponseTimeMs && (
                              <span className="text-slate-400">
                                {' '}
                                (latest {m.latestResponseTimeMs} ms)
                              </span>
                            )}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {ur.downtimeIncidents24h.length > 0 ? (
                  <div className="border-l-2 border-red-500 bg-red-50/50 pl-3.5 pr-3 py-2.5 space-y-2">
                    <p className="text-xs font-bold text-red-800">
                      Downtime Incidents (Last 24 Hours)
                    </p>
                    <div className="divide-y divide-red-100 text-xs">
                      {ur.downtimeIncidents24h.map((inc, idx) => (
                        <div
                          key={`${inc.monitorId}-${idx}`}
                          className="py-1.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                        >
                          <div className="text-red-950">
                            <span className="font-bold">{inc.monitorName}</span>
                            <span className="text-red-700"> · {inc.reason}</span>
                          </div>
                          <div className="text-red-800 tabular-nums shrink-0">
                            {inc.startedAtPkt} · <strong>{inc.durationLabel}</strong>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#1B7F4B] font-medium">
                    No downtime incidents recorded in the last 24 hours.
                  </p>
                )}
              </div>
            )}
          </section>

          {/* 3. Website Speed & API Performance */}
          <section className="space-y-4 border-t border-gray-100 pt-6">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Gauge className="h-4 w-4 text-[#1B7F4B] shrink-0" />
              <span>Website Speed &amp; API Performance</span>
            </h3>

            <div className="divide-y divide-gray-100 text-xs">
              <div className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3">
                <span className="text-slate-500">Customer Page Load</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {perf.avgPageLoadSec !== null
                    ? `${perf.avgPageLoadSec.toFixed(2)}s (${perf.pageLoadSamples} sessions)`
                    : 'No browser samples yet'}
                </span>
              </div>

              <div className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3">
                <span className="text-slate-500">Storefront / Customer API</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {perf.storefrontAvgApiMs !== null
                    ? `${perf.storefrontAvgApiMs} ms (${perf.storefrontApiSamples} calls)`
                    : 'No storefront calls yet'}
                </span>
              </div>

              <div className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3">
                <span className="text-slate-500">Admin API (excludes Watchdog &amp; Backups)</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {perf.adminAvgApiMs !== null
                    ? `${perf.adminAvgApiMs} ms (${perf.adminApiSamples} calls)`
                    : 'No admin calls yet'}
                </span>
              </div>

              <div className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3">
                <span className="text-slate-500">Peak / Slowest API Response Today</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {perf.peakApiMs !== null ? `${perf.peakApiMs} ms` : '—'}
                </span>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Top 3 Slowest Endpoints Today
              </p>
              {perf.slowestEndpoints.length === 0 ? (
                <p className="text-xs text-slate-500">No endpoint latency samples recorded yet today.</p>
              ) : (
                <div className="divide-y divide-gray-100 text-xs">
                  {perf.slowestEndpoints.map((ep) => (
                    <div
                      key={ep.route}
                      className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <code className="text-[11px] font-semibold text-slate-900 break-all">
                          {ep.route}
                        </code>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            ep.scope === 'admin'
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-emerald-50 text-[#1B7F4B]'
                          }`}
                        >
                          {ep.scope}
                        </span>
                      </div>
                      <span className="text-slate-600 tabular-nums shrink-0">
                        avg <strong className="text-slate-900">{ep.avgMs} ms</strong> · peak{' '}
                        {ep.maxMs} ms · {ep.calls} {ep.calls === 1 ? 'call' : 'calls'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 4. Errors & Rate Limits */}
          <section className="space-y-3 border-t border-gray-100 pt-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <AlertOctagon className="h-4 w-4 text-[#1B7F4B] shrink-0" />
                <span>Errors &amp; Rate Limits</span>
              </h3>
              <div className="flex items-center gap-3 text-xs tabular-nums">
                <span className="text-slate-500">
                  500 Errors:{' '}
                  <strong className={errs.server500Count > 0 ? 'text-red-600' : 'text-[#1B7F4B]'}>
                    {errs.server500Count}
                  </strong>
                </span>
                <span className="text-slate-500">
                  429 Blocks:{' '}
                  <strong className={errs.rateLimitBlocks > 0 ? 'text-amber-700' : 'text-slate-900'}>
                    {errs.rateLimitBlocks}
                  </strong>
                </span>
              </div>
            </div>

            {errs.recentEvents.length === 0 ? (
              <p className="text-xs text-[#1B7F4B] font-medium">
                No server errors or blocks recorded today.
              </p>
            ) : (
              <div className="divide-y divide-gray-100 text-xs">
                {errs.recentEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="py-2.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-4"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                            ev.httpStatus === 500
                              ? 'bg-red-50 text-red-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          HTTP {ev.httpStatus}
                        </span>
                        <code className="text-[11px] font-semibold text-slate-900 break-all">
                          {ev.normalizedRoute}
                        </code>
                      </div>
                      <p className="text-slate-600 break-words">{ev.message}</p>
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                      {ev.timePkt}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 5. Security & Admin Access */}
          <section className="space-y-4 border-t border-gray-100 pt-6">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              {sec.adminLockoutCountToday > 0 || sec.failedAdminLoginsToday.length > 0 ? (
                <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-[#1B7F4B] shrink-0" />
              )}
              <span>Security &amp; Admin Access</span>
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 py-2 border-y border-gray-100 text-xs">
              <div>
                <p className="text-[11px] text-slate-400 font-semibold">Admin Logins</p>
                <p className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {sec.adminLoginsToday.length}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-semibold">Failed Admin Attempts</p>
                <p
                  className={`text-sm font-extrabold tabular-nums ${
                    sec.failedAdminLoginsToday.length > 0 ? 'text-amber-700' : 'text-[#1B7F4B]'
                  }`}
                >
                  {sec.failedAdminLoginsToday.length}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-semibold">Lockouts (Admin / Cust)</p>
                <p
                  className={`text-sm font-extrabold tabular-nums ${
                    sec.adminLockoutCountToday > 0 ? 'text-red-600' : 'text-slate-900'
                  }`}
                >
                  {sec.adminLockoutCountToday} / {sec.customerLockoutCountToday}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-400 font-semibold">Password / OTP Resets</p>
                <p className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {sec.passwordResetRequestsCountToday}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Admin Sign-ins Today
                </p>
                {sec.adminLoginsToday.length === 0 ? (
                  <p className="text-slate-500">No admin sign-ins recorded today.</p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {sec.adminLoginsToday.map((ev) => (
                      <div
                        key={ev.id}
                        className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3"
                      >
                        <div className="text-slate-800 break-words">
                          <strong className="text-slate-900">{ev.username || 'admin'}</strong> ·{' '}
                          <code className="text-[11px] text-slate-600">{ev.ip || '—'}</code>{' '}
                          <span className="text-slate-400">({ev.geo || 'Unknown'})</span>
                        </div>
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {ev.timePkt}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Failed Admin Attempts &amp; Lockouts
                </p>
                {sec.failedAdminLoginsToday.length === 0 && sec.accountLockoutsToday.length === 0 ? (
                  <p className="text-[#1B7F4B] font-medium">
                    Zero failed admin login attempts or lockouts today.
                  </p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {sec.accountLockoutsToday.map((ev) => (
                      <div
                        key={ev.id}
                        className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3 text-red-700"
                      >
                        <div className="break-words">
                          <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-extrabold uppercase me-1.5">
                            {ev.eventType === 'admin_lockout' ? 'Admin Lockout' : 'Customer Lockout'}
                          </span>
                          <strong>{ev.username || 'unknown'}</strong> ·{' '}
                          <code className="text-[11px]">{ev.ip || '—'}</code> ({ev.geo || 'Unknown'})
                        </div>
                        <span className="text-[11px] text-red-400 tabular-nums shrink-0">
                          {ev.timePkt}
                        </span>
                      </div>
                    ))}
                    {sec.failedAdminLoginsToday.map((ev) => (
                      <div
                        key={ev.id}
                        className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3 text-amber-900"
                      >
                        <div className="break-words">
                          Tried <strong>{ev.username || 'unknown'}</strong> ·{' '}
                          <code className="text-[11px]">{ev.ip || '—'}</code> ({ev.geo || 'Unknown'})
                        </div>
                        <span className="text-[11px] text-amber-600 tabular-nums shrink-0">
                          {ev.timePkt}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 6. Traffic & Storefront Interest (Zero Sales / Money) */}
          <section className="space-y-4 border-t border-gray-100 pt-6">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Eye className="h-4 w-4 text-[#1B7F4B] shrink-0" />
              <span>Traffic &amp; Storefront Interest</span>
            </h3>

            <div className="divide-y divide-gray-100 text-xs">
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="text-slate-500">Unique Visitors Today (Salted Dedup)</span>
                <span className="font-bold text-slate-900 tabular-nums shrink-0">
                  {traffic.uniqueVisitorsToday}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="text-slate-500">Storefront Page Views Today</span>
                <span className="font-bold text-slate-900 tabular-nums shrink-0">
                  {traffic.pageViewsToday}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="text-slate-500">New Customer Signups Today</span>
                <span className="font-bold text-slate-900 tabular-nums shrink-0">
                  {traffic.newSignupsToday}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs pt-1">
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Top 5 Most-Viewed Items Today
                </p>
                {traffic.topViewedToday.length === 0 ? (
                  <p className="text-slate-500">No product view beacons recorded today.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {traffic.topViewedToday.map((it) => (
                      <span
                        key={it.productId}
                        className="rounded-md bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-slate-800 tabular-nums"
                      >
                        {it.nameEn} · <strong>{it.views}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Out-of-Stock Storefront Items ({traffic.outOfStockCount})
                </p>
                {traffic.outOfStockItems.length === 0 ? (
                  <p className="text-[#1B7F4B] font-medium">All storefront items are currently in stock.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {traffic.outOfStockItems.map((it) => (
                      <span
                        key={it.productId}
                        className="rounded-md bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800"
                      >
                        {it.nameEn}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* 7. 7-Day Health History */}
          <section className="space-y-3 border-t border-gray-100 pt-6">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-[#1B7F4B] shrink-0" />
              <span>7-Day Health History</span>
            </h3>

            <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
              <table className="w-full text-xs text-left border-collapse min-w-[560px]">
                <thead>
                  <tr className="border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 px-2 text-right">Visitors</th>
                    <th className="py-2 px-2 text-right">Load</th>
                    <th className="py-2 px-2 text-right">API Avg</th>
                    <th className="py-2 px-2 text-right">500s</th>
                    <th className="py-2 px-2 text-right">429s</th>
                    <th className="py-2 px-2 text-right">Failed Logins</th>
                    <th className="py-2 pl-2 text-right">Lockouts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 tabular-nums">
                  {report.last7Days.map((row) => {
                    const isToday = row.dateKey === report.dateKey;
                    return (
                      <tr key={row.dateKey} className={isToday ? 'bg-emerald-50/40 font-semibold' : ''}>
                        <td className="py-2.5 pr-3 text-slate-900 whitespace-nowrap">
                          {formatShortDate(row.dateKey)}
                          {isToday && (
                            <span className="ms-1.5 text-[10px] font-extrabold text-[#1B7F4B]">
                              TODAY
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700">
                          {row.uniqueVisitors}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700">
                          {row.avgPageLoadSec !== null ? `${row.avgPageLoadSec.toFixed(2)}s` : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700">
                          {row.avgApiResponseMs !== null ? `${row.avgApiResponseMs} ms` : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right ${
                            row.server500Count > 0 ? 'text-red-600 font-bold' : 'text-slate-600'
                          }`}
                        >
                          {row.server500Count}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right ${
                            row.rateLimitBlocks > 0 ? 'text-amber-700 font-bold' : 'text-slate-600'
                          }`}
                        >
                          {row.rateLimitBlocks}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right ${
                            row.failedAdminLogins > 0 ? 'text-amber-700 font-bold' : 'text-slate-600'
                          }`}
                        >
                          {row.failedAdminLogins}
                        </td>
                        <td
                          className={`py-2.5 pl-2 text-right ${
                            row.lockoutsCount > 0 ? 'text-red-600 font-bold' : 'text-slate-600'
                          }`}
                        >
                          {row.lockoutsCount}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-1">
              <Activity className="h-3.5 w-3.5 shrink-0" />
              <span>
                Strictly read-only health telemetry · Zero passwords, JWTs, OTPs, or raw visitor IPs stored.
              </span>
            </p>
          </section>
        </>
      )}
    </div>
  );
};
