// Silent Luxury 60-30-10 Flat Single Order Details View with consistent PKT order date
import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  CreditCard,
  MapPin,
  RefreshCw,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { fetchOrderById } from '../lib/apiService';
import type { BusinessSettings, LocalOrderRecord, Order, OrderStatus, Product } from '../types';
import {
  formatProductName,
  formatQtyLabel,
  formatRs,
  getDeliverySlotDisplayLabel,
  getOrderDateKeyPkt,
  getPaymentMethodDisplayLabel,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/labels';
import OnlinePaymentDetailsCard from './OnlinePaymentDetailsCard';

interface OrderStatusPageProps {
  orderId: string;
  settings: BusinessSettings;
  products: Product[];
  onRepeatToCart: () => void;
  onViewOrders: () => void;
  onBack: () => void;
}

const STATUS_BADGE_STYLES: Record<OrderStatus, string> = {
  pending: 'bg-[#F1EDE4] text-[#1E2420]',
  confirmed: 'bg-[#EBF2EC] text-[#2E7D32]',
  delivered: 'bg-[#EBF2EC] text-[#2E7D32]',
  cancelled: 'bg-[#F9EFEF] text-[#A63A3A]',
  failed: 'bg-[#F9EFEF] text-[#A63A3A]',
};

function formatDisplayOrderNumber(num: string): string {
  const cleaned = String(num || '').trim();
  if (!cleaned) return '#—';
  return cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
}

export const OrderStatusPage: React.FC<OrderStatusPageProps> = ({
  orderId,
  settings,
  products,
  onRepeatToCart,
  onViewOrders,
  onBack,
}) => {
  const { orderHistory, loadRepeatOrder, updateLocalOrderStatus } = useCart();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentExpanded, setPaymentExpanded] = useState(false);

  const buildLocalFallback = (): Order | null => {
    const local = orderHistory.find((o) => o.id === orderId);
    if (!local) return null;
    return {
      ...local,
      deliveryDate: local.deliveryDate || local.dateKey,
      paymentMethod: local.paymentMethod ?? 'cod',
      paymentStatus: local.paymentStatus ?? 'pending',
      transactionId: local.transactionId ?? '',
      senderNumber: local.senderNumber ?? '',
      isUrgent: Boolean(local.isUrgent),
      urgentFee: Number(local.urgentFee ?? 0),
      riderId: '',
      riderName: '',
    };
  };

  const loadOrder = async () => {
    setLoading(true);
    setError(null);
    try {
      const remote = await fetchOrderById(orderId);
      if (remote) {
        setOrder(remote);
        updateLocalOrderStatus(orderId, remote.status);
      } else {
        const fallback = buildLocalFallback();
        if (fallback) setOrder(fallback);
        else setError('Order not found.');
      }
    } catch {
      const fallback = buildLocalFallback();
      if (fallback) setOrder(fallback);
      else setError('Unable to load order details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  const isOnline = order ? isOnlinePaymentMethod(order.paymentMethod) : false;
  const paymentMethodLabel = order ? getPaymentMethodDisplayLabel(order.paymentMethod) : '';
  const parsedAddress = order
    ? splitHouseAndLandmark(order.houseNo)
    : { houseAddress: '', landmark: '' };
  const orderDatePkt = order
    ? getOrderDateKeyPkt(order.createdAt, order.dateKey)
    : '';

  const handleRepeat = () => {
    if (!order) return;
    const record: LocalOrderRecord = {
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      houseNo: order.houseNo,
      deliverySlot: order.deliverySlot,
      deliveryDate: order.deliveryDate || orderDatePkt,
      note: order.note,
      lat: order.lat,
      lng: order.lng,
      items: order.items,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      total: order.total,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      transactionId: order.transactionId,
      senderNumber: order.senderNumber,
      isUrgent: order.isUrgent,
      urgentFee: order.urgentFee,
      status: order.status,
      dateKey: orderDatePkt,
      createdAtIso:
        typeof order.createdAt === 'string' ? order.createdAt : `${orderDatePkt}T00:00:00.000Z`,
    };
    loadRepeatOrder(record, products);
    onRepeatToCart();
  };

  return (
    <div className="max-w-xl mx-auto py-3 pb-8 space-y-5">
      <div className="flex items-center justify-between border-b border-[#E4DFD3] pb-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#5B635D] hover:text-[#1E2420] min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Shop</span>
        </button>

        <button
          type="button"
          onClick={loadOrder}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#E4DFD3] px-3.5 py-1.5 text-xs font-semibold text-[#1E2420] hover:border-[#2E7D32]"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-[#2E7D32] ${loading ? 'tokra-spin-once' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="py-6 space-y-4">
          <div className="h-6 tokra-shimmer rounded w-1/2" />
          <div className="h-24 tokra-shimmer rounded" />
          <div className="h-16 tokra-shimmer rounded" />
        </div>
      ) : error || !order ? (
        <div className="py-12 text-center space-y-2">
          <p className="font-bold text-[#1E2420]">{error ?? 'Order not found.'}</p>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4DFD3] pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 mb-1">
                <img
                  src="/tokra-icon.png"
                  alt={settings.businessNameEn || 'Tokra'}
                  width={36}
                  height={36}
                  className="w-9 h-9 object-contain shrink-0 select-none"
                />
                <p className="text-xs font-bold uppercase tracking-wider text-[#2E7D32]">
                  {settings.businessNameEn || 'Tokra'} · Order Status
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold text-[#1E2420] font-mono">
                  {formatDisplayOrderNumber(order.orderNumber)}
                </h1>
                {order.isUrgent && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF2EC] text-[#2E7D32] px-2.5 py-0.5 text-[11px] font-bold">
                    <Zap className="w-3 h-3 text-[#2E7D32]" />
                    <span>Urgent Express</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5B635D] flex flex-wrap items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-[#2E7D32]" />
                <span>Ordered {orderDatePkt}</span>
                {order.deliveryDate && order.deliveryDate !== orderDatePkt && (
                  <>
                    <span>·</span>
                    <span>Delivery {order.deliveryDate}</span>
                  </>
                )}
                <span>·</span>
                <span>{getDeliverySlotDisplayLabel(order.deliverySlot)}</span>
              </p>
              {(parsedAddress.houseAddress || (order.lat != null && order.lng != null)) && (
                <p className="text-xs text-[#5B635D] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#2E7D32]" />
                  <span>
                    {parsedAddress.houseAddress || 'Satellite GPS Pin'}
                    {parsedAddress.landmark ? ` (${parsedAddress.landmark})` : ''}
                  </span>
                </p>
              )}
            </div>

            <div className="flex flex-col items-end gap-1.5 shrink-0">
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                  STATUS_BADGE_STYLES[order.status] ?? 'bg-[#F1EDE4] text-[#1E2420]'
                }`}
              >
                {getOrderStatusLabel(order.status)}
              </span>
              <span className="text-lg font-extrabold text-[#2E7D32] tabular-nums whitespace-nowrap">
                {formatRs(order.total)}
              </span>
            </div>
          </div>

          {/* Borderless Hairline Itemized Receipt */}
          <div className="divide-y divide-[#E4DFD3] border-b border-[#E4DFD3] pb-4">
            {order.items.map((item, idx) => (
              <div key={`${item.productId}-${idx}`} className="py-2 flex justify-between gap-2 text-sm">
                <span className="text-[#1E2420]">
                  {formatProductName(item.nameEn)}{' '}
                  <span className="text-[#5B635D] text-xs">
                    ({formatQtyLabel(item.qty, item.unit)})
                  </span>
                </span>
                <span className="font-semibold tabular-nums whitespace-nowrap text-[#1E2420]">
                  {formatRs(item.lineTotal)}
                </span>
              </div>
            ))}
            <div className="pt-2.5 space-y-1 text-xs text-[#5B635D]">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-semibold text-[#1E2420] tabular-nums whitespace-nowrap">{formatRs(order.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery Fee</span>
                <span className="font-semibold text-[#1E2420] tabular-nums whitespace-nowrap">
                  {order.deliveryFee + (order.urgentFee || 0) === 0
                    ? 'Free'
                    : formatRs(order.deliveryFee + (order.urgentFee || 0))}
                </span>
              </div>
              <div className="flex justify-between text-sm font-extrabold text-[#1E2420] pt-1">
                <span>Total Payable</span>
                <span className="text-[#2E7D32] tabular-nums whitespace-nowrap">{formatRs(order.total)}</span>
              </div>
            </div>
          </div>

          {/* Payment Info */}
          <div className="space-y-2 border-b border-[#E4DFD3] pb-4">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1E2420]">
                {isOnline ? (
                  <CreditCard className="w-4 h-4 text-[#2E7D32]" />
                ) : (
                  <Banknote className="w-4 h-4 text-[#2E7D32]" />
                )}
                <span>{paymentMethodLabel}</span>
              </span>
              <span className="font-bold text-[#2E7D32] capitalize">{order.paymentStatus}</span>
            </div>

            {isOnline && settings.onlinePaymentEnabled && (
              <div>
                <button
                  type="button"
                  onClick={() => setPaymentExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#2E7D32] hover:underline"
                >
                  <span>{paymentExpanded ? 'Hide payment details' : 'View online payment details'}</span>
                  {paymentExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {paymentExpanded && (
                  <div className="mt-3">
                    <OnlinePaymentDetailsCard settings={settings} />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom Flat Actions */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleRepeat}
              className="min-h-[42px] rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Repeat Order</span>
            </button>
            <button
              type="button"
              onClick={onViewOrders}
              className="min-h-[42px] rounded-lg border border-[#E4DFD3] hover:bg-[#F1EDE4] text-[#1E2420] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5"
            >
              <ClipboardList className="w-4 h-4 text-[#2E7D32]" />
              <span>Your Orders</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderStatusPage;
