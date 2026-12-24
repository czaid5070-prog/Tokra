// Strictly Read-Only Admin "Site Health & Security" Tab (Live Today A-to-Z Watchdog Report,
// UptimeRobot External Stats, 7-Day Summaries, and Manual "Send 8 PM Report Now" Test Trigger)
import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Globe,
  Lock,
  Mail,
  MessageSquare,
  Package,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError, fetchWatchdogReport, sendWatchdogReportNow } from '../../lib/apiService';
import type { WatchdogDispatchStatus, WatchdogReportPayload } from '../../types';
import { formatRs, formatShortDate } from '../../utils/labels';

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
      <div className="bg-white px-4 sm:px-6 py-10 space-y-4 animate-pulse">
        <div className="h-14 bg-gray-100 rounded-xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="h-20 bg-gray-100 rounded-xl" />
          <div className="h-20 bg-gray-100 rounded-xl" />
          <div className="h-20 bg-gray-100 rounded-xl" />
          <div className="h-20 bg-gray-100 rounded-xl" />
        </div>
        <div className="h-52 bg-gray-100 rounded-xl" />
      </div>
    );
  }

  const a = report?.ordersAndSales;
  const b = report?.khataAndCashFlow;
  const c = report?.productsAndInventory;
  const d = report?.customersAndTraffic;
  const e = report?.riderActivity;
  const f = report?.speedUptimeAndHealth;
  const g = report?.securityAndLogins;
  const ur = f?.uptimeRobot;

  return (
    <div className="bg-white px-4 sm:px-6 py-4 pb-12 space-y-6">
      {/* Header + Channel Status Badges + Refresh & "Send 8 PM Report Now" */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-gray-100">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900">
              Site Health, Business &amp; Security Watchdog
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-[#1B7F4B]">
              <Lock className="h-3 w-3" />
              Read-Only
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Auto-dispatched daily at <strong>8:00 PM PKT</strong> · Snapshot:{' '}
            <span className="font-semibold text-slate-700">{report?.generatedAtPkt || '—'}</span>
          </p>

          {report && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                  report.channels.emailConfigured
                    ? 'bg-emerald-50 text-[#1B7F4B]'
                    : 'bg-gray-100 text-slate-500'
                }`}
              >
                <Mail className="h-3 w-3" />
                {report.channels.emailConfigured
                  ? `Email: ${report.channels.emailRecipientMasked || 'Configured'}`
                  : 'Brevo Email Not Configured'}
              </span>

              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                  report.channels.discordConfigured
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'bg-gray-100 text-slate-500'
                }`}
              >
                <MessageSquare className="h-3 w-3" />
                {report.channels.discordConfigured ? 'Discord Webhook Active' : 'Discord Optional'}
              </span>

              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                  !ur?.configured
                    ? 'bg-gray-100 text-slate-500'
                    : ur.overallStatus === 'up'
                    ? 'bg-emerald-50 text-[#1B7F4B]'
                    : ur.overallStatus === 'down'
                    ? 'bg-red-50 text-red-700'
                    : 'bg-amber-50 text-amber-800'
                }`}
              >
                <Globe className="h-3 w-3" />
                {!ur?.configured
                  ? 'UptimeRobot Optional'
                  : !ur.available
                  ? 'UptimeRobot Unavailable'
                  : `UptimeRobot: ${ur.overallStatus.toUpperCase()}`}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing || sendingNow}
            onClick={() => void loadReport(true)}
            className="min-h-[38px] px-3 rounded-lg bg-gray-100 hover:bg-gray-200 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            disabled={sendingNow}
            onClick={() => void handleSendReportNow()}
            className="min-h-[38px] px-3.5 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{sendingNow ? 'Sending Report...' : 'Send 8 PM Report Now'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold text-red-700"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="p-1 rounded hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {sendResult && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs text-slate-800">
          <div className="space-y-0.5">
            <p className="font-extrabold text-[#1B7F4B] inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Daily Report Dispatch Completed</span>
            </p>
            <p className="text-slate-600">
              Email:{' '}
              <strong>
                {!sendResult.emailConfigured
                  ? 'Not configured (set BREVO_API_KEY + BREVO_FROM_EMAIL)'
                  : sendResult.emailSent
                  ? `Sent to ${sendResult.emailRecipientMasked || 'admin'}`
                  : `Failed (${sendResult.emailError || 'error'})`}
              </strong>{' '}
              · Discord:{' '}
              <strong>
                {!sendResult.discordConfigured
                  ? 'Not configured (optional DISCORD_WEBHOOK_URL)'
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
            className="p-1 rounded hover:bg-emerald-100 text-slate-500"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {report && a && b && c && d && e && f && g && (
        <>
          {/* Top 4 KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-gray-50 p-3.5 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Today Net Revenue
              </p>
              <p className="text-lg font-extrabold text-[#1B7F4B] tabular-nums">
                {formatRs(a.netRevenue)}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {a.totalOrders} orders ({a.deliveredCount} delivered)
              </p>
            </div>

            <div className="rounded-xl bg-gray-50 p-3.5 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Traffic &amp; Load Speed
              </p>
              <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                {d.uniqueVisitorsToday} visitors
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {d.pageViewsToday} views · Load:{' '}
                {f.avgPageLoadSec !== null ? `${f.avgPageLoadSec.toFixed(2)}s` : '—'}
              </p>
            </div>

            <div className="rounded-xl bg-gray-50 p-3.5 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Uptime &amp; API Latency
              </p>
              <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                {ur?.available && ur.uptime24hPercent !== null
                  ? `${ur.uptime24hPercent}%`
                  : f.avgApiResponseMs !== null
                  ? `${f.avgApiResponseMs} ms`
                  : 'Healthy'}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                API: {f.avgApiResponseMs !== null ? `${f.avgApiResponseMs} ms` : '—'} · 500s:{' '}
                <span className={f.server500Count > 0 ? 'text-red-600 font-bold' : ''}>
                  {f.server500Count}
                </span>
              </p>
            </div>

            <div className="rounded-xl bg-gray-50 p-3.5 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Admin Security Today
              </p>
              <p
                className={`text-lg font-extrabold tabular-nums ${
                  g.adminLockoutCountToday > 0 || g.failedAdminLoginsToday.length > 0
                    ? 'text-amber-700'
                    : 'text-[#1B7F4B]'
                }`}
              >
                {g.failedAdminLoginsToday.length} failed · {g.adminLockoutCountToday} lockouts
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums">
                {g.adminLoginsToday.length} admin logins · {f.rateLimitBlocks} 429 blocks
              </p>
            </div>
          </div>

          {/* A & B: Orders/Sales + Khata/Cash Flow */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2">
            {/* Section A */}
            <section className="space-y-2.5 border-t border-gray-100 pt-4">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <ShoppingBag className="h-4 w-4 text-[#1B7F4B]" />
                <span>A. Orders &amp; Sales Today ({report.dateKey})</span>
              </h3>
              <div className="divide-y divide-gray-100 text-xs">
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">Total Orders Placed</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {a.totalOrders} (Delivered: {a.deliveredCount}, Pending/Confirmed:{' '}
                    {a.pendingConfirmedCount})
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">Cancelled / Failed</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    Cancelled: {a.cancelledCount} ·{' '}
                    <span className={a.failedCount > 0 ? 'text-red-600' : ''}>
                      Failed: {a.failedCount}
                    </span>
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">
                    Online Sales (Avg Order: {formatRs(a.averageOrderValue)})
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatRs(a.onlineSalesTotal)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">Offline Shop &amp; Mandi Sales</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatRs(a.offlineMandiSalesTotal)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">Refunds Total</span>
                  <span className="font-bold text-red-600 tabular-nums">
                    -{formatRs(a.refundsTotal)}
                  </span>
                </div>
                <div className="py-2 flex justify-between text-sm">
                  <span className="font-extrabold text-slate-900">Net Revenue Today</span>
                  <span className="font-extrabold text-[#1B7F4B] tabular-nums">
                    {formatRs(a.netRevenue)}
                  </span>
                </div>
              </div>

              {a.failedOrders.length > 0 && (
                <div className="rounded-xl bg-red-50/80 p-3 space-y-1 text-xs text-red-900">
                  <p className="font-bold">Failed Delivery Reasons Today:</p>
                  {a.failedOrders.map((fo) => (
                    <p key={fo.orderNumber}>
                      <strong>#{fo.orderNumber}</strong> ({fo.customerName} · Rider: {fo.riderName}):{' '}
                      {fo.reason}
                    </p>
                  ))}
                </div>
              )}
            </section>

            {/* Section B */}
            <section className="space-y-2.5 border-t border-gray-100 pt-4">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Wallet className="h-4 w-4 text-[#1B7F4B]" />
                <span>B. Khata &amp; Cash Flow Today</span>
              </h3>
              <div className="divide-y divide-gray-100 text-xs">
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">Cash In (Galla Today)</span>
                  <span className="font-bold text-[#1B7F4B] tabular-nums">
                    {formatRs(b.cashInGallaToday)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">Bank / Online In Today</span>
                  <span className="font-bold text-[#1B7F4B] tabular-nums">
                    {formatRs(b.bankOnlineInToday)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">Total Expenses Today</span>
                  <span className="font-bold text-red-600 tabular-nums">
                    {formatRs(b.totalExpensesToday)}
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">
                    Stock Purchases / Bills ({b.stockBillsCountToday})
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {formatRs(b.stockPurchasesTotalToday)} (Paid:{' '}
                    {formatRs(b.stockPurchasesPaidToday)})
                  </span>
                </div>
                <div className="py-2 flex justify-between">
                  <span className="text-slate-600">New Udhaar Given / Vasooli</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    Given: {formatRs(b.newUdhaarGivenToday)} · Vasooli:{' '}
                    {formatRs(b.udhaarVasooliToday)}
                  </span>
                </div>
                <div className="py-2 flex justify-between text-sm">
                  <span className="font-extrabold text-slate-900">Live Wallet Snapshot</span>
                  <span className="font-extrabold text-[#1B7F4B] tabular-nums">
                    Galla: {formatRs(b.liveCashInHand)} · Bank: {formatRs(b.liveBankBalance)}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* C & D: Products/Inventory + Customers/Traffic */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Section C */}
            <section className="space-y-3 border-t border-gray-100 pt-4">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Package className="h-4 w-4 text-[#1B7F4B]" />
                <span>C. Products &amp; Inventory Alerts</span>
              </h3>

              <div className="space-y-1.5 text-xs">
                <p className="font-bold text-slate-700">Top 5 Best-Selling Items Today</p>
                {c.topSellingToday.length === 0 ? (
                  <p className="text-slate-400">No items sold yet today.</p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {c.topSellingToday.map((it, i) => (
                      <div key={it.productId} className="py-1.5 flex justify-between">
                        <span className="text-slate-800 font-medium">
                          {i + 1}. {it.nameEn}{' '}
                          <span className="text-slate-500">
                            ({it.qtySold} {it.unit})
                          </span>
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatRs(it.revenue)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 text-xs pt-1">
                <p className="font-bold text-slate-700">Top 5 Most-Viewed Items Today</p>
                {c.topViewedToday.length === 0 ? (
                  <p className="text-slate-400">No storefront view beacons recorded today.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {c.topViewedToday.map((it) => (
                      <span
                        key={it.productId}
                        className="rounded-lg bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-slate-800 tabular-nums"
                      >
                        {it.nameEn}: <strong>{it.views}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 text-xs pt-1">
                <p className="font-bold text-slate-700">
                  Low Stock / Out-of-Stock Alerts ({c.stockAlerts.length})
                </p>
                {c.stockAlerts.length === 0 ? (
                  <p className="text-[#1B7F4B] font-semibold">All catalog items are stocked.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {c.stockAlerts.map((al) => (
                      <span
                        key={al.productId}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          al.alertKind === 'out_of_stock'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {al.nameEn}:{' '}
                        {al.alertKind === 'out_of_stock'
                          ? 'OUT OF STOCK'
                          : `Low (${al.stockQty} ${al.unit})`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Section D & E */}
            <div className="space-y-5">
              <section className="space-y-2.5 border-t border-gray-100 pt-4">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Users className="h-4 w-4 text-[#1B7F4B]" />
                  <span>D. Customers &amp; Website Traffic</span>
                </h3>
                <div className="divide-y divide-gray-100 text-xs">
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Unique Visitors Today (Salted Dedup)</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {d.uniqueVisitorsToday}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Total Storefront Page Views</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {d.pageViewsToday}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">New Customer Account Signups Today</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {d.newSignupsToday}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-slate-600">Returning/Account vs. Guest Orders</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      Account: {d.returningAccountOrdersToday} (Repeat: {d.repeatBuyerOrdersToday}) ·
                      Guest: {d.guestOrdersToday}
                    </span>
                  </div>
                </div>
              </section>

              <section className="space-y-2.5 border-t border-gray-100 pt-4">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Truck className="h-4 w-4 text-[#1B7F4B]" />
                  <span>E. Rider Activity &amp; Pending Settlements</span>
                </h3>
                <div className="flex items-center justify-between rounded-lg bg-amber-50/70 px-3 py-2 text-xs">
                  <span className="font-semibold text-amber-950">
                    Total Unsettled Rider Cash Pending
                  </span>
                  <span className="font-extrabold text-amber-900 tabular-nums">
                    {formatRs(e.totalUnsettledCashPending)}
                  </span>
                </div>
                {e.riders.length === 0 ? (
                  <p className="text-xs text-slate-400">No riders configured yet.</p>
                ) : (
                  <div className="divide-y divide-gray-100 text-xs">
                    {e.riders.map((r) => (
                      <div key={r.riderId} className="py-2 flex flex-wrap justify-between gap-2">
                        <span className="font-bold text-slate-800">{r.riderName}</span>
                        <span className="text-slate-600 tabular-nums">
                          Delivered: <strong>{r.deliveriesCompletedToday}</strong> · Failed:{' '}
                          <strong className={r.failedDeliveriesToday > 0 ? 'text-red-600' : ''}>
                            {r.failedDeliveriesToday}
                          </strong>{' '}
                          · Cash Today: <strong>{formatRs(r.cashCollectedToday)}</strong> ·
                          Unsettled: <strong>{formatRs(r.unsettledCashPending)}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>

          {/* F: Website Speed, UptimeRobot & Server Health */}
          <section className="space-y-3 border-t border-gray-100 pt-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-[#1B7F4B]" />
              <span>F. Website Speed, UptimeRobot &amp; Server Health</span>
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg bg-gray-50 p-3">
                <span className="text-slate-500 block">Avg Page Load Time</span>
                <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {f.avgPageLoadSec !== null ? `${f.avgPageLoadSec.toFixed(2)}s` : 'No samples'}
                </span>
                <span className="text-[11px] text-slate-400 block">
                  {f.pageLoadSamples} sessions
                </span>
              </div>

              <div className="rounded-lg bg-gray-50 p-3">
                <span className="text-slate-500 block">Avg API Latency</span>
                <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {f.avgApiResponseMs !== null ? `${f.avgApiResponseMs} ms` : 'No samples'}
                </span>
                <span className="text-[11px] text-slate-400 block">{f.apiSamples} calls</span>
              </div>

              <div className="rounded-lg bg-gray-50 p-3">
                <span className="text-slate-500 block">Server 500 Errors</span>
                <span
                  className={`text-sm font-extrabold tabular-nums ${
                    f.server500Count > 0 ? 'text-red-600' : 'text-[#1B7F4B]'
                  }`}
                >
                  {f.server500Count}
                </span>
                <span className="text-[11px] text-slate-400 block">Emergency alert &ge; 5/10m</span>
              </div>

              <div className="rounded-lg bg-gray-50 p-3">
                <span className="text-slate-500 block">Rate-Limit Blocks (429)</span>
                <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {f.rateLimitBlocks}
                </span>
                <span className="text-[11px] text-slate-400 block">Abuse / flood protection</span>
              </div>
            </div>

            {ur && ur.configured && (
              <div className="rounded-xl border border-gray-100 p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-[#1B7F4B]" />
                    <span>UptimeRobot External Monitors</span>
                  </span>
                  {ur.available ? (
                    <span className="text-slate-600 tabular-nums">
                      24h Uptime: <strong>{ur.uptime24hPercent ?? '—'}%</strong> · 7d Uptime:{' '}
                      <strong>{ur.uptime7dPercent ?? '—'}%</strong> · Avg Ping:{' '}
                      <strong>{ur.avgPingMs !== null ? `${ur.avgPingMs} ms` : '—'}</strong>
                    </span>
                  ) : (
                    <span className="text-amber-700 font-semibold">
                      {ur.error || 'UptimeRobot temporarily unavailable'}
                    </span>
                  )}
                </div>

                {ur.monitors.length > 0 && (
                  <div className="divide-y divide-gray-100">
                    {ur.monitors.map((m) => (
                      <div key={m.id} className="py-1.5 flex flex-wrap justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          {m.friendlyName}{' '}
                          <span
                            className={`ms-1 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              m.status === 'up'
                                ? 'bg-emerald-50 text-[#1B7F4B]'
                                : m.status === 'down'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {m.status}
                          </span>
                        </span>
                        <span className="text-slate-600 tabular-nums">
                          24h: {m.uptime24hPercent ?? '—'}% · 7d: {m.uptime7dPercent ?? '—'}% ·
                          Ping: {m.avgResponseTimeMs !== null ? `${m.avgResponseTimeMs} ms` : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {ur.downtimeIncidentsToday.length > 0 && (
                  <div className="rounded-lg bg-red-50 p-2.5 text-red-800 space-y-1">
                    <p className="font-bold">Downtime Incidents Today:</p>
                    {ur.downtimeIncidentsToday.map((inc, idx) => (
                      <p key={`${inc.monitorName}-${idx}`}>
                        • {inc.monitorName} at {inc.startedAtPkt} ({inc.durationSec}s) —{' '}
                        {inc.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* G: Security & Admin Logins Today */}
          <section className="space-y-3 border-t border-gray-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                {g.failedAdminLoginsToday.length > 0 || g.adminLockoutCountToday > 0 ? (
                  <ShieldAlert className="h-4 w-4 text-amber-600" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-[#1B7F4B]" />
                )}
                <span>G. Security &amp; Admin Logins Today</span>
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">
                Lockouts: <strong>{g.adminLockoutCountToday}</strong> admin /{' '}
                <strong>{g.customerLockoutCountToday}</strong> customer · Password/OTP Resets:{' '}
                <strong>{g.passwordResetRequestsCountToday}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="rounded-xl bg-gray-50/70 p-3 space-y-1.5">
                <p className="font-bold text-slate-800">
                  Admin Successful Logins ({g.adminLoginsToday.length})
                </p>
                {g.adminLoginsToday.length === 0 ? (
                  <p className="text-slate-400">No admin logins recorded today.</p>
                ) : (
                  <div className="divide-y divide-gray-200/60">
                    {g.adminLoginsToday.map((ev) => (
                      <div key={ev.id} className="py-1.5 flex flex-wrap justify-between gap-1">
                        <span className="font-semibold text-slate-800">
                          {ev.username}{' '}
                          <span className="font-normal text-slate-500">· {ev.geo}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-600">
                          {ev.ip} · {ev.timePkt}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-gray-50/70 p-3 space-y-1.5">
                <p className="font-bold text-slate-800">
                  Failed Admin Login Attempts ({g.failedAdminLoginsToday.length})
                </p>
                {g.failedAdminLoginsToday.length === 0 ? (
                  <p className="text-[#1B7F4B] font-semibold">
                    0 failed admin login attempts today.
                  </p>
                ) : (
                  <div className="divide-y divide-gray-200/60">
                    {g.failedAdminLoginsToday.map((ev) => (
                      <div key={ev.id} className="py-1.5 space-y-0.5 text-red-700">
                        <div className="flex flex-wrap justify-between gap-1">
                          <span className="font-bold">
                            {ev.username} ({ev.geo})
                          </span>
                          <span className="font-mono text-[11px]">
                            {ev.ip} · {ev.timePkt}
                          </span>
                        </div>
                        {ev.details && <p className="text-[11px] text-red-600">{ev.details}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Last 7 Days Daily Summaries Table */}
          <section className="space-y-3 border-t border-gray-100 pt-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-[#1B7F4B]" />
              <span>Last 7 Days Business, Traffic &amp; Security History</span>
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-gray-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pe-3">Date</th>
                    <th className="py-2 px-2 text-right">Orders</th>
                    <th className="py-2 px-2 text-right">Net Revenue</th>
                    <th className="py-2 px-2 text-right">Expenses</th>
                    <th className="py-2 px-2 text-right">Visitors / Views</th>
                    <th className="py-2 px-2 text-right">Load / API</th>
                    <th className="py-2 ps-2 text-right">500s / Sec</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 tabular-nums">
                  {report.last7Days.map((day) => (
                    <tr key={day.dateKey} className="hover:bg-gray-50/70">
                      <td className="py-2.5 pe-3 font-bold text-slate-900 whitespace-nowrap">
                        {formatShortDate(day.dateKey)}
                        {day.dateKey === report.dateKey && (
                          <span className="ms-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#1B7F4B]">
                            Today
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-700">
                        {day.totalOrders}{' '}
                        <span className="text-slate-400">({day.deliveredOrders} del)</span>
                      </td>
                      <td className="py-2.5 px-2 text-right font-bold text-[#1B7F4B]">
                        {formatRs(day.netRevenue)}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-700">
                        {formatRs(day.expensesTotal)}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-700">
                        {day.uniqueVisitors} / {day.pageViews}
                      </td>
                      <td className="py-2.5 px-2 text-right text-slate-600 whitespace-nowrap">
                        {day.avgPageLoadSec !== null ? `${day.avgPageLoadSec.toFixed(2)}s` : '—'} /{' '}
                        {day.avgApiResponseMs !== null ? `${day.avgApiResponseMs}ms` : '—'}
                      </td>
                      <td className="py-2.5 ps-2 text-right whitespace-nowrap">
                        <span className={day.server500Count > 0 ? 'text-red-600 font-bold' : 'text-slate-600'}>
                          {day.server500Count} err
                        </span>{' '}
                        ·{' '}
                        <span
                          className={
                            day.failedAdminLogins > 0 || day.lockoutsCount > 0
                              ? 'text-amber-700 font-bold'
                              : 'text-slate-500'
                          }
                        >
                          {day.failedAdminLogins} fail
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
