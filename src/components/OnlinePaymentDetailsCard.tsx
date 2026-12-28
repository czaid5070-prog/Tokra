// Silent Luxury 60-30-10 Flat Bank Transfer / QR Details Panel
import React, { useState } from 'react';
import { Building2, Check, Copy, QrCode, UserCheck } from 'lucide-react';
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
    <div className={`border-y border-[#E4DFD3] bg-[#F1EDE4]/45 px-4 py-4 space-y-3 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-extrabold text-[#1E2420]">
          {config.mode === 'business' ? (
            <Building2 className="w-4 h-4 shrink-0 text-[#2E7D32]" />
          ) : (
            <UserCheck className="w-4 h-4 shrink-0 text-[#2E7D32]" />
          )}
          <span>Bank Transfer Details</span>
        </div>
        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#EBF2EC] text-[#2E7D32]">
          {config.mode === 'business' ? 'Business Bank / QR' : 'Bank Account'}
        </span>
      </div>

      {config.mode === 'business' ? (
        <div className="space-y-3">
          {config.businessName && (
            <div className="text-xs text-[#5B635D]">
              <span>Business Name: </span>
              <strong className="text-sm text-[#1E2420]">{config.businessName}</strong>
            </div>
          )}

          {config.qrCode && (
            <div className="flex flex-col items-center gap-2 bg-[#F8F6F0] border border-[#E4DFD3] rounded-xl p-3">
              <img
                src={config.qrCode}
                alt={`${config.businessName || 'Business'} Payment QR Code`}
                decoding="async"
                className={`${
                  largeQr ? 'w-52 h-52 sm:w-56 sm:h-56' : 'w-40 h-40'
                } object-contain rounded-lg`}
              />
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5B635D]">
                <QrCode className="w-3.5 h-3.5 text-[#2E7D32]" />
                <span>Scan QR to pay via Bank App</span>
              </span>
            </div>
          )}

          {config.tillId && (
            <div className="flex items-center justify-between gap-2 border-t border-[#E4DFD3] pt-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-[#5B635D]">IBAN / Till ID</div>
                <div className="font-mono text-sm font-bold text-[#1E2420] tabular-nums truncate">
                  {config.tillId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('till', config.tillId)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-[#EBF2EC] px-3 py-1.5 text-xs font-bold text-[#2E7D32] hover:bg-[#E4DFD3] shrink-0"
              >
                {copiedField === 'till' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}

          {config.accountNumber && (
            <div className="flex items-center justify-between gap-2 border-t border-[#E4DFD3] pt-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-[#5B635D]">Account Number</div>
                <div className="font-mono text-sm font-bold text-[#1E2420] tabular-nums truncate">
                  {config.accountNumber}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('number', config.accountNumber)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-[#EBF2EC] px-3 py-1.5 text-xs font-bold text-[#2E7D32] hover:bg-[#E4DFD3] shrink-0"
              >
                {copiedField === 'number' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}

          {!hasBusinessDetails && (
            <p className="text-xs text-[#5B635D]">
              Business bank payment details have not been added yet.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {config.accountName && (
            <div className="text-xs text-[#5B635D]">
              <span>Account Holder: </span>
              <strong className="text-sm text-[#1E2420]">{config.accountName}</strong>
            </div>
          )}

          {config.accountNumber && (
            <div className="flex items-center justify-between gap-2 border-t border-[#E4DFD3] pt-2.5">
              <div className="min-w-0">
                <div className="text-[11px] text-[#5B635D]">Account Number</div>
                <div className="font-mono text-base font-extrabold text-[#1E2420] tabular-nums truncate">
                  {config.accountNumber}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('number', config.accountNumber)}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#EBF2EC] px-3 py-1.5 text-xs font-bold text-[#2E7D32] hover:bg-[#E4DFD3] shrink-0"
              >
                {copiedField === 'number' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}

          {!hasPersonalDetails && (
            <p className="text-xs text-[#5B635D]">
              Bank account details have not been configured yet.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default OnlinePaymentDetailsCard;
