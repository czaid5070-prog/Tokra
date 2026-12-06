// v2
export type Language = 'en' | 'ur';

export type ProductCategory = 'leafy' | 'root' | 'everyday' | 'herbs' | 'seasonal' | 'fruits';
export type ProductUnit = 'kg' | 'dozen' | 'bunch';
export type DeliverySlot = 'morning' | 'evening';
export type OrderStatus = 'new' | 'preparing' | 'out_for_delivery' | 'delivered' | 'cancelled';
export type PaymentMethod = 'cod' | 'online_now' | 'online_on_delivery' | 'jazzcash' | 'easypaisa';
export type PaymentStatus = 'pending' | 'pending_verification' | 'paid';
export type OnlinePaymentMode = 'personal' | 'business';
export type ExpenseCategory = 'petrol' | 'rider_salary' | 'packing' | 'mobile_load' | 'other';

export interface Colony {
  id: string;
  nameEn: string;
  nameUr: string;
  slug: string;
  city: string;
  defaultLat: number;
  defaultLng: number;
  active: boolean;
  createdAt?: unknown;
}

export interface Product {
  id: string;
  nameEn: string;
  nameUr: string;
  category: ProductCategory;
  pricePerUnit: number;
  unit: ProductUnit;
  inStock: boolean;
  imageUrl: string;
  sortOrder: number;
  updatedAt?: unknown;
}

export interface OrderItem {
  productId: string;
  nameEn: string;
  nameUr: string;
  unit: ProductUnit;
  qty: number; // e.g., 0.25, 0.5, 1, 2 for kg, or 1, 2 for dozen/bunch
  pricePerUnit: number;
  lineTotal: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  colonyId: string;
  colonySlug: string;
  colonyName: string;
  customerName: string;
  customerPhone: string;
  houseNo: string;
  deliverySlot: DeliverySlot;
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
  isUrgent: boolean;
  urgentFee: number;
  status: OrderStatus;
  riderId: string;
  riderName: string;
  dateKey: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  lastHouseNo: string;
  lastColonySlug: string;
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
  active: boolean;
  createdAt?: unknown;
}

export type StaffRole = 'admin' | 'sub_admin' | 'rider' | null;

export interface SubAdmin {
  id: string;
  uid: string;
  name: string;
  username: string;
  phone: string;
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
  note: string;
  createdAt?: unknown;
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  supplierName: string;
  dateKey: string;
  amount: number;
  note: string;
  createdAt?: unknown;
}

export interface Expense {
  id: string;
  dateKey: string;
  category: ExpenseCategory;
  amount: number;
  note: string;
  receiptImage: string;
  createdAt?: unknown;
}

export interface CustomerCredit {
  id: string;
  customerName: string;
  customerPhone: string;
  amountDue: number;
  amountPaid: number;
  balance: number;
  note: string;
  dateKey: string;
  updatedAt?: unknown;
}

export interface DailySummary {
  id: string;
  dateKey: string;
  ordersCount: number;
  totalSales: number;
  totalMandiPurchases: number;
  totalMandiPaid: number;
  totalOtherExpenses: number;
  grossProfit: number;
  netProfit: number;
  updatedAt?: unknown;
}

export interface BusinessSettings {
  businessNameEn: string;
  businessNameUr: string;
  whatsappNumber: string;
  deliveryFee: number;
  freeDeliveryAbove: number;
  urgentDeliveryFee: number;
  onlinePaymentEnabled: boolean;
  onlinePaymentMode: OnlinePaymentMode;
  onlineAccountName: string;
  onlineAccountNumber: string;
  onlineBusinessName: string;
  onlineQrCode: string;
  onlineTillId: string;
  jazzcashEnabled: boolean;
  jazzcashTitle: string;
  jazzcashNumber: string;
  jazzcashQr: string;
  easypaisaEnabled: boolean;
  easypaisaTitle: string;
  easypaisaNumber: string;
  easypaisaQr: string;
  updatedAt?: unknown;
}

export interface CartItem {
  product: Product;
  qty: number;
}

export interface SavedCustomerProfile {
  name: string;
  phone: string;
  houseNo: string;
  landmark?: string;
  deliverySlot: DeliverySlot;
  lat: number | null;
  lng: number | null;
  colonySlug: string;
}

export interface LocalOrderRecord {
  id: string;
  orderNumber: string;
  colonySlug: string;
  colonyName: string;
  customerName: string;
  customerPhone: string;
  houseNo: string;
  deliverySlot: DeliverySlot;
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
  dateKey: string;
  createdAtIso: string;
}
