import React, { useCallback, useEffect, useState } from 'react';
import { Activity, BookOpen, RefreshCw, ShieldCheck, Users } from 'lucide-react';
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
import { KhataPartiesTab } from './KhataPartiesTab';
import { KhataDailyActivityTab } from './KhataDailyActivityTab';
import { KhataStaffBookTab } from './KhataStaffBookTab';
import { KhataTijoriFridayTab } from './KhataTijoriFridayTab';

type KhataSubTab = 'parties' | 'daily' | 'staff' | 'tijori';

export const KhataBook: React.FC = () => {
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
  const [tijoriWorkspace, setTijoriWorkspace] = useState<TijoriWorkspaceSnapshot | null>(null);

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
        fetchStaffAttendance(),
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

  const TABS: { id: KhataSubTab; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    { id: 'parties', label: 'Parties', shortLabel: 'Parties', icon: <BookOpen className="h-4 w-4 shrink-0" /> },
    { id: 'daily', label: 'Daily Activity', shortLabel: 'Daily', icon: <Activity className="h-4 w-4 shrink-0" /> },
    { id: 'staff', label: 'Staff Book', shortLabel: 'Staff', icon: <Users className="h-4 w-4 shrink-0" /> },
    { id: 'tijori', label: 'Tijori & Friday', shortLabel: 'Tijori', icon: <ShieldCheck className="h-4 w-4 shrink-0" /> },
  ];

  return (
    <div className="mx-auto max-w-4xl pb-12 space-y-4">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900">
            Tokra Khata Book
          </h2>
          <p className="text-xs text-slate-500">
            Parties, Daily Activity, Staff &amp; Tijori — Cash &amp; Bank Only
          </p>
        </div>

        <button
          type="button"
          disabled={refreshing}
          onClick={() => void loadAll(false)}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          aria-label="Refresh Khata"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* Exactly 4 Clean Sub-Tabs */}
      <div
        role="tablist"
        aria-label="Khata sections"
        className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-200 bg-white p-1.5"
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
              onRefresh={() => loadAll(false)}
            />
          )}

          {activeTab === 'daily' && (
            <KhataDailyActivityTab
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
              onRefresh={() => loadAll(false)}
            />
          )}

          {activeTab === 'tijori' && (
            <KhataTijoriFridayTab
              workspace={tijoriWorkspace}
              staffMembers={staffMembers}
              onRefresh={() => loadAll(false)}
            />
          )}
        </>
      )}
    </div>
  );
};
