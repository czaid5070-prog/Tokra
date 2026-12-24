// v6 - Flat modern Settings, 2-Day + Archive Customers (visible "Filter by Date"), Exports, Admin Security, Auto-Backup to Gmail/Drive, and Danger Zone
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Lock,
  Phone,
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
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  batchDeleteCollection,
  exportCollectionDocs,
  fetchArchivedOrders,
  fetchAuditLogs,
  fetchBackupWebhookConfig,
  fetchCustomers,
  fetchFullBackupPayload,
  fetchMainAdminAccount,
  fetchOrdersByDate,
  fetchOrdersPage,
  resetSupplierBalancesInBatches,
  saveBackupWebhookConfig,
  saveBusinessSettings,
  sendBackupNow,
  setApiAuthSession,
  updateMainAdminAccount,
} from '../../lib/apiService';
import type {
  AuditLogEntry,
  BusinessSettings,
  Customer,
  OnlinePaymentMode,
  Order,
} from '../../types';
import {
  downloadCsv,
  downloadJson,
  formatRs,
  getTodayDateKey,
  getYesterdayDateKey,
} from '../../utils/calculations';
import { compressImageFile } from '../../utils/imageCompress';

interface AdminCustomersSettingsProps {
  settings: BusinessSettings;
  onSettingsSaved: (s: BusinessSettings) => void;
  onDataReset?: () => Promise<void>;
}

interface CustomerDisplayRow {
  key: string;
  name: string;
  phone: string;
  address: string;
  ordersInPeriod: number;
  totalOrders: number;
  totalSpent: number;
  lastDateKey: string;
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
  { key: 'dailySummaries', label: 'Daily Summaries', description: 'Cached daily summary rows', kind: 'collection' },
  { key: 'products', label: 'Items Catalog', description: 'All fruits & vegetables listings', kind: 'collection' },
  { key: 'riders', label: 'Rider Accounts', description: 'All delivery rider accounts', kind: 'collection' },
  { key: 'settings', label: 'Business Settings', description: 'Reset fees, payment & social links', kind: 'collection' },
];

function cleanPhoneKey(raw: string): string {
  return raw.replace(/\D/g, '').slice(-10) || raw.trim().toLowerCase();
}

export const AdminCustomersSettings: React.FC<AdminCustomersSettingsProps> = ({
  settings,
  onSettingsSaved,
  onDataReset,
}) => {
  const { refreshAuthRole } = useAuth();
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const yesterdayKey = useMemo(() => getYesterdayDateKey(), []);

  // ---------- Store Settings State ----------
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
  });
  const [savingSettings, setSavingSettings] = useState(false);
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
    });
  }, [settings]);

  // ---------- Customers (2-Day Active + Compressed Archive) ----------
  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [activeTwoDayOrders, setActiveTwoDayOrders] = useState<Order[]>([]);
  const [archiveDatePicker, setArchiveDatePicker] = useState<string>('');
  const [archiveCustomers, setArchiveCustomers] = useState<CustomerDisplayRow[] | null>(null);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [customersError, setCustomersError] = useState('');

  const loadTwoDayCustomers = useCallback(async () => {
    setCustomersLoading(true);
    setCustomersError('');
    try {
      const [custList, ordPage] = await Promise.all([
        fetchCustomers(200),
        fetchOrdersPage({ pageSize: 200, offset: 0 }),
      ]);
      setAllCustomers(custList);
      const twoDay = ordPage.orders.filter(
        (o) => o.dateKey === todayKey || o.dateKey === yesterdayKey
      );
      setActiveTwoDayOrders(twoDay);
    } catch (err) {
      setCustomersError(err instanceof Error ? err.message : 'Failed to load customers.');
    } finally {
      setCustomersLoading(false);
    }
  }, [todayKey, yesterdayKey]);

  useEffect(() => {
    void loadTwoDayCustomers();
  }, [loadTwoDayCustomers]);

  const customerLookupByPhone = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const c of allCustomers) {
      map.set(cleanPhoneKey(c.phone), c);
    }
    return map;
  }, [allCustomers]);

  const twoDayCustomerRows = useMemo<CustomerDisplayRow[]>(() => {
    const map = new Map<string, CustomerDisplayRow>();

    for (const ord of activeTwoDayOrders) {
      const key = cleanPhoneKey(ord.customerPhone || ord.customerName || ord.id);
      const dirMatch = customerLookupByPhone.get(key);
      const existing = map.get(key);
      const isExcludedOrder = ord.status === 'cancelled' || ord.status === 'failed';
      if (existing) {
        existing.ordersInPeriod += 1;
        existing.totalSpent += isExcludedOrder ? 0 : Number(ord.total || 0);
        if (ord.dateKey > existing.lastDateKey) existing.lastDateKey = ord.dateKey;
        if (!existing.address && ord.houseNo) existing.address = ord.houseNo;
      } else {
        map.set(key, {
          key,
          name: ord.customerName || dirMatch?.name || 'Customer',
          phone: ord.customerPhone || dirMatch?.phone || '',
          address: ord.houseNo || dirMatch?.lastHouseNo || '',
          ordersInPeriod: 1,
          totalOrders: Math.max(1, dirMatch?.totalOrders ?? 1),
          totalSpent: isExcludedOrder ? 0 : Number(ord.total || 0),
          lastDateKey: ord.dateKey,
        });
      }
    }

    for (const c of allCustomers) {
      const lastIso = typeof c.lastOrderAt === 'string' ? c.lastOrderAt.slice(0, 10) : '';
      if (lastIso === todayKey || lastIso === yesterdayKey) {
        const key = cleanPhoneKey(c.phone || c.id);
        if (!map.has(key)) {
          map.set(key, {
            key,
            name: c.name || 'Customer',
            phone: c.phone || '',
            address: c.lastHouseNo || '',
            ordersInPeriod: 1,
            totalOrders: Math.max(1, c.totalOrders || 1),
            totalSpent: Number(c.totalSpent || 0),
            lastDateKey: lastIso,
          });
        }
      }
    }

    return Array.from(map.values()).sort(
      (a, b) => b.totalOrders - a.totalOrders || b.lastDateKey.localeCompare(a.lastDateKey)
    );
  }, [activeTwoDayOrders, allCustomers, customerLookupByPhone, todayKey, yesterdayKey]);

  const handleLookupArchivedCustomers = async (dateKey: string) => {
    setArchiveDatePicker(dateKey);
    setCustomersError('');
    if (!dateKey) {
      setArchiveCustomers(null);
      return;
    }

    setArchiveLoading(true);
    try {
      const archivedDays = await fetchArchivedOrders(dateKey);
      const map = new Map<string, CustomerDisplayRow>();

      const addRecord = (name: string, phone: string, address: string, total: number, status: string) => {
        const key = cleanPhoneKey(phone || name);
        const dirMatch = customerLookupByPhone.get(key);
        const existing = map.get(key);
        const isExcluded = status === 'cancelled' || status === 'failed';
        if (existing) {
          existing.ordersInPeriod += 1;
          existing.totalSpent += isExcluded ? 0 : total;
        } else {
          map.set(key, {
            key,
            name: name || dirMatch?.name || 'Customer',
            phone: phone || dirMatch?.phone || '',
            address: address || dirMatch?.lastHouseNo || '',
            ordersInPeriod: 1,
            totalOrders: Math.max(1, dirMatch?.totalOrders ?? 1),
            totalSpent: isExcluded ? 0 : total,
            lastDateKey: dateKey,
          });
        }
      };

      const archivedOrdersList = archivedDays[0]?.orders ?? [];
      if (archivedOrdersList.length > 0) {
        for (const ao of archivedOrdersList) {
          addRecord(
            ao.customerName,
            ao.customerPhone,
            ao.houseNo || '',
            Number(ao.total || 0),
            ao.status || 'delivered'
          );
        }
      } else {
        const directOrders = await fetchOrdersByDate(dateKey);
        for (const o of directOrders) {
          addRecord(o.customerName, o.customerPhone, o.houseNo || '', Number(o.total || 0), o.status);
        }
      }

      setArchiveCustomers(Array.from(map.values()).sort((a, b) => b.totalOrders - a.totalOrders));
    } catch (err) {
      setCustomersError(err instanceof Error ? err.message : 'Failed to load archived customers.');
      setArchiveCustomers([]);
    } finally {
      setArchiveLoading(false);
    }
  };

  // ---------- Export CSV State ----------
  const [exportingCsvType, setExportingCsvType] = useState<'orders' | 'expenses' | 'customers' | null>(null);
  const [exportNotice, setExportNotice] = useState('');
  const [exportError, setExportError] = useState('');

  const handleExportOrdersCsv = async () => {
    setExportingCsvType('orders');
    setExportNotice('');
    setExportError('');
    try {
      const [activeRows, archivedDays] = await Promise.all([
        exportCollectionDocs('orders', 5000),
        fetchArchivedOrders(),
      ]);
      const headers = [
        'Source',
        'Date',
        'Order #',
        'Customer Name',
        'Phone',
        'Address',
        'Slot',
        'Status',
        'Payment Method',
        'Total (Rs)',
      ];
      const rows: (string | number | boolean)[][] = [];

      for (const r of activeRows) {
        rows.push([
          'Active',
          String(r.date_key ?? ''),
          String(r.order_number ?? r.id ?? ''),
          String(r.customer_name ?? ''),
          String(r.customer_phone ?? ''),
          String(r.house_no ?? ''),
          String(r.delivery_slot ?? ''),
          String(r.status ?? ''),
          String(r.payment_method ?? ''),
          Number(r.total ?? 0),
        ]);
      }

      for (const day of archivedDays) {
        for (const o of day.orders ?? []) {
          rows.push([
            'Archived',
            day.dateKey,
            o.orderNumber || o.id,
            o.customerName,
            o.customerPhone,
            o.houseNo || '',
            o.deliverySlot || '',
            o.status || '',
            o.paymentMethod || '',
            Number(o.total || 0),
          ]);
        }
      }

      downloadCsv(`tokra-orders-${todayKey}.csv`, headers, rows);
      setExportNotice(`Exported ${rows.length} orders to CSV.`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export orders CSV.');
    } finally {
      setExportingCsvType(null);
    }
  };

  const handleExportExpensesCsv = async () => {
    setExportingCsvType('expenses');
    setExportNotice('');
    setExportError('');
    try {
      const [expRows, purRows] = await Promise.all([
        exportCollectionDocs('expenses', 5000),
        exportCollectionDocs('purchases', 5000),
      ]);
      const headers = [
        'Type',
        'Date',
        'Category / Supplier',
        'Description / Items',
        'Total Amount (Rs)',
        'Paid Amount (Rs)',
        'Remaining Udhaar (Rs)',
      ];
      const rows: (string | number | boolean)[][] = [];

      for (const e of expRows) {
        const amt = Number(e.amount ?? 0);
        rows.push([
          'Daily Expense',
          String(e.date_key ?? ''),
          String(e.category ?? 'other'),
          String(e.note ?? ''),
          amt,
          amt,
          0,
        ]);
      }

      for (const p of purRows) {
        const total = Number(p.total_amount ?? 0);
        const paid = Number(p.amount_paid_now ?? 0);
        rows.push([
          'Mandi Purchase',
          String(p.date_key ?? ''),
          String(p.supplier_name ?? 'Mandi Supplier'),
          String(p.note || p.vegetable_name || ''),
          total,
          paid,
          Math.max(0, total - paid),
        ]);
      }

      rows.sort((a, b) => String(b[1]).localeCompare(String(a[1])));
      downloadCsv(`tokra-expenses-${todayKey}.csv`, headers, rows);
      setExportNotice(`Exported ${rows.length} expense & mandi entries to CSV.`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export expenses CSV.');
    } finally {
      setExportingCsvType(null);
    }
  };

  const handleExportCustomersCsv = async () => {
    setExportingCsvType('customers');
    setExportNotice('');
    setExportError('');
    try {
      const custRows = await exportCollectionDocs('customers', 5000);
      const headers = [
        'Customer Name',
        'Phone',
        'Username',
        'Address',
        'Total Orders',
        'Repeated Customer',
        'Total Spent (Rs)',
        'Last Order Date',
      ];
      const rows: (string | number | boolean)[][] = custRows.map((c) => {
        const totalOrders = Number(c.total_orders ?? 0);
        return [
          String(c.name ?? ''),
          String(c.phone ?? ''),
          String(c.username ?? ''),
          String(c.last_house_no ?? ''),
          totalOrders,
          totalOrders > 1 ? 'Yes' : 'No',
          Number(c.total_spent ?? 0),
          String(c.last_order_at ?? ''),
        ];
      });
      downloadCsv(`tokra-customers-${todayKey}.csv`, headers, rows);
      setExportNotice(`Exported ${rows.length} customers to CSV.`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export customers CSV.');
    } finally {
      setExportingCsvType(null);
    }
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
      const res = await updateMainAdminAccount({
        currentPassword,
        newPassword,
      });
      if (res.token && res.user) {
        setApiAuthSession({ token: res.token, user: res.user });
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
      if (res.token && res.user) {
        setApiAuthSession({ token: res.token, user: res.user });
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

  // ---------- Auto-Backup to Gmail / Drive (Google Apps Script Webhook) ----------
  const [backupWebhookUrl, setBackupWebhookUrl] = useState<string>('');
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [sendingWebhookBackup, setSendingWebhookBackup] = useState(false);
  const [webhookSuccess, setWebhookSuccess] = useState('');
  const [webhookError, setWebhookError] = useState('');

  // ---------- Activity / Audit Log Viewer ----------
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
          ? 'Auto-backup webhook URL saved. Backups will run automatically when old orders archive.'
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
        `Backup sent to Google Apps Script (${orderCount} active orders, ${custCount} customers).`
      );
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : 'Failed to send backup to webhook.');
    } finally {
      setSendingWebhookBackup(false);
    }
  };

  // ---------- Danger Zone State ----------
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
      const archivedDaysCount =
        counts.archivedOrderDays ?? (Array.isArray(data.archivedOrders) ? data.archivedOrders.length : 0);
      const productsCount = counts.products ?? (Array.isArray(data.products) ? data.products.length : 0);
      const customersCount = counts.customers ?? (Array.isArray(data.customers) ? data.customers.length : 0);
      const tableCount = Object.keys(data).length;

      downloadJson(`tokra-full-backup-${todayKey}.json`, backupPayload);
      setBackupNotice(
        `Full JSON backup downloaded (${tableCount} tables: ${ordersCount} active orders, ${archivedDaysCount} archived days, ${productsCount} items, ${customersCount} customers, plus all Khata ledgers).`
      );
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
      await loadTwoDayCustomers();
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
    if (!file) return;
    setSettingsError('');
    try {
      const dataUrl = await compressImageFile(file, 520);
      setForm((prev) => ({
        ...prev,
        onlineQrCode: dataUrl,
        onlinePaymentEnabled: true,
        onlinePaymentMode: 'business',
      }));
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to process QR code image.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError('');
    setSettingsSuccess('');

    const stdFee = Math.max(0, Number(form.standardDeliveryFee) || 0);
    const urgFee = Math.max(0, Number(form.urgentDeliveryFee) || 0);
    const freeAbove = Math.max(0, Number(form.freeDeliveryAbove) || 0);
    const minOrder = Math.max(0, Number(form.minimumOrderAmount) || 0);

    const hasBusinessDetails = Boolean(
      form.onlineBusinessName.trim() || form.onlineTillId.trim() || form.onlineQrCode.trim()
    );
    const hasPersonalDetails = Boolean(
      form.onlineAccountName.trim() || form.onlineAccountNumber.trim()
    );
    const effectiveOnlineEnabled =
      form.onlinePaymentEnabled &&
      (form.onlinePaymentMode === 'business' ? hasBusinessDetails : hasPersonalDetails);

    const payload: Omit<BusinessSettings, 'updatedAt'> = {
      ...form,
      businessNameEn: form.businessNameEn.trim() || 'Tokra',
      businessNameUr: '',
      whatsappNumber: form.whatsappNumber.trim(),
      facebookUrl: form.facebookUrl.trim(),
      tiktokUrl: form.tiktokUrl.trim(),
      deliveryFee: stdFee,
      standardDeliveryFee: stdFee,
      urgentDeliveryFee: urgFee,
      freeDeliveryAbove: freeAbove,
      minimumOrderAmount: minOrder,
      onlinePaymentEnabled: effectiveOnlineEnabled,
      onlineAccountName: form.onlineAccountName.trim(),
      onlineAccountNumber: form.onlineAccountNumber.trim(),
      onlineBusinessName: form.onlineBusinessName.trim(),
      onlineTillId: form.onlineTillId.trim(),
      onlineQrCode: form.onlineQrCode.trim(),
    };

    setSavingSettings(true);
    try {
      await saveBusinessSettings(payload);
      setForm(payload);
      onSettingsSaved(payload);
      setSettingsSuccess('Store settings saved successfully.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearDisableOnlinePayment = async () => {
    setSettingsError('');
    setSettingsSuccess('');
    setClearingOnlinePayment(true);
    const stdFee = Math.max(0, Number(form.standardDeliveryFee) || 0);
    const clearedPayload: Omit<BusinessSettings, 'updatedAt'> = {
      ...form,
      deliveryFee: stdFee,
      standardDeliveryFee: stdFee,
      urgentDeliveryFee: Math.max(0, Number(form.urgentDeliveryFee) || 0),
      freeDeliveryAbove: Math.max(0, Number(form.freeDeliveryAbove) || 0),
      minimumOrderAmount: Math.max(0, Number(form.minimumOrderAmount) || 0),
      onlinePaymentEnabled: false,
      onlineAccountName: '',
      onlineAccountNumber: '',
      onlineBusinessName: '',
      onlineTillId: '',
      onlineQrCode: '',
    };
    try {
      await saveBusinessSettings(clearedPayload);
      setForm(clearedPayload);
      onSettingsSaved(clearedPayload);
      setSettingsSuccess(
        'Online payment details cleared and disabled. Customers will see Cash on Delivery only.'
      );
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to clear online payment details.');
    } finally {
      setClearingOnlinePayment(false);
    }
  };

  const displayedCustomers = archiveDatePicker ? archiveCustomers ?? [] : twoDayCustomerRows;

  return (
    <div className="bg-white px-4 sm:px-6 py-4 divide-y divide-gray-100">
      {/* Page Header */}
      <div className="pb-4">
        <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">Settings & Store Controls</h2>
        <p className="text-xs text-gray-500 mt-0.5">
          Delivery fees, online payment accounts, social links, customers, backups & security
        </p>

        {settingsError && (
          <div className="mt-3 bg-red-50 text-red-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
            <span>{settingsError}</span>
            <button type="button" onClick={() => setSettingsError('')} aria-label="Dismiss error">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {settingsSuccess && (
          <div className="mt-3 bg-emerald-50 text-[#1B7F4B] rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {settingsSuccess}
            </span>
            <button type="button" onClick={() => setSettingsSuccess('')} aria-label="Dismiss message">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* ================================================================== */}
      {/* FORM: BRAND LOGO + DELIVERY FEES + ONLINE PAYMENT + SOCIAL LINKS   */}
      {/* ================================================================== */}
      <form onSubmit={handleSaveSettings} className="divide-y divide-gray-100">
        {/* 0. Official Brand Logo (Default) */}
        <section className="py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-gray-50 border border-gray-100 flex items-center justify-center p-2 shrink-0">
              <img
                src="/tokra-icon.png"
                alt={form.businessNameEn || 'Tokra'}
                width={44}
                height={44}
                className="w-full h-full object-contain select-none"
              />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-gray-900 truncate">
                {form.businessNameEn || 'Tokra'} — Official Brand Logo
              </h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Default symbol displayed across Storefront, Receipts, App Icon, Rider & Admin portals
              </p>
            </div>
          </div>
        </section>

        {/* 1. Delivery Fees */}
        <section className="py-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Delivery Fees</h3>
              <p className="text-[11px] text-gray-500">Applies immediately to customer checkout</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="settings-standard-fee" className="block text-xs font-semibold text-gray-700 mb-1">
                Standard Delivery Fee (Rs.)
              </label>
              <input
                id="settings-standard-fee"
                type="number"
                min="0"
                step="1"
                value={form.standardDeliveryFee}
                onChange={(e) => {
                  const val = Number(e.target.value) || 0;
                  setForm((prev) => ({ ...prev, standardDeliveryFee: val, deliveryFee: val }));
                }}
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
              />
              <p className="text-[10px] text-gray-400 mt-0.5">Morning & Evening slots</p>
            </div>

            <div>
              <label htmlFor="settings-urgent-fee" className="block text-xs font-semibold text-gray-700 mb-1">
                Urgent Delivery Fee (Rs.)
              </label>
              <input
                id="settings-urgent-fee"
                type="number"
                min="0"
                step="1"
                value={form.urgentDeliveryFee}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, urgentDeliveryFee: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
              />
              <p className="text-[10px] text-gray-400 mt-0.5">45–60 min Urgent slot</p>
            </div>

            <div>
              <label htmlFor="settings-free-above" className="block text-xs font-semibold text-gray-700 mb-1">
                Free Delivery Above (Rs.)
              </label>
              <input
                id="settings-free-above"
                type="number"
                min="0"
                step="1"
                value={form.freeDeliveryAbove}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, freeDeliveryAbove: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
              />
              <p className="text-[10px] text-gray-400 mt-0.5">Set 0 to disable free delivery</p>
            </div>

            <div>
              <label htmlFor="settings-min-order" className="block text-xs font-semibold text-gray-700 mb-1">
                Minimum Order Amount (Rs.)
              </label>
              <input
                id="settings-min-order"
                type="number"
                min="0"
                step="1"
                value={form.minimumOrderAmount ?? 0}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, minimumOrderAmount: Number(e.target.value) || 0 }))
                }
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
              />
              <p className="text-[10px] text-gray-400 mt-0.5">Set 0 for no minimum order</p>
            </div>
          </div>
        </section>

        {/* 2. Online Payment Details */}
        <section className="py-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-gray-900">Online Payment Details</h3>
                <p className="text-[11px] text-gray-500">
                  Shown when customer expands Online Payment on Delivery
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.onlinePaymentEnabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, onlinePaymentEnabled: e.target.checked }))
                }
                className="w-4 h-4 accent-[#1B7F4B] rounded"
              />
              <span className="text-xs font-semibold text-gray-800">
                {form.onlinePaymentEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  onlinePaymentMode: 'business',
                  onlinePaymentEnabled: true,
                }))
              }
              className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                form.onlinePaymentMode === 'business'
                  ? 'bg-[#1B7F4B] text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200/70'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Business Account
            </button>
            <button
              type="button"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  onlinePaymentMode: 'personal',
                  onlinePaymentEnabled: true,
                }))
              }
              className={`py-2.5 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                form.onlinePaymentMode === 'personal'
                  ? 'bg-[#1B7F4B] text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200/70'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              Personal Account
            </button>
          </div>

          {form.onlinePaymentMode === 'business' ? (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="online-business-name" className="block text-xs font-semibold text-gray-700 mb-1">
                    Business Name
                  </label>
                  <input
                    id="online-business-name"
                    type="text"
                    value={form.onlineBusinessName}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        onlineBusinessName: e.target.value,
                        onlinePaymentEnabled: true,
                      }))
                    }
                    placeholder="e.g. Tokra Fresh Mart"
                    className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="online-till-id" className="block text-xs font-semibold text-gray-700 mb-1">
                    Till ID / Merchant Number
                  </label>
                  <input
                    id="online-till-id"
                    type="text"
                    value={form.onlineTillId}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        onlineTillId: e.target.value,
                        onlinePaymentEnabled: true,
                      }))
                    }
                    placeholder="e.g. 009812345"
                    className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-xs font-semibold text-gray-700 cursor-pointer">
                  <QrCode className="w-4 h-4 text-[#1B7F4B]" />
                  {form.onlineQrCode ? 'Replace QR Code' : 'Upload QR Code Image'}
                  <input type="file" accept="image/*" onChange={handleQrUpload} className="hidden" />
                </label>
                {form.onlineQrCode && (
                  <div className="flex items-center gap-2.5">
                    <img
                      src={form.onlineQrCode}
                      alt="Business payment QR"
                      className="w-12 h-12 rounded-xl object-contain bg-gray-50 p-1"
                    />
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, onlineQrCode: '' }))}
                      className="text-xs font-semibold text-red-600 hover:underline"
                    >
                      Remove QR
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="online-account-title" className="block text-xs font-semibold text-gray-700 mb-1">
                  Account Title
                </label>
                <input
                  id="online-account-title"
                  type="text"
                  value={form.onlineAccountName}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      onlineAccountName: e.target.value,
                      onlinePaymentEnabled: true,
                    }))
                  }
                  placeholder="e.g. Muhammad Usman (Meezan / HBL Bank)"
                  className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
                />
              </div>
              <div>
                <label htmlFor="online-account-number" className="block text-xs font-semibold text-gray-700 mb-1">
                  Account Number / IBAN
                </label>
                <input
                  id="online-account-number"
                  type="text"
                  value={form.onlineAccountNumber}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      onlineAccountNumber: e.target.value,
                      onlinePaymentEnabled: true,
                    }))
                  }
                  placeholder="e.g. 0300-1234567"
                  className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono focus:bg-white"
                />
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-gray-500">
              Leave blank or click clear to hide online account details from checkout.
            </p>
            {confirmClearOnlinePayment ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={clearingOnlinePayment}
                  onClick={() => {
                    setConfirmClearOnlinePayment(false);
                    void handleClearDisableOnlinePayment();
                  }}
                  className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
                >
                  {clearingOnlinePayment && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Confirm Clear &amp; Disable
                </button>
                <button
                  type="button"
                  disabled={clearingOnlinePayment}
                  onClick={() => setConfirmClearOnlinePayment(false)}
                  className="px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={clearingOnlinePayment}
                onClick={() => setConfirmClearOnlinePayment(true)}
                className="px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
              >
                {clearingOnlinePayment ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                Clear / Disable Online Payment
              </button>
            )}
          </div>
        </section>

        {/* 3. Social & WhatsApp Links */}
        <section className="py-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Social & WhatsApp Links</h3>
              <p className="text-[11px] text-gray-500">
                Shown in the floating WhatsApp button and storefront footer
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <div>
              <label htmlFor="settings-whatsapp" className="block text-xs font-semibold text-gray-700 mb-1">
                WhatsApp Number
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="settings-whatsapp"
                  type="text"
                  value={form.whatsappNumber}
                  onChange={(e) => setForm((prev) => ({ ...prev, whatsappNumber: e.target.value }))}
                  placeholder="923001234567"
                  className="flex-1 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
                />
                {form.whatsappNumber && (
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, whatsappNumber: '' }))}
                    aria-label="Clear WhatsApp number"
                    className="p-2.5 rounded-xl bg-gray-100 text-gray-500 hover:text-red-600 hover:bg-red-50"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="settings-facebook" className="block text-xs font-semibold text-gray-700 mb-1">
                Facebook Page URL
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="settings-facebook"
                  type="url"
                  value={form.facebookUrl}
                  onChange={(e) => setForm((prev) => ({ ...prev, facebookUrl: e.target.value }))}
                  placeholder="https://facebook.com/tokraarifwala"
                  className="flex-1 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
                />
                {form.facebookUrl && (
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, facebookUrl: '' }))}
                    aria-label="Clear Facebook URL"
                    className="p-2.5 rounded-xl bg-gray-100 text-gray-500 hover:text-red-600 hover:bg-red-50"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="settings-tiktok" className="block text-xs font-semibold text-gray-700 mb-1">
                TikTok Account URL
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="settings-tiktok"
                  type="url"
                  value={form.tiktokUrl}
                  onChange={(e) => setForm((prev) => ({ ...prev, tiktokUrl: e.target.value }))}
                  placeholder="https://tiktok.com/@tokraarifwala"
                  className="flex-1 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
                />
                {form.tiktokUrl && (
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, tiktokUrl: '' }))}
                    aria-label="Clear TikTok URL"
                    className="p-2.5 rounded-xl bg-gray-100 text-gray-500 hover:text-red-600 hover:bg-red-50"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="w-full min-h-[44px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Delivery, Payment & Social Settings
          </button>
        </section>
      </form>

      {/* ================================================================== */}
      {/* 4. CUSTOMERS LIST (2-DAY ACTIVE + VISIBLE "FILTER BY DATE" ARCHIVE) */}
      {/* ================================================================== */}
      <section className="py-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">
                {archiveDatePicker
                  ? `Customers on ${archiveDatePicker}`
                  : 'Active Customers (Last 2 Days)'}
              </h3>
              <p className="text-[11px] text-gray-500">
                {archiveDatePicker
                  ? 'Loaded from compressed historical archive'
                  : `Today (${todayKey}) & Yesterday (${yesterdayKey})`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadTwoDayCustomers()}
            aria-label="Refresh customers"
            className="w-8 h-8 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-gray-600 flex items-center justify-center"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${customersLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Visible Date Picker Pill (Never Blank Box) */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            data-testid="customers-archive-date-filter"
            className="relative inline-flex items-center min-h-[38px] px-3 rounded-xl bg-gray-50 hover:bg-gray-100 transition-colors"
          >
            <Calendar className="w-3.5 h-3.5 text-[#1B7F4B] shrink-0 me-2 pointer-events-none" />
            <span
              className={`text-xs font-semibold pointer-events-none ${
                archiveDatePicker ? 'text-gray-900 tabular-nums' : 'text-gray-600'
              }`}
            >
              {archiveDatePicker ? `Date: ${archiveDatePicker}` : 'Filter by Date (Archive)'}
            </span>
            <input
              id="customers-archive-date"
              type="date"
              aria-label="Filter archive customers by date"
              value={archiveDatePicker}
              onChange={(e) => void handleLookupArchivedCustomers(e.target.value)}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          {archiveDatePicker && (
            <button
              type="button"
              onClick={() => {
                setArchiveDatePicker('');
                setArchiveCustomers(null);
              }}
              className="px-3 py-2 rounded-xl bg-[#1B7F4B] text-white text-xs font-semibold"
            >
              Back to Last 2 Days
            </button>
          )}
        </div>

        {customersError && <p className="text-xs font-semibold text-red-600">{customersError}</p>}

        {customersLoading || archiveLoading ? (
          <div className="py-5 flex items-center justify-center text-xs text-gray-400 gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading customer records...
          </div>
        ) : displayedCustomers.length === 0 ? (
          <p className="text-xs text-gray-400 py-5 text-center">
            {archiveDatePicker
              ? `No customer orders found for ${archiveDatePicker}.`
              : 'No customer orders recorded in the last 2 days yet.'}
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {displayedCustomers.map((c) => {
              const isRepeated = c.totalOrders > 1;
              return (
                <div key={c.key} className="py-3 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-gray-900 truncate">{c.name}</p>
                        {isRepeated && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-[#1B7F4B]">
                            Repeated
                          </span>
                        )}
                      </div>
                      {c.phone && (
                        <a
                          href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B7F4B] mt-0.5"
                        >
                          <Phone className="w-3 h-3" />
                          {c.phone}
                        </a>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-xs font-bold text-gray-900">
                        {c.totalOrders} {c.totalOrders === 1 ? 'Order' : 'Orders'}
                      </p>
                      <p className="text-[11px] font-semibold text-gray-500 tabular-nums">
                        {formatRs(c.totalSpent)}
                      </p>
                    </div>
                  </div>
                  {c.address && <p className="text-xs text-gray-500 break-words">{c.address}</p>}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ================================================================== */}
      {/* 5. EXPORT CSV SECTION                                              */}
      {/* ================================================================== */}
      <section className="py-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">Export CSV</h3>
            <p className="text-[11px] text-gray-500">
              Download spreadsheets for Excel or accounting records
            </p>
          </div>
        </div>

        {exportError && <p className="text-xs font-semibold text-red-600">{exportError}</p>}
        {exportNotice && <p className="text-xs font-semibold text-[#1B7F4B]">{exportNotice}</p>}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            disabled={exportingCsvType !== null}
            onClick={() => void handleExportOrdersCsv()}
            className="py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-emerald-50 hover:text-[#1B7F4B] text-gray-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
          >
            {exportingCsvType === 'orders' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Export Orders CSV
          </button>

          <button
            type="button"
            disabled={exportingCsvType !== null}
            onClick={() => void handleExportExpensesCsv()}
            className="py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-emerald-50 hover:text-[#1B7F4B] text-gray-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
          >
            {exportingCsvType === 'expenses' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Export Expenses CSV
          </button>

          <button
            type="button"
            disabled={exportingCsvType !== null}
            onClick={() => void handleExportCustomersCsv()}
            className="py-2.5 px-3 rounded-xl bg-gray-100 hover:bg-emerald-50 hover:text-[#1B7F4B] text-gray-800 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
          >
            {exportingCsvType === 'customers' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Export Customers CSV
          </button>
        </div>
      </section>

      {/* ================================================================== */}
      {/* 6. ADMIN SECURITY                                                  */}
      {/* ================================================================== */}
      <section className="py-5 space-y-3.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">Admin Security</h3>
            <p className="text-[11px] text-gray-500">
              Account: <span className="font-bold text-gray-700">{adminUsername}</span> ·{' '}
              {recoveryCodesRemaining} / 8 recovery codes remaining
            </p>
          </div>
        </div>

        {securityError && (
          <div className="bg-red-50 text-red-700 rounded-xl px-3 py-2 text-xs font-semibold">
            {securityError}
          </div>
        )}
        {securitySuccess && (
          <div className="bg-emerald-50 text-[#1B7F4B] rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {securitySuccess}
          </div>
        )}

        {freshRecoveryCodes && freshRecoveryCodes.length > 0 && (
          <div className="rounded-2xl bg-emerald-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[#1B7F4B]">
                <KeyRound className="w-4 h-4" />
                <span className="text-xs font-extrabold uppercase tracking-wide">
                  Save Your 8 One-Time Recovery Codes
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyRecoveryCodes()}
                className="px-3 py-1.5 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-semibold flex items-center gap-1.5"
              >
                {copiedCodes ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCodes ? 'Copied!' : 'Copy All 8 Codes'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {freshRecoveryCodes.map((code, idx) => (
                <div
                  key={code}
                  className="bg-white rounded-lg px-2.5 py-2 font-mono text-xs font-bold text-gray-900 flex items-center justify-between"
                >
                  <span className="text-gray-400 text-[10px]">{idx + 1}.</span>
                  <span>{code}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleChangeAdminPassword} className="space-y-3">
          <div>
            <label htmlFor="admin-sec-current-pw" className="block text-xs font-semibold text-gray-700 mb-1">
              Current Admin Password *
            </label>
            <div className="relative">
              <input
                id="admin-sec-current-pw"
                type={showCurrentPw ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                autoComplete="current-password"
                className="w-full px-3 py-2.5 pr-10 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setShowCurrentPw((v) => !v)}
                aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1"
              >
                {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="admin-sec-new-pw" className="block text-xs font-semibold text-gray-700 mb-1">
                New Password (min 12 chars)
              </label>
              <div className="relative">
                <input
                  id="admin-sec-new-pw"
                  type={showNewPw ? 'text' : 'password'}
                  minLength={12}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 12 characters"
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 pr-10 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1"
                >
                  {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="admin-sec-confirm-pw" className="block text-xs font-semibold text-gray-700 mb-1">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  id="admin-sec-confirm-pw"
                  type={showConfirmPw ? 'text' : 'password'}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                  className="w-full px-3 py-2.5 pr-10 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw((v) => !v)}
                  aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1"
                >
                  {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="submit"
              disabled={updatingSecurity || regeneratingCodes}
              className="py-2.5 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
            >
              {updatingSecurity ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              Change Admin Password
            </button>

            <button
              type="button"
              disabled={updatingSecurity || regeneratingCodes}
              onClick={() => void handleRegenerateRecoveryCodes()}
              className="py-2.5 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#1B7F4B] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
            >
              {regeneratingCodes ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RotateCcw className="w-4 h-4" />
              )}
              Regenerate 8 Recovery Codes
            </button>
          </div>
        </form>
      </section>

      {/* ================================================================== */}
      {/* 6b. ACTIVITY / AUDIT LOG (READ-ONLY)                               */}
      {/* ================================================================== */}
      <section className="py-5 space-y-3" data-testid="admin-audit-log-section">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Activity / Audit Log</h3>
              <p className="text-[11px] text-gray-500">
                Read-only record of price, stock, order, refund, and Khata changes
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Filter activity log by type"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              className="min-h-[34px] rounded-lg bg-gray-100 px-2.5 text-xs font-semibold text-gray-700"
            >
              <option value="">All Activity</option>
              <option value="product">Products</option>
              <option value="order">Orders</option>
              <option value="refund">Refunds</option>
              <option value="admin_account">Admin Account</option>
            </select>
            <button
              type="button"
              onClick={() => void loadAuditLogs(auditFilter)}
              disabled={loadingAudit}
              aria-label="Refresh activity log"
              className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loadingAudit && auditLogs.length === 0 ? (
          <p className="py-6 text-center text-xs text-gray-400">Loading recent activity...</p>
        ) : auditLogs.length === 0 ? (
          <p className="py-6 text-center text-xs text-gray-400">
            No admin activity recorded yet. Edits to prices, stock, orders, refunds, and Khata appear here automatically.
          </p>
        ) : (
          <div className="divide-y divide-gray-100 max-h-72 overflow-y-auto border-t border-b border-gray-100">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-bold text-gray-900">{log.action.replace(/_/g, ' ')}</span>
                    <span className="text-[11px] font-semibold text-[#1B7F4B]">
                      {log.entityType}
                      {log.entityId ? ` · ${log.entityId.slice(0, 24)}` : ''}
                    </span>
                  </div>
                  {log.details && (
                    <p className="mt-0.5 text-[11px] text-gray-500 break-words line-clamp-2 font-mono">
                      {log.details}
                    </p>
                  )}
                </div>
                <div className="text-right shrink-0 text-[11px] text-gray-400 tabular-nums">
                  <p className="font-semibold text-gray-600">{log.actorId}</p>
                  <p>{log.createdAt.slice(0, 16).replace('T', ' ')}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ================================================================== */}
      {/* 7. AUTO-BACKUP TO GMAIL / GOOGLE DRIVE (DIRECTLY ABOVE DANGER ZONE) */}
      {/* ================================================================== */}
      <section className="py-5 space-y-3" data-testid="auto-backup-settings">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-[#1B7F4B] flex items-center justify-center shrink-0">
            <CloudUpload className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">Auto-Backup to Gmail / Drive</h3>
            <p className="text-[11px] text-gray-500">
              Automatically sends a full JSON backup to your Google Apps Script webhook whenever older orders archive
            </p>
          </div>
        </div>

        {webhookError && (
          <div className="bg-red-50 text-red-700 rounded-xl px-3 py-2 text-xs font-semibold">
            {webhookError}
          </div>
        )}
        {webhookSuccess && (
          <div className="bg-emerald-50 text-[#1B7F4B] rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{webhookSuccess}</span>
          </div>
        )}

        <form onSubmit={handleSaveBackupWebhook} className="space-y-3">
          <div>
            <label htmlFor="backup-webhook-url" className="block text-xs font-semibold text-gray-700 mb-1">
              Google Apps Script Webhook URL
            </label>
            <input
              id="backup-webhook-url"
              type="url"
              value={backupWebhookUrl}
              onChange={(e) => setBackupWebhookUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
            />
            <p className="text-[11px] text-gray-400 mt-1">
              Only secure HTTPS Google Apps Script URLs (script.google.com) are accepted. Leave empty and save to disable.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="submit"
              disabled={savingWebhook || sendingWebhookBackup}
              className="py-2.5 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
            >
              {savingWebhook ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Webhook URL
            </button>

            <button
              type="button"
              disabled={savingWebhook || sendingWebhookBackup || !backupWebhookUrl.trim()}
              onClick={() => void handleSendBackupNow()}
              className="py-2.5 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#1B7F4B] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {sendingWebhookBackup ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              Send Backup Now
            </button>
          </div>
        </form>
      </section>

      {/* ================================================================== */}
      {/* 8. DANGER ZONE (FULL JSON BACKUP + SELECTIVE / FULL RESET)         */}
      {/* ================================================================== */}
      <section className="py-5 space-y-4">
        <div className="flex items-center gap-2.5 text-red-700">
          <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-red-800">Danger Zone</h3>
            <p className="text-[11px] text-red-600">
              Download a full JSON backup before clearing or resetting store data
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-gray-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <p className="text-xs font-extrabold text-gray-900">Full Store Backup (JSON)</p>
            <p className="text-[11px] text-gray-500">
              Includes active + archived orders, items, expenses, mandi ledger, customers & settings
            </p>
          </div>
          <button
            type="button"
            disabled={downloadingBackup}
            onClick={() => void handleDownloadFullBackup()}
            className="px-4 py-2.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition-colors disabled:opacity-60"
          >
            {downloadingBackup ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileJson className="w-4 h-4" />}
            Download Full Backup (JSON)
          </button>
        </div>

        {backupNotice && <p className="text-xs font-semibold text-[#1B7F4B]">{backupNotice}</p>}
        {dangerError && (
          <div className="bg-red-50 text-red-700 rounded-xl px-3 py-2 text-xs font-semibold">
            {dangerError}
          </div>
        )}
        {resetStatus && (
          <div className="bg-emerald-50 text-[#1B7F4B] rounded-xl px-3 py-2 text-xs font-semibold">
            {resetStatus}
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold text-gray-900">Selective / Full Data Reset</p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedDangerKeys(DANGER_OPTIONS.map((o) => o.key))}
                className="text-[11px] font-bold text-red-700 hover:underline"
              >
                Select All
              </button>
              <span className="text-gray-300">·</span>
              <button
                type="button"
                onClick={() => setSelectedDangerKeys([])}
                className="text-[11px] font-bold text-gray-600 hover:underline"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {DANGER_OPTIONS.map((opt) => {
              const checked = selectedDangerKeys.includes(opt.key);
              return (
                <label
                  key={opt.key}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl cursor-pointer transition-colors ${
                    checked ? 'bg-red-50' : 'bg-gray-50/70 hover:bg-gray-100/70'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDangerKey(opt.key)}
                    className="mt-0.5 w-4 h-4 accent-red-600 rounded shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gray-900">{opt.label}</p>
                    <p className="text-[11px] text-gray-500">{opt.description}</p>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 pt-2">
            <div className="flex-1">
              <label htmlFor="danger-reset-confirm" className="block text-xs font-bold text-red-800 mb-1">
                Type <span className="font-mono bg-red-100 px-1.5 py-0.5 rounded">RESET</span> to confirm permanent deletion
              </label>
              <input
                id="danger-reset-confirm"
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="Type RESET"
                className="w-full px-3 py-2.5 bg-gray-50 border border-red-200 rounded-xl text-sm font-mono uppercase focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200"
              />
            </div>

            <button
              type="button"
              disabled={runningReset || selectedDangerKeys.length === 0 || resetConfirmText.trim() !== 'RESET'}
              onClick={() => void handleRunDangerReset()}
              className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
            >
              {runningReset ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              Delete Selected ({selectedDangerKeys.length})
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
