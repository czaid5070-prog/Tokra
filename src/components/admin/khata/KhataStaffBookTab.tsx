import React, { useMemo, useState } from 'react';
import { Banknote, Calendar, Plus, Trash2, UserPlus, Wallet, X } from 'lucide-react';
import type { Language } from '../../../contexts/LanguageContext';
import type {
  EquityPayout,
  PaymentChannel,
  PeshgiAdvance,
  StaffAttendance,
  StaffAttendanceStatus,
  StaffPartner,
  StaffPayCycle,
} from '../../../types';
import { calculateStaffEarnedSummary, getTodayDateKey } from '../../../utils/calculations';
import {
  addPeshgiAdvance,
  deletePeshgiAdvance,
  payStaffSalaryWithPeshgi,
  saveStaffAttendance,
  saveStaffPartner,
} from '../../../lib/apiService';
import { formatRs, formatShortDate, KHATA_TEXT, paymentModeLabel } from './khataI18n';

interface KhataStaffBookTabProps {
  staffMembers: StaffPartner[];
  peshgiAdvances: PeshgiAdvance[];
  equityPayouts: EquityPayout[];
  attendanceRecords: StaffAttendance[];
  lang: Language;
  onRefresh: () => Promise<void>;
}

const PAYMENT_MODES: { value: PaymentChannel; en: string; ur: string }[] = [
  { value: 'cash', en: 'Cash', ur: 'نقد کیش' },
  { value: 'bank', en: 'Bank', ur: 'بینک' },
  { value: 'jazzcash', en: 'JazzCash', ur: 'جاز کیش' },
  { value: 'easypaisa', en: 'Easypaisa', ur: 'ایزی پیسہ' },
];

export const KhataStaffBookTab: React.FC<KhataStaffBookTabProps> = ({
  staffMembers,
  peshgiAdvances,
  equityPayouts,
  attendanceRecords,
  lang,
  onRefresh,
}) => {
  const t = KHATA_TEXT[lang];
  const today = getTodayDateKey();
  const [attendanceDate, setAttendanceDate] = useState(today);
  const [markingId, setMarkingId] = useState<string | null>(null);

  // Add Staff Modal
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffCycle, setStaffCycle] = useState<StaffPayCycle>('monthly');
  const [staffSalary, setStaffSalary] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);
  const [staffErr, setStaffErr] = useState('');

  // Peshgi / Salary Modal
  const [modalMode, setModalMode] = useState<'peshgi' | 'salary' | null>(null);
  const [activeMember, setActiveMember] = useState<StaffPartner | null>(null);
  const [amtInput, setAmtInput] = useState('');
  const [payMode, setPayMode] = useState<PaymentChannel>('cash');
  const [noteInput, setNoteInput] = useState('');
  const [actionDate, setActionDate] = useState(today);
  const [savingAction, setSavingAction] = useState(false);
  const [actionErr, setActionErr] = useState('');

  const employees = useMemo(
    () => staffMembers.filter((m) => m.role === 'staff'),
    [staffMembers]
  );

  // Current month window for monthly attendance counting
  const monthPrefix = attendanceDate.slice(0, 7);

  const staffCards = useMemo(() => {
    return employees.map((member) => {
      const openPeshgiList = peshgiAdvances.filter(
        (p) =>
          p.role === 'staff' &&
          !p.settledId &&
          (p.personId === member.id ||
            p.personName.trim().toLowerCase() === member.personName.trim().toLowerCase())
      );
      const openPeshgiTotal = openPeshgiList.reduce((s, p) => s + Math.round(p.amount), 0);

      const memberAttendance = attendanceRecords.filter((a) => a.personId === member.id);
      const todayRec = memberAttendance.find((a) => a.dateKey === attendanceDate);
      const monthRecs = memberAttendance.filter((a) => a.dateKey.startsWith(monthPrefix));
      const presentDays = monthRecs.filter((a) => a.status === 'present').length;
      const halfDays = monthRecs.filter((a) => a.status === 'half_day').length;

      const summary = calculateStaffEarnedSummary({
        salaryRate: member.sharePercentOrSalary,
        payCycle: member.payCycle || 'monthly',
        presentDays,
        halfDays,
        totalPeshgiTaken: openPeshgiTotal,
        salaryAlreadyPaid: 0,
      });

      const lastSalary = equityPayouts.find(
        (ep) =>
          ep.payoutType === 'salary' &&
          (ep.personId === member.id ||
            ep.personName.trim().toLowerCase() === member.personName.trim().toLowerCase())
      );

      return {
        member,
        todayStatus: todayRec?.status || null,
        openPeshgiTotal,
        openPeshgiList,
        summary,
        lastSalary,
      };
    });
  }, [employees, peshgiAdvances, attendanceRecords, attendanceDate, monthPrefix, equityPayouts]);

  const totalOpenPeshgi = useMemo(
    () => staffCards.reduce((s, c) => s + c.openPeshgiTotal, 0),
    [staffCards]
  );
  const totalNetPayable = useMemo(
    () => staffCards.reduce((s, c) => s + Math.max(0, c.summary.netPayable), 0),
    [staffCards]
  );

  const handleMarkAttendance = async (member: StaffPartner, status: StaffAttendanceStatus) => {
    setMarkingId(`${member.id}_${status}`);
    try {
      await saveStaffAttendance({
        personId: member.id,
        personName: member.personName,
        dateKey: attendanceDate,
        status,
      });
      await onRefresh();
    } finally {
      setMarkingId(null);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const sal = Math.round(Number(staffSalary));
    if (!staffName.trim() || !Number.isFinite(sal) || sal <= 0) {
      setStaffErr('Enter name and positive salary amount.');
      return;
    }
    setSavingStaff(true);
    setStaffErr('');
    try {
      await saveStaffPartner({
        personName: staffName.trim(),
        role: 'staff',
        payType: 'fixed_salary',
        sharePercentOrSalary: sal,
        payCycle: staffCycle,
        phone: staffPhone.trim(),
      });
      setStaffName('');
      setStaffPhone('');
      setStaffSalary('');
      setShowAddStaff(false);
      await onRefresh();
    } catch (err) {
      setStaffErr(err instanceof Error ? err.message : 'Failed to save staff.');
    } finally {
      setSavingStaff(false);
    }
  };

  const openActionModal = (mode: 'peshgi' | 'salary', member: StaffPartner, suggestedAmt?: number) => {
    setModalMode(mode);
    setActiveMember(member);
    setAmtInput(suggestedAmt && suggestedAmt > 0 ? String(suggestedAmt) : '');
    setPayMode('cash');
    setNoteInput('');
    setActionDate(today);
    setActionErr('');
  };

  const handleSaveAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalMode || !activeMember) return;
    const amt = Math.round(Number(amtInput));
    if (!Number.isFinite(amt) || amt <= 0) {
      setActionErr('Enter a valid positive amount.');
      return;
    }
    setSavingAction(true);
    setActionErr('');
    try {
      if (modalMode === 'peshgi') {
        await addPeshgiAdvance({
          personId: activeMember.id,
          personName: activeMember.personName,
          role: 'staff',
          amount: amt,
          paymentMethod: payMode,
          dateKey: actionDate,
          note: noteInput.trim() || 'Staff Peshgi',
        });
      } else {
        await payStaffSalaryWithPeshgi({
          personId: activeMember.id,
          personName: activeMember.personName,
          grossSalary: amt,
          paymentMethod: payMode,
          dateKey: actionDate,
          note: noteInput.trim() || 'Staff Salary',
        });
      }
      setModalMode(null);
      setActiveMember(null);
      await onRefresh();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to save.');
    } finally {
      setSavingAction(false);
    }
  };

  const recentStaffPayouts = useMemo(
    () => equityPayouts.filter((ep) => ep.payoutType === 'salary').slice(0, 10),
    [equityPayouts]
  );

  return (
    <div className="space-y-4">
      {/* Top 2-Box Summary */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-red-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {lang === 'ur' ? 'قابل ادائیگی تنخواہ' : 'Net Payable'}
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#DC2626] tabular-nums">
            {formatRs(totalNetPayable)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {employees.length} {lang === 'ur' ? 'عملہ ممبرز' : 'staff members'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {lang === 'ur' ? 'کل کھلی پیشگی' : 'Open Peshgi'}
          </p>
          <p className="mt-1 text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatRs(totalOpenPeshgi)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Auto-deducted on payday</p>
        </div>
      </div>

      {/* Attendance Date Selector + Add Staff Button */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <label className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700">
          <Calendar className="h-4 w-4 text-[#16A34A]" />
          <span>{lang === 'ur' ? 'حاضری تاریخ:' : 'Attendance:'}</span>
          <input
            type="date"
            value={attendanceDate}
            onChange={(e) => setAttendanceDate(e.target.value)}
            className="bg-transparent font-bold text-slate-900 focus:outline-none"
          />
        </label>

        <button
          type="button"
          onClick={() => {
            setShowAddStaff(true);
            setStaffErr('');
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
        >
          <UserPlus className="h-4 w-4" />
          {t.addStaff}
        </button>
      </div>

      {/* Staff Cards (Mobile-First, Zero Horizontal Tables) */}
      {staffCards.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-sm font-semibold text-slate-700">
            {lang === 'ur' ? 'کوئی عملہ شامل نہیں' : 'No staff or riders added yet'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Add staff members to track daily attendance, Peshgi advances, and auto-synced salaries.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {staffCards.map(({ member, todayStatus, openPeshgiTotal, openPeshgiList, summary }) => {
            const cycleLabel =
              member.payCycle === 'daily'
                ? '/day'
                : member.payCycle === 'weekly'
                ? '/week'
                : '/month';
            return (
              <div
                key={member.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5"
              >
                {/* Header Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="truncate text-base font-extrabold text-slate-900">
                      {member.personName}
                    </h4>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {formatRs(member.sharePercentOrSalary)}
                      {cycleLabel}
                      {member.phone ? ` · ${member.phone}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-base font-extrabold tabular-nums ${
                        summary.netPayable > 0
                          ? 'text-[#DC2626]'
                          : summary.netPayable < 0
                          ? 'text-[#16A34A]'
                          : 'text-slate-600'
                      }`}
                    >
                      {formatRs(Math.abs(summary.netPayable))}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-400">
                      {summary.netPayable >= 0 ? 'Net Payable' : 'Overpaid / Advance'}
                    </p>
                  </div>
                </div>

                {/* 1-Tap Attendance Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-y border-slate-100 py-2.5">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {formatShortDate(attendanceDate)} ·{' '}
                    <strong className="text-slate-800">{summary.effectiveDays}d</strong> logged
                  </span>
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { id: 'present', label: t.present, active: 'bg-[#16A34A] text-white border-[#16A34A]' },
                        { id: 'half_day', label: t.halfDay, active: 'bg-amber-500 text-white border-amber-500' },
                        { id: 'absent', label: t.absent, active: 'bg-[#DC2626] text-white border-[#DC2626]' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        disabled={markingId !== null}
                        onClick={() => void handleMarkAttendance(member, st.id)}
                        className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          todayStatus === st.id
                            ? st.active
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Earned vs Peshgi Metrics */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <span className="text-slate-500 block text-[11px]">Earned ({monthPrefix})</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatRs(summary.earnedSalary)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-slate-50 px-3 py-2">
                    <span className="text-slate-500 block text-[11px]">Open Peshgi</span>
                    <span className="font-bold text-[#DC2626] tabular-nums">
                      {formatRs(openPeshgiTotal)}
                    </span>
                  </div>
                </div>

                {/* Open Peshgi Inline Items (with delete if mistyped) */}
                {openPeshgiList.length > 0 && (
                  <div className="space-y-1">
                    {openPeshgiList.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between text-[11px] text-slate-500 px-1"
                      >
                        <span className="truncate">
                          Peshgi · {formatShortDate(p.dateKey)} ({paymentModeLabel(p.paymentMethod, lang)})
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-bold text-[#DC2626] tabular-nums">
                            {formatRs(p.amount)}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await deletePeshgiAdvance(p.id);
                              await onRefresh();
                            }}
                            className="p-1 text-slate-300 hover:text-[#DC2626]"
                            aria-label="Delete peshgi"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Action Buttons: Give Peshgi & Pay Salary (Auto-Sync Cashbook) */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => openActionModal('peshgi', member)}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    <Wallet className="h-4 w-4 text-[#DC2626]" />
                    {t.givePeshgi}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openActionModal(
                        'salary',
                        member,
                        summary.earnedSalary > 0 ? summary.earnedSalary : member.sharePercentOrSalary
                      )
                    }
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 py-2 text-xs font-bold text-white hover:bg-green-700"
                  >
                    <Banknote className="h-4 w-4" />
                    {t.paySalary}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Salary History */}
      {recentStaffPayouts.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-100 px-4 py-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Recent Salary Payments (Auto-Synced to Cashbook)
            </h4>
          </div>
          <div className="divide-y divide-slate-100">
            {recentStaffPayouts.map((ep) => (
              <div key={ep.id} className="flex items-center justify-between gap-2 px-4 py-3 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">{ep.personName}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {formatShortDate(ep.dateKey)} · {paymentModeLabel(ep.paymentMethod, lang)}
                    {ep.note ? ` · ${ep.note}` : ''}
                  </p>
                </div>
                <span className="shrink-0 font-extrabold text-[#DC2626] tabular-nums">
                  {formatRs(ep.amount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Staff Modal */}
      {showAddStaff && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleCreateStaff}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-extrabold text-slate-900">{t.addStaff}</h4>
              <button
                type="button"
                onClick={() => setShowAddStaff(false)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {staffErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{staffErr}</div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="e.g. Bilal Rider / Chotu Helper"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Pay Cycle</label>
                <select
                  value={staffCycle}
                  onChange={(e) => setStaffCycle(e.target.value as StaffPayCycle)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm"
                >
                  <option value="monthly">Monthly</option>
                  <option value="weekly">Weekly</option>
                  <option value="daily">Daily Wage</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Salary Rate (Rs)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  required
                  value={staffSalary}
                  onChange={(e) => setStaffSalary(e.target.value)}
                  placeholder="25000"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Phone (Optional)
              </label>
              <input
                type="tel"
                value={staffPhone}
                onChange={(e) => setStaffPhone(e.target.value)}
                placeholder="03001234567"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={savingStaff}
              className="flex w-full min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] py-3 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {savingStaff ? t.saving : t.addStaff}
            </button>
          </form>
        </div>
      )}

      {/* Peshgi / Pay Salary Modal (Auto-Syncs to Cashbook) */}
      {modalMode && activeMember && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleSaveAction}
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  {modalMode === 'peshgi' ? t.givePeshgi : t.paySalary} · {activeMember.personName}
                </h4>
                <p className="text-xs text-slate-500">
                  Automatically logs Cash Out in Cashbook ({paymentModeLabel(payMode, lang)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {actionErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs text-[#DC2626]">{actionErr}</div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {modalMode === 'peshgi' ? 'Peshgi Amount (Rs)' : 'Gross Salary Amount (Rs)'}
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                autoFocus
                value={amtInput}
                onChange={(e) => setAmtInput(e.target.value)}
                placeholder="0"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-2xl font-extrabold tabular-nums focus:border-[#16A34A] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-600 mb-1.5">Payment Mode</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PAYMENT_MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setPayMode(m.value)}
                    className={`min-h-[38px] rounded-xl border px-2 py-1.5 text-xs font-bold ${
                      payMode === m.value
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {lang === 'ur' ? m.ur : m.en}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                value={actionDate}
                onChange={(e) => setActionDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Note (optional)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={savingAction}
              className="w-full min-h-[46px] rounded-xl bg-[#16A34A] py-3 text-sm font-extrabold text-white hover:bg-green-700 disabled:opacity-60"
            >
              {savingAction ? t.saving : t.saveEntry}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
