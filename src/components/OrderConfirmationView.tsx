// Silent Luxury 60-30-10 Flat "Zero-Dabba" Order Confirmed Digital Receipt View
import React, { useEffect, useState } from 'react';
import {
  Banknote,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  CreditCard,
  MapPin,
  MessageCircle,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import type { BusinessSettings, LocalOrderRecord, Product } from '../types';
import {
  buildWhatsAppOrderUrl,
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

interface OrderConfirmationViewProps {
  order: LocalOrderRecord;
  settings: BusinessSettings;
  products: Product[];
  onViewOrders: () => void;
  onRepeatToCart: () => void;
  onBackToShop: () => void;
}

function formatDisplayOrderNumber(num: string): string {
  const cleaned = String(num || '').trim();
  if (!cleaned) return '#—';
  return cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
}

export const OrderConfirmationView: React.FC<OrderConfirmationViewProps> = ({
  order,
  settings,
  products,
  onViewOrders,
  onRepeatToCart,
  onBackToShop,
}) => {
  const { loadRepeatOrder } = useCart();
  const isOnline = isOnlinePaymentMethod(order.paymentMethod);
  const [showPaymentCard, setShowPaymentCard] = useState(isOnline);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [order.id]);

  const waHref = buildWhatsAppOrderUrl(settings.whatsappNumber, order, settings.businessNameEn || 'Tokra');
  const paymentLabel = getPaymentMethodDisplayLabel(order.paymentMethod);
  const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);
  const slotText = getDeliverySlotDisplayLabel(order.deliverySlot);
  const orderDatePkt = getOrderDateKeyPkt(order.createdAtIso, order.dateKey);

  return (
    <div
      data-testid="order-confirmation-view"
      className="max-w-lg mx-auto pt-4 pb-4 space-y-5 tokra-tab-panel"
    >
      {/* Top confirmation header with untouched official Tokra emblem + 650ms #2E7D32 SVG circle & checkmark draw */}
      <div className="text-center space-y-2.5 pb-6 border-b border-[#E4DFD3]">
        <div className="flex items-center justify-center gap-2 pb-1">
          <img
            src="/tokra-icon.png"
            alt={settings.businessNameEn || 'Tokra'}
            width={28}
            height={28}
            className="w-7 h-7 object-contain select-none"
          />
          <span className="text-[11px] font-bold tracking-[0.22em] text-[#2E7D32] uppercase">
            {settings.businessNameEn || 'Tokra'} · Official Receipt
          </span>
        </div>
        <div className="w-14 h-14 rounded-full bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-center mx-auto tokra-check-pop">
          <svg
            viewBox="0 0 48 48"
            fill="none"
            className="w-14 h-14"
            aria-hidden="true"
          >
            <circle
              cx="24"
              cy="24"
              r="21"
              stroke="currentColor"
              strokeWidth="2.75"
              strokeLinecap="round"
              transform="rotate(-90 24 24)"
              className="tokra-circle-stroke"
            />
            <path
              d="M15 24.5l6 6 12.5-13"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="tokra-check-stroke"
            />
          </svg>
        </div>
        <h1 className="text-2xl font-extrabold text-[#1E2420] tracking-tight">Order Confirmed</h1>
        <p className="text-sm text-[#5B635D] max-w-xs mx-auto leading-relaxed">
          Thank you, <span className="font-semibold text-[#1E2420]">{order.customerName}</span>. Your fresh produce order has been received.
        </p>
      </div>

      {/* Order # + Status + Delivery Slot + GPS + Payment Method (Flat Hairline Block) */}
      <div className="space-y-2.5 pb-5 border-b border-[#E4DFD3]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-base font-extrabold text-[#1E2420]">
              {formatDisplayOrderNumber(order.orderNumber)}
            </span>
            {order.isUrgent && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF2EC] text-[#2E7D32] px-2.5 py-0.5 text-[11px] font-bold">
                <Zap className="w-3 h-3 text-[#2E7D32]" />
                <span>Urgent Express</span>
              </span>
            )}
          </div>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#F1EDE4] text-[#1E2420]">
            {getOrderStatusLabel(order.status)}
          </span>
        </div>

        <div className="space-y-2 text-xs sm:text-sm text-[#5B635D] pt-1">
          <div className="flex items-start gap-2.5">
            <Clock className="w-4 h-4 text-[#5B635D] shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-[#1E2420]">
                {order.deliveryDate || orderDatePkt} · {slotText}
              </p>
              <p className="text-xs text-[#5B635D]">
                Ordered {orderDatePkt} · Scheduled delivery window
              </p>
            </div>
          </div>

          {(houseAddress || (order.lat != null && order.lng != null)) && (
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#5B635D] shrink-0 mt-0.5" />
              <p className="text-[#1E2420]">
                {houseAddress || 'GPS Pin Location'}
                {landmark ? ` (${landmark})` : ''}
              </p>
            </div>
          )}

          <div className="flex items-center gap-2.5">
            {isOnline ? (
              <CreditCard className="w-4 h-4 text-[#5B635D] shrink-0" />
            ) : (
              <Banknote className="w-4 h-4 text-[#5B635D] shrink-0" />
            )}
            <p className="text-[#1E2420]">
              <span className="font-medium">{paymentLabel}</span>
              {!isOnline && <span className="text-[#5B635D]"> · Pay rider on arrival</span>}
            </p>
          </div>
        </div>

        {isOnline && (
          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={() => setShowPaymentCard((prev) => !prev)}
              aria-expanded={showPaymentCard}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#EBF2EC] text-[#2E7D32] flex items-center justify-between gap-2 text-xs font-semibold transition-colors"
            >
              <span>Online Payment Details</span>
              <span className="inline-flex items-center gap-1">
                <span>{showPaymentCard ? 'Hide' : 'View'}</span>
                {showPaymentCard ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>
            {showPaymentCard && (
              <div className="space-y-2">
                <OnlinePaymentDetailsCard settings={settings} />
                <p className="text-xs text-[#5B635D]">
                  You can transfer online when the rider arrives at your doorstep.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Zero-Dabba Flat Receipt Summary */}
      <section aria-label="Receipt summary" className="space-y-3">
        <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#5B635D]">
          <span>Receipt Summary</span>
          <span>
            {order.items.length} {order.items.length === 1 ? 'Item' : 'Items'}
          </span>
        </div>

        <div className="divide-y divide-[#E4DFD3] border-b border-[#E4DFD3]">
          {order.items.map((item, idx) => (
            <div key={`${item.productId}-${idx}`} className="py-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#1E2420] leading-snug">{formatProductName(item.nameEn)}</p>
                <p className="text-xs text-[#5B635D] mt-0.5 tabular-nums">
                  {formatQtyLabel(item.qty, item.unit)} · <span className="whitespace-nowrap">{formatRs(item.pricePerUnit)}/{item.unit}</span>
                </p>
              </div>
              <span className="text-sm font-bold text-[#1E2420] tabular-nums whitespace-nowrap shrink-0">
                {formatRs(item.lineTotal)}
              </span>
            </div>
          ))}
        </div>

        <div className="space-y-2 text-sm pt-1">
          <div className="flex justify-between text-[#5B635D]">
            <span>Subtotal</span>
            <span className="tabular-nums font-semibold text-[#1E2420] whitespace-nowrap">{formatRs(order.subtotal)}</span>
          </div>
          <div className="flex justify-between text-[#5B635D]">
            <span>Delivery Fee</span>
            <span className="tabular-nums font-semibold text-[#1E2420] whitespace-nowrap">
              {order.deliveryFee === 0 ? 'Free' : formatRs(order.deliveryFee)}
            </span>
          </div>
          {order.isUrgent && (order.urgentFee ?? 0) > 0 && (
            <div className="flex justify-between text-[#2E7D32] font-semibold">
              <span>Urgent Express Fee</span>
              <span className="tabular-nums whitespace-nowrap">+{formatRs(order.urgentFee ?? 0)}</span>
            </div>
          )}
          <div className="pt-3 border-t border-[#E4DFD3] flex justify-between items-baseline">
            <span className="text-base font-extrabold text-[#1E2420]">Total Payable</span>
            <span className="text-lg font-extrabold text-[#2E7D32] tabular-nums whitespace-nowrap">
              {formatRs(order.total)}
            </span>
          </div>
        </div>
      </section>

      {/* Bottom Actions */}
      <div className="space-y-2.5 pt-2">
        <button
          type="button"
          onClick={onViewOrders}
          className="w-full min-h-[48px] rounded-lg bg-[#1E2420] hover:bg-[#1E2420]/90 text-[#F8F6F0] text-sm font-bold flex items-center justify-center gap-2 transition-colors"
        >
          <ClipboardList className="w-4 h-4" />
          <span>Your Orders</span>
        </button>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              loadRepeatOrder(order, products);
              onRepeatToCart();
            }}
            className="min-h-[44px] rounded-lg border border-[#E4DFD3] bg-transparent hover:bg-[#F1EDE4] text-[#1E2420] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors px-3"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Repeat Order</span>
          </button>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] rounded-lg border border-[#E4DFD3] bg-transparent hover:bg-[#F1EDE4] text-[#1E2420] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors px-3"
          >
            <MessageCircle className="w-4 h-4 shrink-0 text-[#2E7D32]" />
            <span>WhatsApp Copy</span>
          </a>
        </div>

        <button
          type="button"
          onClick={onBackToShop}
          className="w-full min-h-[40px] text-sm font-semibold text-[#2E7D32] underline underline-offset-4 hover:text-[#256628] transition-colors"
        >
          Continue Shopping
        </button>
      </div>
    </div>
  );
};

export default OrderConfirmationView;
