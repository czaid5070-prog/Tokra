// v2
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus, Receipt, Store } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  addPurchaseAndUpdateSupplier,
  fetchOrdersByDate,
  fetchPurchasesByDate,
  fetchSupplierPayments,
  fetchSuppliers,
  recordSupplierPayment,
  saveSupplier,
} from '../../lib/apiService';
import type { Order, Product, Purchase, Supplier, SupplierPayment } from '../../types';
import {
  aggregateMandiShoppingList,
  calculateMandiDailyResult,
  downloadCsv,
  formatQtyLabel,
  formatRs,
  getTodayDateKey,
} from '../../utils/calculations';

interface AdminMandiAccountProps {
  products: Product[];
  onDataChanged: () => Promise<void>;
}

export const AdminMandiAccount: React.FC<AdminMandiAccountProps> = ({ products, onDataChanged }) => {
  const { lang } = useLanguage();
  const [dateKey, setDateKey] = useState(getTodayDateKey());
  const [orders, setOrders] = useState<Order[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [loading, setLoading] = useState(true);

  // Add Supplier state
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supLocation, setSupLocation] = useState('Sabzi Mandi');

  // Add Purchase state
  const [vegName, setVegName] = useState('');
  const [productId, setProductId] = useState('');
  const [kgBought, setKgBought] = useState('');
  const [ratePerKg, setRatePerKg] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [paidNow, setPaidNow] = useState('');
  const [purchaseNote, setPurchaseNote] = useState('');

  // Supplier Payment state
  const [paySupplierId, setPaySupplierId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ordList, purList, supList, payList] = await Promise.all([
        fetchOrdersByDate(dateKey),
        fetchPurchasesByDate(dateKey),
        fetchSuppliers(),
        fetchSupplierPayments(),
      ]);
      setOrders(ordList);
      setPurchases(purList);
      setSuppliers(supList);
      setPayments(payList);
      if (supList.length > 0 && !supplierId) setSupplierId(supList[0].id);
      if (supList.length > 0 && !paySupplierId) setPaySupplierId(supList[0].id);
    } finally {
      setLoading(false);
    }
  }, [dateKey, supplierId, paySupplierId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const shoppingList = useMemo(() => aggregateMandiShoppingList(orders), [orders]);
  const paymentsToday = useMemo(() => payments.filter((p) => p.dateKey === dateKey), [payments, dateKey]);
  const dailyResult = useMemo(
    () => calculateMandiDailyResult(orders, purchases, paymentsToday),
    [orders, purchases, paymentsToday]
  );

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supName.trim()) return;
    const id = `sup_${Date.now().toString(36)}`;
    await saveSupplier(id, {
      name: supName.trim(),
      phone: supPhone.trim(),
      mandiLocation: supLocation.trim() || 'Sabzi Mandi',
      totalBought: 0,
      totalPaid: 0,
      balance: 0,
    });
    setSupName('');
    setSupPhone('');
    await loadAll();
  };

  const handleAddPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === supplierId);
    const kg = Number(kgBought);
    const rate = Number(ratePerKg);
    const total = Math.round(kg * rate);
    const paid = Number(paidNow) || 0;
    if (!sup || !vegName.trim() || !(kg > 0) || rate < 0) return;

    const id = `pur_${Date.now().toString(36)}`;
    await addPurchaseAndUpdateSupplier(
      id,
      {
        dateKey,
        vegetableName: vegName.trim(),
        productId,
        kgBought: kg,
        ratePerKg: rate,
        totalAmount: total,
        supplierId: sup.id,
        supplierName: sup.name,
        amountPaidNow: paid,
        note: purchaseNote.trim(),
      },
      sup
    );
    setVegName('');
    setKgBought('');
    setRatePerKg('');
    setPaidNow('');
    setPurchaseNote('');
    await loadAll();
    await onDataChanged();
  };

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    const sup = suppliers.find((s) => s.id === paySupplierId);
    const amt = Number(payAmount);
    if (!sup || !(amt > 0)) return;
    const id = `spay_${Date.now().toString(36)}`;
    await recordSupplierPayment(
      id,
      {
        supplierId: sup.id,
        supplierName: sup.name,
        dateKey,
        amount: amt,
        note: payNote.trim() || 'Mandi Khata Payment',
      },
      sup
    );
    setPayAmount('');
    setPayNote('');
    await loadAll();
    await onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-[#1A201C]">
            {lang === 'ur' ? 'کیٹیگری 1: منڈی کھاتہ (روزانہ)' : 'Category 1: Mandi Account (Daily)'}
          </h2>
          <p className="text-xs text-[#5C665F]">
            {lang === 'ur'
              ? 'خودکار منڈی خریداری فہرست، منڈی خریداری، آڑھتی کھاتہ اور یومیہ منافع۔'
              : 'Auto shopping list, mandi purchases, supplier khata & daily profit.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            aria-label="Mandi date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
          />
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `mandi-purchases-${dateKey}.csv`,
                ['Date', 'Vegetable', 'Kg Bought', 'Rate/Kg', 'Total (Rs)', 'Paid Now', 'Supplier', 'Note'],
                purchases.map((p) => [
                  p.dateKey,
                  p.vegetableName,
                  p.kgBought,
                  p.ratePerKg,
                  p.totalAmount,
                  p.amountPaidNow,
                  p.supplierName,
                  p.note,
                ])
              )
            }
            className="min-h-[40px] px-3.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-[#15803d]" />
            <span>{lang === 'ur' ? 'CSV ڈاؤن لوڈ' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {/* Daily Result Banner */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <div className="text-xs text-[#5C665F]">{lang === 'ur' ? 'آج کی فروخت' : 'Today Sales'}</div>
          <div className="text-lg font-extrabold text-[#1A201C] tabular-nums">{formatRs(dailyResult.totalSales)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <div className="text-xs text-[#5C665F]">{lang === 'ur' ? 'منڈی خریداری' : 'Mandi Purchases'}</div>
          <div className="text-lg font-extrabold text-[#1A201C] tabular-nums">{formatRs(dailyResult.totalMandiCost)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <div className="text-xs text-[#5C665F]">{lang === 'ur' ? 'مجموعی منافع' : 'Gross Profit'}</div>
          <div className={`text-lg font-extrabold tabular-nums ${dailyResult.grossProfit >= 0 ? 'text-[#15803d]' : 'text-red-600'}`}>
            {formatRs(dailyResult.grossProfit)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4">
          <div className="text-xs text-[#5C665F]">{lang === 'ur' ? 'آج ادا شدہ رقم' : 'Paid Today'}</div>
          <div className="text-lg font-extrabold text-[#15803d] tabular-nums">{formatRs(dailyResult.paidToMandi)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200 p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-[#5C665F]">{lang === 'ur' ? 'آج منڈی بقایا' : 'Due to Mandi Today'}</div>
          <div className="text-lg font-extrabold text-amber-700 tabular-nums">{formatRs(dailyResult.dueToMandi)}</div>
        </div>
      </div>

      {/* Auto Shopping List */}
      <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#1A201C]">
            {lang === 'ur' ? `خودکار منڈی خریداری فہرست (${dateKey})` : `Auto Mandi Shopping List (${dateKey})`}
          </h3>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `mandi-shopping-list-${dateKey}.csv`,
                ['Vegetable', 'Urdu', 'Total Needed', 'Unit', 'Orders Count'],
                shoppingList.map((r) => [r.nameEn, r.nameUr, r.totalQty, r.unit, r.orderCount])
              )
            }
            className="text-xs font-semibold text-[#15803d] hover:underline"
          >
            {lang === 'ur' ? 'فہرست CSV ڈاؤن لوڈ' : 'Export List CSV'}
          </button>
        </div>
        {loading ? (
          <div className="h-16 bg-stone-100 rounded-xl animate-pulse" />
        ) : shoppingList.length === 0 ? (
          <p className="text-xs text-[#5C665F]">
            {lang === 'ur' ? `${dateKey} کے لیے ابھی کوئی آرڈر نہیں آیا۔` : `No orders placed for ${dateKey} yet.`}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {shoppingList.map((row) => (
              <div
                key={row.productId}
                className="flex items-center justify-between rounded-xl bg-[#FAF9F6] border border-stone-200 px-3.5 py-2.5"
              >
                <div>
                  <div className="text-sm font-bold text-[#1A201C]">
                    {lang === 'ur' ? row.nameUr || row.nameEn : row.nameEn}
                  </div>
                  <div className="text-xs text-[#5C665F]">
                    {lang === 'ur' ? row.nameEn : row.nameUr} · {row.orderCount}{' '}
                    {lang === 'ur' ? 'آرڈرز' : 'orders'}
                  </div>
                </div>
                <div className="text-sm font-extrabold text-[#15803d] tabular-nums">
                  {formatQtyLabel(row.totalQty, row.unit, lang)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add Mandi Seller & Enter Mandi Purchase */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form onSubmit={handleAddSupplier} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3 shadow-sm">
          <h3 className="text-sm font-bold text-[#1A201C] flex items-center gap-2">
            <Store className="w-4 h-4 text-[#15803d]" />
            <span>{lang === 'ur' ? 'نیا منڈی آڑھتی شامل کریں' : 'Add Mandi Seller (Arhti / Supplier)'}</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              placeholder={lang === 'ur' ? 'آڑھتی کا نام *' : 'Seller Name *'}
              value={supName}
              onChange={(e) => setSupName(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
            />
            <input
              type="tel"
              placeholder={lang === 'ur' ? 'فون نمبر' : 'Phone'}
              value={supPhone}
              onChange={(e) => setSupPhone(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
            />
            <input
              type="text"
              placeholder={lang === 'ur' ? 'منڈی / دکان نمبر' : 'Mandi / Shop #'}
              value={supLocation}
              onChange={(e) => setSupLocation(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
            />
          </div>
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-xl bg-stone-900 text-white text-xs font-bold hover:bg-stone-800"
          >
            {lang === 'ur' ? 'آڑھتی شامل کریں' : 'Add Supplier'}
          </button>
        </form>

        <form onSubmit={handleAddPurchase} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3 shadow-sm">
          <h3 className="text-sm font-bold text-[#1A201C] flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#15803d]" />
            <span>{lang === 'ur' ? 'منڈی خریداری درج کریں' : 'Record Mandi Purchase'}</span>
          </h3>
          {suppliers.length === 0 ? (
            <p className="text-xs text-amber-700">
              {lang === 'ur'
                ? 'خریداری درج کرنے کے لیے پہلے بائیں جانب ایک منڈی آڑھتی شامل کریں۔'
                : 'First add a Mandi Seller on the left to record purchases.'}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  aria-label="Select vegetable"
                  value={productId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setProductId(pid);
                    const found = products.find((p) => p.id === pid);
                    if (found) setVegName(found.nameEn);
                  }}
                  className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
                >
                  <option value="">{lang === 'ur' ? 'اپنی سبزی لکھیں...' : 'Custom Vegetable...'}</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {lang === 'ur' ? p.nameUr : p.nameEn}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder={lang === 'ur' ? 'سبزی کا نام *' : 'Vegetable Name *'}
                  value={vegName}
                  onChange={(e) => setVegName(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
                />
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  required
                  placeholder={lang === 'ur' ? 'خریدے گئے کلو / یونٹس *' : 'Kg / Units Bought *'}
                  value={kgBought}
                  onChange={(e) => setKgBought(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
                />
                <input
                  type="number"
                  min="0"
                  required
                  placeholder={lang === 'ur' ? 'منڈی ریٹ (روپے) *' : 'Mandi Rate (Rs) *'}
                  value={ratePerKg}
                  onChange={(e) => setRatePerKg(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
                />
                <select
                  aria-label="Mandi Supplier"
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  placeholder={lang === 'ur' ? 'ابھی ادا کی گئی نقد رقم (روپے)' : 'Paid Cash Now (Rs)'}
                  value={paidNow}
                  onChange={(e) => setPaidNow(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#15803d] tabular-nums">
                  {lang === 'ur' ? 'کل رقم:' : 'Total:'}{' '}
                  {formatRs((Number(kgBought) || 0) * (Number(ratePerKg) || 0))}
                </span>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-xl bg-[#15803d] text-white text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'ur' ? 'خریداری محفوظ کریں' : 'Save Purchase'}</span>
                </button>
              </div>
            </>
          )}
        </form>
      </div>

      {/* Per-Supplier Khata + Payment Entry */}
      <div className="bg-white rounded-2xl border border-stone-200 p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#1A201C]">
            {lang === 'ur' ? 'آڑھتی کھاتہ (تفصیلات)' : 'Per-Supplier Khata'}
          </h3>
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'mandi-suppliers-khata.csv',
                ['Supplier', 'Phone', 'Location', 'Total Bought', 'Total Paid', 'Remaining Balance'],
                suppliers.map((s) => [s.name, s.phone, s.mandiLocation, s.totalBought, s.totalPaid, s.balance])
              )
            }
            className="text-xs font-semibold text-[#15803d] hover:underline"
          >
            {lang === 'ur' ? 'کھاتہ CSV ڈاؤن لوڈ' : 'Export Khata CSV'}
          </button>
        </div>

        {suppliers.length > 0 && (
          <form onSubmit={handlePaySupplier} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-[#FAF9F6] p-3.5 rounded-xl border border-stone-200">
            <select
              aria-label="Pay supplier"
              value={paySupplierId}
              onChange={(e) => setPaySupplierId(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm bg-white"
            >
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({lang === 'ur' ? 'بقایا:' : 'Due:'} {formatRs(s.balance)})
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              required
              placeholder={lang === 'ur' ? 'ادائیگی کی رقم (روپے) *' : 'Payment Amount (Rs) *'}
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
            />
            <input
              type="text"
              placeholder={lang === 'ur' ? 'نوٹ (مثلاً نقد)' : 'Note (e.g. Cash)'}
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              className="min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
            />
            <button
              type="submit"
              className="min-h-[40px] rounded-xl bg-[#15803d] text-white text-xs font-bold hover:bg-[#166534]"
            >
              {lang === 'ur' ? 'ادائیگی درج کریں' : 'Record Payment'}
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-start">
            <thead className="text-xs text-[#5C665F] border-b border-stone-200">
              <tr>
                <th className="py-2.5 text-start">{lang === 'ur' ? 'آڑھتی' : 'Supplier'}</th>
                <th className="py-2.5 text-end">{lang === 'ur' ? 'کل خریداری' : 'Total Bought'}</th>
                <th className="py-2.5 text-end">{lang === 'ur' ? 'کل ادا شدہ' : 'Total Paid'}</th>
                <th className="py-2.5 text-end">{lang === 'ur' ? 'باقی رقم' : 'Remaining Balance'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 font-semibold text-[#1A201C]">
                    {s.name} <span className="text-xs font-normal text-[#5C665F]">· {s.mandiLocation}</span>
                  </td>
                  <td className="py-2.5 text-end tabular-nums">{formatRs(s.totalBought)}</td>
                  <td className="py-2.5 text-end tabular-nums text-[#15803d]">{formatRs(s.totalPaid)}</td>
                  <td className="py-2.5 text-end tabular-nums font-bold text-amber-700">{formatRs(s.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {payments.length > 0 && (
          <div className="pt-3 border-t border-stone-100">
            <h4 className="text-xs font-bold text-[#5C665F] mb-2">
              {lang === 'ur' ? 'حالیہ آڑھتی ادائیگیوں کا ریکارڈ' : 'Recent Supplier Payment History'}
            </h4>
            <div className="space-y-1.5 text-xs">
              {payments.slice(0, 8).map((p) => (
                <div key={p.id} className="flex justify-between text-[#1A201C]">
                  <span>{p.dateKey} · {p.supplierName} ({p.note})</span>
                  <span className="font-bold text-[#15803d] tabular-nums">{formatRs(p.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
