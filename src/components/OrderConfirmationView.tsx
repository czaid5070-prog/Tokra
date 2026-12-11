// v5 - Tokra Phase 4 Order Confirmation View (Clean status badge, expandable Online Payment Details, Your Orders & Repeat Order CTAs)
import React, { useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  CreditCard,
  MessageCircle,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { useCart } from '../contexts/CartContext';
import { useLanguage } from '../contexts/LanguageContext';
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
  const { lang, t } = useLanguage();
  const { loadRepeatOrder } = useCart();
  const isOnline = isOnlinePaymentMethod(order.paymentMethod);
  const [showPaymentCard, setShowPaymentCard] = useState(isOnline);

  const businessName = lang === 'ur' ? settings.businessNameUr : settings.businessNameEn;
  const waHref = buildWhatsAppOrderUrl(settings.whatsappNumber, order, businessName);
  const paymentLabel = getPaymentMethodDisplayLabel(order.paymentMethod, lang);
  const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);
  const slotText = getDeliverySlotDisplayLabel(order.deliverySlot, lang);

  return (
    <div className="max-w-lg mx-auto py-8 px-4 pb-32 md:pb-24">
      <div className="bg-white rounded-3xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-[#15803d] flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-9 h-9" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-extrabold text-[#1A201C]">{t.orderConfirmed}</h1>
          <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-[#5C665F]">
            <span>
              {t.orderNumberLabel}:{' '}
              <span className="font-mono font-extrabold text-[#1A201C]">
                {formatDisplayOrderNumber(order.orderNumber)}
              </span>
            </span>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border bg-amber-50 text-amber-800 border-amber-200">
              {getOrderStatusLabel(order.status, lang)}
            </span>
          </div>
        </div>

        {/* Receipt Summary */}
        <div className="bg-[#FAF9F6] rounded-2xl border border-stone-200 p-4 text-start space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C665F]">
            <span>
              {houseAddress || (order.lat != null && order.lng != null ? (lang === 'ur' ? 'GPS پن' : 'GPS Pin') : '')}
              {landmark ? ` (${landmark})` : ''}
              {` · ${order.deliveryDate || order.dateKey} · ${slotText}`}
            </span>
            {order.isUrgent && (
              <span className="inline-flex items-center gap-1 rounded-md bg-red-100 text-red-700 px-2 py-0.5 text-[11px] font-extrabold">
                <Zap className="w-3 h-3" />
                <span>{t.urgentBadge}</span>
              </span>
            )}
          </div>
          <div className="divide-y divide-stone-200/70">
            {order.items.map((item, idx) => (
              <div key={`${item.productId}-${idx}`} className="py-2 flex justify-between text-sm">
                <span>
                  {lang === 'ur' ? item.nameUr : item.nameEn} ({formatQtyLabel(item.qty, item.unit, lang)})
                </span>
                <span className="font-semibold tabular-nums">{formatRs(item.lineTotal)}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-stone-200/70 flex justify-between text-xs text-[#5C665F]">
            <span>{t.subtotal}</span>
            <span className="tabular-nums font-medium">{formatRs(order.subtotal)}</span>
          </div>
          <div className="flex justify-between text-xs text-[#5C665F]">
            <span>{t.deliveryFee}</span>
            <span className="tabular-nums font-semibold">
              {order.deliveryFee === 0 ? t.free : formatRs(order.deliveryFee)}
            </span>
          </div>
          {order.isUrgent && (order.urgentFee ?? 0) > 0 && (
            <div className="flex justify-between text-xs font-semibold text-amber-700">
              <span>{t.urgentFeeLabel}</span>
              <span className="tabular-nums">+{formatRs(order.urgentFee ?? 0)}</span>
            </div>
          )}
          <div className="pt-2 border-t border-stone-200 flex justify-between font-extrabold text-[#1A201C] gap-2">
            <span className="text-sm">{t.total}</span>
            <span className="text-[#15803d] tabular-nums shrink-0">{formatRs(order.total)}</span>
          </div>
        </div>

        {/* Interactive Payment Details */}
        {isOnline ? (
          <div className="text-start space-y-2.5">
            <button
              type="button"
              onClick={() => setShowPaymentCard((prev) => !prev)}
              aria-expanded={showPaymentCard}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-50 flex items-center justify-between gap-2 transition-colors"
            >
              <span className="flex items-center gap-2 min-w-0">
                <CreditCard className="w-4 h-4 text-[#15803d] shrink-0" />
                <span className="text-xs sm:text-sm font-bold text-[#14532D] truncate">{paymentLabel}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803d] shrink-0">
                <span>{showPaymentCard ? t.hidePaymentDetails : t.viewPaymentDetails}</span>
                {showPaymentCard ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            {showPaymentCard && (
              <div className="space-y-2.5">
                <OnlinePaymentDetailsCard settings={settings} />
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 font-medium">
                  {t.onlineOnDeliveryHint}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 rounded-xl bg-stone-50 border border-stone-200 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#1A201C]">
            <Banknote className="w-4 h-4 text-[#15803d] shrink-0" />
            <span>{paymentLabel}</span>
          </div>
        )}

        {/* Primary Actions */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onViewOrders}
            className="w-full min-h-[48px] rounded-2xl bg-[#15803d] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#166534] transition shadow-sm"
          >
            <ClipboardList className="w-4 h-4" />
            <span>{t.yourOrders}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              loadRepeatOrder(order, products);
              onRepeatToCart();
            }}
            className="w-full min-h-[46px] rounded-2xl bg-emerald-50 border border-emerald-200 text-[#15803d] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-emerald-100 transition"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{t.repeatOrder}</span>
          </button>

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[46px] rounded-2xl bg-white border border-stone-300 text-[#1A201C] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-stone-50 transition"
          >
            <MessageCircle className="w-4 h-4 text-[#15803d]" />
            <span>{t.sendOnWhatsApp}</span>
          </a>

          <button
            type="button"
            onClick={onBackToShop}
            className="w-full min-h-[44px] rounded-xl text-sm font-semibold text-[#5C665F] hover:text-[#1A201C]"
          >
            {t.backToShop}
          </button>
        </div>
      </div>
    </div>
  );
};

export default OrderConfirmationView;
