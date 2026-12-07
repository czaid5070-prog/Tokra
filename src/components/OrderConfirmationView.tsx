// v3
import React from 'react';
import { CheckCircle2, MessageCircle, Navigation, Zap } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import type { BusinessSettings, LocalOrderRecord } from '../types';
import {
  buildWhatsAppOrderUrl,
  buildWhatsAppPaymentReceiptUrl,
  formatQtyLabel,
  formatRs,
  getPaymentMethodDisplayLabel,
  isOnlinePaymentMethod,
  splitHouseAndLandmark,
} from '../utils/calculations';
import OnlinePaymentDetailsCard from './OnlinePaymentDetailsCard';

interface OrderConfirmationViewProps {
  order: LocalOrderRecord;
  settings: BusinessSettings;
  onTrackOrder: (orderId: string) => void;
  onBackToShop: () => void;
}

export const OrderConfirmationView: React.FC<OrderConfirmationViewProps> = ({
  order,
  settings,
  onTrackOrder,
  onBackToShop,
}) => {
  const { lang, t } = useLanguage();
  const businessName = lang === 'ur' ? settings.businessNameUr : settings.businessNameEn;
  const waHref = buildWhatsAppOrderUrl(settings.whatsappNumber, order, businessName);
  const isOnline = isOnlinePaymentMethod(order.paymentMethod);
  const receiptWaHref = buildWhatsAppPaymentReceiptUrl(
    settings.whatsappNumber,
    {
      id: order.id,
      orderNumber: order.orderNumber,
      paymentMethod: order.paymentMethod,
      total: order.total,
      customerName: order.customerName,
    },
    businessName
  );

  const paymentSummaryLabel = isOnline
    ? `${getPaymentMethodDisplayLabel(order.paymentMethod, lang)} · ${t.pendingVerificationBadge}`
    : t.codBadge;
  const { houseAddress, landmark } = splitHouseAndLandmark(order.houseNo);

  return (
    <div className="max-w-lg mx-auto py-8 px-4 pb-36 md:pb-24">
      <div className="bg-white rounded-3xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-[#15803d] flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-9 h-9" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-2xl font-extrabold text-[#1A201C]">{t.orderConfirmed}</h1>
          <p className="text-sm text-[#5C665F]">
            {t.orderNumberLabel}:{' '}
            <span className="font-mono font-bold text-[#1A201C]">{order.orderNumber}</span>
          </p>
        </div>

        {isOnline && (
          <div className="text-start space-y-3">
            <OnlinePaymentDetailsCard settings={settings} />
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 font-medium">
              {order.paymentMethod === 'online_on_delivery'
                ? t.onlineOnDeliveryHint
                : t.paymentVerificationNote}
            </div>
          </div>
        )}

        {/* Receipt Summary */}
        <div className="bg-[#FAF9F6] rounded-2xl border border-stone-200 p-4 text-start space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs text-[#5C665F]">
            <span>
              {order.colonyName}
              {houseAddress
                ? ` · ${houseAddress}`
                : order.lat != null && order.lng != null
                ? lang === 'ur'
                  ? ' · GPS پن'
                  : ' · GPS Pin'
                : ''}
              {landmark ? ` (${landmark})` : ''}
            </span>
            {order.isUrgent && (
              <span className="inline-flex items-center gap-1 rounded-md bg-red-100 text-red-700 px-2 py-0.5 text-[11px] font-extrabold">
                <Zap className="w-3 h-3" />
                <span>{t.urgentBadge}</span>
              </span>
            )}
          </div>
          <div className="divide-y divide-stone-200/70">
            {order.items.map((item) => (
              <div key={item.productId} className="py-2 flex justify-between text-sm">
                <span>
                  {lang === 'ur' ? item.nameUr : item.nameEn} ({formatQtyLabel(item.qty, item.unit, lang)})
                </span>
                <span className="font-semibold tabular-nums">{formatRs(item.lineTotal)}</span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-stone-200/70 flex justify-between text-xs text-[#5C665F]">
            <span>{t.deliveryFee}</span>
            <span className="tabular-nums font-semibold">
              {order.deliveryFee === 0 ? t.free : formatRs(order.deliveryFee)}
            </span>
          </div>
          {order.isUrgent && (order.urgentFee ?? 0) > 0 && (
            <div className="pt-1 flex justify-between text-xs font-semibold text-amber-700">
              <span>{t.urgentFeeLabel}</span>
              <span className="tabular-nums">+{formatRs(order.urgentFee ?? 0)}</span>
            </div>
          )}
          <div className="pt-2 border-t border-stone-200 flex justify-between font-extrabold text-[#1A201C] gap-2">
            <span className="text-xs sm:text-sm">
              {t.total} ({paymentSummaryLabel})
            </span>
            <span className="text-[#15803d] tabular-nums shrink-0">{formatRs(order.total)}</span>
          </div>
        </div>

        {/* WhatsApp & Track CTAs */}
        <div className="space-y-3">
          {isOnline && (
            <a
              href={receiptWaHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[50px] rounded-2xl bg-[#15803d] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#166534] transition shadow-sm"
            >
              <MessageCircle className="w-5 h-5" />
              <span>{t.sendReceiptOnWhatsApp}</span>
            </a>
          )}

          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className={`w-full min-h-[48px] rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition ${
              isOnline
                ? 'bg-white border border-stone-300 text-[#1A201C] hover:bg-stone-50'
                : 'bg-[#15803d] text-white hover:bg-[#166534] shadow-sm'
            }`}
          >
            <MessageCircle className="w-5 h-5" />
            <span>{t.sendOnWhatsApp}</span>
          </a>

          <button
            type="button"
            onClick={() => onTrackOrder(order.id)}
            className="w-full min-h-[46px] rounded-2xl bg-emerald-50 border border-emerald-200 text-[#15803d] text-sm font-semibold flex items-center justify-center gap-2 hover:bg-emerald-100 transition"
          >
            <Navigation className="w-4 h-4" />
            <span>{t.trackOrder}</span>
          </button>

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
