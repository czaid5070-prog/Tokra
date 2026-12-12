// v6 - Clean Flat 7-Tab Expenses & Khata Entry/Ledger Screen (ZERO top summary KPI cards; Sales & Profit is the ONLY summary dashboard)
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  BookOpen,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Landmark,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Store,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  addCapitalLoan,
  addChannelSale,
  addEquityPayout,
  addExpense,
  addPurchaseAndUpdateSupplier,
  deleteCapitalLoan,
  deleteChannelSale,
  deleteCustomerCredit,
  deleteEquityPayout,
  deleteExpense,
  deleteStaffPartner,
  fetchCapitalAndRepayments,
  fetchChannelSales,
  fetchCustomerCreditPayments,
  fetchCustomerCredits,
  fetchEquityPayouts,
  fetchExpenses,
  fetchPurchases,
  fetchStaffPartners,
  fetchSupplierPayments,
  fetchSuppliers,
  recomputeAndSaveDailySummary,
  recordCustomerVasooli,
  recordSupplierPayment,
  repayCapitalLoan,
  saveCustomerCredit,
  saveStaffPartner,
  saveSupplier,
} from '../../lib/apiService';
import type {
  CapitalEntryType,
  CapitalLoan,
  CapitalRepayment,
  ChannelSale,
  CustomerCredit,
  CustomerCreditPayment,
  EquityPayout,
  EquityPayoutType,
  Expense,
  ExpenseCategory,
  Order,
  Purchase,
  SalesChannel,
  StaffPartner,
  Supplier,
  SupplierPayment,
  TeamPayType,
  TeamRole,
  UdhaarChannel,
} from '../../types';
import {
  calculateRemainingUdhaar,
  formatRs,
  getTodayDateKey,
  groupCustomerUdhaarKhatas,
} from '../../utils/calculations';
import { compressImageFile } from '../../utils/imageCompress';
import { AdminSalesProfit, VisibleDateField } from './AdminSalesProfit';

interface AdminExpensesReportsProps {
  mode: 'expenses' | 'reports';
  orders?: Order[];
  todayKey?: string;
  onDataChanged?: () => Promise<void>;
}

type KhataTabId =
  | 'mandi'
  | 'channel_sales'
  | 'udhaar'
  | 'expense'
  | 'suppliers'
  | 'capital'
  | 'team';

const EXPENSE_CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'phadi_kiraya', label: 'Phadi Kiraya' },
  { value: 'mazdoori', label: 'Mazdoori / Load' },
  { value: 'petrol', label: 'Petrol' },
  { value: 'packing', label: 'Packing / Bags' },
  { value: 'dukaan_bill', label: 'Dukaan Bill' },
  { value: 'other', label: 'Other' },
];

function getExpenseCategoryLabel(cat: ExpenseCategory): string {
  const found = EXPENSE_CATEGORIES.find((c) => c.value === cat);
  if (found) return found.label;
  if (cat === 'rider_salary') return 'Rider Salary';
  if (cat === 'mobile_load') return 'Mobile Load';
  return 'Other';
}

function getChannelLabel(ch?: string): string {
  if (ch === 'mandi_phadi') return 'Mandi Phadi';
  if (ch === 'online') return 'Online';
  return 'Offline Dukaan';
}

function getPayoutTypeLabel(pt: EquityPayoutType): string {
  if (pt === 'salary') return 'Fixed Staff Salary';
  if (pt === 'profit_share') return 'Profit Share Payout';
  return 'Mera Zaati Kharcha (Owner Drawing)';
}

export const AdminExpensesReports: React.FC<AdminExpensesReportsProps> = ({
  mode,
  todayKey: propTodayKey,
  onDataChanged,
}) => {
  const todayKey = useMemo(() => propTodayKey || getTodayDateKey(), [propTodayKey]);

  // Delegate Reports mode directly to the ONLY Summary Dashboard
  if (mode === 'reports') {
    return <AdminSalesProfit todayKey={todayKey} />;
  }

  return <ExpensesAndKhataWorkspace todayKey={todayKey} onDataChanged={onDataChanged} />;
};

const ExpensesAndKhataWorkspace: React.FC<{
  todayKey: string;
  onDataChanged?: () => Promise<void>;
}> = ({ todayKey, onDataChanged }) => {
  const [activeTab, setActiveTab] = useState<KhataTabId>('mandi');
  const [loading, setLoading] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Loaded data
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
  const [channelSales, setChannelSales] = useState<ChannelSale[]>([]);
  const [customerCredits, setCustomerCredits] = useState<CustomerCredit[]>([]);
  const [creditPayments, setCreditPayments] = useState<CustomerCreditPayment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [capitalLoans, setCapitalLoans] = useState<CapitalLoan[]>([]);
  const [capitalRepayments, setCapitalRepayments] = useState<CapitalRepayment[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffPartner[]>([]);
  const [equityPayouts, setEquityPayouts] = useState<EquityPayout[]>([]);

  // 1. Mandi Purchase Form State
  const [mandiDate, setMandiDate] = useState<string>(todayKey);
  const [supplierNameInput, setSupplierNameInput] = useState<string>('');
  const [supplierPhoneInput, setSupplierPhoneInput] = useState<string>('');
  const [produceNote, setProduceNote] = useState<string>('');
  const [totalBillInput, setTotalBillInput] = useState<string>('');
  const [paidNowInput, setPaidNowInput] = useState<string>('');
  const [savingMandi, setSavingMandi] = useState<boolean>(false);

  // 2. Dukaan / Phadi Naqad Sale Form State (NO Udhaar field!)
  const [saleChannel, setSaleChannel] = useState<SalesChannel>('offline_dukaan');
  const [saleDate, setSaleDate] = useState<string>(todayKey);
  const [saleAmount, setSaleAmount] = useState<string>('');
  const [saleNote, setSaleNote] = useState<string>('');
  const [savingChannelSale, setSavingChannelSale] = useState<boolean>(false);
  const [deletingSaleId, setDeletingSaleId] = useState<string | null>(null);

  // 3. Customer Udhaar Form & Grouped Khata State
  const [udhaarDate, setUdhaarDate] = useState<string>(todayKey);
  const [udhaarChannel, setUdhaarChannel] = useState<UdhaarChannel>('offline_dukaan');
  const [udhaarCustomerName, setUdhaarCustomerName] = useState<string>('');
  const [udhaarCustomerPhone, setUdhaarCustomerPhone] = useState<string>('');
  const [udhaarAmount, setUdhaarAmount] = useState<string>('');
  const [udhaarNote, setUdhaarNote] = useState<string>('');
  const [savingUdhaar, setSavingUdhaar] = useState<boolean>(false);
  const [expandedCustomerKey, setExpandedCustomerKey] = useState<string | null>(null);
  const [vasooliCustomerKey, setVasooliCustomerKey] = useState<string | null>(null);
  const [vasooliAmount, setVasooliAmount] = useState<string>('');
  const [vasooliDate, setVasooliDate] = useState<string>(todayKey);
  const [vasooliNote, setVasooliNote] = useState<string>('');
  const [savingVasooli, setSavingVasooli] = useState<boolean>(false);
  const [busyCreditId, setBusyCreditId] = useState<string | null>(null);

  // 4. Daily Operating Expense Form State
  const [expDate, setExpDate] = useState<string>(todayKey);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('phadi_kiraya');
  const [expAmount, setExpAmount] = useState<string>('');
  const [expNote, setExpNote] = useState<string>('');
  const [expReceipt, setExpReceipt] = useState<string>('');
  const [savingDaily, setSavingDaily] = useState<boolean>(false);
  const [confirmDeleteExpId, setConfirmDeleteExpId] = useState<string | null>(null);
  const [deletingExpId, setDeletingExpId] = useState<string | null>(null);

  // 5. Supplier Khata Payment State
  const [payingSupplierId, setPayingSupplierId] = useState<string | null>(null);
  const [payAmountInput, setPayAmountInput] = useState<string>('');
  const [payNoteInput, setPayNoteInput] = useState<string>('');
  const [submittingSupplierPay, setSubmittingSupplierPay] = useState<boolean>(false);

  // 6. Capital / Qarz State
  const [capType, setCapType] = useState<CapitalEntryType>('own_capital');
  const [capPersonName, setCapPersonName] = useState<string>('');
  const [capPhone, setCapPhone] = useState<string>('');
  const [capDate, setCapDate] = useState<string>(todayKey);
  const [capAmount, setCapAmount] = useState<string>('');
  const [capNote, setCapNote] = useState<string>('');
  const [savingCapital, setSavingCapital] = useState<boolean>(false);
  const [repayingCapitalId, setRepayingCapitalId] = useState<string | null>(null);
  const [repayAmount, setRepayAmount] = useState<string>('');
  const [repayDate, setRepayDate] = useState<string>(todayKey);
  const [repayNote, setRepayNote] = useState<string>('');
  const [submittingRepay, setSubmittingRepay] = useState<boolean>(false);
  const [confirmDeleteCapId, setConfirmDeleteCapId] = useState<string | null>(null);

  // 7. Staff / Partner / Mera Khata State
  const [payoutType, setPayoutType] = useState<EquityPayoutType>('owner_drawing');
  const [payoutPersonId, setPayoutPersonId] = useState<string>('');
  const [payoutPersonName, setPayoutPersonName] = useState<string>('Owner (Mera Khata)');
  const [payoutRole, setPayoutRole] = useState<TeamRole>('owner');
  const [payoutDate, setPayoutDate] = useState<string>(todayKey);
  const [payoutAmount, setPayoutAmount] = useState<string>('');
  const [payoutNote, setPayoutNote] = useState<string>('');
  const [savingPayout, setSavingPayout] = useState<boolean>(false);

  const [memberName, setMemberName] = useState<string>('');
  const [memberRole, setMemberRole] = useState<TeamRole>('partner');
  const [memberPayType, setMemberPayType] = useState<TeamPayType>('profit_share');
  const [memberShareOrSalary, setMemberShareOrSalary] = useState<string>('');
  const [memberPhone, setMemberPhone] = useState<string>('');
  const [savingMember, setSavingMember] = useState<boolean>(false);
  const [expandedPersonKey, setExpandedPersonKey] = useState<string | null>(null);

  const loadAllKhata = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [
        purList,
        supList,
        supPayList,
        chanList,
        credList,
        credPayList,
        expList,
        capRes,
        memList,
        payOutList,
      ] = await Promise.all([
        fetchPurchases(),
        fetchSuppliers(),
        fetchSupplierPayments(),
        fetchChannelSales(),
        fetchCustomerCredits(),
        fetchCustomerCreditPayments(),
        fetchExpenses(),
        fetchCapitalAndRepayments(),
        fetchStaffPartners(),
        fetchEquityPayouts(),
      ]);
      setPurchases(purList);
      setSuppliers(supList);
      setSupplierPayments(supPayList);
      setChannelSales(chanList);
      setCustomerCredits(credList);
      setCreditPayments(credPayList);
      setExpenses(expList);
      setCapitalLoans(capRes.loans ?? []);
      setCapitalRepayments(capRes.repayments ?? []);
      setStaffMembers(memList);
      setEquityPayouts(payOutList);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load Khata records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllKhata();
  }, [loadAllKhata]);

  const showSuccess = (msg: string) => {
    setErrorMsg('');
    setStatusMsg(msg);
  };

  // ---------- Computed Views ----------
  const matchedExistingSupplier = useMemo(() => {
    const clean = supplierNameInput.trim().toLowerCase();
    if (!clean) return null;
    return suppliers.find((s) => s.name.trim().toLowerCase() === clean) ?? null;
  }, [supplierNameInput, suppliers]);

  const liveMandiRemaining = useMemo(
    () => calculateRemainingUdhaar(Number(totalBillInput) || 0, Number(paidNowInput) || 0),
    [totalBillInput, paidNowInput]
  );

  const groupedCustomerKhatas = useMemo(
    () => groupCustomerUdhaarKhatas(customerCredits, creditPayments),
    [customerCredits, creditPayments]
  );

  const sortedSuppliers = useMemo(
    () => [...suppliers].sort((a, b) => (b.balance || 0) - (a.balance || 0)),
    [suppliers]
  );

  const repaymentsByCapitalId = useMemo(() => {
    const map = new Map<string, CapitalRepayment[]>();
    for (const r of capitalRepayments) {
      const list = map.get(r.capitalId) ?? [];
      list.push(r);
      map.set(r.capitalId, list);
    }
    return map;
  }, [capitalRepayments]);

  const personPayoutGroups = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        personId: string;
        personName: string;
        role: TeamRole;
        configLabel: string;
        phone: string;
        totalSalary: number;
        totalProfitShare: number;
        totalOwnerDrawing: number;
        totalAll: number;
        payouts: EquityPayout[];
      }
    >();

    for (const m of staffMembers) {
      const key = `id:${m.id}`;
      const configLabel =
        m.payType === 'profit_share'
          ? `${m.sharePercentOrSalary}% Profit Share`
          : m.payType === 'fixed_salary'
          ? `${formatRs(m.sharePercentOrSalary)} / mo Salary`
          : 'Owner Drawing';
      groups.set(key, {
        key,
        personId: m.id,
        personName: m.personName,
        role: m.role,
        configLabel,
        phone: m.phone,
        totalSalary: 0,
        totalProfitShare: 0,
        totalOwnerDrawing: 0,
        totalAll: 0,
        payouts: [],
      });
    }

    for (const p of equityPayouts) {
      let key = p.personId && groups.has(`id:${p.personId}`) ? `id:${p.personId}` : '';
      if (!key) {
        // Try matching by name
        const byName = Array.from(groups.values()).find(
          (g) => g.personName.trim().toLowerCase() === p.personName.trim().toLowerCase()
        );
        if (byName) {
          key = byName.key;
        } else {
          key = `name:${p.personName.trim().toLowerCase()}`;
          if (!groups.has(key)) {
            groups.set(key, {
              key,
              personId: '',
              personName: p.personName,
              role: p.role,
              configLabel: p.role === 'owner' ? 'Owner / Mera Khata' : p.role,
              phone: '',
              totalSalary: 0,
              totalProfitShare: 0,
              totalOwnerDrawing: 0,
              totalAll: 0,
              payouts: [],
            });
          }
        }
      }
      const g = groups.get(key)!;
      g.payouts.push(p);
      g.totalAll += p.amount;
      if (p.payoutType === 'salary') g.totalSalary += p.amount;
      else if (p.payoutType === 'profit_share') g.totalProfitShare += p.amount;
      else g.totalOwnerDrawing += p.amount;
    }

    return Array.from(groups.values()).sort((a, b) => b.totalAll - a.totalAll);
  }, [staffMembers, equityPayouts]);

  // ---------- Handlers ----------

  // 1. Mandi Purchase
  const handleAddMandiPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const cleanSupplier = supplierNameInput.trim();
    const cleanNote = produceNote.trim();
    const totalBill = Number(totalBillInput);
    const paidNow = paidNowInput.trim() === '' ? 0 : Number(paidNowInput);

    if (!cleanSupplier) return setErrorMsg('Please enter or select a supplier name.');
    if (!cleanNote) return setErrorMsg('Please enter produce / items note.');
    if (!Number.isFinite(totalBill) || totalBill <= 0) return setErrorMsg('Total bill must be greater than 0.');
    if (!Number.isFinite(paidNow) || paidNow < 0) return setErrorMsg('Paid amount must be 0 or greater.');

    setSavingMandi(true);
    try {
      let supplierId = matchedExistingSupplier?.id;
      const finalSupplierName = matchedExistingSupplier?.name || cleanSupplier;
      if (!supplierId) {
        supplierId = `sup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await saveSupplier(supplierId, {
          name: cleanSupplier,
          phone: supplierPhoneInput.trim(),
          mandiLocation: 'Sabzi Mandi Arifwala',
          totalBought: 0,
          totalPaid: 0,
          balance: 0,
        });
      }
      const purchaseId = `pur_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await addPurchaseAndUpdateSupplier(purchaseId, {
        dateKey: mandiDate || todayKey,
        vegetableName: cleanNote.slice(0, 120),
        productId: '',
        kgBought: 1,
        ratePerKg: totalBill,
        totalAmount: totalBill,
        supplierId,
        supplierName: finalSupplierName,
        amountPaidNow: paidNow,
        note: cleanNote,
      });
      await recomputeAndSaveDailySummary(mandiDate || todayKey).catch(() => {});
      setSupplierNameInput('');
      setSupplierPhoneInput('');
      setProduceNote('');
      setTotalBillInput('');
      setPaidNowInput('');
      showSuccess(
        liveMandiRemaining > 0
          ? `Maal Khareed saved for ${finalSupplierName}. Remaining udhaar: ${formatRs(liveMandiRemaining)}.`
          : `Maal Khareed saved & paid in full for ${finalSupplierName}.`
      );
      await loadAllKhata();
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save mandi purchase.');
    } finally {
      setSavingMandi(false);
    }
  };

  // 2. Dukaan / Phadi Naqad Sale ONLY
  const handleAddChannelSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const amt = Number(saleAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return setErrorMsg('Please enter a valid Naqad cash amount greater than 0.');
    }
    setSavingChannelSale(true);
    try {
      await addChannelSale({
        channel: saleChannel,
        amount: amt,
        dateKey: saleDate || todayKey,
        note: saleNote.trim(),
      });
      setSaleAmount('');
      setSaleNote('');
      showSuccess(`${getChannelLabel(saleChannel)} Naqad sale (${formatRs(amt)}) saved.`);
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save cash sale.');
    } finally {
      setSavingChannelSale(false);
    }
  };

  const handleDeleteChannelSale = async (id: string) => {
    setDeletingSaleId(id);
    try {
      await deleteChannelSale(id);
      showSuccess('Cash sale entry removed.');
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete cash sale.');
    } finally {
      setDeletingSaleId(null);
    }
  };

  // 3. Customer Udhaar + Customer-Wise Vasooli
  const handleAddCustomerUdhaar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const cleanName = udhaarCustomerName.trim();
    const cleanPhone = udhaarCustomerPhone.trim();
    const amt = Number(udhaarAmount);
    if (!cleanName) return setErrorMsg('Please enter customer name.');
    if (!cleanPhone) return setErrorMsg('Please enter customer phone number.');
    if (!Number.isFinite(amt) || amt <= 0) return setErrorMsg('Please enter a valid udhaar amount.');

    setSavingUdhaar(true);
    try {
      const id = `cc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveCustomerCredit(id, {
        customerName: cleanName,
        customerPhone: cleanPhone,
        channel: udhaarChannel,
        orderId: '',
        amountDue: amt,
        amountPaid: 0,
        balance: amt,
        note: udhaarNote.trim() || `${getChannelLabel(udhaarChannel)} Udhaar`,
        dateKey: udhaarDate || todayKey,
      });
      setUdhaarCustomerName('');
      setUdhaarCustomerPhone('');
      setUdhaarAmount('');
      setUdhaarNote('');
      showSuccess(`Udhaar (${formatRs(amt)}) added to ${cleanName}'s khata.`);
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save customer udhaar.');
    } finally {
      setSavingUdhaar(false);
    }
  };

  const handleSubmitVasooli = async (customerName: string, customerPhone: string) => {
    setErrorMsg('');
    setStatusMsg('');
    const amt = Number(vasooliAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return setErrorMsg('Enter a valid Vasooli amount greater than 0.');
    }
    setSavingVasooli(true);
    try {
      await recordCustomerVasooli({
        customerName,
        customerPhone,
        amount: amt,
        dateKey: vasooliDate || todayKey,
        note: vasooliNote.trim() || 'Vasooli received',
      });
      setVasooliCustomerKey(null);
      setVasooliAmount('');
      setVasooliNote('');
      showSuccess(`Vasooli (${formatRs(amt)}) received from ${customerName}.`);
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record Vasooli.');
    } finally {
      setSavingVasooli(false);
    }
  };

  const handleDeleteCreditEntry = async (creditId: string) => {
    setBusyCreditId(creditId);
    try {
      await deleteCustomerCredit(creditId);
      showSuccess('Udhaar entry deleted.');
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete udhaar entry.');
    } finally {
      setBusyCreditId(null);
    }
  };

  // 4. Daily Operating Expense
  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 600);
      setExpReceipt(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Receipt compression failed.');
    }
  };

  const handleAddDailyExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const amt = Number(expAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return setErrorMsg('Please enter a valid expense amount greater than 0.');
    }
    setSavingDaily(true);
    try {
      const id = `exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await addExpense(id, {
        dateKey: expDate || todayKey,
        category: expCategory,
        amount: amt,
        note: expNote.trim() || getExpenseCategoryLabel(expCategory),
        receiptImage: expReceipt,
      });
      await recomputeAndSaveDailySummary(expDate || todayKey).catch(() => {});
      setExpAmount('');
      setExpNote('');
      setExpReceipt('');
      showSuccess(`Daily expense (${formatRs(amt)}) saved.`);
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save daily expense.');
    } finally {
      setSavingDaily(false);
    }
  };

  const handleDeleteExpense = async (exp: Expense) => {
    setDeletingExpId(exp.id);
    try {
      await deleteExpense(exp.id);
      await recomputeAndSaveDailySummary(exp.dateKey).catch(() => {});
      setConfirmDeleteExpId(null);
      showSuccess('Expense removed.');
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete expense.');
    } finally {
      setDeletingExpId(null);
    }
  };

  // 5. Supplier Payment
  const handleSubmitSupplierPayment = async (supplier: Supplier) => {
    setErrorMsg('');
    setStatusMsg('');
    const amt = Number(payAmountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      return setErrorMsg('Enter a valid supplier payment amount.');
    }
    setSubmittingSupplierPay(true);
    try {
      const paymentId = `spay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await recordSupplierPayment(paymentId, {
        supplierId: supplier.id,
        supplierName: supplier.name,
        dateKey: todayKey,
        amount: amt,
        note: payNoteInput.trim() || 'Supplier udhaar payment',
      });
      await recomputeAndSaveDailySummary(todayKey).catch(() => {});
      setPayingSupplierId(null);
      setPayAmountInput('');
      setPayNoteInput('');
      showSuccess(`Paid ${formatRs(amt)} to ${supplier.name}.`);
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record supplier payment.');
    } finally {
      setSubmittingSupplierPay(false);
    }
  };

  // 6. Capital / Qarz Handlers
  const handleAddCapitalLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const cleanName = capPersonName.trim();
    const amt = Number(capAmount);
    if (!cleanName) return setErrorMsg('Please enter investor / lender name.');
    if (!Number.isFinite(amt) || amt <= 0) return setErrorMsg('Please enter a valid positive amount.');
    setSavingCapital(true);
    try {
      await addCapitalLoan({
        personName: cleanName,
        phone: capPhone.trim(),
        entryType: capType,
        amount: amt,
        dateKey: capDate || todayKey,
        note: capNote.trim(),
      });
      setCapPersonName('');
      setCapPhone('');
      setCapAmount('');
      setCapNote('');
      showSuccess(
        capType === 'own_capital'
          ? `Apna Sarmaya (${formatRs(amt)}) recorded.`
          : `Borrowed loan (${formatRs(amt)}) from ${cleanName} recorded.`
      );
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save capital / loan entry.');
    } finally {
      setSavingCapital(false);
    }
  };

  const handleRepayCapitalLoan = async (loan: CapitalLoan) => {
    setErrorMsg('');
    setStatusMsg('');
    const amt = Number(repayAmount);
    if (!Number.isFinite(amt) || amt <= 0) return setErrorMsg('Enter a valid repayment amount.');
    setSubmittingRepay(true);
    try {
      await repayCapitalLoan(loan.id, {
        amount: amt,
        dateKey: repayDate || todayKey,
        note: repayNote.trim() || 'Wapas Kiya',
      });
      setRepayingCapitalId(null);
      setRepayAmount('');
      setRepayNote('');
      showSuccess(`Repaid ${formatRs(amt)} to ${loan.personName}.`);
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record repayment.');
    } finally {
      setSubmittingRepay(false);
    }
  };

  const handleDeleteCapitalLoan = async (id: string) => {
    try {
      await deleteCapitalLoan(id);
      setConfirmDeleteCapId(null);
      showSuccess('Capital / loan record removed.');
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete record.');
    }
  };

  // 7. Staff / Partner / Mera Khata Handlers
  const handleSelectPayoutPresetType = (nextType: EquityPayoutType) => {
    setPayoutType(nextType);
    if (nextType === 'owner_drawing') {
      const ownerMember = staffMembers.find((m) => m.role === 'owner');
      setPayoutPersonId(ownerMember?.id || '');
      setPayoutPersonName(ownerMember?.personName || 'Owner (Mera Khata)');
      setPayoutRole('owner');
    } else if (nextType === 'salary') {
      const staffMember = staffMembers.find((m) => m.role === 'staff' || m.payType === 'fixed_salary');
      setPayoutPersonId(staffMember?.id || '');
      setPayoutPersonName(staffMember?.personName || '');
      setPayoutRole(staffMember?.role || 'staff');
    } else {
      const partnerMember = staffMembers.find((m) => m.payType === 'profit_share');
      setPayoutPersonId(partnerMember?.id || '');
      setPayoutPersonName(partnerMember?.personName || '');
      setPayoutRole(partnerMember?.role || 'partner');
    }
  };

  const handleSelectPayoutMember = (memberId: string) => {
    setPayoutPersonId(memberId);
    const found = staffMembers.find((m) => m.id === memberId);
    if (found) {
      setPayoutPersonName(found.personName);
      setPayoutRole(found.role);
    }
  };

  const handleAddEquityPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const cleanName = payoutPersonName.trim();
    const amt = Number(payoutAmount);
    if (!cleanName) return setErrorMsg('Please select or enter a person name.');
    if (!Number.isFinite(amt) || amt <= 0) return setErrorMsg('Please enter a valid positive payout amount.');
    setSavingPayout(true);
    try {
      await addEquityPayout({
        personId: payoutPersonId,
        personName: cleanName,
        role: payoutRole,
        payoutType,
        amount: amt,
        dateKey: payoutDate || todayKey,
        note: payoutNote.trim() || getPayoutTypeLabel(payoutType),
      });
      setPayoutAmount('');
      setPayoutNote('');
      showSuccess(`${getPayoutTypeLabel(payoutType)} (${formatRs(amt)}) saved for ${cleanName}.`);
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save payout.');
    } finally {
      setSavingPayout(false);
    }
  };

  const handleAddStaffPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    const cleanName = memberName.trim();
    const val = memberPayType === 'owner_drawing' ? 0 : Number(memberShareOrSalary);
    if (!cleanName) return setErrorMsg('Please enter person name.');
    if (memberPayType !== 'owner_drawing' && (!Number.isFinite(val) || val < 0)) {
      return setErrorMsg('Enter a valid salary or profit share percentage.');
    }
    if (memberPayType === 'profit_share' && val > 100) {
      return setErrorMsg('Profit share percentage cannot exceed 100%.');
    }
    setSavingMember(true);
    try {
      await saveStaffPartner({
        personName: cleanName,
        role: memberRole,
        payType: memberPayType,
        sharePercentOrSalary: val,
        phone: memberPhone.trim(),
      });
      setMemberName('');
      setMemberShareOrSalary('');
      setMemberPhone('');
      showSuccess(`${cleanName} added to team directory.`);
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save team member.');
    } finally {
      setSavingMember(false);
    }
  };

  const handleDeleteStaffMember = async (id: string) => {
    try {
      await deleteStaffPartner(id);
      showSuccess('Member removed from directory.');
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  const handleDeletePayout = async (id: string) => {
    try {
      await deleteEquityPayout(id);
      showSuccess('Payout entry deleted.');
      await loadAllKhata();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete payout.');
    }
  };

  const TABS: { id: KhataTabId; label: string; icon: React.ReactNode }[] = [
    { id: 'mandi', label: '+ Maal Khareed', icon: <ShoppingBag className="w-3.5 h-3.5" /> },
    { id: 'channel_sales', label: '+ Dukaan / Phadi', icon: <Store className="w-3.5 h-3.5" /> },
    { id: 'udhaar', label: '+ Customer Udhaar', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'expense', label: '+ Expense', icon: <Receipt className="w-3.5 h-3.5" /> },
    { id: 'suppliers', label: 'Supplier Khata', icon: <Building2 className="w-3.5 h-3.5" /> },
    { id: 'capital', label: '+ Capital / Qarz', icon: <Landmark className="w-3.5 h-3.5" /> },
    { id: 'team', label: '+ Staff / Partner / Mera', icon: <Users className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="bg-white px-4 sm:px-6 py-4 space-y-5" data-testid="expenses-khata-workspace">
      {/* Clean Flat Header (NO top summary KPI cards — Sales & Profit is the ONLY summary dashboard) */}
      <div className="flex items-center justify-between gap-2 pb-4 border-b border-gray-100">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">Expenses &amp; Khata</h2>
          <p className="text-xs text-gray-500">
            Fast entry &amp; ledgers · View combined totals, profit &amp; Galla Check in Sales &amp; Profit
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAllKhata()}
          aria-label="Refresh khata records"
          className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200/70 text-gray-600 flex items-center justify-center shrink-0 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Inline Feedback */}
      {errorMsg && (
        <div className="bg-red-50 text-red-700 rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} aria-label="Dismiss error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {statusMsg && (
        <div className="bg-emerald-50 text-[#1B7F4B] rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg('')} aria-label="Dismiss notice">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 7 Flat Navigation Tabs */}
      <div
        className="flex flex-wrap gap-1.5 pb-4 border-b border-gray-100"
        role="tablist"
        aria-label="Khata and expense entry tabs"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveTab(tab.id);
                setErrorMsg('');
                setStatusMsg('');
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                active
                  ? 'bg-[#1B7F4B] text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200/70'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: + MAAL KHAREED (MANDI PURCHASE)                               */}
      {/* ==================================================================== */}
      {activeTab === 'mandi' && (
        <div className="space-y-6">
          <form onSubmit={handleAddMandiPurchase} className="rounded-2xl bg-gray-50/70 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-gray-900">Record Mandi Maal Khareed</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="mandi-supplier-name" className="block text-xs font-semibold text-gray-700 mb-1">
                  Supplier Name *
                </label>
                <input
                  id="mandi-supplier-name"
                  list="tokra-suppliers-datalist"
                  type="text"
                  required
                  value={supplierNameInput}
                  onChange={(e) => setSupplierNameInput(e.target.value)}
                  placeholder="e.g. Haji Ashraf Mandi"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
                />
                <datalist id="tokra-suppliers-datalist">
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.name} />
                  ))}
                </datalist>
                {matchedExistingSupplier ? (
                  <p className="text-[11px] text-[#1B7F4B] font-semibold mt-1">
                    Existing supplier · Baqi Udhaar: {formatRs(Math.max(0, matchedExistingSupplier.balance))}
                  </p>
                ) : null}
              </div>

              <div>
                <label htmlFor="mandi-date" className="block text-xs font-semibold text-gray-700 mb-1">
                  Purchase Date
                </label>
                <VisibleDateField
                  id="mandi-date"
                  ariaLabel="Purchase Date"
                  value={mandiDate}
                  placeholder="Select Date"
                  onChange={(v) => setMandiDate(v || todayKey)}
                />
              </div>
            </div>

            {!matchedExistingSupplier && supplierNameInput.trim().length > 0 && (
              <div>
                <label htmlFor="mandi-supplier-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                  Supplier Phone (optional)
                </label>
                <input
                  id="mandi-supplier-phone"
                  type="tel"
                  value={supplierPhoneInput}
                  onChange={(e) => setSupplierPhoneInput(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
            )}

            <div>
              <label htmlFor="mandi-produce-note" className="block text-xs font-semibold text-gray-700 mb-1">
                Produce / Maal Details *
              </label>
              <input
                id="mandi-produce-note"
                type="text"
                required
                value={produceNote}
                onChange={(e) => setProduceNote(e.target.value)}
                placeholder="e.g. Tomatoes 2 crates, Potatoes 50kg, Apples 15kg"
                className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]/30"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="mandi-total-bill" className="block text-xs font-semibold text-gray-700 mb-1">
                  Total Bill (Rs) *
                </label>
                <input
                  id="mandi-total-bill"
                  type="number"
                  min="1"
                  required
                  value={totalBillInput}
                  onChange={(e) => setTotalBillInput(e.target.value)}
                  placeholder="e.g. 18000"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="mandi-paid-now" className="block text-xs font-semibold text-gray-700 mb-1">
                  Paid Now (Rs)
                </label>
                <input
                  id="mandi-paid-now"
                  type="number"
                  min="0"
                  value={paidNowInput}
                  onChange={(e) => setPaidNowInput(e.target.value)}
                  placeholder="e.g. 10000"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm tabular-nums"
                />
              </div>
            </div>

            {Number(totalBillInput) > 0 && (
              <div className="rounded-xl bg-white px-3 py-2 flex items-center justify-between text-xs">
                <span className="text-gray-600 font-medium">Auto-Calculated Supplier Udhaar:</span>
                <span
                  className={`font-extrabold tabular-nums ${
                    liveMandiRemaining > 0 ? 'text-rose-700' : 'text-[#1B7F4B]'
                  }`}
                >
                  {formatRs(liveMandiRemaining)}
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={savingMandi}
              className="w-full min-h-[42px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              {savingMandi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Save Maal Khareed</span>
            </button>
          </form>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Recent Mandi Purchases ({purchases.length})
            </h3>
            {purchases.length === 0 ? (
              <p className="py-6 text-center text-xs text-gray-400">No mandi purchases recorded yet.</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {purchases.slice(0, 40).map((p) => {
                  const rem = Math.max(0, Math.round(p.totalAmount - p.amountPaidNow));
                  return (
                    <div key={p.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-900 truncate">{p.supplierName}</p>
                        <p className="text-xs text-gray-600">{p.note || p.vegetableName}</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">{p.dateKey}</p>
                      </div>
                      <div className="text-end shrink-0 tabular-nums">
                        <p className="text-sm font-extrabold text-gray-900">{formatRs(p.totalAmount)}</p>
                        <p className="text-[11px] text-[#1B7F4B] font-semibold">
                          Paid: {formatRs(p.amountPaidNow)}
                        </p>
                        {rem > 0 && (
                          <p className="text-[11px] text-rose-700 font-bold">Udhaar: {formatRs(rem)}</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: + DUKAAN / PHADI (NAQAD SALE ONLY — NO UDHAAR FIELD)          */}
      {/* ==================================================================== */}
      {activeTab === 'channel_sales' && (
        <div className="space-y-6">
          <form onSubmit={handleAddChannelSale} className="rounded-2xl bg-gray-50/70 p-4 space-y-3.5">
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Record Naqad Sale (Cash Only)</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                For Offline Dukaan or Mandi Phadi cash sales only. Record any customer credit under + Customer Udhaar.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSaleChannel('offline_dukaan')}
                className={`min-h-[42px] rounded-xl text-xs font-bold transition-colors ${
                  saleChannel === 'offline_dukaan'
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                Offline Dukaan (Naqad)
              </button>
              <button
                type="button"
                onClick={() => setSaleChannel('mandi_phadi')}
                className={`min-h-[42px] rounded-xl text-xs font-bold transition-colors ${
                  saleChannel === 'mandi_phadi'
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                Mandi Phadi (Naqad)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="channel-sale-date" className="block text-xs font-semibold text-gray-700 mb-1">
                  Sale Date
                </label>
                <VisibleDateField
                  id="channel-sale-date"
                  ariaLabel="Sale Date"
                  value={saleDate}
                  placeholder="Select Date"
                  onChange={(v) => setSaleDate(v || todayKey)}
                />
              </div>
              <div>
                <label htmlFor="channel-sale-amount" className="block text-xs font-semibold text-gray-700 mb-1">
                  Naqad Amount (Rs) *
                </label>
                <input
                  id="channel-sale-amount"
                  type="number"
                  min="1"
                  required
                  value={saleAmount}
                  onChange={(e) => setSaleAmount(e.target.value)}
                  placeholder="e.g. 6500"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="channel-sale-note" className="block text-xs font-semibold text-gray-700 mb-1">
                Note (optional)
              </label>
              <input
                id="channel-sale-note"
                type="text"
                value={saleNote}
                onChange={(e) => setSaleNote(e.target.value)}
                placeholder="e.g. Morning counter cash closing"
                className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingChannelSale}
              className="w-full min-h-[42px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              {savingChannelSale ? <Loader2 className="w-4 h-4 animate-spin" /> : <Banknote className="w-4 h-4" />}
              <span>Save Naqad Sale</span>
            </button>
          </form>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Recent Dukaan &amp; Phadi Cash Sales ({channelSales.length})
            </h3>
            {channelSales.length === 0 ? (
              <p className="py-6 text-center text-xs text-gray-400">No Dukaan or Phadi cash sales recorded yet.</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {channelSales.map((s) => (
                  <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            s.channel === 'mandi_phadi'
                              ? 'bg-sky-50 text-sky-800'
                              : 'bg-emerald-50 text-[#1B7F4B]'
                          }`}
                        >
                          {getChannelLabel(s.channel)}
                        </span>
                        <span className="text-[11px] text-gray-400 font-mono">{s.dateKey}</span>
                      </div>
                      {s.note && <p className="text-xs text-gray-600 mt-1">{s.note}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-extrabold text-[#1B7F4B] tabular-nums">
                        {formatRs(s.amount)}
                      </span>
                      <button
                        type="button"
                        disabled={deletingSaleId === s.id}
                        onClick={() => void handleDeleteChannelSale(s.id)}
                        aria-label={`Delete cash sale ${s.id}`}
                        className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-red-50 text-gray-500 hover:text-red-600 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: + CUSTOMER UDHAAR (MANUAL ENTRY + CUSTOMER-WISE KHATAS)       */}
      {/* ==================================================================== */}
      {activeTab === 'udhaar' && (
        <div className="space-y-6">
          <form onSubmit={handleAddCustomerUdhaar} className="rounded-2xl bg-gray-50/70 p-4 space-y-3">
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Add Manual Customer Udhaar</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Online orders marked Credit / Udhaar by riders appear automatically below under that customer&apos;s khata.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'offline_dukaan', label: 'Offline Dukaan' },
                  { id: 'mandi_phadi', label: 'Mandi Phadi' },
                  { id: 'online', label: 'Online' },
                ] as { id: UdhaarChannel; label: string }[]
              ).map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setUdhaarChannel(ch.id)}
                  className={`min-h-[38px] rounded-xl text-xs font-bold transition-colors ${
                    udhaarChannel === ch.id
                      ? 'bg-[#1B7F4B] text-white'
                      : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {ch.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="udhaar-cust-name" className="block text-xs font-semibold text-gray-700 mb-1">
                  Customer Name *
                </label>
                <input
                  id="udhaar-cust-name"
                  type="text"
                  required
                  value={udhaarCustomerName}
                  onChange={(e) => setUdhaarCustomerName(e.target.value)}
                  placeholder="e.g. Tariq Sahab"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label htmlFor="udhaar-cust-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                  Phone Number *
                </label>
                <input
                  id="udhaar-cust-phone"
                  type="tel"
                  required
                  value={udhaarCustomerPhone}
                  onChange={(e) => setUdhaarCustomerPhone(e.target.value)}
                  placeholder="03001234567"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="udhaar-amount" className="block text-xs font-semibold text-gray-700 mb-1">
                  Udhaar Amount (Rs) *
                </label>
                <input
                  id="udhaar-amount"
                  type="number"
                  min="1"
                  required
                  value={udhaarAmount}
                  onChange={(e) => setUdhaarAmount(e.target.value)}
                  placeholder="e.g. 1200"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="udhaar-date" className="block text-xs font-semibold text-gray-700 mb-1">
                  Date
                </label>
                <VisibleDateField
                  id="udhaar-date"
                  ariaLabel="Udhaar Date"
                  value={udhaarDate}
                  placeholder="Select Date"
                  onChange={(v) => setUdhaarDate(v || todayKey)}
                />
              </div>
            </div>

            <div>
              <label htmlFor="udhaar-note" className="block text-xs font-semibold text-gray-700 mb-1">
                Items / Note (optional)
              </label>
              <input
                id="udhaar-note"
                type="text"
                value={udhaarNote}
                onChange={(e) => setUdhaarNote(e.target.value)}
                placeholder="e.g. 5kg onions, 2kg tomatoes"
                className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingUdhaar}
              className="w-full min-h-[42px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              {savingUdhaar ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              <span>Add to Customer Khata</span>
            </button>
          </form>

          {/* Customer-Wise Grouped Khatas */}
          <section className="space-y-2.5" data-testid="customer-wise-khatas">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Customer-Wise Udhaar Khatas ({groupedCustomerKhatas.length})
            </h3>
            {groupedCustomerKhatas.length === 0 ? (
              <p className="py-8 text-center text-xs text-gray-400">
                No customer udhaar entries yet.
              </p>
            ) : (
              <div className="divide-y divide-gray-100">
                {groupedCustomerKhatas.map((khata) => {
                  const isExpanded = expandedCustomerKey === khata.customerKey;
                  const isVasooliOpen = vasooliCustomerKey === khata.customerKey;
                  return (
                    <div key={khata.customerKey} className="py-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-gray-900">{khata.customerName}</p>
                          <p className="text-xs text-gray-500 tabular-nums">
                            {khata.customerPhone || 'No phone'} · Total Udhaar: {formatRs(khata.totalUdhaar)} · Vasooli:{' '}
                            {formatRs(khata.totalVasooli)}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <p className="text-[10px] font-bold uppercase text-amber-800">Baqi Lena Hai</p>
                          <p
                            className={`text-base font-extrabold tabular-nums ${
                              khata.remainingBalance > 0 ? 'text-amber-700' : 'text-[#1B7F4B]'
                            }`}
                          >
                            {khata.remainingBalance > 0 ? formatRs(khata.remainingBalance) : 'Settled'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {khata.remainingBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setVasooliCustomerKey(isVasooliOpen ? null : khata.customerKey);
                              setVasooliAmount(String(khata.remainingBalance));
                              setVasooliDate(todayKey);
                              setVasooliNote('');
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                          >
                            Vasooli (Receive Payment)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCustomerKey(isExpanded ? null : khata.customerKey)
                          }
                          className="min-h-[34px] px-3 rounded-lg bg-gray-100 hover:bg-gray-200/70 text-gray-700 text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <span>History ({khata.history.length})</span>
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>

                      {/* Inline Vasooli Form */}
                      {isVasooliOpen && (
                        <div className="rounded-xl bg-emerald-50/70 p-3 space-y-2.5">
                          <p className="text-xs font-bold text-[#1B7F4B]">
                            Receive Vasooli from {khata.customerName} (Max {formatRs(khata.remainingBalance)})
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="number"
                              min="1"
                              max={khata.remainingBalance}
                              aria-label={`Vasooli amount for ${khata.customerName}`}
                              value={vasooliAmount}
                              onChange={(e) => setVasooliAmount(e.target.value)}
                              placeholder="Amount (Rs)"
                              className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold tabular-nums"
                            />
                            <VisibleDateField
                              ariaLabel="Vasooli Date"
                              value={vasooliDate}
                              placeholder="Date"
                              onChange={(v) => setVasooliDate(v || todayKey)}
                            />
                            <input
                              type="text"
                              value={vasooliNote}
                              onChange={(e) => setVasooliNote(e.target.value)}
                              placeholder="Note (e.g. Cash received)"
                              className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={savingVasooli}
                              onClick={() =>
                                void handleSubmitVasooli(khata.customerName, khata.customerPhone)
                              }
                              className="min-h-[36px] px-4 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold disabled:opacity-60"
                            >
                              {savingVasooli ? 'Saving...' : 'Confirm Vasooli'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setVasooliCustomerKey(null)}
                              className="min-h-[36px] px-3 rounded-lg bg-white text-gray-600 text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Expandable Itemized Customer History */}
                      {isExpanded && (
                        <div className="rounded-xl bg-gray-50/80 px-3 py-2 divide-y divide-gray-200/60">
                          {khata.history.map((item) => (
                            <div
                              key={`${item.kind}-${item.id}`}
                              className="py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                      item.kind === 'vasooli'
                                        ? 'bg-emerald-50 text-[#1B7F4B]'
                                        : item.orderId
                                        ? 'bg-amber-100 text-amber-900'
                                        : 'bg-gray-200/70 text-gray-700'
                                    }`}
                                  >
                                    {item.kind === 'vasooli'
                                      ? 'Vasooli'
                                      : item.orderId
                                      ? 'Online Credit Order'
                                      : getChannelLabel(item.channel)}
                                  </span>
                                  <span className="font-mono text-[11px] text-gray-400">
                                    {item.dateKey}
                                  </span>
                                </div>
                                <p className="text-gray-700 mt-0.5 truncate">{item.note}</p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`font-extrabold tabular-nums ${
                                    item.kind === 'vasooli' ? 'text-[#1B7F4B]' : 'text-amber-800'
                                  }`}
                                >
                                  {item.kind === 'vasooli' ? '−' : '+'}
                                  {formatRs(item.amount)}
                                </span>
                                {item.kind === 'udhaar' && !item.orderId && (
                                  <button
                                    type="button"
                                    disabled={busyCreditId === item.id}
                                    onClick={() => void handleDeleteCreditEntry(item.id)}
                                    aria-label={`Delete udhaar entry ${item.id}`}
                                    className="w-7 h-7 rounded-md bg-white hover:bg-red-50 text-gray-400 hover:text-red-600 flex items-center justify-center"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: + EXPENSE (DAILY OPERATING EXPENSES)                          */}
      {/* ==================================================================== */}
      {activeTab === 'expense' && (
        <div className="space-y-6">
          <form onSubmit={handleAddDailyExpense} className="rounded-2xl bg-gray-50/70 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-gray-900">Record Daily Operating Expense</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="exp-category" className="block text-xs font-semibold text-gray-700 mb-1">
                  Category
                </label>
                <select
                  id="exp-category"
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="w-full min-h-[42px] px-3 bg-white border border-gray-200 rounded-xl text-sm font-medium"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="exp-amount" className="block text-xs font-semibold text-gray-700 mb-1">
                  Amount (Rs) *
                </label>
                <input
                  id="exp-amount"
                  type="number"
                  min="1"
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="e.g. 500"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="exp-date" className="block text-xs font-semibold text-gray-700 mb-1">
                  Date
                </label>
                <VisibleDateField
                  id="exp-date"
                  ariaLabel="Expense Date"
                  value={expDate}
                  placeholder="Select Date"
                  onChange={(v) => setExpDate(v || todayKey)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                aria-label="Expense note"
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                placeholder="Note (e.g. Morning bike petrol, polythene bags)"
                className="flex-1 min-w-[200px] px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
              />
              <label className="min-h-[42px] px-3 rounded-xl bg-white border border-gray-200 text-xs font-semibold text-gray-700 inline-flex items-center gap-1.5 cursor-pointer hover:bg-gray-50">
                <Camera className="w-4 h-4 text-[#1B7F4B]" />
                <span>{expReceipt ? 'Receipt Attached' : 'Receipt'}</span>
                <input type="file" accept="image/*" onChange={handleReceiptUpload} className="hidden" />
              </label>
            </div>

            <button
              type="submit"
              disabled={savingDaily}
              className="w-full min-h-[42px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              {savingDaily ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Save Daily Expense</span>
            </button>
          </form>

          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Recent Operating Expenses ({expenses.length})
            </h3>
            {expenses.length === 0 ? (
              <p className="py-6 text-center text-xs text-gray-400">No daily expenses recorded yet.</p>
            ) : (
              <div className="divide-y divide-gray-100">
                {expenses.slice(0, 50).map((exp) => (
                  <div key={exp.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                          {getExpenseCategoryLabel(exp.category)}
                        </span>
                        <span className="text-[11px] text-gray-400 font-mono">{exp.dateKey}</span>
                      </div>
                      <p className="text-xs text-gray-700 mt-1">{exp.note}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-extrabold text-gray-900 tabular-nums">
                        {formatRs(exp.amount)}
                      </span>
                      {confirmDeleteExpId === exp.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingExpId === exp.id}
                            onClick={() => void handleDeleteExpense(exp)}
                            className="px-2 py-1 rounded-md bg-red-600 text-white text-[11px] font-bold"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteExpId(null)}
                            className="px-2 py-1 rounded-md bg-gray-100 text-gray-600 text-[11px] font-semibold"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteExpId(exp.id)}
                          aria-label={`Delete expense ${exp.id}`}
                          className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-red-50 text-gray-500 hover:text-red-600 flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 5: SUPPLIER KHATA                                                */}
      {/* ==================================================================== */}
      {activeTab === 'suppliers' && (
        <div className="space-y-6">
          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Supplier Ledgers ({sortedSuppliers.length})
            </h3>
            {sortedSuppliers.length === 0 ? (
              <p className="py-8 text-center text-xs text-gray-400">
                No suppliers yet. Record a purchase in + Maal Khareed to create a supplier ledger automatically.
              </p>
            ) : (
              <div className="divide-y divide-gray-100">
                {sortedSuppliers.map((sup) => {
                  const isPaying = payingSupplierId === sup.id;
                  const bal = Math.max(0, Math.round(sup.balance || 0));
                  return (
                    <div key={sup.id} className="py-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-gray-900">{sup.name}</p>
                          <p className="text-xs text-gray-500 tabular-nums">
                            {sup.phone || 'Sabzi Mandi'} · Total Bought: {formatRs(sup.totalBought)} · Paid:{' '}
                            {formatRs(sup.totalPaid)}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <p className="text-[10px] font-bold uppercase text-rose-700">Baqi Dena Hai</p>
                          <p
                            className={`text-base font-extrabold tabular-nums ${
                              bal > 0 ? 'text-rose-700' : 'text-[#1B7F4B]'
                            }`}
                          >
                            {bal > 0 ? formatRs(bal) : 'Clear'}
                          </p>
                        </div>
                      </div>

                      {bal > 0 && !isPaying && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayingSupplierId(sup.id);
                            setPayAmountInput(String(bal));
                            setPayNoteInput('');
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                        >
                          Pay Udhaar
                        </button>
                      )}

                      {isPaying && (
                        <div className="rounded-xl bg-gray-50 p-3 space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="number"
                              min="1"
                              value={payAmountInput}
                              onChange={(e) => setPayAmountInput(e.target.value)}
                              placeholder="Payment Amount (Rs)"
                              className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold tabular-nums"
                            />
                            <input
                              type="text"
                              value={payNoteInput}
                              onChange={(e) => setPayNoteInput(e.target.value)}
                              placeholder="Note (e.g. Morning cash paid)"
                              className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={submittingSupplierPay}
                              onClick={() => void handleSubmitSupplierPayment(sup)}
                              className="min-h-[34px] px-4 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold disabled:opacity-60"
                            >
                              {submittingSupplierPay ? 'Saving...' : 'Confirm Payment'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayingSupplierId(null)}
                              className="min-h-[34px] px-3 rounded-lg bg-white text-gray-600 text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {supplierPayments.length > 0 && (
            <section className="space-y-2 pt-2 border-t border-gray-100">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                Recent Supplier Payments ({supplierPayments.length})
              </h3>
              <div className="divide-y divide-gray-100">
                {supplierPayments.slice(0, 25).map((sp) => (
                  <div key={sp.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-gray-900">{sp.supplierName}</p>
                      <p className="text-gray-500">
                        {sp.dateKey} · {sp.note}
                      </p>
                    </div>
                    <span className="font-extrabold text-[#1B7F4B] tabular-nums">{formatRs(sp.amount)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 6: + CAPITAL / QARZ (INVESTMENT & LENDERS LEDGER)                */}
      {/* ==================================================================== */}
      {activeTab === 'capital' && (
        <div className="space-y-6">
          <form onSubmit={handleAddCapitalLoan} className="rounded-2xl bg-gray-50/70 p-4 space-y-3.5">
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Record Starting Capital or Borrowed Loan</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Tracks Apna Sarmaya vs. Kisi se Liya Qarz cleanly in Galla Check &amp; Lenders Ledger.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCapType('own_capital')}
                className={`min-h-[42px] rounded-xl text-xs font-bold transition-colors ${
                  capType === 'own_capital'
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                Apna Sarmaya (Own Capital)
              </button>
              <button
                type="button"
                onClick={() => setCapType('borrowed_loan')}
                className={`min-h-[42px] rounded-xl text-xs font-bold transition-colors ${
                  capType === 'borrowed_loan'
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                Kisi se Liya Qarz (Loan)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cap-person-name" className="block text-xs font-semibold text-gray-700 mb-1">
                  {capType === 'own_capital' ? 'Owner / Investor Name *' : 'Lender Name *'}
                </label>
                <input
                  id="cap-person-name"
                  type="text"
                  required
                  value={capPersonName}
                  onChange={(e) => setCapPersonName(e.target.value)}
                  placeholder={capType === 'own_capital' ? 'e.g. Owner Personal Capital' : 'e.g. Chacha Aslam'}
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label htmlFor="cap-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                  Phone (optional)
                </label>
                <input
                  id="cap-phone"
                  type="tel"
                  value={capPhone}
                  onChange={(e) => setCapPhone(e.target.value)}
                  placeholder="03001234567"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cap-amount" className="block text-xs font-semibold text-gray-700 mb-1">
                  Amount (Rs) *
                </label>
                <input
                  id="cap-amount"
                  type="number"
                  min="1"
                  required
                  value={capAmount}
                  onChange={(e) => setCapAmount(e.target.value)}
                  placeholder="e.g. 50000"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="cap-date" className="block text-xs font-semibold text-gray-700 mb-1">
                  Date
                </label>
                <VisibleDateField
                  id="cap-date"
                  ariaLabel="Capital or Loan Date"
                  value={capDate}
                  placeholder="Select Date"
                  onChange={(v) => setCapDate(v || todayKey)}
                />
              </div>
            </div>

            <div>
              <label htmlFor="cap-note" className="block text-xs font-semibold text-gray-700 mb-1">
                Note (optional)
              </label>
              <input
                id="cap-note"
                type="text"
                value={capNote}
                onChange={(e) => setCapNote(e.target.value)}
                placeholder="e.g. Starting mandi working capital"
                className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingCapital}
              className="w-full min-h-[42px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              {savingCapital ? <Loader2 className="w-4 h-4 animate-spin" /> : <Landmark className="w-4 h-4" />}
              <span>Save Capital / Loan</span>
            </button>
          </form>

          {/* Live Capital & Lenders Ledger */}
          <section className="space-y-2.5" data-testid="capital-lenders-ledger">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Capital &amp; Lenders Ledger ({capitalLoans.length})
            </h3>
            {capitalLoans.length === 0 ? (
              <p className="py-8 text-center text-xs text-gray-400">
                No capital or loan entries recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-gray-100">
                {capitalLoans.map((loan) => {
                  const isRepaying = repayingCapitalId === loan.id;
                  const reps = repaymentsByCapitalId.get(loan.id) ?? [];
                  return (
                    <div key={loan.id} className="py-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-extrabold text-gray-900">{loan.personName}</span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                loan.entryType === 'borrowed_loan'
                                  ? 'bg-amber-50 text-amber-900'
                                  : 'bg-indigo-50 text-indigo-800'
                              }`}
                            >
                              {loan.entryType === 'borrowed_loan' ? 'Borrowed Loan (Qarz)' : 'Apna Sarmaya'}
                            </span>
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                            {loan.dateKey} · Total: {formatRs(loan.amount)} · Repaid: {formatRs(loan.repaidAmount)}
                            {loan.note ? ` · ${loan.note}` : ''}
                          </p>
                        </div>
                        <div className="text-end shrink-0">
                          <p className="text-[10px] font-bold uppercase text-gray-500">Remaining</p>
                          <p
                            className={`text-base font-extrabold tabular-nums ${
                              loan.remainingBalance > 0
                                ? loan.entryType === 'borrowed_loan'
                                  ? 'text-rose-700'
                                  : 'text-indigo-800'
                                : 'text-[#1B7F4B]'
                            }`}
                          >
                            {loan.remainingBalance > 0 ? formatRs(loan.remainingBalance) : 'Repaid'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {loan.remainingBalance > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setRepayingCapitalId(isRepaying ? null : loan.id);
                              setRepayAmount(String(loan.remainingBalance));
                              setRepayDate(todayKey);
                              setRepayNote('');
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                          >
                            Wapas Kiya (Repay)
                          </button>
                        )}
                        {confirmDeleteCapId === loan.id ? (
                          <div className="inline-flex items-center gap-1 ms-auto">
                            <button
                              type="button"
                              onClick={() => void handleDeleteCapitalLoan(loan.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCapId(null)}
                              className="px-2.5 py-1.5 rounded-lg bg-gray-100 text-gray-600 text-xs font-semibold"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCapId(loan.id)}
                            aria-label={`Delete capital record for ${loan.personName}`}
                            className="ms-auto w-8 h-8 rounded-lg bg-gray-100 hover:bg-red-50 text-gray-400 hover:text-red-600 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {isRepaying && (
                        <div className="rounded-xl bg-emerald-50/70 p-3 space-y-2.5">
                          <p className="text-xs font-bold text-[#1B7F4B]">
                            Record Repayment to {loan.personName} (Max {formatRs(loan.remainingBalance)})
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="number"
                              min="1"
                              max={loan.remainingBalance}
                              aria-label={`Repay amount for ${loan.personName}`}
                              value={repayAmount}
                              onChange={(e) => setRepayAmount(e.target.value)}
                              placeholder="Amount (Rs)"
                              className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold tabular-nums"
                            />
                            <VisibleDateField
                              ariaLabel="Repayment Date"
                              value={repayDate}
                              placeholder="Date"
                              onChange={(v) => setRepayDate(v || todayKey)}
                            />
                            <input
                              type="text"
                              value={repayNote}
                              onChange={(e) => setRepayNote(e.target.value)}
                              placeholder="Note (optional)"
                              className="px-3 py-2 bg-white border border-gray-200 rounded-xl text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={submittingRepay}
                              onClick={() => void handleRepayCapitalLoan(loan)}
                              className="min-h-[34px] px-4 rounded-lg bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold disabled:opacity-60"
                            >
                              {submittingRepay ? 'Saving...' : 'Confirm Repayment'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRepayingCapitalId(null)}
                              className="min-h-[34px] px-3 rounded-lg bg-white text-gray-600 text-xs font-semibold"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {reps.length > 0 && (
                        <div className="rounded-xl bg-gray-50 px-3 py-2 space-y-1 text-[11px] text-gray-600">
                          <p className="font-bold text-gray-500">Repayment History:</p>
                          {reps.map((r) => (
                            <div key={r.id} className="flex justify-between tabular-nums">
                              <span>
                                {r.dateKey} · {r.note}
                              </span>
                              <span className="font-bold text-[#1B7F4B]">−{formatRs(r.amount)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 7: + STAFF / PARTNER / MERA (OWNER KHATA & TEAM PAYOUTS)         */}
      {/* ==================================================================== */}
      {activeTab === 'team' && (
        <div className="space-y-6">
          {/* Quick Payout Form */}
          <form onSubmit={handleAddEquityPayout} className="rounded-2xl bg-gray-50/70 p-4 space-y-3.5">
            <div>
              <h3 className="text-sm font-extrabold text-gray-900">Record Payout (Mera Khata, Staff Salary or Profit Share)</h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Fixed Staff Salary counts in Operating Expenses; Owner Drawings &amp; Profit Shares deduct from Galla Cash only (never distort business profit).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectPayoutPresetType('owner_drawing')}
                className={`min-h-[40px] px-2 rounded-xl text-xs font-bold transition-colors ${
                  payoutType === 'owner_drawing'
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                Mera Zaati Kharcha
              </button>
              <button
                type="button"
                onClick={() => handleSelectPayoutPresetType('salary')}
                className={`min-h-[40px] px-2 rounded-xl text-xs font-bold transition-colors ${
                  payoutType === 'salary'
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                Staff Salary (Fixed)
              </button>
              <button
                type="button"
                onClick={() => handleSelectPayoutPresetType('profit_share')}
                className={`min-h-[40px] px-2 rounded-xl text-xs font-bold transition-colors ${
                  payoutType === 'profit_share'
                    ? 'bg-[#1B7F4B] text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-100'
                }`}
              >
                Profit Share Payout
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="payout-person-select" className="block text-xs font-semibold text-gray-700 mb-1">
                  Select Saved Person (or type below)
                </label>
                <select
                  id="payout-person-select"
                  value={payoutPersonId}
                  onChange={(e) => handleSelectPayoutMember(e.target.value)}
                  className="w-full min-h-[42px] px-3 bg-white border border-gray-200 rounded-xl text-sm"
                >
                  <option value="">-- Enter Custom Name --</option>
                  {staffMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.personName} ({m.role}
                      {m.payType === 'profit_share' ? ` · ${m.sharePercentOrSalary}%` : ''})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="payout-person-name" className="block text-xs font-semibold text-gray-700 mb-1">
                  Person Name *
                </label>
                <input
                  id="payout-person-name"
                  type="text"
                  required
                  value={payoutPersonName}
                  onChange={(e) => setPayoutPersonName(e.target.value)}
                  placeholder="e.g. Owner (Mera Khata) or Ali Rider"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="payout-amount" className="block text-xs font-semibold text-gray-700 mb-1">
                  Amount (Rs) *
                </label>
                <input
                  id="payout-amount"
                  type="number"
                  min="1"
                  required
                  value={payoutAmount}
                  onChange={(e) => setPayoutAmount(e.target.value)}
                  placeholder="e.g. 2000"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="payout-date" className="block text-xs font-semibold text-gray-700 mb-1">
                  Date
                </label>
                <VisibleDateField
                  id="payout-date"
                  ariaLabel="Payout Date"
                  value={payoutDate}
                  placeholder="Select Date"
                  onChange={(v) => setPayoutDate(v || todayKey)}
                />
              </div>
              <div>
                <label htmlFor="payout-note" className="block text-xs font-semibold text-gray-700 mb-1">
                  Note (optional)
                </label>
                <input
                  id="payout-note"
                  type="text"
                  value={payoutNote}
                  onChange={(e) => setPayoutNote(e.target.value)}
                  placeholder="e.g. Ghar ka kharcha / weekly salary"
                  className="w-full px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingPayout}
              className="w-full min-h-[42px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-60"
            >
              {savingPayout ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Save Payout</span>
            </button>
          </form>

          {/* Manage Team Directory (Owner / Partners / Staff) */}
          <form onSubmit={handleAddStaffPartner} className="rounded-2xl bg-gray-50/50 p-4 space-y-3 border border-gray-100">
            <h3 className="text-sm font-extrabold text-gray-900">Add Partner, Staff / Helper or Owner Profile</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="member-name" className="block text-xs font-semibold text-gray-700 mb-1">
                  Full Name *
                </label>
                <input
                  id="member-name"
                  type="text"
                  required
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="e.g. Kashif Partner or Bilal Helper"
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label htmlFor="member-role" className="block text-xs font-semibold text-gray-700 mb-1">
                  Role
                </label>
                <select
                  id="member-role"
                  value={memberRole}
                  onChange={(e) => {
                    const r = e.target.value as TeamRole;
                    setMemberRole(r);
                    if (r === 'owner') setMemberPayType('owner_drawing');
                    else if (r === 'partner') setMemberPayType('profit_share');
                    else setMemberPayType('fixed_salary');
                  }}
                  className="w-full min-h-[40px] px-3 bg-white border border-gray-200 rounded-xl text-sm"
                >
                  <option value="partner">Partner</option>
                  <option value="staff">Staff / Helper</option>
                  <option value="owner">Owner / Mera Khata</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="member-pay-type" className="block text-xs font-semibold text-gray-700 mb-1">
                  Pay Type
                </label>
                <select
                  id="member-pay-type"
                  value={memberPayType}
                  onChange={(e) => setMemberPayType(e.target.value as TeamPayType)}
                  className="w-full min-h-[40px] px-3 bg-white border border-gray-200 rounded-xl text-sm"
                >
                  <option value="profit_share">Profit Share (%)</option>
                  <option value="fixed_salary">Fixed Salary (Rs)</option>
                  <option value="owner_drawing">Owner Drawing</option>
                </select>
              </div>
              {memberPayType !== 'owner_drawing' && (
                <div>
                  <label htmlFor="member-share-val" className="block text-xs font-semibold text-gray-700 mb-1">
                    {memberPayType === 'profit_share' ? 'Profit Share (%) *' : 'Monthly Salary (Rs) *'}
                  </label>
                  <input
                    id="member-share-val"
                    type="number"
                    min="0"
                    max={memberPayType === 'profit_share' ? 100 : 50000000}
                    step={memberPayType === 'profit_share' ? '0.5' : '1'}
                    required
                    value={memberShareOrSalary}
                    onChange={(e) => setMemberShareOrSalary(e.target.value)}
                    placeholder={memberPayType === 'profit_share' ? 'e.g. 50' : 'e.g. 25000'}
                    className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm tabular-nums"
                  />
                </div>
              )}
              <div>
                <label htmlFor="member-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                  Phone (optional)
                </label>
                <input
                  id="member-phone"
                  type="tel"
                  value={memberPhone}
                  onChange={(e) => setMemberPhone(e.target.value)}
                  placeholder="03001234567"
                  className="w-full px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingMember}
              className="min-h-[40px] px-4 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60"
            >
              {savingMember ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>Add Person</span>
            </button>
          </form>

          {/* Separate Person-Wise Summary Rows */}
          <section className="space-y-2.5" data-testid="person-wise-khata-rows">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
              Person-Wise Summary ({personPayoutGroups.length})
            </h3>
            {personPayoutGroups.length === 0 ? (
              <p className="py-6 text-center text-xs text-gray-400">
                No team profiles or payouts recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-gray-100">
                {personPayoutGroups.map((g) => {
                  const isOpen = expandedPersonKey === g.key;
                  return (
                    <div key={g.key} className="py-3.5 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-extrabold text-gray-900">{g.personName}</span>
                            <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold uppercase">
                              {g.role}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[#1B7F4B] text-[10px] font-semibold">
                              {g.configLabel}
                            </span>
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                            {g.totalOwnerDrawing > 0 ? `Drawings: ${formatRs(g.totalOwnerDrawing)} · ` : ''}
                            {g.totalSalary > 0 ? `Salaries: ${formatRs(g.totalSalary)} · ` : ''}
                            {g.totalProfitShare > 0 ? `Profit Shares: ${formatRs(g.totalProfitShare)} · ` : ''}
                            {g.payouts.length} payout{g.payouts.length === 1 ? '' : 's'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-base font-extrabold text-gray-900 tabular-nums">
                            {formatRs(g.totalAll)}
                          </span>
                          {g.payouts.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedPersonKey(isOpen ? null : g.key)}
                              className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200/70 text-gray-700 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <span>History</span>
                              {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          )}
                          {g.personId && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteStaffMember(g.personId)}
                              aria-label={`Remove ${g.personName}`}
                              className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-red-50 text-gray-400 hover:text-red-600 flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {isOpen && g.payouts.length > 0 && (
                        <div className="rounded-xl bg-gray-50 px-3 py-2 divide-y divide-gray-200/60">
                          {g.payouts.map((p) => (
                            <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <span className="font-semibold text-gray-800">
                                  {getPayoutTypeLabel(p.payoutType)}
                                </span>
                                <span className="ms-2 font-mono text-[11px] text-gray-400">{p.dateKey}</span>
                                {p.note && <p className="text-gray-500 text-[11px] truncate">{p.note}</p>}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-extrabold text-gray-900 tabular-nums">
                                  {formatRs(p.amount)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePayout(p.id)}
                                  aria-label={`Delete payout ${p.id}`}
                                  className="w-7 h-7 rounded-md bg-white hover:bg-red-50 text-gray-400 hover:text-red-600 flex items-center justify-center"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
