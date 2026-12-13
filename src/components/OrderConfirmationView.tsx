// v6 - Sleek flat digital receipt Order Confirmation View with English + Urdu product names
import React, { useState } from 'react';
import {
  Banknote,
  CheckCircle2,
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
  formatQtyLabel,
  formatRs,
  getDeliverySlotDisplayLabel,
  getPaymentMethodDisplayLabel,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../utils/calculations';
import { getOrderStatusLabel } from '../utils/i18n';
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

  const waHref = buildWhatsAppOrderUrl(settings.whatsappNumber, order, settings.businessNameEn || 'Tokra');
  const paymentLabel = getPaymentMethodDisplayLabel(order.paymentMethod, 'en');
  const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);
  const slotText = getDeliverySlotDisplayLabel(order.deliverySlot, 'en');

  return (
    <div
      data-testid="order-confirmation-view"
      className="max-w-lg mx-auto bg-white pt-6 pb-20 px-4 sm:px-6 space-y-6"
    >
      {/* Top confirmation header */}
      <div className="text-center space-y-2.5 pb-5 border-b border-gray-100">
        <div className="w-14 h-14 rounded-full bg-emerald-50 text-[#1B7F4B] flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-extrabold text-gray-900 tracking-tight">Order Confirmed</h1>
        <p className="text-sm text-gray-500">
          Thank you, <span className="font-semibold text-gray-800">{order.customerName}</span>. Your fresh produce order has been received.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <span className="font-mono text-sm font-extrabold text-gray-900 bg-gray-100 px-3 py-1 rounded-lg">
            {formatDisplayOrderNumber(order.orderNumber)}
          </span>
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800">
            {getOrderStatusLabel(order.status, 'en')}
          </span>
          {order.isUrgent && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 text-red-700 px-2.5 py-1 text-xs font-bold">
              <Zap className="w-3 h-3" />
              <span>Urgent</span>
            </span>
          )}
        </div>
      </div>

      {/* Delivery & slot metadata */}
      <div className="space-y-2 text-xs sm:text-sm text-gray-600 pb-5 border-b border-gray-100">
        <div className="flex items-start gap-2.5">
          <Clock className="w-4 h-4 text-[#1B7F4B] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-gray-900">
              {order.deliveryDate || order.dateKey} · {slotText}
            </p>
            <p className="text-xs text-gray-500">Scheduled delivery window</p>
          </div>
        </div>
        {(houseAddress || (order.lat != null && order.lng != null)) && (
          <div className="flex items-start gap-2.5">
            <MapPin className="w-4 h-4 text-[#1B7F4B] shrink-0 mt-0.5" />
            <p className="text-gray-700">
              {houseAddress || 'GPS Pin Location'}
              {landmark ? ` (${landmark})` : ''}
            </p>
          </div>
        )}
      </div>

      {/* Flat Digital Receipt */}
      <section aria-label="Digital receipt" className="rounded-2xl bg-gray-50/70 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-200/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/tokra-icon.png"
              alt={settings.businessNameEn || 'Tokra'}
              width={40}
              height={40}
              className="w-10 h-10 object-contain shrink-0 select-none"
            />
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-gray-900 leading-none truncate">
                {settings.businessNameEn || 'Tokra'}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 mt-0.5 leading-none">
                Receipt Summary
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-400 shrink-0">
            {order.items.length} item{order.items.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="divide-y divide-gray-200/70">
          {order.items.map((item, idx) => (
            <div key={`${item.productId}-${idx}`} className="py-2.5 first:pt-0 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 leading-snug">
                  {item.nameEn}
                  {item.nameUr ? (
                    <span className="font-urdu text-gray-500 font-normal ms-1.5" dir="rtl">
                      {item.nameUr}
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  {formatQtyLabel(item.qty, item.unit, 'en')} · {formatRs(item.pricePerUnit)}/{item.unit}
                </p>
              </div>
              <span className="text-sm font-semibold text-gray-900 tabular-nums shrink-0">
                {formatRs(item.lineTotal)}
              </span>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-gray-200/80 space-y-1.5 text-xs sm:text-sm">
          <div className="flex justify-between text-gray-600">
            <span>Subtotal</span>
            <span className="tabular-nums font-medium text-gray-900">{formatRs(order.subtotal)}</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>Delivery Fee</span>
            <span className="tabular-nums font-semibold text-gray-900">
              {order.deliveryFee === 0 ? 'Free' : formatRs(order.deliveryFee)}
            </span>
          </div>
          {order.isUrgent && (order.urgentFee ?? 0) > 0 && (
            <div className="flex justify-between text-amber-700 font-semibold">
              <span>Urgent Fee</span>
              <span className="tabular-nums">+{formatRs(order.urgentFee ?? 0)}</span>
            </div>
          )}
          <div className="pt-2.5 border-t border-gray-200 flex justify-between items-baseline">
            <span className="text-sm font-bold text-gray-900">Total Payable</span>
            <span className="text-lg font-extrabold text-[#1B7F4B] tabular-nums">{formatRs(order.total)}</span>
          </div>
        </div>
      </section>

      {/* Payment Method Section */}
      {isOnline ? (
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => setShowPaymentCard((prev) => !prev)}
            aria-expanded={showPaymentCard}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-50/70 hover:bg-emerald-50 flex items-center justify-between gap-2 transition-colors"
          >
            <span className="flex items-center gap-2 min-w-0">
              <CreditCard className="w-4 h-4 text-[#1B7F4B] shrink-0" />
              <span className="text-xs sm:text-sm font-bold text-emerald-900 truncate">{paymentLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B7F4B] shrink-0">
              <span>{showPaymentCard ? 'Hide details' : 'View details'}</span>
              {showPaymentCard ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {showPaymentCard && (
            <div className="space-y-2.5">
              <OnlinePaymentDetailsCard settings={settings} />
              <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 font-medium">
                You can transfer online when the rider arrives at your doorstep.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between rounded-xl bg-gray-50/70 px-4 py-3 text-xs sm:text-sm">
          <span className="inline-flex items-center gap-2 font-semibold text-gray-800">
            <Banknote className="w-4 h-4 text-[#1B7F4B] shrink-0" />
            <span>{paymentLabel}</span>
          </span>
          <span className="text-xs font-medium text-gray-500">Pay rider on arrival</span>
        </div>
      )}

      {/* Clean Non-Overlapping Actions */}
      <div className="space-y-2.5 pt-2">
        <button
          type="button"
          onClick={onViewOrders}
          className="w-full min-h-[48px] rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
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
            className="min-h-[44px] rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#1B7F4B] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors px-3"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Repeat Order</span>
          </button>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] rounded-xl bg-gray-100 hover:bg-gray-200/70 text-gray-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors px-3"
          >
            <MessageCircle className="w-4 h-4 text-[#1B7F4B] shrink-0" />
            <span>WhatsApp Copy</span>
          </a>
        </div>

        <button
          type="button"
          onClick={onBackToShop}
          className="w-full min-h-[42px] rounded-xl text-sm font-semibold text-gray-500 hover:text-gray-900 hover:bg-gray-50 transition-colors"
        >
          Continue Shopping
        </button>
      </div>
    </div>
  );
};

export default OrderConfirmationView;
