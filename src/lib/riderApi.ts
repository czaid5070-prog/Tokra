// Rider-only API helpers (imported exclusively by lazy-loaded RiderPanel)
import type { Order, PaymentCollectedMethod, RiderCashSettlement } from '../types';
import { apiRequest } from './apiService';

export async function fetchRiderAssignedOrders(_riderUid?: string): Promise<Order[]> {
  const res = await apiRequest<{ orders: Order[] }>('/api/rider/orders');
  return res.orders;
}

export async function riderCompleteDelivery(
  orderId: string,
  method: Exclude<PaymentCollectedMethod, ''>,
  note?: string,
  transactionId?: string
): Promise<{ ok: boolean; paymentCollectedMethod: PaymentCollectedMethod; creditId?: string; transactionId?: string }> {
  return apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/complete-delivery`, {
    method: 'PATCH',
    body: JSON.stringify({
      method,
      note: note?.trim() || '',
      ...(transactionId ? { transactionId: transactionId.trim() } : {}),
    }),
  });
}

export async function riderMarkFailedDelivery(
  orderId: string,
  reason: string
): Promise<{ ok: boolean; status: 'failed'; failedReason: string }> {
  return apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/failed-delivery`, {
    method: 'PATCH',
    body: JSON.stringify({ reason: reason.trim() }),
  });
}

export async function fetchRiderSettlements(): Promise<{
  unsettledCashTotal: number;
  unsettledOrders: Array<{ id: string; orderNumber: string; customerName: string; total: number; dateKey: string }>;
  settlements: RiderCashSettlement[];
}> {
  return apiRequest('/api/rider/settlements');
}

export async function riderMarkDelivered(orderId: string): Promise<void> {
  await apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/delivered`, {
    method: 'PATCH',
  });
}

export async function riderMarkPaymentReceived(orderId: string): Promise<void> {
  await apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/payment-received`, {
    method: 'PATCH',
  });
}

export async function riderMarkCreditDelivered(orderId: string): Promise<{ ok: boolean; creditId: string }> {
  return apiRequest(`/api/rider/orders/${encodeURIComponent(orderId)}/credit-delivered`, {
    method: 'PATCH',
  });
}
