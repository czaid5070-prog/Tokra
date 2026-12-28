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
import { FlatPanelSkeleton } from '../../ui/FlatSkeleton';

export type KhataSubTab = 'parties' | 'daily' | 'team' | 'tijori';

interface KhataBookProps {
  initialSubTab?: KhataSubTab;
}

export const KhataBook: React.FC<KhataBookProps> = ({ initialSubTab = 'parties' }) => {
  const [activeTab, setActiveTab] = useState<KhataSubTab>(initialSubTab);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialSubTab);
  }, [initialSubTab]);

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
    { id: 'daily', label: 'Daily', shortLabel: 'Daily', icon: <Activity className="h-4 w-4 shrink-0" /> },
    { id: 'team', label: 'Team', shortLabel: 'Team', icon: <Users className="h-4 w-4 shrink-0" /> },
    { id: 'tijori', label: 'Tijori', shortLabel: 'Tijori', icon: <ShieldCheck className="h-4 w-4 shrink-0" /> },
  ];

  return (
    <div className="w-full bg-[#F8F6F0] pb-14">
      {/* Compact Flat Header */}
      <div className="pt-3 pb-3">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E7D32]">
              Tokra Admin
            </p>
            <h2 className="text-[20px] sm:text-2xl font-extrabold tracking-tight text-[#1E2420] mt-0.5 leading-tight">
              Khata Book
            </h2>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAll(false)}
            className="inline-flex h-8 items-center gap-1.5 text-xs font-semibold text-[#5B635D] hover:text-[#2E7D32] disabled:opacity-50 shrink-0 whitespace-nowrap"
            aria-label="Refresh Khata"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
        <p className="text-xs sm:text-sm text-[#5B635D] mt-0.5">
          Cash &amp; Bank Ledger · Parties, Daily, Team &amp; Tijori
        </p>
      </div>

      {loadError && (
        <div
          role="alert"
          className="mb-3 flex items-center justify-between gap-2 border-l-2 border-[#A63A3A] pl-3 py-1.5 text-xs font-semibold text-[#A63A3A]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="break-words">{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            aria-label="Dismiss Khata error"
            className="p-1 text-[#5B635D] hover:text-[#A63A3A] shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sticky Flat 4-Tab Bar */}
      <div
        role="tablist"
        aria-label="Khata sections"
        className="sticky top-[80px] sm:top-[86px] z-30 grid grid-cols-4 bg-[#F8F6F0] border-y border-[#E4DFD3]"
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
              className={`min-w-0 flex items-center justify-center gap-1.5 min-h-[44px] px-2 py-2 text-xs sm:text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#2E7D32] text-[#2E7D32]'
                  : 'border-transparent text-[#5B635D] hover:text-[#1E2420]'
              }`}
            >
              <span className="hidden sm:inline-flex">{tab.icon}</span>
              <span className="truncate">{tab.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Active Sub-Tab Body */}
      {loading ? (
        <FlatPanelSkeleton withKpis rows={4} />
      ) : (
        <div key={activeTab} className="tokra-tab-panel">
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
        </div>
      )}
    </div>
  );
};
