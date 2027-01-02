// Cleaned & Streamlined Flat Zero-Dabba Settings & Store Controls (Pages 31-32)
// Customers directory has been moved to its own top-level AdminCustomers page (Page 28)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  FileJson,
  KeyRound,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Truck,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  batchDeleteCollection,
  fetchAuditLogs,
  fetchBackupWebhookConfig,
  fetchFullBackupPayload,
  fetchMainAdminAccount,
  resetSupplierBalancesInBatches,
  saveBackupWebhookConfig,
  saveBusinessSettings,
  sendBackupNow,
  updateMainAdminAccount,
} from '../../lib/adminApi';
import { normalizeCategoryAvailability, STOREFRONT_CATEGORIES } from '../../data/seedData';
import type {
  AuditLogEntry,
  BusinessSettings,
  CategoryAvailabilityStatus,
  OnlinePaymentMode,
  StorefrontCategoryKey,
} from '../../types';
import { downloadJson, getTodayDateKey } from '../../utils/calculations';
import { compressImageUpload } from '../../utils/imageCompress';
import { StaffPWAInstallControl } from '../PWAInstallBanner';
import { StaffPushAlertsControl } from '../StaffPushAlertsControl';

interface AdminCustomersSettingsProps {
  settings: BusinessSettings;
  onSettingsSaved: (s: BusinessSettings) => void;
  onDataReset?: () => Promise<void>;
}

interface DangerOption {
  key: string;
  label: string;
  description: string;
  kind: 'collection' | 'resetSupplierBalances';
}

const DANGER_OPTIONS: DangerOption[] = [
  { key: 'orders', label: 'Active Orders', description: 'Today & yesterday orders table', kind: 'collection' },
  { key: 'archivedOrders', label: 'Archived Orders', description: 'Compressed historical order days', kind: 'collection' },
  { key: 'customers', label: 'Customer Accounts & Directory', description: 'Customer profiles & login records', kind: 'collection' },
  { key: 'purchases', label: 'Mandi Purchases', description: 'Wholesale mandi purchase records', kind: 'collection' },
  { key: 'supplierPayments', label: 'Supplier Payments', description: 'Udhaar payments history', kind: 'collection' },
  {
    key: 'resetSupplierBalances',
    label: 'Reset Supplier Udhaar to Rs 0',
    description: 'Keeps supplier names, clears balances',
    kind: 'resetSupplierBalances',
  },
  { key: 'expenses', label: 'Daily Expenses', description: 'Operating expense records', kind: 'collection' },
  { key: 'customerCredit', label: 'Customer Credit / Udhaar', description: 'Customer credit entries', kind: 'collection' },
  {
    key: 'partnerLedgerEntries',
    label: 'Partner Balances & Ledger',
    description: 'Keeps partner profiles, resets running balances & carry-forwards to Rs 0',
    kind: 'collection',
  },
  { key: 'dailySummaries', label: 'Daily Summaries', description: 'Cached daily summary rows', kind: 'collection' },
  { key: 'products', label: 'Items Catalog', description: 'All fruits & vegetables listings', kind: 'collection' },
  { key: 'riders', label: 'Rider Accounts', description: 'All delivery rider accounts', kind: 'collection' },
  { key: 'settings', label: 'Business Settings', description: 'Reset fees, payment & social links', kind: 'collection' },
];

export const AdminCustomersSettings: React.FC<AdminCustomersSettingsProps> = ({
  settings,
  onSettingsSaved,
  onDataReset,
}) => {
  const { refreshAuthRole, updateSessionFromAuth } = useAuth();
  const todayKey = useMemo(() => getTodayDateKey(), []);

  // ---------- Store Settings State (Page 31) ----------
  const [form, setForm] = useState<Omit<BusinessSettings, 'updatedAt'>>({
    businessNameEn: settings.businessNameEn || 'Tokra',
    businessNameUr: settings.businessNameUr || '',
    whatsappNumber: settings.whatsappNumber || '',
    facebookUrl: settings.facebookUrl || '',
    tiktokUrl: settings.tiktokUrl || '',
    deliveryFee: settings.standardDeliveryFee ?? settings.deliveryFee ?? 50,
    standardDeliveryFee: settings.standardDeliveryFee ?? settings.deliveryFee ?? 50,
    freeDeliveryAbove: settings.freeDeliveryAbove ?? 1500,
    minimumOrderAmount: settings.minimumOrderAmount ?? 0,
    urgentDeliveryFee: settings.urgentDeliveryFee ?? 120,
    onlinePaymentEnabled: Boolean(settings.onlinePaymentEnabled),
    onlinePaymentMode: (settings.onlinePaymentMode === 'business' ? 'business' : 'personal') as OnlinePaymentMode,
    onlineAccountName: settings.onlineAccountName || '',
    onlineAccountNumber: settings.onlineAccountNumber || '',
    onlineBusinessName: settings.onlineBusinessName || '',
    onlineQrCode: settings.onlineQrCode || '',
    onlineTillId: settings.onlineTillId || '',
    categoryAvailability: normalizeCategoryAvailability(settings.categoryAvailability),
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [optimizingQr, setOptimizingQr] = useState(false);
  const [qrSizeChip, setQrSizeChip] = useState('');
  const [clearingOnlinePayment, setClearingOnlinePayment] = useState(false);
  const [confirmClearOnlinePayment, setConfirmClearOnlinePayment] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState('');
  const [settingsError, setSettingsError] = useState('');

  useEffect(() => {
    setForm({
      businessNameEn: settings.businessNameEn || 'Tokra',
      businessNameUr: settings.businessNameUr || '',
      whatsappNumber: settings.whatsappNumber || '',
      facebookUrl: settings.facebookUrl || '',
      tiktokUrl: settings.tiktokUrl || '',
      deliveryFee: settings.standardDeliveryFee ?? settings.deliveryFee ?? 50,
      standardDeliveryFee: settings.standardDeliveryFee ?? settings.deliveryFee ?? 50,
      freeDeliveryAbove: settings.freeDeliveryAbove ?? 1500,
      minimumOrderAmount: settings.minimumOrderAmount ?? 0,
      urgentDeliveryFee: settings.urgentDeliveryFee ?? 120,
      onlinePaymentEnabled: Boolean(settings.onlinePaymentEnabled),
      onlinePaymentMode: (settings.onlinePaymentMode === 'business' ? 'business' : 'personal') as OnlinePaymentMode,
      onlineAccountName: settings.onlineAccountName || '',
      onlineAccountNumber: settings.onlineAccountNumber || '',
      onlineBusinessName: settings.onlineBusinessName || '',
      onlineQrCode: settings.onlineQrCode || '',
      onlineTillId: settings.onlineTillId || '',
      categoryAvailability: normalizeCategoryAvailability(settings.categoryAvailability),
    });
  }, [settings]);

  const handleCategoryAvailabilityChange = (
    key: StorefrontCategoryKey,
    status: CategoryAvailabilityStatus
  ) => {
    setForm((prev) => ({
      ...prev,
      categoryAvailability: {
        ...normalizeCategoryAvailability(prev.categoryAvailability),
        [key]: status,
      },
    }));
  };

  // ---------- Admin Security State ----------
  const [adminUsername, setAdminUsername] = useState<string>('admintokra');
  const [recoveryCodesRemaining, setRecoveryCodesRemaining] = useState<number>(8);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [updatingSecurity, setUpdatingSecurity] = useState(false);
  const [regeneratingCodes, setRegeneratingCodes] = useState(false);
  const [securityError, setSecurityError] = useState('');
  const [securitySuccess, setSecuritySuccess] = useState('');
  const [freshRecoveryCodes, setFreshRecoveryCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const loadAdminAccountInfo = useCallback(async () => {
    try {
      const info = await fetchMainAdminAccount();
      setAdminUsername(info.username || 'admintokra');
      if (typeof info.recoveryCodesRemaining === 'number') {
        setRecoveryCodesRemaining(info.recoveryCodesRemaining);
      }
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    void loadAdminAccountInfo();
  }, [loadAdminAccountInfo]);

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError('');
    setSecuritySuccess('');

    if (!currentPassword.trim()) {
      setSecurityError('Please enter your current admin password.');
      return;
    }
    if (newPassword.length < 12) {
      setSecurityError('Admin password must be at least 12 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setSecurityError('New password and confirmation do not match.');
      return;
    }

    setUpdatingSecurity(true);
    try {
      const res = await updateMainAdminAccount({ currentPassword, newPassword });
      if (res.user) {
        updateSessionFromAuth({ user: res.user });
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      if (res.recoveryCodes && res.recoveryCodes.length > 0) {
        setFreshRecoveryCodes(res.recoveryCodes);
        setRecoveryCodesRemaining(res.recoveryCodes.length);
      }
      setSecuritySuccess('Admin password updated and 8 fresh recovery codes generated.');
      await refreshAuthRole();
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Failed to update admin password.');
    } finally {
      setUpdatingSecurity(false);
    }
  };

  const handleRegenerateRecoveryCodes = async () => {
    setSecurityError('');
    setSecuritySuccess('');
    if (!currentPassword.trim()) {
      setSecurityError('Enter your Current Password above first to regenerate 8 recovery codes.');
      return;
    }

    setRegeneratingCodes(true);
    try {
      const res = await updateMainAdminAccount({
        currentPassword,
        regenerateRecoveryCodes: true,
      });
      if (res.user) {
        updateSessionFromAuth({ user: res.user });
      }
      if (res.recoveryCodes && res.recoveryCodes.length > 0) {
        setFreshRecoveryCodes(res.recoveryCodes);
        setRecoveryCodesRemaining(res.recoveryCodes.length);
      }
      setCurrentPassword('');
      setSecuritySuccess('8 new one-time recovery codes generated. Previous codes are now invalid.');
    } catch (err) {
      setSecurityError(err instanceof Error ? err.message : 'Failed to regenerate recovery codes.');
    } finally {
      setRegeneratingCodes(false);
    }
  };

  const handleCopyRecoveryCodes = async () => {
    if (!freshRecoveryCodes || freshRecoveryCodes.length === 0) return;
    const text = [
      `Tokra Admin (${adminUsername}) — 8 One-Time Recovery Codes`,
      `Generated: ${new Date().toLocaleString()}`,
      '',
      ...freshRecoveryCodes.map((c, idx) => `${idx + 1}. ${c}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCodes(true);
      window.setTimeout(() => setCopiedCodes(false), 2500);
    } catch {
      setSecurityError('Clipboard copy blocked — please copy or screenshot the codes manually.');
    }
  };

  // ---------- Activity / Audit Log Viewer (Page 32) ----------
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState<string>('');
  const [loadingAudit, setLoadingAudit] = useState(false);

  const loadAuditLogs = useCallback(async (entityType?: string) => {
    setLoadingAudit(true);
    try {
      const rows = await fetchAuditLogs({ limit: 50, entityType: entityType || undefined });
      setAuditLogs(rows);
    } catch {
      // keep existing rows on transient error
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  useEffect(() => {
    void loadAuditLogs(auditFilter);
  }, [loadAuditLogs, auditFilter]);

  // ---------- Auto-Backup to Gmail / Drive (Page 32) ----------
  const [backupWebhookUrl, setBackupWebhookUrl] = useState<string>('');
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [sendingWebhookBackup, setSendingWebhookBackup] = useState(false);
  const [webhookSuccess, setWebhookSuccess] = useState('');
  const [webhookError, setWebhookError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchBackupWebhookConfig()
      .then((res) => {
        if (!cancelled) setBackupWebhookUrl(res.webhookUrl || '');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveBackupWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setWebhookError('');
    setWebhookSuccess('');
    setSavingWebhook(true);
    try {
      const res = await saveBackupWebhookConfig(backupWebhookUrl.trim());
      setBackupWebhookUrl(res.webhookUrl || '');
      setWebhookSuccess(
        res.webhookUrl
          ? 'Auto-backup webhook URL saved.'
          : 'Auto-backup webhook cleared and disabled.'
      );
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : 'Failed to save backup webhook URL.');
    } finally {
      setSavingWebhook(false);
    }
  };

  const handleSendBackupNow = async () => {
    setWebhookError('');
    setWebhookSuccess('');
    if (!backupWebhookUrl.trim()) {
      setWebhookError('Enter your Google Apps Script Web App URL first.');
      return;
    }
    setSendingWebhookBackup(true);
    try {
      const res = await sendBackupNow(backupWebhookUrl.trim());
      const orderCount = res.summary?.orders ?? 0;
      const custCount = res.summary?.customers ?? 0;
      setWebhookSuccess(
        `Test backup sent (${orderCount} active orders, ${custCount} customers).`
      );
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : 'Failed to send backup to webhook.');
    } finally {
      setSendingWebhookBackup(false);
    }
  };

  // ---------- Danger Zone State (Page 32) ----------
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const [dangerError, setDangerError] = useState('');
  const [selectedDangerKeys, setSelectedDangerKeys] = useState<string[]>([]);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [runningReset, setRunningReset] = useState(false);
  const [resetStatus, setResetStatus] = useState('');

  const handleDownloadFullBackup = async () => {
    setDownloadingBackup(true);
    setBackupNotice('');
    setDangerError('');
    try {
      const backupPayload = await fetchFullBackupPayload();
      const counts = (backupPayload.counts || {}) as Record<string, number>;
      const data = (backupPayload.data || {}) as Record<string, unknown[]>;
      const ordersCount = counts.orders ?? (Array.isArray(data.orders) ? data.orders.length : 0);
      const tableCount = Object.keys(data).length;
      downloadJson(`tokra-full-backup-${todayKey}.json`, backupPayload);
      setBackupNotice(`Full JSON backup downloaded (${tableCount} tables, ${ordersCount} active orders).`);
    } catch (err) {
      setDangerError(err instanceof Error ? err.message : 'Failed to generate full JSON backup.');
    } finally {
      setDownloadingBackup(false);
    }
  };

  const toggleDangerKey = (key: string) => {
    setSelectedDangerKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleRunDangerReset = async () => {
    setDangerError('');
    setResetStatus('');
    if (selectedDangerKeys.length === 0) {
      setDangerError('Select at least one dataset to reset.');
      return;
    }
    if (resetConfirmText.trim() !== 'RESET') {
      setDangerError('Type RESET in all caps to confirm deletion.');
      return;
    }

    setRunningReset(true);
    let totalDeleted = 0;
    const failed: string[] = [];
    try {
      for (const key of selectedDangerKeys) {
        const opt = DANGER_OPTIONS.find((o) => o.key === key);
        if (!opt) continue;
        if (opt.kind === 'resetSupplierBalances') {
          const res = await resetSupplierBalancesInBatches();
          if (res.errorMessage) failed.push(`${opt.label}: ${res.errorMessage}`);
          else totalDeleted += res.updated;
        } else {
          const res = await batchDeleteCollection(opt.key);
          if (res.errorMessage) failed.push(`${opt.label}: ${res.errorMessage}`);
          else totalDeleted += res.deleted;
        }
      }

      if (failed.length > 0) {
        setDangerError(`Completed with errors: ${failed.join(' | ')}`);
      } else {
        setResetStatus(`Selected data cleared cleanly (${totalDeleted} records affected).`);
      }
      setSelectedDangerKeys([]);
      setResetConfirmText('');
      if (onDataReset) await onDataReset();
    } catch (err) {
      setDangerError(err instanceof Error ? err.message : 'Failed during data reset.');
    } finally {
      setRunningReset(false);
    }
  };

  // ---------- Store Settings Save & Clear Online Payment ----------
  const handleQrUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSettingsError('');
    setOptimizingQr(true);
    try {
      const result = await compressImageUpload(file, 'logo');
      if (result.isImage && result.dataUrl) {
        setForm((prev) => ({
          ...prev,
          onlineQrCode: result.dataUrl,
          onlinePaymentEnabled: true,
          onlinePaymentMode: 'business',
        }));
        setQrSizeChip(result.summaryLabel);
      }
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to process QR code image.');
    } finally {
      setOptimizingQr(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSuccess('');
    setSettingsError('');
    try {
      const hasOnlineDetails = Boolean(
        form.onlineAccountNumber.trim() || form.onlineQrCode.trim() || form.onlineTillId.trim()
      );
      const payload: Omit<BusinessSettings, 'updatedAt'> = {
        ...form,
        deliveryFee: Number(form.standardDeliveryFee) || 0,
        standardDeliveryFee: Number(form.standardDeliveryFee) || 0,
        freeDeliveryAbove: Number(form.freeDeliveryAbove) || 0,
        minimumOrderAmount: Math.max(0, Number(form.minimumOrderAmount) || 0),
        urgentDeliveryFee: Number(form.urgentDeliveryFee) || 0,
        onlinePaymentEnabled: form.onlinePaymentEnabled || hasOnlineDetails,
      };
      await saveBusinessSettings(payload);
      onSettingsSaved({ ...payload, updatedAt: new Date().toISOString() });
      setSettingsSuccess('Delivery, payment, and social settings saved.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearOnlinePayment = async () => {
    setClearingOnlinePayment(true);
    setSettingsError('');
    setSettingsSuccess('');
    try {
      const cleared: Omit<BusinessSettings, 'updatedAt'> = {
        ...form,
        onlinePaymentEnabled: false,
        onlineAccountName: '',
        onlineAccountNumber: '',
        onlineBusinessName: '',
        onlineQrCode: '',
        onlineTillId: '',
      };
      await saveBusinessSettings(cleared);
      setForm(cleared);
      onSettingsSaved({ ...cleared, updatedAt: new Date().toISOString() });
      setConfirmClearOnlinePayment(false);
      setSettingsSuccess('Online payment details cleared and disabled.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to clear online payment details.');
    } finally {
      setClearingOnlinePayment(false);
    }
  };

  return (
    <div className="bg-[#F8F6F0] pb-14">
      {/* Header */}
      <div className="pt-4 pb-3 border-b border-[#E4DFD3]">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E7D32]">
          Tokra Admin
        </p>
        <h2 className="text-[20px] sm:text-2xl font-extrabold tracking-tight text-[#1E2420] mt-0.5">
          Settings &amp; Store Controls
        </h2>
      </div>

      {/* Staff-Only App Install & Instant Background Order Alerts */}
      <section className="py-5 border-b border-[#E4DFD3] space-y-4">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D]">
            App &amp; Instant Order Alerts
          </h3>
          <p className="text-xs text-[#5B635D] mt-0.5">
            Install Tokra Admin on your phone or desktop and turn on real-time background alerts.
          </p>
        </div>

        <div className="lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]">
          <div className="pb-4 lg:pb-0 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3]">
            <StaffPushAlertsControl roleLabel="Order Alerts (Push Notifications)" />
          </div>
          <div className="pt-4 lg:pt-0 lg:pl-7">
            <StaffPWAInstallControl variant="row" />
          </div>
        </div>
      </section>

      {/* PART 1 (Page 31): Delivery Fees, Online Payment & Social Links */}
      <form onSubmit={handleSaveSettings} className="divide-y divide-[#E4DFD3]">
        {settingsError && (
          <div className="py-3">
            <div className="border-l-2 border-[#A63A3A] bg-[#F9EFEF] pl-3 py-1.5 text-xs font-semibold text-[#A63A3A]">
              {settingsError}
            </div>
          </div>
        )}
        {settingsSuccess && (
          <div className="py-3">
            <div className="border-l-2 border-[#2E7D32] bg-[#EBF2EC] pl-3 py-1.5 text-xs font-semibold text-[#2E7D32] inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {settingsSuccess}
            </div>
          </div>
        )}

        {/* Desktop 2-Col Split 1: Delivery Fees & Limits (Left) + Online Payment Details (Right) */}
        <div className="lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]">
          {/* 1. Delivery Fees & Limits */}
          <section className="py-5 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3] space-y-4 min-w-0">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
              <Truck className="w-4 h-4 text-[#2E7D32] shrink-0" />
              Delivery Fees &amp; Limits
            </h3>

            <div className="grid grid-cols-2 gap-4">
              <div className="min-w-0">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1 truncate">
                  Standard Fee (Rs)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.standardDeliveryFee}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      standardDeliveryFee: Number(e.target.value),
                      deliveryFee: Number(e.target.value),
                    })
                  }
                  className="flat-input tabular-nums"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1 truncate">
                  Urgent Fee (Rs)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.urgentDeliveryFee}
                  onChange={(e) => setForm({ ...form, urgentDeliveryFee: Number(e.target.value) })}
                  className="flat-input tabular-nums"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1 truncate">
                  Free Above (Rs · 0 off)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.freeDeliveryAbove}
                  onChange={(e) => setForm({ ...form, freeDeliveryAbove: Number(e.target.value) })}
                  className="flat-input tabular-nums"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1 truncate">
                  Min Order (Rs · 0 none)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.minimumOrderAmount}
                  onChange={(e) => setForm({ ...form, minimumOrderAmount: Number(e.target.value) })}
                  className="flat-input tabular-nums"
                />
              </div>
            </div>
          </section>

          {/* 2. Online Payment Details */}
          <section className="py-5 lg:pl-7 space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#2E7D32] shrink-0" />
                Online Payment Details
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1E2420] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={form.onlinePaymentEnabled}
                  onChange={(e) => setForm({ ...form, onlinePaymentEnabled: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#2E7D32]"
                />
                <span>Enabled on Checkout</span>
              </label>
            </div>

            {/* Business Account / Personal Account Pill Toggle */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setForm({ ...form, onlinePaymentMode: 'business' })}
                className={`min-h-[36px] rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
                  form.onlinePaymentMode === 'business'
                    ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                    : 'border border-[#E4DFD3] text-[#5B635D]'
                }`}
              >
                <Building2 className="w-3.5 h-3.5 shrink-0" />
                Business Account
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, onlinePaymentMode: 'personal' })}
                className={`min-h-[36px] rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
                  form.onlinePaymentMode === 'personal'
                    ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                    : 'border border-[#E4DFD3] text-[#5B635D]'
                }`}
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                Personal Account
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="min-w-0">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Account Title
                </label>
                <input
                  type="text"
                  value={form.onlineAccountName}
                  onChange={(e) => setForm({ ...form, onlineAccountName: e.target.value })}
                  placeholder="e.g. Tokra Fresh Enterprises"
                  className="flat-input"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Account Number / IBAN
                </label>
                <input
                  type="text"
                  value={form.onlineAccountNumber}
                  onChange={(e) => setForm({ ...form, onlineAccountNumber: e.target.value })}
                  placeholder="03001234567 or PK..."
                  className="flat-input tabular-nums"
                />
              </div>

              {form.onlinePaymentMode === 'business' && (
                <>
                  <div className="min-w-0">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                      Bank / Merchant Name
                    </label>
                    <input
                      type="text"
                      value={form.onlineBusinessName}
                      onChange={(e) => setForm({ ...form, onlineBusinessName: e.target.value })}
                      placeholder="e.g. Meezan Bank / Raast"
                      className="flat-input"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                      Till ID (Optional)
                    </label>
                    <input
                      type="text"
                      value={form.onlineTillId}
                      onChange={(e) => setForm({ ...form, onlineTillId: e.target.value })}
                      placeholder="e.g. 00123456"
                      className="flat-input tabular-nums"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <label className={`inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#CFC8B8] px-3.5 py-2 text-xs font-semibold text-[#2E7D32] cursor-pointer hover:bg-[#EBF2EC] ${optimizingQr ? 'opacity-60 pointer-events-none' : ''}`}>
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {optimizingQr
                      ? 'Optimizing photo...'
                      : form.onlineQrCode
                      ? 'Replace Payment QR'
                      : 'Upload Payment QR'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={optimizingQr}
                    onChange={handleQrUpload}
                    className="hidden"
                  />
                </label>
                {qrSizeChip && !optimizingQr && (
                  <span
                    data-testid="image-compress-chip"
                    className="inline-flex items-center rounded-full bg-[#EBF2EC] border border-[#2E7D32]/25 px-2.5 py-1 text-[11px] font-semibold text-[#2E7D32] tabular-nums"
                  >
                    {qrSizeChip}
                  </span>
                )}
              </div>

              {confirmClearOnlinePayment ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearingOnlinePayment}
                    onClick={() => void handleClearOnlinePayment()}
                    className="min-h-[34px] px-3.5 rounded-full bg-[#A63A3A] text-[#F8F6F0] text-xs font-bold"
                  >
                    {clearingOnlinePayment ? 'Clearing...' : 'Confirm Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOnlinePayment(false)}
                    className="min-h-[34px] px-3 rounded-full border border-[#E4DFD3] text-xs font-semibold text-[#5B635D]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearOnlinePayment(true)}
                  className="text-xs font-bold text-[#A63A3A] hover:underline"
                >
                  Clear / Disable Online Payment
                </button>
              )}
            </div>
          </section>
        </div>

        {/* 3. Storefront Category Availability (Available / Upcoming) */}
        <section className="py-5 space-y-3.5" data-testid="admin-category-availability-section">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D]">
              Storefront Categories (Available / Upcoming)
            </h3>
            <p className="text-xs text-[#5B635D] mt-0.5">
              Mark categories as Available to show their items on the storefront, or Upcoming to display a Coming Soon page.
            </p>
          </div>

          <div className="divide-y divide-[#E4DFD3] border-y border-[#E4DFD3]">
            {STOREFRONT_CATEGORIES.map((cat) => {
              const currentStatus =
                normalizeCategoryAvailability(form.categoryAvailability)[cat.key];
              const isAvailable = currentStatus === 'available';
              return (
                <div
                  key={cat.key}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#1E2420]">{cat.label}</p>
                    <p className="text-xs text-[#5B635D]">
                      {isAvailable
                        ? 'Live on storefront & daily essentials'
                        : 'Shows Upcoming badge & Coming Soon page'}
                    </p>
                  </div>

                  <div
                    role="group"
                    aria-label={`${cat.label} availability`}
                    className="inline-flex items-center p-0.5 rounded-xl border border-[#E4DFD3] bg-[#F1EDE4] shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => handleCategoryAvailabilityChange(cat.key, 'available')}
                      className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        isAvailable
                          ? 'bg-[#2E7D32] text-[#F8F6F0]'
                          : 'text-[#5B635D] hover:text-[#1E2420]'
                      }`}
                    >
                      Available
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCategoryAvailabilityChange(cat.key, 'upcoming')}
                      className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        !isAvailable
                          ? 'bg-[#1E2420] text-[#F8F6F0]'
                          : 'text-[#5B635D] hover:text-[#1E2420]'
                      }`}
                    >
                      Upcoming
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. Social & WhatsApp Links */}
        <section className="py-5 space-y-4">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
            <Share2 className="w-4 h-4 text-[#2E7D32] shrink-0" />
            Social &amp; WhatsApp Links
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                WhatsApp Number
              </label>
              <input
                type="tel"
                value={form.whatsappNumber}
                onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
                placeholder="923001234567"
                className="flat-input tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Facebook Page URL
              </label>
              <input
                type="url"
                value={form.facebookUrl}
                onChange={(e) => setForm({ ...form, facebookUrl: e.target.value })}
                placeholder="https://facebook.com/..."
                className="flat-input"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                TikTok Account URL
              </label>
              <input
                type="url"
                value={form.tiktokUrl}
                onChange={(e) => setForm({ ...form, tiktokUrl: e.target.value })}
                placeholder="https://tiktok.com/@..."
                className="flat-input"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingSettings || optimizingQr}
            className="w-full min-h-[44px] rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>
              {optimizingQr
                ? 'Optimizing photo...'
                : savingSettings
                ? 'Saving...'
                : 'Save Store, Category & Delivery Settings'}
            </span>
          </button>
        </section>
      </form>

      {/* 4. Admin Security (Page 31) */}
      <section className="py-5 border-t border-[#E4DFD3] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#2E7D32] shrink-0" />
            Admin Security
          </h3>
          <span className="text-xs font-semibold text-[#5B635D]">
            Account: <strong className="text-[#1E2420]">{adminUsername}</strong> ·{' '}
            <strong className="text-[#2E7D32]">{recoveryCodesRemaining}/8 codes</strong>
          </span>
        </div>

        {securityError && (
          <div className="border-l-2 border-[#A63A3A] bg-[#F9EFEF] pl-3 py-1.5 text-xs font-semibold text-[#A63A3A]">
            {securityError}
          </div>
        )}
        {securitySuccess && (
          <div className="border-l-2 border-[#2E7D32] bg-[#EBF2EC] pl-3 py-1.5 text-xs font-semibold text-[#2E7D32]">
            {securitySuccess}
          </div>
        )}

        <form onSubmit={handleChangeAdminPassword} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Current Admin Password
              </label>
              <div className="relative">
                <input
                  type={showCurrentPw ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="flat-input pe-9"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  aria-label="Toggle current password visibility"
                  className="absolute inset-y-0 end-0 px-2 text-[#5B635D] hover:text-[#1E2420]"
                >
                  {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                New Password (min 12 chars)
              </label>
              <div className="relative">
                <input
                  type={showNewPw ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 12 characters"
                  className="flat-input pe-9"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  aria-label="Toggle new password visibility"
                  className="absolute inset-y-0 end-0 px-2 text-[#5B635D] hover:text-[#1E2420]"
                >
                  {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  type={showConfirmPw ? 'text' : 'password'}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Repeat new password"
                  className="flat-input pe-9"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw((v) => !v)}
                  aria-label="Toggle confirm password visibility"
                  className="absolute inset-y-0 end-0 px-2 text-[#5B635D] hover:text-[#1E2420]"
                >
                  {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={updatingSecurity}
              className="min-h-[38px] px-4 rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{updatingSecurity ? 'Updating...' : 'Change Password'}</span>
            </button>
            <button
              type="button"
              disabled={regeneratingCodes}
              onClick={() => void handleRegenerateRecoveryCodes()}
              className="min-h-[38px] px-4 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-[#1E2420] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#2E7D32]" />
              <span>{regeneratingCodes ? 'Generating...' : 'Regenerate Recovery Codes'}</span>
            </button>
          </div>
        </form>

        {freshRecoveryCodes && freshRecoveryCodes.length > 0 && (
          <div className="border-l-2 border-[#2E7D32] pl-3.5 py-2 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#2E7D32]">
                Save Your 8 One-Time Recovery Codes Now
              </p>
              <button
                type="button"
                onClick={() => void handleCopyRecoveryCodes()}
                className="inline-flex items-center gap-1 rounded-full bg-[#EBF2EC] px-3 py-1 text-[11px] font-bold text-[#2E7D32] shrink-0"
              >
                {copiedCodes ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedCodes ? 'Copied' : 'Copy All'}</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs font-bold text-[#1E2420]">
              {freshRecoveryCodes.map((code) => (
                <div key={code} className="border-b border-[#E4DFD3] py-1">
                  {code}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Desktop 2-Col Split 2: Activity / Audit Log (Left) + Auto-Backup Webhook (Right) */}
      <div className="border-t border-[#E4DFD3] lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[#E4DFD3]">
        {/* PART 2 (Page 32): Activity / Audit Log */}
        <section className="py-5 lg:pr-7 border-b lg:border-b-0 border-[#E4DFD3] space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] truncate">
              Activity / Audit Log
            </h3>
            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label="Filter audit logs"
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                className="border-b border-[#CFC8B8] bg-transparent py-1 text-xs font-semibold text-[#1E2420] focus:outline-none focus:border-[#2E7D32]"
              >
                <option value="">All Actions</option>
                <option value="order">Orders</option>
                <option value="expense">Expenses</option>
                <option value="purchase">Purchases</option>
                <option value="settings">Settings</option>
                <option value="rider">Riders</option>
                <option value="customer">Customers</option>
              </select>
              <button
                type="button"
                disabled={loadingAudit}
                onClick={() => void loadAuditLogs(auditFilter)}
                aria-label="Refresh audit log"
                className="p-1.5 text-[#5B635D] hover:text-[#2E7D32]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {auditLogs.length === 0 ? (
            <p className="text-xs text-[#5B635D] py-4">No audit trail entries recorded yet.</p>
          ) : (
            <div className="divide-y divide-[#E4DFD3] max-h-64 overflow-y-auto text-xs">
              {auditLogs.slice(0, 30).map((log) => (
                <div key={log.id} className="py-2 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[#1E2420] truncate">
                      {log.action} · <span className="text-[#5B635D]">{log.entityType}</span>
                    </p>
                    {log.details && (
                      <p className="text-[11px] text-[#5B635D] break-words break-all line-clamp-2 mt-0.5">
                        {log.details}
                      </p>
                    )}
                  </div>
                  <span className="text-[10px] text-[#5B635D] tabular-nums shrink-0 whitespace-nowrap">
                    {log.createdAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Auto-Backup to Gmail / Drive (Page 32) */}
        <section className="py-5 lg:pl-7 space-y-3 min-w-0">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#5B635D] inline-flex items-center gap-1.5">
            <CloudUpload className="w-4 h-4 text-[#2E7D32] shrink-0" />
            Auto-Backup to Gmail / Drive
          </h3>
          <p className="text-[11px] text-[#5B635D]">
            Runs automatically once every night at 11:00 PM PKT (<span className="font-mono">Tokra_Backup_YYYY-MM-DD.json</span>).
          </p>

          {webhookError && (
            <div className="border-l-2 border-[#A63A3A] bg-[#F9EFEF] pl-3 py-1.5 text-xs font-semibold text-[#A63A3A]">
              {webhookError}
            </div>
          )}
          {webhookSuccess && (
            <div className="border-l-2 border-[#2E7D32] bg-[#EBF2EC] pl-3 py-1.5 text-xs font-semibold text-[#2E7D32]">
              {webhookSuccess}
            </div>
          )}

          <form onSubmit={handleSaveBackupWebhook} className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Google Apps Script Webhook URL
              </label>
              <input
                type="url"
                value={backupWebhookUrl}
                onChange={(e) => setBackupWebhookUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="flat-input"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={savingWebhook}
                className="min-h-[38px] px-4 rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingWebhook ? 'Saving...' : 'Save Webhook URL'}</span>
              </button>
              <button
                type="button"
                disabled={sendingWebhookBackup}
                onClick={() => void handleSendBackupNow()}
                className="min-h-[38px] px-4 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-[#1E2420] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5 text-[#2E7D32]" />
                <span>{sendingWebhookBackup ? 'Sending...' : 'Send Test Backup'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Danger Zone (Page 32) */}
      <section className="py-5 border-t border-[#E4DFD3] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#A63A3A] inline-flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Danger Zone
          </h3>

          <button
            type="button"
            disabled={downloadingBackup}
            onClick={() => void handleDownloadFullBackup()}
            className="min-h-[34px] px-3.5 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-xs font-bold text-[#1E2420] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {downloadingBackup ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2E7D32]" />
            ) : (
              <FileJson className="w-3.5 h-3.5 text-[#2E7D32]" />
            )}
            <span>Download Full Backup (JSON)</span>
          </button>
        </div>

        {backupNotice && (
          <div className="border-l-2 border-[#2E7D32] bg-[#EBF2EC] pl-3 py-1.5 text-xs font-semibold text-[#2E7D32]">
            {backupNotice}
          </div>
        )}
        {dangerError && (
          <div className="border-l-2 border-[#A63A3A] bg-[#F9EFEF] pl-3 py-1.5 text-xs font-semibold text-[#A63A3A] flex items-center justify-between gap-2">
            <span>{dangerError}</span>
            <button type="button" onClick={() => setDangerError('')} aria-label="Dismiss error">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {resetStatus && (
          <div className="border-l-2 border-[#2E7D32] bg-[#EBF2EC] pl-3 py-1.5 text-xs font-semibold text-[#2E7D32]">
            {resetStatus}
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#1E2420]">Selective / Full Data Reset</p>
            <div className="flex items-center gap-3 text-xs font-bold shrink-0">
              <button
                type="button"
                onClick={() => setSelectedDangerKeys(DANGER_OPTIONS.map((o) => o.key))}
                className="text-[#2E7D32] hover:underline"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => setSelectedDangerKeys([])}
                className="text-[#5B635D] hover:underline"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-3 sm:gap-x-6 gap-y-2.5 border-y border-[#E4DFD3] py-3">
            {DANGER_OPTIONS.map((opt) => (
              <label key={opt.key} className="flex items-start gap-2 py-0.5 cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  checked={selectedDangerKeys.includes(opt.key)}
                  onChange={() => toggleDangerKey(opt.key)}
                  className="mt-0.5 w-4 h-4 rounded accent-[#A63A3A] shrink-0"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-[#1E2420] leading-snug">
                    {opt.label}
                  </span>
                  <span className="block text-[11px] text-[#5B635D] leading-snug">
                    {opt.description}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-1">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Type RESET to confirm
              </label>
              <input
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="RESET"
                className="flat-input font-mono uppercase"
              />
            </div>

            <button
              type="button"
              disabled={
                runningReset ||
                selectedDangerKeys.length === 0 ||
                resetConfirmText.trim() !== 'RESET'
              }
              onClick={() => void handleRunDangerReset()}
              className="min-h-[42px] px-5 rounded-full bg-[#A63A3A] hover:bg-[#8E2F2F] text-[#F8F6F0] text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 shrink-0 whitespace-nowrap"
            >
              {runningReset ? (
                <RotateCcw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              <span>Delete Selected Data ({selectedDangerKeys.length})</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
