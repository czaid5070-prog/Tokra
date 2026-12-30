// Khata-only API helpers (imported exclusively by lazy-loaded KhataBook & AdminReviews refund helpers)
import type {
  AllahFundEntry,
  BankTransfer,
  CapitalEntryType,
  CapitalLoan,
  CapitalRepayment,
  CapitalTransaction,
  CapitalTxType,
  CashbookDirection,
  CashbookEntry,
  ChannelSale,
  CustomerCredit,
  CustomerCreditPayment,
  EquityPayout,
  EquityPayoutType,
  Expense,
  FridayHisabSummary,
  InvestmentFundEntry,
  InvestmentFundEntryType,
  LiveWalletSnapshot,
  OwnerLoan,
  OwnerLoanDepositMode,
  OwnerLoanRepayment,
  OwnerLoanRepaymentSource,
  OwnerSettlementDisposition,
  PartnerLedgerEntry,
  PartnerSlot,
  PartnerStatus,
  PaymentChannel,
  PeshgiAdvance,
  Purchase,
  QarzFundingSource,
  RefundMode,
  RefundRecord,
  SalesChannel,
  StaffAttendance,
  StaffAttendanceStatus,
  StaffPartner,
  StaffPayCycle,
  Supplier,
  SupplierPayment,
  TeamPayType,
  TeamRole,
  TijoriSummary,
  TijoriWorkspaceSnapshot,
} from '../types';
import { apiRequest } from './apiService';

// ---------- MANDI ACCOUNTS ----------

export async function fetchSuppliers(): Promise<Supplier[]> {
  const res = await apiRequest<{ suppliers: Supplier[] }>('/api/admin/suppliers');
  return res.suppliers;
}

export async function saveSupplier(id: string, data: Omit<Supplier, 'id' | 'updatedAt'>): Promise<void> {
  await apiRequest(`/api/admin/suppliers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function fetchPurchases(dateKey?: string): Promise<Purchase[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ purchases: Purchase[] }>(`/api/admin/purchases${queryStr}`);
  return res.purchases;
}

export async function fetchPurchasesByDate(dateKey: string): Promise<Purchase[]> {
  return fetchPurchases(dateKey);
}

export async function addPurchaseAndUpdateSupplier(
  purchaseId: string,
  purchase: Omit<Purchase, 'id' | 'createdAt'>,
  _supplier?: Supplier
): Promise<void> {
  await apiRequest('/api/admin/purchases', {
    method: 'POST',
    body: JSON.stringify({ id: purchaseId, purchase }),
  });
}

export async function fetchSupplierPayments(dateKey?: string): Promise<SupplierPayment[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ payments: SupplierPayment[] }>(`/api/admin/supplier-payments${queryStr}`);
  return res.payments;
}

export async function recordSupplierPayment(
  paymentId: string,
  payment: Omit<SupplierPayment, 'id' | 'createdAt'>,
  _supplier?: Supplier,
  logToCashbook = true
): Promise<void> {
  await apiRequest('/api/admin/supplier-payments', {
    method: 'POST',
    body: JSON.stringify({ id: paymentId, payment, logToCashbook }),
  });
}

// ---------- EXPENSES & CUSTOMER UDHAAR ----------

export async function fetchExpenses(dateKey?: string): Promise<Expense[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ expenses: Expense[] }>(`/api/admin/expenses${queryStr}`);
  return res.expenses;
}

export async function addExpense(expenseId: string, expense: Omit<Expense, 'id' | 'createdAt'>): Promise<void> {
  await apiRequest('/api/admin/expenses', {
    method: 'POST',
    body: JSON.stringify({ id: expenseId, expense }),
  });
}

export async function updateExpense(
  expenseId: string,
  expense: Partial<Omit<Expense, 'id' | 'createdAt'>>
): Promise<void> {
  await apiRequest(`/api/admin/expenses/${encodeURIComponent(expenseId)}`, {
    method: 'PUT',
    body: JSON.stringify({ expense }),
  });
}

export async function deleteExpense(expenseId: string): Promise<void> {
  await apiRequest(`/api/admin/expenses/${encodeURIComponent(expenseId)}`, {
    method: 'DELETE',
  });
}

export async function fetchCustomerCredits(): Promise<CustomerCredit[]> {
  const res = await apiRequest<{ credits: CustomerCredit[] }>('/api/admin/credits');
  return res.credits;
}

export async function saveCustomerCredit(
  creditId: string,
  data: Omit<CustomerCredit, 'id' | 'updatedAt'>
): Promise<void> {
  await apiRequest(`/api/admin/credits/${encodeURIComponent(creditId)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteCustomerCredit(creditId: string): Promise<void> {
  await apiRequest(`/api/admin/credits/${encodeURIComponent(creditId)}`, {
    method: 'DELETE',
  });
}

export async function fetchCustomerCreditPayments(): Promise<CustomerCreditPayment[]> {
  const res = await apiRequest<{ payments: CustomerCreditPayment[] }>('/api/admin/credit-payments');
  return res.payments;
}

export async function recordCustomerVasooli(data: {
  customerName: string;
  customerPhone: string;
  creditId?: string;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
  receiptImage?: string;
  logToCashbook?: boolean;
}): Promise<{ ok: boolean; payment: CustomerCreditPayment }> {
  return apiRequest('/api/admin/credits/vasooli', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ---------- 3-CHANNEL NAQAD SALES ----------

export async function fetchChannelSales(dateKey?: string): Promise<ChannelSale[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ sales: ChannelSale[] }>(`/api/admin/channel-sales${queryStr}`);
  return res.sales;
}

export async function addChannelSale(data: {
  channel: SalesChannel;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
  receiptImage?: string;
}): Promise<{ ok: boolean; sale: ChannelSale }> {
  return apiRequest('/api/admin/channel-sales', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteChannelSale(id: string): Promise<void> {
  await apiRequest(`/api/admin/channel-sales/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- CAPITAL, LOANS, STAFF, PARTNERS & OWNER KHATA ----------

export async function fetchCapitalAndRepayments(): Promise<{
  loans: CapitalLoan[];
  repayments: CapitalRepayment[];
}> {
  return apiRequest('/api/admin/capital');
}

export async function addCapitalLoan(data: {
  personName: string;
  phone?: string;
  entryType: CapitalEntryType;
  amount: number;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; loan: CapitalLoan }> {
  return apiRequest('/api/admin/capital', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function repayCapitalLoan(
  capitalId: string,
  data: { amount: number; dateKey: string; note?: string; fundingSource?: QarzFundingSource }
): Promise<{ ok: boolean; repayment: CapitalRepayment; loan: CapitalLoan }> {
  return apiRequest(`/api/admin/capital/${encodeURIComponent(capitalId)}/repay`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteCapitalLoan(capitalId: string): Promise<void> {
  await apiRequest(`/api/admin/capital/${encodeURIComponent(capitalId)}`, {
    method: 'DELETE',
  });
}

export async function fetchStaffPartners(): Promise<StaffPartner[]> {
  const res = await apiRequest<{ members: StaffPartner[] }>('/api/admin/staff-partners');
  return res.members;
}

export async function saveStaffPartner(
  data: {
    id?: string;
    personName: string;
    role: TeamRole;
    payType: TeamPayType;
    sharePercentOrSalary: number;
    payCycle?: StaffPayCycle;
    status?: PartnerStatus;
    partnerSlot?: PartnerSlot;
    phone?: string;
  }
): Promise<{ ok: boolean; member: StaffPartner }> {
  if (data.id) {
    return apiRequest(`/api/admin/staff-partners/${encodeURIComponent(data.id)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }
  return apiRequest('/api/admin/staff-partners', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteStaffPartner(id: string): Promise<void> {
  await apiRequest(`/api/admin/staff-partners/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchEquityPayouts(): Promise<EquityPayout[]> {
  const res = await apiRequest<{ payouts: EquityPayout[] }>('/api/admin/equity-payouts');
  return res.payouts;
}

export async function addEquityPayout(data: {
  personId?: string;
  personName: string;
  role: TeamRole;
  payoutType: EquityPayoutType;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; payout: EquityPayout }> {
  return apiRequest('/api/admin/equity-payouts', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteEquityPayout(id: string): Promise<void> {
  await apiRequest(`/api/admin/equity-payouts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- BUSINESS BANK TRANSFERS ----------

export async function fetchBankTransfers(dateKey?: string): Promise<BankTransfer[]> {
  const queryStr = dateKey ? `?dateKey=${encodeURIComponent(dateKey)}` : '';
  const res = await apiRequest<{ transfers: BankTransfer[] }>(`/api/admin/bank-transfers${queryStr}`);
  return res.transfers;
}

export async function addBankTransfer(data: {
  amount: number;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; transfer: BankTransfer }> {
  return apiRequest('/api/admin/bank-transfers', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteBankTransfer(id: string): Promise<void> {
  await apiRequest(`/api/admin/bank-transfers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- LIVE WALLET, TIJORI, ALLAH FUND & INVESTMENT FUND ----------

export async function fetchLiveWallet(): Promise<LiveWalletSnapshot> {
  const res = await apiRequest<{ wallet: LiveWalletSnapshot }>('/api/admin/wallet');
  return res.wallet;
}

export async function fetchTijoriSnapshot(): Promise<{
  summary: TijoriSummary;
  investmentEntries: InvestmentFundEntry[];
  allahEntries: AllahFundEntry[];
  loans: CapitalLoan[];
  repayments: CapitalRepayment[];
  liveWallet?: LiveWalletSnapshot;
}> {
  return apiRequest('/api/admin/tijori');
}

export async function addInvestmentFundEntry(data: {
  entryType: Extract<InvestmentFundEntryType, 'own_investment' | 'profit_deposit' | 'investment_purchase' | 'withdrawal'>;
  amount: number;
  dateKey: string;
  purpose?: string;
}): Promise<{ ok: boolean; entry: InvestmentFundEntry }> {
  return apiRequest('/api/admin/investment-fund', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteInvestmentFundEntry(id: string): Promise<void> {
  await apiRequest(`/api/admin/investment-fund/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function recordSadqahGiven(data: {
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; entry: AllahFundEntry }> {
  return apiRequest('/api/admin/allah-fund/give', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteAllahFundEntry(id: string): Promise<void> {
  await apiRequest(`/api/admin/allah-fund/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ---------- PESHGI & STAFF SALARY SETTLEMENT ----------

export async function fetchPeshgiAdvances(): Promise<PeshgiAdvance[]> {
  const res = await apiRequest<{ advances: PeshgiAdvance[] }>('/api/admin/peshgi');
  return res.advances;
}

export async function addPeshgiAdvance(data: {
  personId?: string;
  personName: string;
  role: TeamRole;
  partnerSlot?: PartnerSlot;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; advance: PeshgiAdvance }> {
  return apiRequest('/api/admin/peshgi', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deletePeshgiAdvance(id: string): Promise<void> {
  await apiRequest(`/api/admin/peshgi/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function payStaffSalaryWithPeshgi(data: {
  personId?: string;
  personName: string;
  grossSalary: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; payout: EquityPayout; peshgiDeducted: number; netCashPaid: number }> {
  return apiRequest('/api/admin/staff-salary-pay', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ---------- UNIFIED CASHBOOK & STAFF ATTENDANCE ----------

export async function fetchCashbook(options?: {
  dateKey?: string;
  start?: string;
  end?: string;
  paymentMode?: PaymentChannel | '';
}): Promise<{
  entries: CashbookEntry[];
  cashIn: number;
  cashOut: number;
  netBalance: number;
  liveWallet: LiveWalletSnapshot;
}> {
  const params = new URLSearchParams();
  if (options?.dateKey) params.set('dateKey', options.dateKey);
  if (options?.start) params.set('start', options.start);
  if (options?.end) params.set('end', options.end);
  if (options?.paymentMode) params.set('paymentMode', options.paymentMode);
  const qs = params.toString();
  return apiRequest(`/api/admin/cashbook${qs ? `?${qs}` : ''}`);
}

export async function addManualCashbookEntry(data: {
  direction: CashbookDirection;
  amount: number;
  paymentMode: PaymentChannel;
  category: string;
  dateKey: string;
  partyName?: string;
  note?: string;
  receiptImage?: string;
}): Promise<{ ok: boolean; entry: CashbookEntry }> {
  return apiRequest('/api/admin/cashbook', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteManualCashbookEntry(id: string): Promise<void> {
  await apiRequest(`/api/admin/cashbook/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function fetchStaffAttendance(options?: {
  dateKey?: string;
  month?: string;
  start?: string;
  end?: string;
}): Promise<StaffAttendance[]> {
  const params = new URLSearchParams();
  if (options?.dateKey) params.set('dateKey', options.dateKey);
  if (options?.month) params.set('month', options.month);
  if (options?.start) params.set('start', options.start);
  if (options?.end) params.set('end', options.end);
  const qs = params.toString();
  const res = await apiRequest<{ records: StaffAttendance[] }>(
    `/api/admin/staff-attendance${qs ? `?${qs}` : ''}`
  );
  return res.records ?? [];
}

export async function saveStaffAttendance(data: {
  personId: string;
  personName: string;
  dateKey: string;
  status: StaffAttendanceStatus;
  note?: string;
}): Promise<{ ok: boolean; record: StaffAttendance }> {
  return apiRequest('/api/admin/staff-attendance', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ---------- TIJORI WORKSPACE, OWNER LOANS & FRIDAY HISAB ----------

export async function fetchTijoriWorkspace(endDate?: string): Promise<TijoriWorkspaceSnapshot> {
  const q = endDate ? `?endDate=${encodeURIComponent(endDate)}` : '';
  return apiRequest(`/api/admin/tijori-workspace${q}`);
}

export async function createCapitalTransaction(data: {
  personId?: string;
  personName?: string;
  role?: 'owner' | 'partner';
  txType: CapitalTxType;
  amount: number;
  paymentMethod?: PaymentChannel;
  title?: string;
  receiptImageUrl?: string;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; transaction: CapitalTransaction }> {
  return apiRequest('/api/admin/capital-transactions', {
    method: 'POST',
    body: JSON.stringify({ ...data, paymentMethod: 'bank' }),
  });
}

export async function deleteCapitalTransaction(id: string): Promise<void> {
  await apiRequest(`/api/admin/capital-transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function createPartnerWithdrawal(data: {
  personId: string;
  personName: string;
  role: 'owner' | 'partner';
  amount: number;
  paymentMethod: PaymentChannel;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; entry: PartnerLedgerEntry }> {
  return apiRequest('/api/admin/partner-withdrawals', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deletePartnerWithdrawal(id: string): Promise<void> {
  await apiRequest(`/api/admin/partner-withdrawals/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function createOwnerLoan(data: {
  lenderName: string;
  phone?: string;
  totalAmount: number;
  depositMode: OwnerLoanDepositMode;
  dateKey: string;
  note?: string;
}): Promise<{ ok: boolean; loan: OwnerLoan }> {
  return apiRequest('/api/admin/owner-loans', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function repayOwnerLoan(
  loanId: string,
  data: {
    amount: number;
    source: OwnerLoanRepaymentSource;
    paymentMethod?: PaymentChannel;
    dateKey: string;
    note?: string;
  }
): Promise<{ ok: boolean; repayment: OwnerLoanRepayment; loan: OwnerLoan }> {
  return apiRequest(`/api/admin/owner-loans/${encodeURIComponent(loanId)}/repay`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteOwnerLoan(loanId: string): Promise<void> {
  await apiRequest(`/api/admin/owner-loans/${encodeURIComponent(loanId)}`, {
    method: 'DELETE',
  });
}

export async function fetchFridayHisab(endDate?: string): Promise<FridayHisabSummary> {
  const q = endDate ? `?endDate=${encodeURIComponent(endDate)}` : '';
  return apiRequest(`/api/admin/friday-hisab${q}`);
}

export async function settleFridayHisab(data: {
  periodEnd: string;
  ownerDisposition?: OwnerSettlementDisposition;
  ownerTakeHome?: number;
  ownerQarzRepayment?: number;
  ownerQarzLoanId?: string;
  ownerQarzPayMode?: PaymentChannel;
  payoutMethod?: PaymentChannel;
  partnerDispositions?: Record<string, 'payout' | 'reinvest' | 'carry_forward'>;
  note?: string;
}): Promise<{
  ok: boolean;
  settlementId: string;
  ownerTakeHome?: number;
  ownerDepositedToFund?: number;
  totalNewInvestmentAddition?: number;
  transferredFromBank?: number;
  transferredFromGalla?: number;
  partner1CarryForward?: number;
  partner2CarryForward?: number;
  summary: FridayHisabSummary;
  workspace?: TijoriWorkspaceSnapshot;
}> {
  return apiRequest('/api/admin/friday-hisab/settle', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ---------- REFUNDS & RETURNS ----------

export async function fetchRefunds(): Promise<RefundRecord[]> {
  const res = await apiRequest<{ refunds: RefundRecord[] }>('/api/admin/refunds');
  return res.refunds ?? [];
}

export async function createRefund(data: {
  orderId?: string;
  orderNumber?: string;
  customerName: string;
  customerPhone?: string;
  amount: number;
  refundMode: RefundMode;
  reason?: string;
  dateKey?: string;
}): Promise<{ ok: boolean; refund: RefundRecord }> {
  return apiRequest('/api/admin/refunds', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteRefund(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/admin/refunds/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
