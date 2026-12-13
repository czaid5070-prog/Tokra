import React from 'react';
import { Building2, HeartHandshake, Landmark, ShieldCheck, Wallet } from 'lucide-react';
import type { LiveWalletSnapshot } from '../../../types';
import { formatRs } from '../../../utils/calculations';

interface KhataLiveWalletCardProps {
  wallet: LiveWalletSnapshot;
  loading?: boolean;
}

export const KhataLiveWalletCard: React.FC<KhataLiveWalletCardProps> = ({ wallet, loading }) => {
  const totalDenaHai = wallet.denaHaiTotal;

  return (
    <section
      aria-label="Live Business Wallet"
      data-testid="khata-live-wallet-card"
      className={`rounded-2xl bg-[#061C2E] text-white overflow-hidden transition-opacity ${
        loading ? 'opacity-80' : 'opacity-100'
      }`}
    >
      {/* Top Row: Galla Cash in Hand & Total Business Bank Account (Two-Bucket) */}
      <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-white/10">
        {/* Galla Cash in Hand */}
        <div
          className="rounded-xl bg-white/[0.06] p-3.5 sm:p-4 flex flex-col justify-between gap-2"
          data-testid="wallet-galla-cash"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              <Wallet className="w-3.5 h-3.5" />
              Galla Cash in Hand
            </span>
            <span className="text-[10px] font-semibold text-white/60">Physical Drawer</span>
          </div>
          <p
            className={`text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums ${
              wallet.gallaCashInHand >= 0 ? 'text-white' : 'text-rose-300'
            }`}
          >
            {formatRs(wallet.gallaCashInHand)}
          </p>
          <p className="text-[11px] text-white/65 tabular-nums">
            Live cash at counter (after deposits &amp; cash payouts)
          </p>
        </div>

        {/* Total Business Bank Account = Investment Bucket + Daily Cash Flow Bucket */}
        <div
          className="rounded-xl bg-emerald-500/15 p-3.5 sm:p-4 flex flex-col justify-between gap-2"
          data-testid="wallet-total-bank"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-200">
              <Building2 className="w-3.5 h-3.5" />
              Total Business Bank Account
            </span>
            <span className="text-[10px] font-semibold text-emerald-200/80">2-Bucket Sync</span>
          </div>
          <p
            className={`text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums ${
              wallet.totalBankBalance >= 0 ? 'text-white' : 'text-rose-300'
            }`}
          >
            {formatRs(wallet.totalBankBalance)}
          </p>
          <div className="pt-2 border-t border-white/10 space-y-1 text-xs tabular-nums">
            <div className="flex items-center justify-between gap-2" data-testid="wallet-investment-bucket">
              <span className="inline-flex items-center gap-1 text-emerald-200/90 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Investment Ka Hissa
              </span>
              <span className="font-extrabold text-white">{formatRs(wallet.investmentBucketBalance)}</span>
            </div>
            <div className="flex items-center justify-between gap-2" data-testid="wallet-cashflow-bucket">
              <span className="text-sky-200/90 font-semibold ps-4">Daily Cash Flow</span>
              <span
                className={`font-extrabold ${
                  wallet.cashFlowBankBalance >= 0 ? 'text-sky-200' : 'text-rose-300'
                }`}
              >
                {formatRs(wallet.cashFlowBankBalance)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Compact 3-Item Summary Strip: Lena Hai, Dena Hai, Allah Fund */}
      <div className="grid grid-cols-3 divide-x divide-white/10 bg-white/[0.03] text-center sm:text-start">
        <div className="min-w-0 overflow-hidden px-2 py-2.5 sm:px-4" data-testid="wallet-lena-hai">
          <div className="flex items-center justify-center sm:justify-start gap-1 text-[10px] font-bold uppercase tracking-tight sm:tracking-wide text-amber-300">
            <Wallet className="w-3 h-3 hidden sm:inline shrink-0" />
            <span className="truncate">Lena Hai</span>
            <span className="hidden sm:inline text-amber-300/75 font-semibold truncate">(Customer)</span>
          </div>
          <p className="text-[9px] text-white/50 sm:hidden truncate mt-0.5">Customer</p>
          <p className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5 truncate">
            {formatRs(wallet.lenaHaiCustomerUdhaar)}
          </p>
        </div>
        <div className="min-w-0 overflow-hidden px-2 py-2.5 sm:px-4" data-testid="wallet-dena-hai">
          <div className="flex items-center justify-center sm:justify-start gap-1 text-[10px] font-bold uppercase tracking-tight sm:tracking-wide text-rose-300">
            <Landmark className="w-3 h-3 hidden sm:inline shrink-0" />
            <span className="truncate">Dena Hai</span>
            <span className="hidden sm:inline text-rose-300/75 font-semibold truncate">(Mandi+Qarz)</span>
          </div>
          <p className="text-[9px] text-white/50 sm:hidden truncate mt-0.5">Mandi + Qarz</p>
          <p className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5 truncate">
            {formatRs(totalDenaHai)}
          </p>
        </div>
        <div className="min-w-0 overflow-hidden px-2 py-2.5 sm:px-4" data-testid="wallet-allah-fund">
          <div className="flex items-center justify-center sm:justify-start gap-1 text-[10px] font-bold uppercase tracking-tight sm:tracking-wide text-emerald-300">
            <HeartHandshake className="w-3 h-3 hidden sm:inline shrink-0" />
            <span className="truncate">Allah Fund</span>
            <span className="hidden sm:inline text-emerald-300/75 font-semibold truncate">(10%)</span>
          </div>
          <p className="text-[9px] text-white/50 sm:hidden truncate mt-0.5">10% Sadqah</p>
          <p className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5 truncate">
            {formatRs(wallet.allahFundBalance)}
          </p>
        </div>
      </div>

      {/* Nightly & Daily Cash Flow Visibility Strip */}
      <div
        className="px-4 py-2.5 bg-black/25 border-t border-white/10 space-y-1 text-[11px] text-white/80 tabular-nums"
        data-testid="wallet-daily-visibility-strip"
      >
        <p className="leading-snug">
          <span className="font-bold text-sky-300">Aaj Bank Account Mein Aaya / Gaya:</span>{' '}
          <span className="font-extrabold text-emerald-300">+{formatRs(wallet.todayBankIn)}</span>
          {' / '}
          <span className="font-extrabold text-rose-300">−{formatRs(wallet.todayBankOut)}</span>
          <span className="text-white/40 mx-1.5">|</span>
          <span className="font-semibold text-white/90">
            Live Bank Split: Investment {formatRs(wallet.investmentBucketBalance)} + Cash Flow{' '}
            {formatRs(wallet.cashFlowBankBalance)}
          </span>
        </p>
        <p className="leading-snug">
          <span className="font-bold text-emerald-300">Aaj Galla Cash Mein Aaya / Gaya:</span>{' '}
          <span className="font-extrabold text-emerald-300">+{formatRs(wallet.todayGallaIn)}</span>
          {' / '}
          <span className="font-extrabold text-rose-300">−{formatRs(wallet.todayGallaOut)}</span>
          <span className="text-white/40 mx-1.5">|</span>
          <span className="font-semibold text-white/90">
            Kul Galla Cash: {formatRs(wallet.gallaCashInHand)}
          </span>
        </p>
      </div>
    </section>
  );
};
