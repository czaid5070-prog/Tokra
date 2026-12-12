// v3 - Tokra Phase 1 Types (No colonies, no sub-admins, simplified statuses & payments)
export type Language = 'en' | 'ur';

export type ProductCategory = 'leafy' | 'root' | 'everyday' | 'herbs' | 'seasonal' | 'fruits';
export type ProductUnit = 'kg' | 'dozen' | 'bunch';
export type DeliverySlot = 'morning' | 'evening' | 'urgent';
export type OrderStatus = 'pending' | 'confirmed' | 'delivered' | 'cancelled';
export type PaymentMethod = 'cod' | 'online_on_delivery';
export type PaymentStatus = 'pending' | 'pending_verification' | 'paid';
export type OnlinePaymentMode = 'personal' | 'business';
export type ExpenseCategory = 'petrol' | 'rider_salary' | 'packing' | 'mobile_load' | 'other';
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
  qty: number; // e.g., 0.25, 0.5, 1, 2 for kg, or 1, 2 for dozen/bunch
  pricePerUnit: number;
  lineTotal: number;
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
  facebookUrl: string;
  tiktokUrl: string;
  deliveryFee: number;
  standardDeliveryFee: number;
  freeDeliveryAbove: number;
  urgentDeliveryFee: number;
  onlinePaymentEnabled: boolean;
  onlinePaymentMode: OnlinePaymentMode;
  onlineAccountName: string;
  onlineAccountNumber: string;
  onlineBusinessName: string;
  onlineQrCode: string;
  onlineTillId: string;
  backupWebhookUrl?: string;
  updatedAt?: unknown;
}

export interface CartItem {
  product: Product;
  qty: number;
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
  dateKey: string;
  createdAtIso: string;
}
