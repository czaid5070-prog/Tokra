import React, { useState } from 'react';
import { Building2, Check, Copy, QrCode, UserCheck } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import type { BusinessSettings } from '../types';
import { getActiveOnlinePaymentConfig } from '../utils/calculations';

interface OnlinePaymentDetailsCardProps {
  settings: BusinessSettings;
  largeQr?: boolean;
  className?: string;
}

export const OnlinePaymentDetailsCard: React.FC<OnlinePaymentDetailsCardProps> = ({
  settings,
  largeQr = false,
  className = '',
}) => {
  const { lang, t } = useLanguage();
  const [copiedField, setCopiedField] = useState<'number' | 'till' | null>(null);
  const config = getActiveOnlinePaymentConfig(settings);

  const handleCopy = async (field: 'number' | 'till', value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const hasPersonalDetails = Boolean(config.accountName || config.accountNumber);
  const hasBusinessDetails = Boolean(config.businessName || config.qrCode || config.tillId);

  return (
    <div className={`rounded-2xl bg-[#FAF9F6] border border-emerald-200 p-4 space-y-3 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-extrabold text-[#15803d]">
          {config.mode === 'business' ? (
            <Building2 className="w-4 h-4 shrink-0" />
          ) : (
            <UserCheck className="w-4 h-4 shrink-0" />
          )}
          <span>{t.paymentDetailsCardTitle}</span>
        </div>
        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-[#15803d]">
          {config.mode === 'business'
            ? lang === 'ur'
              ? 'بزنس اکاؤنٹ / QR'
              : 'Business QR'
            : lang === 'ur'
            ? 'پرسنل اکاؤنٹ'
            : 'Personal Account'}
        </span>
      </div>

      {config.mode === 'business' ? (
        <div className="space-y-3">
          {config.businessName && (
            <div className="text-xs text-[#5C665F]">
              <span>{t.businessNameLabel}: </span>
              <strong className="text-sm text-[#1A201C]">{config.businessName}</strong>
            </div>
          )}

          {config.qrCode && (
            <div className="flex flex-col items-center gap-2 bg-white rounded-2xl border border-stone-200 p-3">
              <img
                src={config.qrCode}
                alt={`${config.businessName || 'Business'} Payment QR Code`}
                decoding="async"
                className={`${
                  largeQr ? 'w-52 h-52 sm:w-56 sm:h-56' : 'w-40 h-40'
                } object-contain rounded-xl bg-white`}
              />
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5C665F]">
                <QrCode className="w-3.5 h-3.5 text-[#15803d]" />
                <span>{t.scanQrLabel}</span>
              </span>
            </div>
          )}

          {config.tillId && (
            <div className="flex items-center justify-between gap-2 bg-white border border-stone-200 rounded-xl px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-[#5C665F]">{t.tillIdLabel}</div>
                <div className="font-mono text-sm font-bold text-[#1A201C] tabular-nums truncate">
                  {config.tillId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('till', config.tillId)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-[#15803d] hover:bg-emerald-100 shrink-0"
              >
                {copiedField === 'till' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t.copyNumber}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {config.accountNumber && (
            <div className="flex items-center justify-between gap-2 bg-white border border-stone-200 rounded-xl px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[#5C665F]">{t.accountNumberLabel}</div>
                <div className="font-mono text-sm font-bold text-[#1A201C] tabular-nums truncate">
                  {config.accountNumber}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('number', config.accountNumber)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-[#15803d] hover:bg-emerald-100 shrink-0"
              >
                {copiedField === 'number' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t.copyNumber}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {!hasBusinessDetails && (
            <p className="text-xs text-amber-800">
              {lang === 'ur'
                ? 'آن لائن ادائیگی کی تفصیلات جلد شامل کی جائیں گی۔'
                : 'Business payment QR details have not been added yet.'}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {config.accountName && (
            <div className="text-xs text-[#5C665F]">
              <span>{t.accountHolderLabel}: </span>
              <strong className="text-sm text-[#1A201C]">{config.accountName}</strong>
            </div>
          )}

          {config.accountNumber && (
            <div className="flex items-center justify-between gap-2 bg-white border border-stone-200 rounded-xl px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-[#5C665F]">{t.accountNumberLabel}</div>
                <div className="font-mono text-base font-extrabold text-[#1A201C] tabular-nums truncate">
                  {config.accountNumber}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('number', config.accountNumber)}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-[#15803d] hover:bg-emerald-100 shrink-0"
              >
                {copiedField === 'number' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t.copyNumber}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {!hasPersonalDetails && (
            <p className="text-xs text-amber-800">
              {lang === 'ur'
                ? 'اکاؤنٹ کی تفصیلات جلد شامل کی جائیں گی۔'
                : 'Personal account details have not been configured yet.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default OnlinePaymentDetailsCard;
