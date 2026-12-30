// v4 - Tokra English-only, 2-Channel (Cash & Bank) Types
export type ProductCategory =
  | 'leafy'
  | 'root'
  | 'everyday'
  | 'herbs'
  | 'seasonal'
  | 'fruits'
  | 'meat'
  | 'dairy_eggs';
export type StorefrontCategoryKey = 'vegetables' | 'fruits' | 'meat' | 'dairy_eggs';
export type CategoryAvailabilityStatus = 'available' | 'upcoming';
export type CategoryAvailabilityMap = Record<StorefrontCategoryKey, CategoryAvailabilityStatus>;
export type ProductUnit = 'kg' | 'dozen' | 'bunch' | 'litre' | 'piece';
export type DeliverySlot = 'morning' | 'evening' | 'urgent';
export type OrderStatus = 'pending' | 'confirmed' | 'delivered' | 'failed' | 'cancelled';
export type PaymentMethod = 'cod' | 'online_on_delivery' | 'Credit / Udhaar';
export type PaymentStatus = 'pending' | 'pending_verification' | 'paid' | 'credit';
export type PaymentCollectedMethod = 'cash' | 'online_bank' | 'udhaar' | '';
export type PaymentChannel = 'cash' | 'bank';
export type CashbookDirection = 'in' | 'out';
export type AttendanceStatus = 'present' | 'half_day' | 'absent';
export type StaffAttendanceStatus = AttendanceStatus;
export type AnalyticsChannelFilter = 'all' | 'online' | 'offline_shop' | 'mandi_stall';
export type OnlinePaymentMode = 'personal' | 'business';
export type ExpenseCategory =
  | 'phadi_kiraya'
  | 'mazdoori'
  | 'petrol'
  | 'packing'
  | 'dukaan_bill'
  | 'rider_salary'
  | 'mobile_load'
  | 'other';
export type SalesChannel = 'offline_dukaan' | 'mandi_phadi';
export type UdhaarChannel = 'offline_dukaan' | 'mandi_phadi' | 'online';
export type CapitalEntryType = 'own_capital' | 'borrowed_loan';
export type TeamRole = 'staff' | 'partner' | 'owner';
export type TeamPayType = 'fixed_salary' | 'profit_share' | 'owner_drawing';
export type StaffPayCycle = 'daily' | 'weekly' | 'monthly';
export type PartnerStatus = 'active' | 'inactive';
export type PartnerSlot = 'partner_1' | 'partner_2' | '';
export type EquityPayoutType = 'salary' | 'profit_share' | 'owner_drawing';
export type InvestmentFundEntryType =
  | 'own_investment'
  | 'profit_deposit'
  | 'friday_allocation'
  | 'investment_purchase'
  | 'withdrawal';
export type AllahFundEntryType = 'friday_allocation' | 'sadqah_given';
export type QarzFundingSource = 'galla' | 'owner_profit' | 'investment_fund';
export type OwnerSettlementDisposition = 'personal' | 'investment_fund';
export type UserRole = 'admin' | 'rider' | 'customer' | null;
export type StaffRole = UserRole;

export interface Product {
  id: string;
  nameEn: string;
  nameUr: string;
  category: ProductCategory;
  pricePerUnit: number;
  unit: ProductUnit;
  inStock: boolean;
  stockQty?: number | null;
  showOnHome: boolean;
  imageUrl: string;
  sortOrder: number;
  updatedAt?: unknown;
}

export interface OrderItem {
  productId: string;
  nameEn: string;
  nameUr: string;
  unit: ProductUnit;
  qty: number; // total base units (e.g., packMultiplier * packCount)
  pricePerUnit: number;
  lineTotal: number;
  packMultiplier?: number;
  packCount?: number;
  packLabel?: string;
  costPrice?: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  houseNo: string;
  deliverySlot: DeliverySlot;
  deliveryDate: string;
  note: string;
  lat: number | null;
  lng: number | null;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentCollectedMethod?: PaymentCollectedMethod;
  paymentCollectedNote?: string;
  transactionId: string;
  senderNumber: string;
  isUrgent: boolean;
  urgentFee: number;
  status: OrderStatus;
  failedReason?: string;
  cancelRequested?: boolean;
  cancelReason?: string;
  cancelRequestedAt?: string | null;
  riderSettledAt?: string | null;
  riderId: string;
  riderName: string;
  dateKey: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RiderCashSettlement {
  id: string;
  riderId: string;
  riderName: string;
  amount: number;
  dateKey: string;
  orderIds: string[];
  note: string;
  settledBy: string;
  createdAt?: string;
}

export interface ArchivedOrdersDay {
  dateKey: string;
  orderCount: number;
  totalSales: number;
  archivedAt?: string;
  orders?: Order[];
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  username?: string;
  email?: string;
  blocked?: boolean;
  blockedReason?: string;
  zone?: string;
  lastHouseNo: string;
  lastLat: number | null;
  lastLng: number | null;
  totalOrders: number;
  totalSpent: number;
  lastOrderAt?: unknown;
  updatedAt?: unknown;
}

export interface Rider {
  id: string;
  uid: string;
  name: string;
  username: string;
  email?: string;
  phone: string;
  cnic?: string;
  vehicleType?: string;
  vehiclePlate?: string;
  zone?: string;
  emergencyContact?: string;
  cnicPhoto?: string;
  licensePhoto?: string;
  active: boolean;
  createdAt?: unknown;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  mandiLocation: string;
  totalBought: number;
  totalPaid: number;
  balance: number;
  updatedAt?: unknown;
}

export interface Purchase {
  id: string;
  dateKey: string;
  vegetableName: string;
  productId: string;
  kgBought: number;
  ratePerKg: number;
  totalAmount: number;
  supplierId: string;
  supplierName: string;
  amountPaidNow: number;
  paymentMethod?: PaymentChannel;
  receiptImage?: string;
  note: string;
  createdAt?: unknown;
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  supplierName: string;
  dateKey: string;
  amount: number;
  paymentMethod?: PaymentChannel;
  receiptImage?: string;
  note: string;
  createdAt?: unknown;
}

export interface Expense {
  id: string;
  dateKey: string;
  category: ExpenseCategory;
  amount: number;
  paymentMethod?: PaymentChannel;
  note: string;
  receiptImage: string;
  createdAt?: unknown;
}

export interface CustomerCredit {
  id: string;
  customerName: string;
  customerPhone: string;
  channel?: UdhaarChannel;
  orderId?: string;
  amountDue: number;
  amountPaid: number;
  balance: number;
  receiptImage?: string;
  note: string;
  dateKey: string;
  updatedAt?: unknown;
}

export interface CustomerCreditPayment {
  id: string;
  creditId: string;
  customerKey: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  paymentMethod?: PaymentChannel;
  receiptImage?: string;
  dateKey: string;
  note: string;
  createdAt?: unknown;
}

export interface ChannelSale {
  id: string;
  channel: SalesChannel;
  amount: number;
  paymentMethod?: PaymentChannel;
  receiptImage?: string;
  dateKey: string;
  note: string;
  createdAt?: unknown;
}

export interface CapitalLoan {
  id: string;
  personName: string;
  phone: string;
  entryType: CapitalEntryType;
  amount: number;
  repaidAmount: number;
  remainingBalance: number;
  dateKey: string;
  note: string;
  createdAt?: unknown;
}

export interface CapitalRepayment {
  id: string;
  capitalId: string;
  personName: string;
  amount: number;
  fundingSource?: QarzFundingSource;
  dateKey: string;
  note: string;
  createdAt?: unknown;
}

export interface StaffPartner {
  id: string;
  personName: string;
  role: TeamRole;
  payType: TeamPayType;
  payCycle?: StaffPayCycle;
  status?: PartnerStatus;
  partnerSlot?: PartnerSlot;
  sharePercentOrSalary: number;
  phone: string;
  createdAt?: unknown;
}

export interface EquityPayout {
  id: string;
  personId: string;
  personName: string;
  role: TeamRole;
  payoutType: EquityPayoutType;
  amount: number;
  paymentMethod?: PaymentChannel;
  dateKey: string;
  note: string;
  createdAt?: unknown;
}

export interface BankTransfer {
  id: string;
  amount: number;
  dateKey: string;
  note: string;
  createdAt?: unknown;
}

export interface InvestmentFundEntry {
  id: string;
  entryType: InvestmentFundEntryType;
  amount: number;
  purpose: string;
  settlementId?: string;
  dateKey: string;
  createdAt?: unknown;
}

export interface AllahFundEntry {
  id: string;
  entryType: AllahFundEntryType;
  amount: number;
  paymentMethod?: PaymentChannel;
  note: string;
  settlementId?: string;
  dateKey: string;
  createdAt?: unknown;
}

export interface PeshgiAdvance {
  id: string;
  personId: string;
  personName: string;
  role: TeamRole;
  amount: number;
  paymentMethod?: PaymentChannel;
  isCarryForward?: boolean;
  dateKey: string;
  note: string;
  settledId: string;
  createdAt?: unknown;
}

export interface LiveWalletSnapshot {
  gallaCashInHand: number;
  totalBankBalance: number;
  investmentBucketBalance: number;
  cashFlowBankBalance: number;
  businessReserveFundBalance?: number;
  lenaHaiCustomerUdhaar: number;
  denaHaiSupplierUdhaar: number;
  denaHaiOwnerQarz: number;
  denaHaiTotal: number;
  allahFundBalance: number;
  todayDateKey: string;
  todayBankIn: number;
  todayBankOut: number;
  todayGallaIn: number;
  todayGallaOut: number;
}

export interface CashbookEntry {
  id: string;
  refId: string;
  dateKey: string;
  direction: CashbookDirection;
  amount: number;
  paymentMode: PaymentChannel;
  category: string;
  sourceType: string;
  sourceId: string;
  partyName: string;
  note: string;
  receiptImage: string;
  createdAt?: string;
}

export interface StaffAttendance {
  id: string;
  personId: string;
  dateKey: string;
  status: AttendanceStatus;
  note: string;
  createdAt?: string;
}

export interface ItemProfitRow {
  key: string;
  name: string;
  nameUr: string;
  unitLabel: string;
  quantitySold: number;
  revenue: number;
  cost: number;
  netProfit: number;
  marginPercent: number;
  costSource: 'order_snapshot' | 'mandi_purchase' | 'estimated';
  isEstimatedCost?: boolean;
}

export interface ChannelComparisonRow {
  channel: 'online' | 'offline_shop' | 'mandi_stall';
  label: string;
  sales: number;
  estimatedCogs: number;
  estimatedExpenses: number;
  estimatedNetProfit: number;
  sharePercent: number;
}

export interface FridaySplitBreakdown {
  netProfit: number;
  distributableProfit: number;
  partner1Name: string;
  partner1Active: boolean;
  partner1Percent: number;
  partner1Gross: number;
  partner1Peshgi: number;
  partner1NetPayable: number;
  partner1CarryForward: number;
  partner2Name: string;
  partner2Active: boolean;
  partner2Percent: number;
  partner2Gross: number;
  partner2Peshgi: number;
  partner2NetPayable: number;
  partner2CarryForward: number;
  investmentFundPercent: number;
  investmentFundShare: number;
  allahFundPercent: number;
  allahFundShare: number;
  ownerPercent: number;
  ownerGross: number;
  ownerPeshgi: number;
  ownerQarzRepayment: number;
  ownerNetAvailable: number;
}

export interface FridaySettlement {
  id: string;
  periodStart: string;
  periodEnd: string;
  combinedSales: number;
  mandiPurchases: number;
  dailyExpenses: number;
  staffSalaries: number;
  netProfit: number;
  partner1Name: string;
  partner1Percent: number;
  partner1Gross: number;
  partner1Peshgi: number;
  partner1NetPayable: number;
  partner1CarryForward?: number;
  partner2Name: string;
  partner2Percent: number;
  partner2Gross: number;
  partner2Peshgi: number;
  partner2NetPayable: number;
  partner2CarryForward?: number;
  investmentFundShare: number;
  allahFundShare: number;
  ownerPercent: number;
  ownerGross: number;
  ownerPeshgi: number;
  ownerQarzRepayment?: number;
  ownerNetAvailable: number;
  ownerTakeHome?: number;
  ownerDisposition: OwnerSettlementDisposition;
  ownerDepositedToFund: number;
  transferredFromBank?: number;
  transferredFromGalla?: number;
  note: string;
  settledAt?: string;
}

export interface FridayHisabSummary {
  periodStart: string;
  periodEnd: string;
  alreadySettledUpTo: string | null;
  hasUnsettledPeriod: boolean;
  combinedSales: number;
  onlineOrdersTotal: number;
  dukaanNaqad: number;
  phadiNaqad: number;
  manualUdhaarSales: number;
  mandiPurchases: number;
  dailyExpenses: number;
  staffSalaries: number;
  refundsTotal?: number;
  totalCosts?: number;
  split: FridaySplitBreakdown;
  unsettledPeshgi: PeshgiAdvance[];
  settlements: FridaySettlement[];
  liveWallet?: LiveWalletSnapshot;
}

export interface TijoriSummary {
  investmentFundBalance: number;
  totalOwnInvestment: number;
  totalProfitDeposits: number;
  totalFridayInvestmentAllocations: number;
  totalInvestmentWithdrawals: number;
  totalCapitalPurchases: number;
  ownerPersonalProfitBalance: number;
  allahFundBalance: number;
  totalAllahAllocated: number;
  totalSadqahGiven: number;
  totalLoansBorrowed: number;
  totalLoansRepaid: number;
  remainingLoansPayable: number;
}

export interface PartnerShareSplit {
  personId: string;
  personName: string;
  role: TeamRole;
  sharePercent: number;
  entitledShare: number;
  paidInPeriod: number;
  remainingPayable: number;
}

export interface CategorySalesRow {
  category: 'vegetable' | 'fruit' | 'leafy';
  label: string;
  sales: number;
  sharePercent: number;
}

export interface SalesProfitOverview {
  onlineOrdersCount: number;
  onlineOrdersTotal: number;
  onlinePaidCash: number;
  onlinePaidBank?: number;
  onlineCreditTotal: number;
  dukaanNaqad: number;
  phadiNaqad: number;
  manualUdhaarSales: number;
  totalCombinedSales: number;
  customerUdhaarVasooli: number;
  customerUdhaarRemaining: number;
  mandiPurchasesTotal: number;
  mandiCashPaid: number;
  supplierPaymentsPaid: number;
  supplierRemainingUdhaar: number;
  dailyExpensesTotal: number;
  deliveryExpensesTotal?: number;
  operatingExpensesTotal?: number;
  fixedStaffSalariesPaid: number;
  totalOperatingExpenses: number;
  refundsTotal?: number;
  grossProfit: number;
  netBusinessProfit: number;
  ownerDrawingsPaid: number;
  profitSharePayoutsPaid: number;
  capitalReceivedInPeriod: number;
  loanRepaymentsInPeriod: number;
  bankTransfersInPeriod: number;
  peshgiAdvancesInPeriod: number;
  gallaCashInHand: number;
  investmentFundBalance: number;
  cashFlowBankBalance?: number;
  totalBankBalance?: number;
  allahFundBalance: number;
  ownerPersonalProfitBalance: number;
  totalOwnCapitalAllTime: number;
  totalBorrowedLoansAllTime: number;
  totalCapitalAndLoansAllTime: number;
  totalLoansRepaidAllTime: number;
  remainingLoansPayableAllTime: number;
  partnerShareSplits: PartnerShareSplit[];
  fridaySplitPreview: FridaySplitBreakdown;
  liveWallet?: LiveWalletSnapshot;
  channelComparison?: ChannelComparisonRow[];
  itemWiseProfit?: ItemProfitRow[];
  categorySales?: CategorySalesRow[];
}

export interface DailySummary {
  id: string;
  dateKey: string;
  ordersCount: number;
  totalSales: number;
  totalMandiPurchases: number;
  totalMandiPaid: number;
  totalOtherExpenses: number;
  totalRefunds?: number;
  grossProfit: number;
  netProfit: number;
  updatedAt?: unknown;
}

export interface BusinessSettings {
  businessNameEn: string;
  businessNameUr: string;
  whatsappNumber: string;
  facebookUrl: string;
  tiktokUrl: string;
  deliveryFee: number;
  standardDeliveryFee: number;
  freeDeliveryAbove: number;
  minimumOrderAmount?: number;
  urgentDeliveryFee: number;
  onlinePaymentEnabled: boolean;
  onlinePaymentMode: OnlinePaymentMode;
  onlineAccountName: string;
  onlineAccountNumber: string;
  onlineBusinessName: string;
  onlineQrCode: string;
  onlineTillId: string;
  backupWebhookUrl?: string;
  turnstileEnabled?: boolean;
  rateLimitEnabled?: boolean;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  categoryAvailability?: CategoryAvailabilityMap;
  updatedAt?: unknown;
}

export interface SiteSecurityControls {
  turnstileEnabled: boolean;
  rateLimitEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

export interface CartItem {
  lineKey?: string;
  product: Product;
  qty: number;
  packMultiplier?: number;
  packCount?: number;
  packLabel?: string;
}

export interface SavedCustomerProfile {
  name: string;
  phone: string;
  email?: string;
  houseNo: string;
  landmark?: string;
  deliverySlot: DeliverySlot;
  lat: number | null;
  lng: number | null;
}

export interface LocalOrderRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  houseNo: string;
  deliverySlot: DeliverySlot;
  deliveryDate: string;
  note: string;
  lat: number | null;
  lng: number | null;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  transactionId: string;
  senderNumber: string;
  isUrgent?: boolean;
  urgentFee?: number;
  status: OrderStatus;
  cancelRequested?: boolean;
  cancelReason?: string;
  dateKey: string;
  createdAtIso: string;
}

export interface CustomerReview {
  id: string;
  customerName: string;
  rating: number;
  comment: string;
  featured?: boolean;
  adminReply: string;
  repliedAt: string;
  createdAt: string;
  verifiedBuyer: boolean;
}

export interface AdminReview extends CustomerReview {
  customerId: string;
  orderId: string;
  phone: string;
}

export interface ReviewsResponse<T extends CustomerReview = CustomerReview> {
  reviews: T[];
  averageRating: number;
  totalReviews: number;
}

export type CapitalTxType = 'in' | 'reinvest' | 'purchase' | 'out';

export interface CapitalTransaction {
  id: string;
  personId: string;
  personName: string;
  role: TeamRole;
  txType: CapitalTxType;
  amount: number;
  paymentMethod: PaymentChannel;
  title?: string;
  receiptImageUrl?: string;
  dateKey: string;
  note: string;
  createdAt?: string;
}

export interface PersonCapitalSummary {
  personId: string;
  personName: string;
  role: TeamRole;
  totalAdded: number;
  totalReinvested: number;
  totalWithdrawn: number;
  netInvestedCapital: number;
}

export type PartnerLedgerEntryType =
  | 'profit_share'
  | 'withdrawal'
  | 'reinvest'
  | 'qarz_deduction'
  | 'payout';

export interface PartnerLedgerEntry {
  id: string;
  personId: string;
  personName: string;
  role: TeamRole;
  entryType: PartnerLedgerEntryType;
  amount: number;
  paymentMethod: PaymentChannel;
  settlementId: string;
  dateKey: string;
  note: string;
  createdAt?: string;
}

export interface PartnerRunningLedgerRow extends PartnerLedgerEntry {
  delta: number;
  runningBalance: number;
}

export interface PartnerAccountSummary {
  personId: string;
  personName: string;
  role: TeamRole;
  partnerSlot?: PartnerSlot;
  sharePercent: number;
  active: boolean;
  previousCarryForward: number;
  weeklyProfitShare: number;
  withdrawalsThisWeek: number;
  netPayableThisWeek: number;
  nextCarryForwardIfUnpaid: number;
  currentRunningBalance: number;
  totalProfitEarned: number;
  totalWithdrawn: number;
  totalReinvested: number;
  totalQarzDeducted: number;
  totalPaidOut: number;
  ledger: PartnerRunningLedgerRow[];
}

export type OwnerLoanDepositMode = 'cash' | 'bank' | 'personal';
export type OwnerLoanRepaymentSource = 'profit_share' | 'cash' | 'bank';

export interface OwnerLoan {
  id: string;
  lenderName: string;
  phone: string;
  totalAmount: number;
  repaidAmount: number;
  remainingBalance: number;
  depositMode: OwnerLoanDepositMode;
  dateKey: string;
  note: string;
  createdAt?: string;
}

export interface OwnerLoanRepayment {
  id: string;
  loanId: string;
  lenderName: string;
  amount: number;
  source: OwnerLoanRepaymentSource;
  settlementId: string;
  dateKey: string;
  note: string;
  createdAt?: string;
}

export interface TijoriWorkspaceSnapshot {
  cashInHand: number;
  bankBalance: number;
  businessReserveFund: number;
  allahFundBalance: number;
  allahEntries: AllahFundEntry[];
  totalInvestedCapital: number;
  totalCapitalPurchases: number;
  capitalByPerson: PersonCapitalSummary[];
  capitalTransactions: CapitalTransaction[];
  partnerAccounts: PartnerAccountSummary[];
  ownerLoans: OwnerLoan[];
  ownerLoanRepayments: OwnerLoanRepayment[];
  totalOwnerLoansRemaining: number;
  fridayHisab: FridayHisabSummary;
  liveWallet: LiveWalletSnapshot;
  unsettledRiderCodTotal?: number;
  unsettledRidersCount?: number;
  unsettledRiders?: Array<{
    riderId: string;
    riderName: string;
    unsettledCashTotal: number;
    orderCount: number;
  }>;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export type RefundMode = 'cash' | 'bank' | 'customer_credit';

export interface RefundRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  refundMode: RefundMode;
  reason: string;
  dateKey: string;
  createdAt: string;
}

export type SecurityAuditEventType =
  | 'admin_login_success'
  | 'admin_login_failed'
  | 'admin_lockout'
  | 'customer_lockout'
  | 'password_reset_requested'
  | 'server_500'
  | 'rate_limit_block';

export interface SecurityAuditEventRecord {
  id: string;
  createdAt: string;
  timePkt: string;
  dateKey: string;
  eventType: SecurityAuditEventType;
  username: string;
  ip: string;
  geo: string;
  details: string;
}

export type WatchdogHealthLevel = 'operational' | 'warning' | 'action_needed';

export interface WatchdogHealthVerdict {
  level: WatchdogHealthLevel;
  label: 'All Systems Operational' | 'Warning / Degraded' | 'Action Needed';
  reasons: string[];
}

export interface UptimeRobotIncident {
  monitorId: string;
  monitorName: string;
  startedAtIso: string;
  startedAtPkt: string;
  durationSec: number;
  durationLabel: string;
  reason: string;
}

export interface UptimeRobotMonitorSummary {
  id: string;
  friendlyName: string;
  url: string;
  displayUrl: string;
  status: 'up' | 'down' | 'seems_down' | 'paused' | 'unknown';
  statusLabel: 'UP' | 'DOWN' | 'PAUSED' | 'UNKNOWN';
  uptime24hPercent: number | null;
  uptime7dPercent: number | null;
  uptime30dPercent?: number | null;
  avgResponseTimeMs: number | null;
  latestResponseTimeMs: number | null;
}

export interface UptimeRobotReportSection {
  configured: boolean;
  available: boolean;
  overallStatus: 'up' | 'down' | 'degraded' | 'paused' | 'unconfigured' | 'unavailable';
  statusHeadline: string;
  monitorsTotal: number;
  monitorsUp: number;
  monitorsDown: number;
  monitorsPaused: number;
  uptime24hPercent: number | null;
  uptime7dPercent: number | null;
  uptime30dPercent?: number | null;
  avgPingMs: number | null;
  monitors: UptimeRobotMonitorSummary[];
  downtimeIncidents24h: UptimeRobotIncident[];
  error?: string;
}

export interface WatchdogStorageAndRecovery {
  d1PingMs: number;
  d1Healthy: boolean;
  activeOrdersCount: number;
  productsCount: number;
  archivedDaysCount: number;
  khataEntriesCount: number;
  fridaySettlementsCount: number;
  backupWebhookConfigured: boolean;
  backupLastSentAt: string;
  brevoConfigured: boolean;
  turnstileConfigured: boolean;
  adminUsername: string;
  recoveryCodesRemaining: number;
  recoveryCodesTotal: number;
  activeRidersCount: number;
}

export interface WatchdogSlowEndpoint {
  route: string;
  scope: 'storefront' | 'admin';
  avgMs: number;
  maxMs: number;
  calls: number;
}

export interface WatchdogErrorEventItem {
  id: string;
  timePkt: string;
  httpStatus: 500 | 429;
  normalizedRoute: string;
  message: string;
}

export interface WatchdogTopViewedItem {
  productId: string;
  nameEn: string;
  views: number;
  inStock: boolean;
  stockQty: number | null;
}

export interface WatchdogOutOfStockItem {
  productId: string;
  nameEn: string;
}

export interface WatchdogSevenDaySummaryRow {
  dateKey: string;
  uniqueVisitors: number;
  pageViews: number;
  avgPageLoadSec: number | null;
  avgApiResponseMs: number | null;
  server500Count: number;
  rateLimitBlocks: number;
  failedAdminLogins: number;
  lockoutsCount: number;
}

export interface WatchdogDispatchStatus {
  emailConfigured: boolean;
  emailSent: boolean;
  emailRecipientMasked: string;
  emailError?: string;
  discordConfigured: boolean;
  discordSent: boolean;
  discordError?: string;
}

export interface WatchdogReportPayload {
  generatedAtIso: string;
  generatedAtPkt: string;
  dateKey: string;
  verdict: WatchdogHealthVerdict;
  channels: {
    emailConfigured: boolean;
    emailRecipientMasked: string;
    discordConfigured: boolean;
    uptimeRobotConfigured: boolean;
  };
  summary: {
    uptimeLabel: string;
    avgLoadLabel: string;
    storefrontApiLabel: string;
    server500Count: number;
    failedAdminLoginsCount: number;
  };
  uptimeRobot: UptimeRobotReportSection;
  securityControls?: SiteSecurityControls;
  storageAndRecovery?: WatchdogStorageAndRecovery;
  performance: {
    avgPageLoadSec: number | null;
    pageLoadSamples: number;
    storefrontAvgApiMs: number | null;
    storefrontApiSamples: number;
    adminAvgApiMs: number | null;
    adminApiSamples: number;
    overallAvgApiMs: number | null;
    totalApiSamples: number;
    peakApiMs: number | null;
    slowestEndpoints: WatchdogSlowEndpoint[];
  };
  errorsAndRateLimits: {
    server500Count: number;
    rateLimitBlocks: number;
    recentEvents: WatchdogErrorEventItem[];
  };
  security: {
    adminLoginsToday: SecurityAuditEventRecord[];
    failedAdminLoginsToday: SecurityAuditEventRecord[];
    accountLockoutsToday: SecurityAuditEventRecord[];
    adminLockoutCountToday: number;
    customerLockoutCountToday: number;
    passwordResetRequestsCountToday: number;
  };
  trafficAndStorefront: {
    uniqueVisitorsToday: number;
    pageViewsToday: number;
    newSignupsToday: number;
    topViewedToday: WatchdogTopViewedItem[];
    outOfStockCount: number;
    outOfStockItems: WatchdogOutOfStockItem[];
  };
  last7Days: WatchdogSevenDaySummaryRow[];
}
