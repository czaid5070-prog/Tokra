import type { Language } from '../../../contexts/LanguageContext';
import type { ExpenseCategory, PaymentChannel } from '../../../types';

export function formatRs(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(n).toLocaleString('en-PK')}`;
}

export function formatShortDate(dateKey: string): string {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || '';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-PK', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatEntryTime(createdAt?: string): string {
  if (!createdAt) return '';
  const parsed = new Date(createdAt.includes('T') ? createdAt : `${createdAt.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString('en-PK', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function paymentModeLabel(mode: PaymentChannel | string | undefined, lang: Language): string {
  const m = String(mode || 'cash').toLowerCase();
  if (lang === 'ur') {
    if (m === 'bank') return 'بینک';
    if (m === 'jazzcash') return 'جاز کیش';
    if (m === 'easypaisa') return 'ایزی پیسہ';
    return 'نقد کیش';
  }
  if (m === 'bank') return 'Bank';
  if (m === 'jazzcash') return 'JazzCash';
  if (m === 'easypaisa') return 'Easypaisa';
  return 'Cash';
}

export function paymentModeTextClass(mode: PaymentChannel | string | undefined): string {
  const m = String(mode || 'cash').toLowerCase();
  if (m === 'bank') return 'text-blue-700';
  if (m === 'jazzcash') return 'text-rose-700';
  if (m === 'easypaisa') return 'text-emerald-700';
  return 'text-slate-600';
}

export const EXPENSE_CATEGORY_OPTIONS: { value: ExpenseCategory; en: string; ur: string }[] = [
  { value: 'mazdoori', en: 'Mazdoori / Labour', ur: 'مزدوری' },
  { value: 'phadi_kiraya', en: 'Shop / Phadi Rent', ur: 'کرایہ' },
  { value: 'petrol', en: 'Petrol / Fuel', ur: 'پیٹرول' },
  { value: 'packing', en: 'Bags & Packing', ur: 'پیکنگ / شاپر' },
  { value: 'dukaan_bill', en: 'Electricity / Bills', ur: 'بجلی / بل' },
  { value: 'other', en: 'Other Expense', ur: 'دیگر خرچ' },
];

export function cashbookCategoryLabel(category: string, lang: Language): string {
  const c = String(category || 'other').toLowerCase();
  const map: Record<string, { en: string; ur: string }> = {
    online_order: { en: 'Online Order', ur: 'آن لائن آرڈر' },
    offline_shop: { en: 'Offline Shop Sale', ur: 'دکان نقد سیل' },
    mandi_stall: { en: 'Mandi Stall Sale', ur: 'منڈی پھڑی سیل' },
    customer_vasooli: { en: 'Customer Vasooli', ur: 'کسٹمر وصولی' },
    mandi_purchase: { en: 'Mandi Purchase', ur: 'منڈی مال خرید' },
    supplier_payment: { en: 'Supplier Payment', ur: 'آڑھتی ادائیگی' },
    staff_salary: { en: 'Staff Salary', ur: 'عملہ تنخواہ' },
    staff_peshgi: { en: 'Staff Peshgi', ur: 'عملہ پیشگی' },
    cash_in: { en: 'Cash In', ur: 'کیش آیا' },
    mazdoori: { en: 'Mazdoori', ur: 'مزدوری' },
    labour: { en: 'Mazdoori', ur: 'مزدوری' },
    phadi_kiraya: { en: 'Phadi Rent', ur: 'کرایہ' },
    rent: { en: 'Rent', ur: 'کرایہ' },
    petrol: { en: 'Petrol', ur: 'پیٹرول' },
    packing: { en: 'Packing', ur: 'پیکنگ' },
    dukaan_bill: { en: 'Shop Bill', ur: 'بجلی / بل' },
    utility: { en: 'Utility Bill', ur: 'بجلی / بل' },
    other: { en: 'Other', ur: 'دیگر' },
  };
  const found = map[c];
  if (found) return lang === 'ur' ? found.ur : found.en;
  return category.replace(/_/g, ' ');
}

export const KHATA_TEXT = {
  en: {
    khataTitle: 'Tokra Khata Book',
    khataSubtitle: 'DigiKhata Ledger · Cashbook · Staff · Tijori',
    tabParties: 'Parties',
    tabCashbook: 'Cashbook',
    tabStaff: 'Staff Book',
    tabTijori: 'Tijori & Friday',
    customers: 'Customers',
    suppliers: 'Suppliers (Mandi)',
    maineLeneHain: 'Maine Lene Hain',
    maineDeneHain: 'Maine Dene Hain',
    searchParties: 'Search name or phone...',
    filterAll: 'All',
    filterLene: 'Lene Hain',
    filterDene: 'Dene Hain',
    filterPurana: 'Purana Udhaar (15d+)',
    addParty: 'Add Party',
    whatsappRemind: 'Remind',
    pdfStatement: 'Statement',
    maineDiye: 'MAINE DIYE',
    maineLiye: 'MAINE LIYE',
    youGave: 'You Gave',
    youGot: 'You Got',
    settled: 'Settled',
    autoLogCashbook: 'Auto-log in Cashbook',
    attachBill: 'Attach Bill / Parchi',
    todayCashIn: 'Cash In',
    todayCashOut: 'Cash Out',
    netBalance: 'Net Balance',
    today: 'Today',
    yesterday: 'Yesterday',
    allDates: 'All Recent',
    quickEntry: 'Quick Entry',
    saveEntry: 'Save Entry',
    saving: 'Saving...',
    present: 'Present',
    halfDay: 'Half Day',
    absent: 'Absent',
    givePeshgi: 'Peshgi',
    paySalary: 'Pay Salary',
    addStaff: 'Add Staff / Rider',
    cashInHand: 'Cash in Hand (Galla)',
    bankBalance: 'Business Bank',
    digitalWallets: 'JazzCash / Easypaisa',
    reserveFund: '10% Reserve Fund',
    fridayHisab: 'Weekly Friday Settlement',
    settleFriday: 'Lock & Settle Friday Hisab',
    weeklyReport: 'PDF / Print Report',
  },
  ur: {
    khataTitle: 'ٹوکرا کھاتہ بُک',
    khataSubtitle: 'کھاتہ · روزنامچہ · عملہ · تجوری و جمعہ حساب',
    tabParties: 'پارٹیز',
    tabCashbook: 'روزنامچہ',
    tabStaff: 'عملہ بُک',
    tabTijori: 'تجوری و جمعہ',
    customers: 'کسٹمرز',
    suppliers: 'آڑھتی / سپلائرز',
    maineLeneHain: 'میں نے لینے ہیں',
    maineDeneHain: 'میں نے دینے ہیں',
    searchParties: 'نام یا فون تلاش کریں...',
    filterAll: 'سب',
    filterLene: 'لینے ہیں',
    filterDene: 'دینے ہیں',
    filterPurana: 'پرانا ادھار (15+ دن)',
    addParty: 'نئی پارٹی',
    whatsappRemind: 'ریمائنڈر',
    pdfStatement: 'سٹیٹمنٹ',
    maineDiye: 'میں نے دیے',
    maineLiye: 'میں نے لیے',
    youGave: 'دیے',
    youGot: 'لیے',
    settled: 'حساب برابر',
    autoLogCashbook: 'روزنامچہ میں خودکار اندراج',
    attachBill: 'بل / پرچی تصویر',
    todayCashIn: 'کیش آیا',
    todayCashOut: 'کیش گیا',
    netBalance: 'بقایا بیلنس',
    today: 'آج',
    yesterday: 'کل',
    allDates: 'حالیہ سب',
    quickEntry: 'فوری اندراج',
    saveEntry: 'محفوظ کریں',
    saving: 'محفوظ ہو رہا ہے...',
    present: 'حاضر',
    halfDay: 'آدھا دن',
    absent: 'غیر حاضر',
    givePeshgi: 'پیشگی دیں',
    paySalary: 'تنخواہ دیں',
    addStaff: 'نیا عملہ / رائیڈر',
    cashInHand: 'نقد گلہ کیش',
    bankBalance: 'بزنس بینک',
    digitalWallets: 'جاز کیش / ایزی پیسہ',
    reserveFund: '10% ریزرو فنڈ',
    fridayHisab: 'ہفتہ وار جمعہ حساب',
    settleFriday: 'جمعہ حساب فائنل کریں',
    weeklyReport: 'رپورٹ پرنٹ / PDF',
  },
} as const;
