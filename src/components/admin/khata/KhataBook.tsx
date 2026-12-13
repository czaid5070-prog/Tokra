import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, RefreshCw, ShieldCheck, Users, Wallet } from 'lucide-react';
import { useLanguage } from '../../../contexts/LanguageContext';
import type {
  CustomerCredit,
  CustomerCreditPayment,
  EquityPayout,
  FridayHisabSummary,
  LiveWalletSnapshot,
  PeshgiAdvance,
  Purchase,
  StaffAttendance,
  StaffPartner,
  Supplier,
  SupplierPayment,
  TijoriSummary,
} from '../../../types';
import {
  fetchCustomerCreditPayments,
  fetchCustomerCredits,
  fetchEquityPayouts,
  fetchFridayHisab,
  fetchPeshgiAdvances,
  fetchPurchases,
  fetchStaffAttendance,
  fetchStaffPartners,
  fetchSupplierPayments,
  fetchSuppliers,
  fetchTijoriSnapshot,
} from '../../../lib/apiService';
import { KHATA_TEXT } from './khataI18n';
import { KhataPartiesTab } from './KhataPartiesTab';
import { KhataCashbookTab } from './KhataCashbookTab';
import { KhataStaffBookTab } from './KhataStaffBookTab';
import { KhataTijoriFridayTab } from './KhataTijoriFridayTab';
import { KhataFabSheet } from './KhataFabSheet';

type KhataSubTab = 'parties' | 'cashbook' | 'staff' | 'tijori';

export const KhataBook: React.FC = () => {
  const { lang, toggleLang } = useLanguage();
  const t = KHATA_TEXT[lang];

  const [activeTab, setActiveTab] = useState<KhataSubTab>('parties');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  // Shared Khata State
  const [credits, setCredits] = useState<CustomerCredit[]>([]);
  const [creditPayments, setCreditPayments] = useState<CustomerCreditPayment[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffPartner[]>([]);
  const [peshgiAdvances, setPeshgiAdvances] = useState<PeshgiAdvance[]>([]);
  const [equityPayouts, setEquityPayouts] = useState<EquityPayout[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<StaffAttendance[]>([]);
  const [liveWallet, setLiveWallet] = useState<LiveWalletSnapshot | null>(null);
  const [tijoriSummary, setTijoriSummary] = useState<TijoriSummary | null>(null);
  const [fridayHisab, setFridayHisab] = useState<FridayHisabSummary | null>(null);

  const loadAll = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);

    try {
      const [
        creditsRes,
        creditPayRes,
        suppliersRes,
        purchasesRes,
        suppPayRes,
        staffRes,
        peshgiRes,
        payoutsRes,
        attendanceRes,
        tijoriRes,
        fridayRes,
      ] = await Promise.all([
        fetchCustomerCredits(),
        fetchCustomerCreditPayments(),
        fetchSuppliers(),
        fetchPurchases(),
        fetchSupplierPayments(),
        fetchStaffPartners(),
        fetchPeshgiAdvances(),
        fetchEquityPayouts(),
        fetchStaffAttendance(),
        fetchTijoriSnapshot(),
        fetchFridayHisab(),
      ]);

      setCredits(creditsRes);
      setCreditPayments(creditPayRes);
      setSuppliers(suppliersRes);
      setPurchases(purchasesRes);
      setSupplierPayments(suppPayRes);
      setStaffMembers(staffRes);
      setPeshgiAdvances(peshgiRes);
      setEquityPayouts(payoutsRes);
      setAttendanceRecords(attendanceRes);
      setTijoriSummary(tijoriRes.summary);
      setLiveWallet(tijoriRes.liveWallet ?? null);
      setFridayHisab(fridayRes);
      setRefreshSignal((s) => s + 1);
    } catch {
      // keep existing state cleanly on transient error
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(true);
  }, [loadAll]);

  // Pending customers list for quick Vasooli in FAB sheet
  const pendingCustomers = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; balance: number }>();
    for (const c of credits) {
      if (c.balance <= 0) continue;
      const key = c.customerPhone.replace(/\D/g, '').slice(-10) || c.customerName.trim().toLowerCase();
      const prev = map.get(key);
      if (prev) {
        prev.balance += Math.round(c.balance);
      } else {
        map.set(key, { name: c.customerName, phone: c.customerPhone, balance: Math.round(c.balance) });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.balance - a.balance);
  }, [credits]);

  const TABS: { id: KhataSubTab; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    { id: 'parties', label: t.tabParties, shortLabel: lang === 'ur' ? 'پارٹیاں' : 'Parties', icon: <BookOpen className="h-4 w-4 shrink-0" /> },
    { id: 'cashbook', label: t.tabCashbook, shortLabel: lang === 'ur' ? 'روزنامچہ' : 'Cashbook', icon: <Wallet className="h-4 w-4 shrink-0" /> },
    { id: 'staff', label: t.tabStaff, shortLabel: lang === 'ur' ? 'سٹاف' : 'Staff', icon: <Users className="h-4 w-4 shrink-0" /> },
    { id: 'tijori', label: t.tabTijori, shortLabel: lang === 'ur' ? 'تجوری' : 'Tijori', icon: <ShieldCheck className="h-4 w-4 shrink-0" /> },
  ];

  return (
    <div className="mx-auto max-w-4xl pb-24 space-y-4">
      {/* Compact DigiKhata Header with Bilingual Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900">
            {t.khataTitle}
          </h2>
          <p className="text-xs text-slate-500">{t.khataSubtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLang}
            className="min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            title="Switch Khata Language (English / Urdu)"
          >
            {lang === 'ur' ? 'EN' : 'اردو'}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAll(false)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            aria-label="Refresh Khata"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Exactly 4 Clean Sub-Tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-200 bg-white p-1.5">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 min-h-[44px] rounded-xl px-1.5 sm:px-2.5 py-2 text-[11px] sm:text-xs font-bold transition ${
                active
                  ? 'bg-[#16A34A] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {tab.icon}
              <span className="sm:hidden truncate max-w-full">{tab.shortLabel}</span>
              <span className="hidden sm:inline truncate max-w-full">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Sub-Tab Body */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          Loading Tokra Khata Book...
        </div>
      ) : (
        <>
          {activeTab === 'parties' && (
            <KhataPartiesTab
              credits={credits}
              creditPayments={creditPayments}
              suppliers={suppliers}
              purchases={purchases}
              supplierPayments={supplierPayments}
              lang={lang}
              onRefresh={() => loadAll(false)}
            />
          )}

          {activeTab === 'cashbook' && (
            <KhataCashbookTab
              lang={lang}
              refreshSignal={refreshSignal}
              onMutated={() => loadAll(false)}
            />
          )}

          {activeTab === 'staff' && (
            <KhataStaffBookTab
              staffMembers={staffMembers}
              peshgiAdvances={peshgiAdvances}
              equityPayouts={equityPayouts}
              attendanceRecords={attendanceRecords}
              lang={lang}
              onRefresh={() => loadAll(false)}
            />
          )}

          {activeTab === 'tijori' && (
            <KhataTijoriFridayTab
              liveWallet={liveWallet}
              tijoriSummary={tijoriSummary}
              fridayHisab={fridayHisab}
              lang={lang}
              onRefresh={() => loadAll(false)}
            />
          )}
        </>
      )}

      {/* Single Fast Floating Action Button (+) */}
      <KhataFabSheet
        lang={lang}
        suppliers={suppliers}
        staffMembers={staffMembers}
        pendingCustomers={pendingCustomers}
        onSaved={() => loadAll(false)}
      />
    </div>
  );
};
