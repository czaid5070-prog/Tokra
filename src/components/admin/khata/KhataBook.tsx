import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertCircle, BookOpen, RefreshCw, ShieldCheck, Users, X } from 'lucide-react';
import type {
  CustomerCredit,
  CustomerCreditPayment,
  EquityPayout,
  PeshgiAdvance,
  Purchase,
  StaffAttendance,
  StaffPartner,
  Supplier,
  SupplierPayment,
  TijoriWorkspaceSnapshot,
} from '../../../types';
import {
  fetchCustomerCreditPayments,
  fetchCustomerCredits,
  fetchEquityPayouts,
  fetchPeshgiAdvances,
  fetchPurchases,
  fetchStaffAttendance,
  fetchStaffPartners,
  fetchSupplierPayments,
  fetchSuppliers,
  fetchTijoriWorkspace,
} from '../../../lib/apiService';
import { getTodayDateKey } from '../../../utils/calculations';
import { KhataPartiesTab } from './KhataPartiesTab';
import { KhataDailyActivityTab } from './KhataDailyActivityTab';
import { KhataStaffBookTab } from './KhataStaffBookTab';
import { KhataTijoriFridayTab } from './KhataTijoriFridayTab';

type KhataSubTab = 'parties' | 'daily' | 'team' | 'tijori';

export const KhataBook: React.FC = () => {
  const [activeTab, setActiveTab] = useState<KhataSubTab>('parties');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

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
  const [tijoriWorkspace, setTijoriWorkspace] = useState<TijoriWorkspaceSnapshot | null>(null);

  const loadAll = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    setLoadError(null);

    try {
      const currentMonth = getTodayDateKey().slice(0, 7);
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
        workspaceRes,
      ] = await Promise.all([
        fetchCustomerCredits(),
        fetchCustomerCreditPayments(),
        fetchSuppliers(),
        fetchPurchases(),
        fetchSupplierPayments(),
        fetchStaffPartners(),
        fetchPeshgiAdvances(),
        fetchEquityPayouts(),
        fetchStaffAttendance({ month: currentMonth }),
        fetchTijoriWorkspace(),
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
      setTijoriWorkspace(workspaceRes);
      setRefreshSignal((s) => s + 1);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Khata Book data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(true);
  }, [loadAll]);

  const TABS: { id: KhataSubTab; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    { id: 'parties', label: 'Parties', shortLabel: 'Parties', icon: <BookOpen className="h-4 w-4 shrink-0" /> },
    { id: 'daily', label: 'Daily Activity', shortLabel: 'Daily', icon: <Activity className="h-4 w-4 shrink-0" /> },
    { id: 'team', label: 'Team', shortLabel: 'Team', icon: <Users className="h-4 w-4 shrink-0" /> },
    { id: 'tijori', label: 'Tijori & Friday', shortLabel: 'Tijori', icon: <ShieldCheck className="h-4 w-4 shrink-0" /> },
  ];

  return (
    <div className="w-full bg-white pb-14">
      {/* Compact Flat Header */}
      <div className="flex items-center justify-between gap-2 px-4 sm:px-6 pt-2 pb-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900">
            Tokra Khata Book
          </h2>
          <p className="text-xs text-slate-500">
            Parties · Daily · Team · Tijori (Cash &amp; Bank Only)
          </p>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={() => void loadAll(false)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-100 px-3 text-xs font-semibold text-slate-700 hover:bg-gray-200 disabled:opacity-50 shrink-0"
          aria-label="Refresh Khata"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="mx-4 sm:mx-6 mb-3 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="break-words">{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            aria-label="Dismiss Khata error"
            className="p-1 rounded hover:bg-red-100 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sticky Flat 4-Tab Bar (offset strictly below sticky Tokra top header so it never overlaps on mobile) */}
      <div
        role="tablist"
        aria-label="Khata sections"
        className="sticky top-[88px] sm:top-[92px] z-30 grid grid-cols-4 bg-white border-y border-gray-100"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={active}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 min-h-[48px] px-1.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold border-b-2 transition-colors ${
                active
                  ? 'border-[#16A34A] text-[#16A34A] bg-emerald-50/30'
                  : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-gray-50'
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
        <div className="px-4 py-12 text-center text-sm text-slate-400">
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
              onRefresh={() => loadAll(false)}
            />
          )}

          {activeTab === 'daily' && (
            <KhataDailyActivityTab
              refreshSignal={refreshSignal}
              onMutated={() => loadAll(false)}
            />
          )}

          {activeTab === 'team' && (
            <KhataStaffBookTab
              staffMembers={staffMembers}
              peshgiAdvances={peshgiAdvances}
              equityPayouts={equityPayouts}
              attendanceRecords={attendanceRecords}
              workspace={tijoriWorkspace}
              onRefresh={() => loadAll(false)}
            />
          )}

          {activeTab === 'tijori' && (
            <KhataTijoriFridayTab
              workspace={tijoriWorkspace}
              onRefresh={() => loadAll(false)}
            />
          )}
        </>
      )}
    </div>
  );
};
