import { ExpenseCategory, OrderStatus, ProductCategory, ProductUnit } from '../types';

export function getCategoryLabel(category: ProductCategory): string {
  switch (category) {
    case 'leafy':
      return 'Leafy Greens';
    case 'root':
      return 'Root Vegetables';
    case 'everyday':
      return 'Everyday Vegetables';
    case 'herbs':
      return 'Fresh Herbs';
    case 'seasonal':
      return 'Seasonal';
    case 'fruits':
      return 'Fresh Fruits';
    case 'meat':
      return 'Meat';
    case 'dairy_eggs':
      return 'Dairy & Eggs';
    default:
      return category;
  }
}

export function getUnitLabel(unit: ProductUnit): string {
  switch (unit) {
    case 'kg':
      return 'kg';
    case 'dozen':
      return 'dozen';
    case 'bunch':
      return 'bunch';
    case 'litre':
      return 'litre';
    case 'piece':
      return 'piece';
    default:
      return unit;
  }
}

export function getOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'pending':
      return 'Pending';
    case 'confirmed':
      return 'Confirmed';
    case 'delivered':
      return 'Delivered';
    case 'failed':
      return 'Failed Delivery';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status;
  }
}

export const EXPENSE_CATEGORY_OPTIONS: { value: ExpenseCategory; label: string }[] = [
  { value: 'mazdoori', label: 'Mandi Labor / Mazdoori' },
  { value: 'phadi_kiraya', label: 'Shop Rent / Transport' },
  { value: 'petrol', label: 'Petrol / Transport' },
  { value: 'packing', label: 'Packing & Bags' },
  { value: 'dukaan_bill', label: 'Shop Electricity / Bills' },
  { value: 'rider_salary', label: 'Staff / Rider Salary' },
  { value: 'mobile_load', label: 'Mobile Load / Internet' },
  { value: 'other', label: 'Other Expense' },
];

export function getExpenseCategoryLabel(category: ExpenseCategory): string {
  const found = EXPENSE_CATEGORY_OPTIONS.find((item) => item.value === category);
  return found ? found.label : category;
}

export function formatRs(amount: number): string {
  const rounded = Math.round(Number(amount || 0));
  const sign = rounded < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(rounded).toLocaleString('en-PK')}`;
}

export function formatShortDate(isoOrDate?: string | null): string {
  if (!isoOrDate) return '—';
  const raw = String(isoOrDate).trim();
  if (!raw) return '—';
  const normalized = raw.length === 10 ? `${raw}T00:00:00` : raw;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return raw.slice(0, 10);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatEntryTime(createdAt?: unknown): string {
  if (!createdAt) return '';
  const d = new Date(String(createdAt));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export function getPaymentMethodLabel(method?: string | null): string {
  return method === 'bank' || method === 'online_bank' ? 'Bank' : 'Cash';
}

export function paymentModeTextClass(method?: string | null): string {
  return method === 'bank' || method === 'online_bank'
    ? 'text-blue-700'
    : 'text-[#16A34A]';
}

export function cashbookCategoryLabel(category: string): string {
  switch (category) {
    case 'customer_recovery':
      return 'Customer Recovery';
    case 'supplier_payment':
      return 'Supplier Payment';
    case 'offline_sale':
    case 'offline_shop':
    case 'mandi_sale':
    case 'mandi_stall':
      return 'Offline Shop Sale';
    case 'online_order':
      return 'Online Order Delivered';
    case 'daily_expense':
      return 'Daily Expense';
    case 'staff_salary':
      return 'Staff Salary';
    case 'staff_advance':
      return 'Staff Peshgi';
    case 'capital_in':
      return 'Fresh Investment';
    case 'capital_out':
      return 'Investment Withdrawal';
    case 'partner_withdrawal':
      return 'Partner / Owner Withdrawal';
    case 'partner_payout':
      return 'Friday Profit Payout';
    case 'owner_loan_in':
      return 'Qarz Received';
    case 'owner_loan_repay':
      return 'Qarz Repaid';
    case 'transfer':
      return 'Cash to Bank Transfer';
    case 'refund':
      return 'Customer Refund / Return';
    default:
      return 'Business Activity';
  }
}
