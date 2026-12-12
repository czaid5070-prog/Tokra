// v7 - Streamlined 5-Tab "Khata" System (ZERO top KPI summary cards; Sales & Profit is the ONLY summary dashboard)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import {
  fetchBankTransfers,
  fetchChannelSales,
  fetchCustomerCreditPayments,
  fetchCustomerCredits,
  fetchEquityPayouts,
  fetchExpenses,
  fetchFridayHisab,
  fetchPeshgiAdvances,
  fetchPurchases,
  fetchStaffPartners,
  fetchSupplierPayments,
  fetchSuppliers,
  fetchTijoriSnapshot,
} from '../../lib/apiService';
import type {
  AllahFundEntry,
  BankTransfer,
  CapitalLoan,
  CapitalRepayment,
  ChannelSale,
  CustomerCredit,
  CustomerCreditPayment,
  EquityPayout,
  Expense,
  FridayHisabSummary,
  InvestmentFundEntry,
  Order,
  PeshgiAdvance,
  Purchase,
  StaffPartner,
  Supplier,
  SupplierPayment,
  TijoriSummary,
} from '../../types';
import { getTodayDateKey } from '../../utils/calculations';
import { AdminSalesProfit } from './AdminSalesProfit';
import { KhataFridayHisabTab } from './khata/KhataFridayHisabTab';
import { KhataRoznamchaTab } from './khata/KhataRoznamchaTab';
import { KhataTeamPeshgiTab } from './khata/KhataTeamPeshgiTab';
import { KhataTijoriTab } from './khata/KhataTijoriTab';
import { KhataUdhaarTab } from './khata/KhataUdhaarTab';

interface AdminExpensesReportsProps {
  mode: 'expenses' | 'reports';
  orders?: Order[];
  todayKey?: string;
  onDataChanged?: () => Promise<void>;
}

type KhataTabId = 'roznamcha' | 'udhaar' | 'tijori' | 'team_peshgi' | 'friday_hisab';

const EMPTY_TIJORI_SUMMARY: TijoriSummary = {
  investmentFundBalance: 0,
  totalOwnInvestment: 0,
  totalProfitDeposits: 0,
  totalFridayInvestmentAllocations: 0,
  totalInvestmentWithdrawals: 0,
  ownerPersonalProfitBalance: 0,
  allahFundBalance: 0,
  totalAllahAllocated: 0,
  totalSadqahGiven: 0,
  totalLoansBorrowed: 0,
  totalLoansRepaid: 0,
  remainingLoansPayable: 0,
};

const KHATA_TABS: { id: KhataTabId; label: string }[] = [
  { id: 'roznamcha', label: 'Roznamcha' },
  { id: 'udhaar', label: 'Udhaar Khata' },
  { id: 'tijori', label: 'Tijori & Qarz' },
  { id: 'team_peshgi', label: 'Staff, Partners & Peshgi' },
  { id: 'friday_hisab', label: 'Friday Hisab' },
];

export const AdminExpensesReports: React.FC<AdminExpensesReportsProps> = ({
  mode,
  todayKey: propTodayKey,
  onDataChanged,
}) => {
  const todayKey = useMemo(() => propTodayKey || getTodayDateKey(), [propTodayKey]);

  // Delegate Reports mode directly to the ONLY executive Summary Dashboard
  if (mode === 'reports') {
    return <AdminSalesProfit todayKey={todayKey} />;
  }

  return <KhataWorkspace todayKey={todayKey} onDataChanged={onDataChanged} />;
};

const KhataWorkspace: React.FC<{
  todayKey: string;
  onDataChanged?: () => Promise<void>;
}> = ({ todayKey, onDataChanged }) => {
  const [activeTab, setActiveTab] = useState<KhataTabId>('roznamcha');
  const [loading, setLoading] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [fridayEndDate, setFridayEndDate] = useState<string>(todayKey);

  // Loaded datasets
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
  const [channelSales, setChannelSales] = useState<ChannelSale[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [bankTransfers, setBankTransfers] = useState<BankTransfer[]>([]);
  const [customerCredits, setCustomerCredits] = useState<CustomerCredit[]>([]);
  const [creditPayments, setCreditPayments] = useState<CustomerCreditPayment[]>([]);
  const [tijoriSummary, setTijoriSummary] = useState<TijoriSummary>(EMPTY_TIJORI_SUMMARY);
  const [investmentEntries, setInvestmentEntries] = useState<InvestmentFundEntry[]>([]);
  const [allahEntries, setAllahEntries] = useState<AllahFundEntry[]>([]);
  const [loans, setLoans] = useState<CapitalLoan[]>([]);
  const [repayments, setRepayments] = useState<CapitalRepayment[]>([]);
  const [staffPartners, setStaffPartners] = useState<StaffPartner[]>([]);
  const [peshgiAdvances, setPeshgiAdvances] = useState<PeshgiAdvance[]>([]);
  const [equityPayouts, setEquityPayouts] = useState<EquityPayout[]>([]);
  const [fridayHisab, setFridayHisab] = useState<FridayHisabSummary | null>(null);

  const loadAllKhataData = useCallback(
    async (endDateOverride?: string) => {
      setLoading(true);
      setErrorMsg('');
      try {
        const targetEnd = endDateOverride || fridayEndDate;
        const [
          purList,
          supList,
          supPayList,
          chList,
          expList,
          btList,
          credList,
          credPayList,
          tijoriRes,
          teamList,
          peshgiList,
          payoutList,
          fridayRes,
        ] = await Promise.all([
          fetchPurchases(),
          fetchSuppliers(),
          fetchSupplierPayments(),
          fetchChannelSales(),
          fetchExpenses(),
          fetchBankTransfers(),
          fetchCustomerCredits(),
          fetchCustomerCreditPayments(),
          fetchTijoriSnapshot(),
          fetchStaffPartners(),
          fetchPeshgiAdvances(),
          fetchEquityPayouts(),
          fetchFridayHisab(targetEnd),
        ]);

        setPurchases(purList);
        setSuppliers(supList);
        setSupplierPayments(supPayList);
        setChannelSales(chList);
        setExpenses(expList);
        setBankTransfers(btList);
        setCustomerCredits(credList);
        setCreditPayments(credPayList);
        setTijoriSummary(tijoriRes.summary);
        setInvestmentEntries(tijoriRes.investmentEntries);
        setAllahEntries(tijoriRes.allahEntries);
        setLoans(tijoriRes.loans);
        setRepayments(tijoriRes.repayments);
        setStaffPartners(teamList);
        setPeshgiAdvances(peshgiList);
        setEquityPayouts(payoutList);
        setFridayHisab(fridayRes);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load Khata records.');
      } finally {
        setLoading(false);
      }
    },
    [fridayEndDate]
  );

  useEffect(() => {
    void loadAllKhataData();
  }, [loadAllKhataData]);

  const handleRefresh = useCallback(
    async (msg?: string) => {
      if (msg) setStatusMsg(msg);
      await loadAllKhataData();
      if (onDataChanged) {
        void onDataChanged().catch(() => {});
      }
    },
    [loadAllKhataData, onDataChanged]
  );

  const handleFridayEndDateChange = useCallback(
    (nextDate: string) => {
      setFridayEndDate(nextDate);
      void fetchFridayHisab(nextDate)
        .then((res) => setFridayHisab(res))
        .catch((err) =>
          setErrorMsg(err instanceof Error ? err.message : 'Failed to update Friday Hisab period.')
        );
    },
    []
  );

  return (
    <div className="bg-white px-4 sm:px-6 py-4 space-y-5" data-testid="khata-workspace">
      {/* Clean Flat Header — NO KPI Summary Grid here */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-gray-100">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">Khata</h2>
          <p className="text-xs text-gray-500">
            Roznamcha, Udhaar, Owner Tijori, Staff &amp; Friday Hisab
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAllKhataData()}
          aria-label="Refresh Khata records"
          className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-gray-600 flex items-center justify-center shrink-0 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* 5 Scrollable Top Tabs with flat hairline underline */}
      <div className="border-b border-gray-100 -mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1 min-w-max" role="tablist" aria-label="Khata sections">
          {KHATA_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.id);
                  setStatusMsg('');
                  setErrorMsg('');
                }}
                className={`px-3.5 py-2.5 text-xs sm:text-sm font-bold border-b-2 whitespace-nowrap transition-colors ${
                  active
                    ? 'border-[#1B7F4B] text-[#1B7F4B]'
                    : 'border-transparent text-gray-500 hover:text-gray-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Status / Error Feedback */}
      {statusMsg && (
        <div
          role="status"
          className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-[#1B7F4B] flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
          {errorMsg}
        </div>
      )}

      {/* Active Tab Content */}
      {loading && purchases.length === 0 && channelSales.length === 0 && !fridayHisab ? (
        <div className="space-y-3 animate-pulse">
          <div className="h-12 rounded-xl bg-gray-100" />
          <div className="h-40 rounded-2xl bg-gray-100" />
        </div>
      ) : (
        <>
          {activeTab === 'roznamcha' && (
            <KhataRoznamchaTab
              todayKey={todayKey}
              purchases={purchases}
              suppliers={suppliers}
              channelSales={channelSales}
              expenses={expenses}
              bankTransfers={bankTransfers}
              onRefresh={handleRefresh}
              onError={setErrorMsg}
            />
          )}
          {activeTab === 'udhaar' && (
            <KhataUdhaarTab
              todayKey={todayKey}
              customerCredits={customerCredits}
              creditPayments={creditPayments}
              suppliers={suppliers}
              purchases={purchases}
              supplierPayments={supplierPayments}
              onRefresh={handleRefresh}
              onError={setErrorMsg}
            />
          )}
          {activeTab === 'tijori' && (
            <KhataTijoriTab
              todayKey={todayKey}
              summary={tijoriSummary}
              investmentEntries={investmentEntries}
              allahEntries={allahEntries}
              loans={loans}
              repayments={repayments}
              onRefresh={handleRefresh}
              onError={setErrorMsg}
            />
          )}
          {activeTab === 'team_peshgi' && (
            <KhataTeamPeshgiTab
              todayKey={todayKey}
              staffPartners={staffPartners}
              peshgiAdvances={peshgiAdvances}
              equityPayouts={equityPayouts}
              onRefresh={handleRefresh}
              onError={setErrorMsg}
            />
          )}
          {activeTab === 'friday_hisab' && (
            <KhataFridayHisabTab
              fridayHisab={fridayHisab}
              selectedEndDate={fridayEndDate}
              onChangeEndDate={handleFridayEndDateChange}
              onRefresh={handleRefresh}
              onError={setErrorMsg}
            />
          )}
        </>
      )}
    </div>
  );
};
