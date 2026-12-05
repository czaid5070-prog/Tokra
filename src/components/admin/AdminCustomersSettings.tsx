// v2
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Download,
  Info,
  Save,
  Smartphone,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { DEFAULT_SETTINGS } from '../../data/seedData';
import {
  batchDeleteCollection,
  clearCatalogCaches,
  exportCollectionDocs,
  fetchCustomers,
  resetSupplierBalancesInBatches,
  saveBusinessSettings,
} from '../../lib/apiService';
import type { BusinessSettings, Customer, OnlinePaymentMode } from '../../types';
import { downloadCsv, formatRs } from '../../utils/calculations';
import { compressImageFile } from '../../utils/imageCompress';

interface AdminCustomersSettingsProps {
  settings: BusinessSettings;
  onSettingsSaved: (next: BusinessSettings) => void;
  onDataReset?: () => Promise<void>;
}

type ResetTargetKey =
  | 'orders'
  | 'customers'
  | 'mandi'
  | 'expenses'
  | 'customerCredit'
  | 'dailySummaries'
  | 'products'
  | 'colonies'
  | 'settings'
  | 'riders';

const DAILY_RESET_OPTIONS: { key: ResetTargetKey; label: string; desc: string }[] = [
  { key: 'orders', label: 'Orders', desc: 'All customer order records (orders collection)' },
  { key: 'customers', label: 'Customers', desc: 'Synced customer directory (customers collection)' },
  {
    key: 'mandi',
    label: 'Mandi Purchases & Supplier Payments',
    desc: 'Deletes purchases + supplierPayments and resets supplier balances to Rs 0',
  },
  { key: 'expenses', label: 'Expenses', desc: 'All daily expense entries (expenses collection)' },
  { key: 'customerCredit', label: 'Customer Udhaar / Credit', desc: 'All credit/udhaar records (customerCredit)' },
  { key: 'dailySummaries', label: 'Daily Profit Summaries', desc: 'Pre-computed daily report totals (dailySummaries)' },
];

const MASTER_RESET_OPTIONS: { key: ResetTargetKey; label: string; desc: string }[] = [
  { key: 'products', label: 'Products & Daily Rates', desc: 'Vegetable catalog (protected master data)' },
  { key: 'colonies', label: 'Colonies & QR Codes', desc: 'Colony list and QR slugs (protected master data)' },
  { key: 'settings', label: 'Business & Payment Settings', desc: 'Store name, WhatsApp, JazzCash/Easypaisa settings' },
  { key: 'riders', label: 'Rider Profiles', desc: 'Rider directory documents (does not delete Auth login)' },
];

export const AdminCustomersSettings: React.FC<AdminCustomersSettingsProps> = ({
  settings,
  onSettingsSaved,
  onDataReset,
}) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [businessNameEn, setBusinessNameEn] = useState(settings.businessNameEn);
  const [businessNameUr, setBusinessNameUr] = useState(settings.businessNameUr);
  const [whatsappNumber, setWhatsappNumber] = useState(settings.whatsappNumber);
  const [deliveryFee, setDeliveryFee] = useState(String(settings.deliveryFee));
  const [freeDeliveryAbove, setFreeDeliveryAbove] = useState(String(settings.freeDeliveryAbove));
  const [urgentDeliveryFee, setUrgentDeliveryFee] = useState(String(settings.urgentDeliveryFee ?? 50));

  // Online Payment Setup (Personal vs Business)
  const [onlinePaymentEnabled, setOnlinePaymentEnabled] = useState(
    Boolean(settings.onlinePaymentEnabled || settings.jazzcashEnabled || settings.easypaisaEnabled)
  );
  const [onlinePaymentMode, setOnlinePaymentMode] = useState<OnlinePaymentMode>(
    settings.onlinePaymentMode === 'business' ? 'business' : 'personal'
  );
  const [onlineAccountName, setOnlineAccountName] = useState(
    settings.onlineAccountName || settings.jazzcashTitle || settings.easypaisaTitle || ''
  );
  const [onlineAccountNumber, setOnlineAccountNumber] = useState(
    settings.onlineAccountNumber || settings.jazzcashNumber || settings.easypaisaNumber || ''
  );
  const [onlineBusinessName, setOnlineBusinessName] = useState(settings.onlineBusinessName || '');
  const [onlineQrCode, setOnlineQrCode] = useState(
    settings.onlineQrCode || settings.jazzcashQr || settings.easypaisaQr || ''
  );
  const [onlineTillId, setOnlineTillId] = useState(settings.onlineTillId || '');

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Danger Zone Reset Data state
  const [selectedReset, setSelectedReset] = useState<Record<ResetTargetKey, boolean>>({
    orders: false,
    customers: false,
    mandi: false,
    expenses: false,
    customerCredit: false,
    dailySummaries: false,
    products: false,
    colonies: false,
    settings: false,
    riders: false,
  });
  const [exportingBackup, setExportingBackup] = useState(false);
  const [exportedOnce, setExportedOnce] = useState(false);
  const [confirmResetText, setConfirmResetText] = useState('');
  const [resetRunning, setResetRunning] = useState(false);
  const [resetProgress, setResetProgress] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  useEffect(() => {
    setBusinessNameEn(settings.businessNameEn);
    setBusinessNameUr(settings.businessNameUr);
    setWhatsappNumber(settings.whatsappNumber);
    setDeliveryFee(String(settings.deliveryFee));
    setFreeDeliveryAbove(String(settings.freeDeliveryAbove));
    setUrgentDeliveryFee(String(settings.urgentDeliveryFee ?? 50));
    setOnlinePaymentEnabled(
      Boolean(settings.onlinePaymentEnabled || settings.jazzcashEnabled || settings.easypaisaEnabled)
    );
    setOnlinePaymentMode(settings.onlinePaymentMode === 'business' ? 'business' : 'personal');
    setOnlineAccountName(
      settings.onlineAccountName || settings.jazzcashTitle || settings.easypaisaTitle || ''
    );
    setOnlineAccountNumber(
      settings.onlineAccountNumber || settings.jazzcashNumber || settings.easypaisaNumber || ''
    );
    setOnlineBusinessName(settings.onlineBusinessName || '');
    setOnlineQrCode(settings.onlineQrCode || settings.jazzcashQr || settings.easypaisaQr || '');
    setOnlineTillId(settings.onlineTillId || '');
  }, [settings]);

  useEffect(() => {
    fetchCustomers(60).then(setCustomers).catch(() => {});
  }, []);

  const handleQrUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (val: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Compress aggressively to lightweight WebP (~<= 120KB) so GET /api/settings stays fast on D1
    const compressed = await compressImageFile(file, 420, 120_000);
    setter(compressed);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    setSettingsError(null);
    try {
      const next: BusinessSettings = {
        businessNameEn: businessNameEn.trim() || 'TazaSabzi',
        businessNameUr: businessNameUr.trim() || 'تازہ سبزی',
        whatsappNumber: whatsappNumber.trim(),
        deliveryFee: Math.max(0, Number(deliveryFee) || 0),
        freeDeliveryAbove: Math.max(0, Number(freeDeliveryAbove) || 0),
        urgentDeliveryFee:
          urgentDeliveryFee.trim() === ''
            ? 50
            : Math.max(0, Number(urgentDeliveryFee) || 0),
        onlinePaymentEnabled,
        onlinePaymentMode,
        onlineAccountName: onlineAccountName.trim(),
        onlineAccountNumber: onlineAccountNumber.trim(),
        onlineBusinessName: onlineBusinessName.trim(),
        onlineQrCode,
        onlineTillId: onlineTillId.trim(),
        jazzcashEnabled: settings.jazzcashEnabled,
        jazzcashTitle: settings.jazzcashTitle,
        jazzcashNumber: settings.jazzcashNumber,
        jazzcashQr: settings.jazzcashQr,
        easypaisaEnabled: settings.easypaisaEnabled,
        easypaisaTitle: settings.easypaisaTitle,
        easypaisaNumber: settings.easypaisaNumber,
        easypaisaQr: settings.easypaisaQr,
      };
      await saveBusinessSettings(next);
      onSettingsSaved(next);
      setSavedNotice(true);
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const checkedKeys = (Object.keys(selectedReset) as ResetTargetKey[]).filter((k) => selectedReset[k]);

  const getCollectionsForTarget = (key: ResetTargetKey): string[] => {
    if (key === 'mandi') return ['purchases', 'supplierPayments'];
    return [key];
  };

  const handleExportSelectedCsv = async () => {
    if (checkedKeys.length === 0) return;
    setExportingBackup(true);
    setResetError(null);
    setResetProgress('Preparing CSV backup...');
    try {
      const collectionsToExport = Array.from(
        new Set(checkedKeys.flatMap((key) => getCollectionsForTarget(key)))
      );
      let fileCount = 0;
      for (const colName of collectionsToExport) {
        setResetProgress(`Exporting ${colName}...`);
        const docs = await exportCollectionDocs(colName, 2000);
        if (docs.length === 0) continue;
        const headerSet = new Set<string>(['id']);
        for (const doc of docs) {
          for (const k of Object.keys(doc)) headerSet.add(k);
        }
        const headers = Array.from(headerSet);
        const rows = docs.map((d) =>
          headers.map((h) => {
            const val = d[h];
            if (val === null || val === undefined) return '';
            if (typeof val === 'object') return JSON.stringify(val);
            return String(val);
          })
        );
        downloadCsv(`backup-${colName}-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
        fileCount += 1;
      }
      setExportedOnce(true);
      setResetProgress(
        fileCount > 0
          ? `Exported ${fileCount} CSV backup file(s).`
          : 'Selected collections are already empty — nothing to export.'
      );
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Failed to export backup CSV.');
    } finally {
      setExportingBackup(false);
    }
  };

  const handleResetSelectedData = async () => {
    if (checkedKeys.length === 0 || confirmResetText.trim() !== 'RESET') return;
    setResetRunning(true);
    setResetError(null);
    let totalDeleted = 0;

    try {
      const collectionsToDelete = Array.from(
        new Set(checkedKeys.flatMap((key) => getCollectionsForTarget(key)))
      );

      for (const colName of collectionsToDelete) {
        setResetProgress(`Deleting ${colName}... (${totalDeleted} total deleted)`);
        const res = await batchDeleteCollection(colName, (deletedInCol) => {
          setResetProgress(`Deleting ${colName}: ${deletedInCol} removed (Total: ${totalDeleted + deletedInCol})`);
        });
        totalDeleted += res.deleted;
        if (res.errorMessage) {
          setResetError(res.errorMessage);
          setResetRunning(false);
          return;
        }
      }

      if (selectedReset.mandi) {
        setResetProgress('Resetting supplier balances to Rs 0...');
        const supRes = await resetSupplierBalancesInBatches();
        if (supRes.errorMessage) {
          setResetError(supRes.errorMessage);
          setResetRunning(false);
          return;
        }
      }

      if (selectedReset.customers) {
        setCustomers([]);
      }
      if (selectedReset.settings) {
        clearCatalogCaches();
        onSettingsSaved(DEFAULT_SETTINGS);
      }

      setConfirmResetText('');
      setSelectedReset({
        orders: false,
        customers: false,
        mandi: false,
        expenses: false,
        customerCredit: false,
        dailySummaries: false,
        products: false,
        colonies: false,
        settings: false,
        riders: false,
      });
      setResetProgress(`Reset complete: ${totalDeleted} document(s) deleted.`);
      if (onDataReset) {
        await onDataReset();
      }
    } finally {
      setResetRunning(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Settings Section */}
      <section className="space-y-4">
        <h2 className="text-xl font-extrabold text-[#1A201C]">Business &amp; Payment Settings</h2>
        <form onSubmit={handleSaveSettings} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-6 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="s-name-en" className="block text-xs font-semibold text-[#5C665F] mb-1">
                Business Name (English)
              </label>
              <input
                id="s-name-en"
                type="text"
                required
                value={businessNameEn}
                onChange={(e) => setBusinessNameEn(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="s-name-ur" className="block text-xs font-semibold text-[#5C665F] mb-1">
                Business Name (Urdu)
              </label>
              <input
                id="s-name-ur"
                type="text"
                dir="rtl"
                required
                value={businessNameUr}
                onChange={(e) => setBusinessNameUr(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="s-wa" className="block text-xs font-semibold text-[#5C665F] mb-1">
                WhatsApp Number for Receipts &amp; Orders (e.g. 03001234567 or 923001234567)
              </label>
              <input
                id="s-wa"
                type="tel"
                placeholder="03001234567"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
              />
              <p className="text-[11px] text-[#5C665F] mt-1">
                Customers send payment receipt screenshots and order messages to this WhatsApp number.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="s-fee" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  Delivery Fee (Rs)
                </label>
                <input
                  id="s-fee"
                  type="number"
                  min="0"
                  value={deliveryFee}
                  onChange={(e) => setDeliveryFee(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="s-free" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  Free Above (Rs)
                </label>
                <input
                  id="s-free"
                  type="number"
                  min="0"
                  value={freeDeliveryAbove}
                  onChange={(e) => setFreeDeliveryAbove(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="s-urgent-fee" className="block text-xs font-semibold text-[#5C665F] mb-1">
                  Urgent Fee (Rs)
                </label>
                <input
                  id="s-urgent-fee"
                  type="number"
                  min="0"
                  value={urgentDeliveryFee}
                  onChange={(e) => setUrgentDeliveryFee(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Online Payment Mode Configuration (Personal vs Business) */}
          <div className="border-t border-stone-200 pt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-extrabold text-[#1A201C] flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#15803d]" />
                <span>Online Payment Setup (Personal vs Business Mode)</span>
              </h3>
              <label className="inline-flex items-center gap-2.5 cursor-pointer bg-[#FAF9F6] border border-stone-200 rounded-xl px-3.5 py-2">
                <input
                  type="checkbox"
                  checked={onlinePaymentEnabled}
                  onChange={(e) => setOnlinePaymentEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#15803d]"
                />
                <span className="text-xs font-bold text-[#1A201C]">Enable Online Payments at Checkout</span>
              </label>
            </div>

            <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 flex items-start gap-2 text-xs text-blue-900">
              <Info className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p>
                <strong>Frictionless Flow:</strong> Customers do not enter any Transaction ID (TID). They choose{' '}
                <strong>Online Payment (Pay Now)</strong> or <strong>Online Payment on Order Received</strong>, see
                your active Personal or Business QR details at checkout &amp; order tracking, and tap{' '}
                <strong>Send Receipt on WhatsApp</strong>.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setOnlinePaymentMode('personal')}
                className={`min-h-[54px] rounded-2xl border-2 px-4 py-3 text-start flex items-center gap-3 transition ${
                  onlinePaymentMode === 'personal'
                    ? 'border-[#15803d] bg-emerald-50 text-[#15803d]'
                    : 'border-stone-200 bg-[#FAF9F6] text-[#1A201C]'
                }`}
              >
                <UserCheck className="w-5 h-5 shrink-0" />
                <div>
                  <div className="text-sm font-extrabold">Personal Account Mode</div>
                  <div className="text-[11px] opacity-80">Account Holder Name + Mobile / Account Number</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setOnlinePaymentMode('business')}
                className={`min-h-[54px] rounded-2xl border-2 px-4 py-3 text-start flex items-center gap-3 transition ${
                  onlinePaymentMode === 'business'
                    ? 'border-[#15803d] bg-emerald-50 text-[#15803d]'
                    : 'border-stone-200 bg-[#FAF9F6] text-[#1A201C]'
                }`}
              >
                <Building2 className="w-5 h-5 shrink-0" />
                <div>
                  <div className="text-sm font-extrabold">Business Account Mode</div>
                  <div className="text-[11px] opacity-80">Business Name + Business QR Code + Optional Till ID</div>
                </div>
              </button>
            </div>

            {onlinePaymentMode === 'personal' ? (
              <div className="rounded-2xl border border-stone-200 bg-[#FAF9F6] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="online-acc-name" className="block text-xs font-semibold text-[#5C665F] mb-1">
                    Account Holder Name
                  </label>
                  <input
                    id="online-acc-name"
                    type="text"
                    placeholder="e.g. Muhammad Ali"
                    value={onlineAccountName}
                    onChange={(e) => setOnlineAccountName(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="online-acc-num" className="block text-xs font-semibold text-[#5C665F] mb-1">
                    Mobile / Account Number (JazzCash / Easypaisa / Raast)
                  </label>
                  <input
                    id="online-acc-num"
                    type="tel"
                    placeholder="03001234567"
                    value={onlineAccountNumber}
                    onChange={(e) => setOnlineAccountNumber(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-stone-200 bg-[#FAF9F6] p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="online-biz-name" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Business Name
                    </label>
                    <input
                      id="online-biz-name"
                      type="text"
                      placeholder="e.g. TazaSabzi Fresh Mart"
                      value={onlineBusinessName}
                      onChange={(e) => setOnlineBusinessName(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="online-till-id" className="block text-xs font-semibold text-[#5C665F] mb-1">
                      Till / Account ID (Optional)
                    </label>
                    <input
                      id="online-till-id"
                      type="text"
                      placeholder="e.g. 98765432"
                      value={onlineTillId}
                      onChange={(e) => setOnlineTillId(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-[#5C665F]">
                    Business QR Code (auto-compressed WebP for fast D1 loading)
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="min-h-[42px] px-4 rounded-xl border border-dashed border-stone-300 bg-white text-xs font-semibold text-[#15803d] flex items-center gap-1.5 cursor-pointer hover:bg-emerald-50">
                      <Upload className="w-4 h-4" />
                      <span>{onlineQrCode ? 'Change Business QR' : 'Upload Business QR'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleQrUpload(e, setOnlineQrCode)}
                        className="hidden"
                      />
                    </label>
                    {onlineQrCode && (
                      <>
                        <img
                          src={onlineQrCode}
                          alt="Business QR preview"
                          className="w-16 h-16 rounded-xl border border-stone-200 object-contain bg-white p-1"
                        />
                        <button
                          type="button"
                          onClick={() => setOnlineQrCode('')}
                          className="text-xs font-semibold text-red-600 hover:underline"
                        >
                          Remove QR
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {settingsError && (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
              {settingsError}
            </div>
          )}

          <div className="flex items-center justify-between">
            {savedNotice ? (
              <span className="text-xs font-semibold text-[#15803d]">Settings saved to database!</span>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 rounded-xl bg-[#15803d] text-white text-sm font-bold flex items-center gap-2 hover:bg-[#166534] disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Customers List */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-extrabold text-[#1A201C] flex items-center gap-2">
            <Users className="w-5 h-5 text-[#15803d]" />
            <span>Customers ({customers.length})</span>
          </h3>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'customers-list.csv',
                ['Name', 'Phone', 'Colony', 'House/Flat', 'Orders', 'Total Spent (Rs)'],
                customers.map((c) => [c.name, c.phone, c.lastColonySlug, c.lastHouseNo, c.totalOrders, c.totalSpent])
              )
            }
            className="min-h-[38px] px-3.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-[#15803d]" />
            <span>Export CSV</span>
          </button>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 overflow-x-auto shadow-sm">
          <table className="w-full text-sm text-start">
            <thead className="bg-[#FAF9F6] text-xs text-[#5C665F] border-b border-stone-200">
              <tr>
                <th className="py-3 px-4 text-start">Customer</th>
                <th className="py-3 px-4 text-start">Phone</th>
                <th className="py-3 px-4 text-start">Address</th>
                <th className="py-3 px-4 text-end">Orders</th>
                <th className="py-3 px-4 text-end">Total Spent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-[#5C665F]">
                    Customers appear automatically after syncing orders.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-bold text-[#1A201C]">{c.name}</td>
                    <td className="py-3 px-4 font-mono text-xs">{c.phone}</td>
                    <td className="py-3 px-4 text-xs text-[#5C665F]">
                      {c.lastColonySlug} · {c.lastHouseNo}
                    </td>
                    <td className="py-3 px-4 text-end tabular-nums">{c.totalOrders}</td>
                    <td className="py-3 px-4 text-end tabular-nums font-bold text-[#15803d]">
                      {formatRs(c.totalSpent)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Danger Zone: Reset Data */}
      <section className="space-y-4">
        <div className="rounded-2xl border-2 border-red-200 bg-red-50/40 p-5 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-red-900">Danger Zone: Reset Data</h3>
              <p className="text-xs text-red-800 mt-0.5">
                Permanently delete selected data in batches of 500. Export a CSV backup before resetting. Master data
                (products, colonies, settings, riders) stays untouched unless explicitly ticked below.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Daily Operational Data */}
            <div className="bg-white rounded-xl border border-stone-200 p-4 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#5C665F]">
                Operational &amp; Accounting Data
              </h4>
              {DAILY_RESET_OPTIONS.map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-stone-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedReset[opt.key]}
                    disabled={resetRunning}
                    onChange={(e) =>
                      setSelectedReset((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                    }
                    className="w-4 h-4 mt-0.5 accent-red-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-[#1A201C]">{opt.label}</div>
                    <div className="text-[11px] text-[#5C665F]">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            {/* Protected Master Data */}
            <div className="bg-white rounded-xl border border-amber-200 p-4 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-amber-800">
                Protected Master Data (Tick Only If Intended)
              </h4>
              {MASTER_RESET_OPTIONS.map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-amber-50/40 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedReset[opt.key]}
                    disabled={resetRunning}
                    onChange={(e) =>
                      setSelectedReset((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                    }
                    className="w-4 h-4 mt-0.5 accent-red-600"
                  />
                  <div>
                    <div className="text-xs font-bold text-[#1A201C]">{opt.label}</div>
                    <div className="text-[11px] text-[#5C665F]">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Step 1: CSV Backup + Step 2: Type RESET */}
          <div className="bg-white rounded-xl border border-red-200 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[#1A201C]">Step 1: Export CSV Backup First (Recommended)</p>
                <p className="text-[11px] text-[#5C665F]">
                  Downloads CSV files for every selected collection before deletion.
                </p>
              </div>
              <button
                type="button"
                disabled={checkedKeys.length === 0 || exportingBackup || resetRunning}
                onClick={handleExportSelectedCsv}
                className="min-h-[40px] px-4 rounded-xl border border-stone-300 bg-white text-xs font-bold text-[#1A201C] flex items-center gap-1.5 hover:bg-stone-50 disabled:opacity-50"
              >
                <Download className="w-4 h-4 text-[#15803d]" />
                <span>{exportingBackup ? 'Exporting...' : exportedOnce ? 'Export CSV Again' : 'Export CSV Backup'}</span>
              </button>
            </div>

            <div className="border-t border-stone-100 pt-4 flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label htmlFor="confirm-reset-input" className="block text-xs font-bold text-red-900 mb-1">
                  Step 2: Type <span className="font-mono bg-red-100 px-1.5 py-0.5 rounded">RESET</span> to confirm
                  permanent deletion
                </label>
                <input
                  id="confirm-reset-input"
                  type="text"
                  placeholder="RESET"
                  value={confirmResetText}
                  disabled={resetRunning}
                  onChange={(e) => setConfirmResetText(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-red-300 px-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-600"
                />
              </div>

              <button
                type="button"
                disabled={checkedKeys.length === 0 || confirmResetText.trim() !== 'RESET' || resetRunning}
                onClick={handleResetSelectedData}
                className="min-h-[42px] px-5 rounded-xl bg-red-700 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 hover:bg-red-800 disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4" />
                <span>{resetRunning ? 'Deleting...' : `Reset Selected (${checkedKeys.length})`}</span>
              </button>
            </div>

            {resetProgress && (
              <div className="rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-xs font-semibold text-[#1A201C]">
                {resetProgress}
              </div>
            )}

            {resetError && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-800">
                {resetError}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
