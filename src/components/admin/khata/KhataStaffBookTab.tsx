import React, { useMemo, useState } from 'react';
import { Banknote, Calendar, Pencil, Plus, Trash2, UserPlus, Wallet, X } from 'lucide-react';
import type {
  EquityPayout,
  PaymentChannel,
  PeshgiAdvance,
  StaffAttendance,
  StaffAttendanceStatus,
  StaffPartner,
  StaffPayCycle,
  TijoriWorkspaceSnapshot,
} from '../../../types';
import { calculateStaffEarnedSummary, getTodayDateKey } from '../../../utils/calculations';
import { formatRs, formatShortDate, getPaymentMethodLabel } from '../../../utils/labels';
import {
  addPeshgiAdvance,
  deletePeshgiAdvance,
  deleteStaffPartner,
  payStaffSalaryWithPeshgi,
  saveStaffAttendance,
  saveStaffPartner,
} from '../../../lib/apiService';
import { KhataPartnersSubTab } from './KhataPartnersSubTab';
import { FlatBottomSheet } from '../../ui/FlatBottomSheet';

interface KhataStaffBookTabProps {
  staffMembers: StaffPartner[];
  peshgiAdvances: PeshgiAdvance[];
  equityPayouts: EquityPayout[];
  attendanceRecords: StaffAttendance[];
  workspace: TijoriWorkspaceSnapshot | null;
  onRefresh: () => Promise<void>;
}

const PAYMENT_MODES: { value: PaymentChannel; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank', label: 'Bank' },
];

type TeamSubTab = 'staff' | 'partners';

export const KhataStaffBookTab: React.FC<KhataStaffBookTabProps> = ({
  staffMembers,
  peshgiAdvances,
  equityPayouts,
  attendanceRecords,
  workspace,
  onRefresh,
}) => {
  const today = getTodayDateKey();
  const [subTab, setSubTab] = useState<TeamSubTab>('staff');
  const [attendanceDate, setAttendanceDate] = useState(today);
  const [markingId, setMarkingId] = useState<string | null>(null);

  // Add / Edit Team Member (Staff or Partner) Modal (Pages 13-14)
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [memberRole, setMemberRole] = useState<'staff' | 'partner'>('staff');
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffCycle, setStaffCycle] = useState<StaffPayCycle>('monthly');
  const [staffSalary, setStaffSalary] = useState('');
  const [partnerSharePct, setPartnerSharePct] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);
  const [staffErr, setStaffErr] = useState('');

  // Inline destructive confirmations + error banner
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<string | null>(null);
  const [deletingStaffId, setDeletingStaffId] = useState<string | null>(null);
  const [confirmDeletePeshgiId, setConfirmDeletePeshgiId] = useState<string | null>(null);
  const [deletingPeshgiId, setDeletingPeshgiId] = useState<string | null>(null);
  const [actionToastError, setActionToastError] = useState('');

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

      const salaryAlreadyPaid = equityPayouts
        .filter(
          (ep) =>
            ep.payoutType === 'salary' &&
            ep.dateKey.startsWith(monthPrefix) &&
            (ep.personId === member.id ||
              ep.personName.trim().toLowerCase() === member.personName.trim().toLowerCase())
        )
        .reduce((s, ep) => s + Math.round(ep.amount), 0);

      const summary = calculateStaffEarnedSummary({
        salaryRate: member.sharePercentOrSalary,
        payCycle: member.payCycle || 'monthly',
        presentDays,
        halfDays,
        totalPeshgiTaken: openPeshgiTotal,
        salaryAlreadyPaid,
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
    setActionToastError('');
    try {
      await saveStaffAttendance({
        personId: member.id,
        personName: member.personName,
        dateKey: attendanceDate,
        status,
      });
      await onRefresh();
    } catch (err) {
      setActionToastError(err instanceof Error ? err.message : 'Failed to update attendance.');
    } finally {
      setMarkingId(null);
    }
  };

  const openEditStaff = (member: StaffPartner) => {
    setEditingStaffId(member.id);
    setStaffName(member.personName);
    setStaffPhone(member.phone || '');
    setStaffCycle(member.payCycle || 'monthly');
    setStaffSalary(String(Math.round(member.sharePercentOrSalary)));
    setStaffErr('');
    setShowAddStaff(true);
  };

  const handleDeleteStaff = async (id: string) => {
    setDeletingStaffId(id);
    setActionToastError('');
    try {
      await deleteStaffPartner(id);
      setConfirmDeleteStaffId(null);
      await onRefresh();
    } catch (err) {
      setActionToastError(err instanceof Error ? err.message : 'Failed to delete staff member.');
    } finally {
      setDeletingStaffId(null);
    }
  };

  const handleDeletePeshgi = async (id: string) => {
    setDeletingPeshgiId(id);
    setActionToastError('');
    try {
      await deletePeshgiAdvance(id);
      setConfirmDeletePeshgiId(null);
      await onRefresh();
    } catch (err) {
      setActionToastError(err instanceof Error ? err.message : 'Failed to delete peshgi advance.');
    } finally {
      setDeletingPeshgiId(null);
    }
  };

  const handleCreateStaff = async () => {
    if (!staffName.trim()) {
      setStaffErr('Full name is required.');
      return;
    }
    setSavingStaff(true);
    setStaffErr('');
    try {
      if (memberRole === 'partner' && !editingStaffId) {
        const share = Number(partnerSharePct);
        if (!Number.isFinite(share) || share <= 0 || share > 100) {
          setStaffErr('Enter a valid profit share percentage (1–100%).');
          setSavingStaff(false);
          return;
        }
        await saveStaffPartner({
          personName: staffName.trim(),
          role: 'partner',
          payType: 'profit_share',
          sharePercentOrSalary: share,
          phone: staffPhone.trim(),
        });
        setSubTab('partners');
      } else {
        const sal = Math.round(Number(staffSalary));
        if (!Number.isFinite(sal) || sal <= 0) {
          setStaffErr('Enter a name and positive salary amount.');
          setSavingStaff(false);
          return;
        }
        await saveStaffPartner({
          id: editingStaffId || undefined,
          personName: staffName.trim(),
          role: 'staff',
          payType: 'fixed_salary',
          sharePercentOrSalary: sal,
          payCycle: staffCycle,
          phone: staffPhone.trim(),
        });
      }
      setEditingStaffId(null);
      setStaffName('');
      setStaffPhone('');
      setStaffSalary('');
      setPartnerSharePct('');
      setShowAddStaff(false);
      await onRefresh();
    } catch (err) {
      setStaffErr(err instanceof Error ? err.message : 'Failed to save team member.');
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

  const handleSaveAction = async () => {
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
          note: noteInput.trim() || 'Staff Peshgi Advance',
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

  const partnerCount = workspace?.partnerAccounts?.length ?? 0;

  return (
    <div className="bg-white">
      {/* Flat 2-Way Segmented Sub-Tab Toggle: Staff & Riders | Partners & Me */}
      <div className="px-4 sm:px-6 py-3 border-b border-gray-100">
        <div
          role="tablist"
          aria-label="Team sections"
          className="grid grid-cols-2 rounded-lg bg-gray-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'staff'}
            onClick={() => setSubTab('staff')}
            className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-bold transition ${
              subTab === 'staff'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Staff &amp; Riders ({employees.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'partners'}
            onClick={() => setSubTab('partners')}
            className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-bold transition ${
              subTab === 'partners'
                ? 'bg-white text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Partners &amp; Me ({partnerCount})
          </button>
        </div>
      </div>

      {subTab === 'partners' ? (
        <KhataPartnersSubTab workspace={workspace} onRefresh={onRefresh} />
      ) : (
        <div>
          {/* Flat 2-Column Summary Strip */}
          <div className="grid grid-cols-2 divide-x divide-gray-100 border-b border-gray-100">
            <div className="px-4 sm:px-6 py-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Net Payable Salary
              </p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-[#DC2626] tabular-nums">
                {formatRs(totalNetPayable)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {employees.length} {employees.length === 1 ? 'staff member' : 'staff members'}
              </p>
            </div>

            <div className="px-4 sm:px-6 py-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Open Staff Peshgi
              </p>
              <p className="mt-1 text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums">
                {formatRs(totalOpenPeshgi)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">Auto-deducted on payday</p>
            </div>
          </div>

          {actionToastError && (
            <div className="mx-4 sm:mx-6 mt-3 flex items-center justify-between gap-2 rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]">
              <span>{actionToastError}</span>
              <button
                type="button"
                onClick={() => setActionToastError('')}
                className="text-red-500 hover:text-red-700"
                aria-label="Dismiss error"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Attendance Date Selector + Add Staff Button */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 py-3 border-b border-gray-100">
            <label className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
              <Calendar className="h-4 w-4 text-[#16A34A]" />
              <span>Attendance:</span>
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
                setEditingStaffId(null);
                setStaffName('');
                setStaffPhone('');
                setStaffCycle('monthly');
                setStaffSalary('');
                setShowAddStaff(true);
                setStaffErr('');
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <UserPlus className="h-4 w-4" />
              Add Staff / Rider
            </button>
          </div>

          {/* Flat Hairline-Divided Staff Rows */}
          {staffCards.length === 0 ? (
            <div className="px-4 sm:px-6 py-10 text-center">
              <p className="text-sm font-semibold text-slate-700">No staff or riders added yet</p>
              <p className="mt-1 text-xs text-slate-400">
                Add staff members to track daily attendance, Peshgi advances, and auto-synced salaries.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {staffCards.map(({ member, todayStatus, openPeshgiTotal, openPeshgiList, summary }) => {
                const cycleLabel =
                  member.payCycle === 'daily'
                    ? '/day'
                    : member.payCycle === 'weekly'
                    ? '/week'
                    : '/month';
                return (
                  <div key={member.id} className="px-4 sm:px-6 py-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h4 className="truncate text-sm sm:text-base font-extrabold text-slate-900">
                            {member.personName}
                          </h4>
                          <button
                            type="button"
                            onClick={() => openEditStaff(member)}
                            aria-label={`Edit ${member.personName}`}
                            className="p-1 rounded text-slate-400 hover:bg-gray-100 hover:text-slate-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeleteStaffId === member.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingStaffId === member.id}
                                onClick={() => void handleDeleteStaff(member.id)}
                                className="rounded bg-[#DC2626] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                              >
                                {deletingStaffId === member.id ? '...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStaffId(null)}
                                className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-gray-200"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStaffId(member.id)}
                              aria-label={`Delete ${member.personName}`}
                              className="p-1 rounded text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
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
                          {summary.netPayable >= 0 ? 'Net Payable' : 'Advance Balance'}
                        </p>
                      </div>
                    </div>

                    {/* 1-Tap Attendance Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 py-1">
                      <span className="text-[11px] font-semibold text-slate-500">
                        {formatShortDate(attendanceDate)} ·{' '}
                        <strong className="text-slate-800">{summary.effectiveDays}d</strong> logged
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(
                          [
                            { id: 'present', label: 'Present', active: 'bg-[#16A34A] text-white' },
                            { id: 'half_day', label: 'Half Day', active: 'bg-amber-500 text-white' },
                            { id: 'absent', label: 'Absent', active: 'bg-[#DC2626] text-white' },
                          ] as const
                        ).map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            disabled={markingId !== null}
                            onClick={() => void handleMarkAttendance(member, st.id)}
                            className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                              todayStatus === st.id
                                ? st.active
                                : 'bg-gray-100 text-slate-600 hover:bg-gray-200'
                            }`}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Earned vs Paid vs Peshgi Inline Strip */}
                    <div className="grid grid-cols-3 divide-x divide-gray-100 rounded-lg bg-gray-50/70 py-2 text-xs">
                      <div className="px-3">
                        <span className="text-slate-500 block text-[11px]">Earned ({monthPrefix})</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {formatRs(summary.earnedSalary)}
                        </span>
                      </div>
                      <div className="px-3">
                        <span className="text-slate-500 block text-[11px]">Already Paid</span>
                        <span className="font-bold text-[#16A34A] tabular-nums">
                          {formatRs(summary.salaryAlreadyPaid)}
                        </span>
                      </div>
                      <div className="px-3">
                        <span className="text-slate-500 block text-[11px]">Open Peshgi</span>
                        <span className="font-bold text-[#DC2626] tabular-nums">
                          {formatRs(openPeshgiTotal)}
                        </span>
                      </div>
                    </div>

                    {openPeshgiList.length > 0 && (
                      <div className="space-y-1 pt-0.5">
                        {openPeshgiList.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between text-[11px] text-slate-500"
                          >
                            <span className="truncate">
                              Peshgi · {formatShortDate(p.dateKey)} ({getPaymentMethodLabel(p.paymentMethod)})
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-bold text-[#DC2626] tabular-nums">
                                {formatRs(p.amount)}
                              </span>
                              {confirmDeletePeshgiId === p.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={deletingPeshgiId === p.id}
                                    onClick={() => void handleDeletePeshgi(p.id)}
                                    className="rounded bg-[#DC2626] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                                  >
                                    {deletingPeshgiId === p.id ? '...' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePeshgiId(null)}
                                    className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-gray-200"
                                  >
                                    Cancel
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePeshgiId(p.id)}
                                  className="p-1 text-slate-400 hover:text-[#DC2626]"
                                  aria-label={`Delete peshgi for ${member.personName}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Give Peshgi & Pay Salary */}
                    <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => openActionModal('peshgi', member)}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-gray-200"
                      >
                        <Wallet className="h-4 w-4 text-[#DC2626]" />
                        Give Peshgi
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const remainingUnpaid = Math.max(
                            0,
                            summary.earnedSalary - summary.salaryAlreadyPaid
                          );
                          openActionModal(
                            'salary',
                            member,
                            remainingUnpaid > 0
                              ? remainingUnpaid
                              : summary.earnedSalary > 0
                              ? 0
                              : member.sharePercentOrSalary
                          );
                        }}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#16A34A] px-3 py-2 text-xs font-bold text-white hover:bg-green-700"
                      >
                        <Banknote className="h-4 w-4" />
                        Pay Salary
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Recent Salary History */}
          {recentStaffPayouts.length > 0 && (
            <>
              <div className="h-1.5 bg-gray-100" />
              <div className="border-b border-gray-100 px-4 sm:px-6 py-3">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Recent Salary Payments (Auto-Synced to Daily Activity)
                </h4>
              </div>
              <div className="divide-y divide-gray-100">
                {recentStaffPayouts.map((ep) => (
                  <div key={ep.id} className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">{ep.personName}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {formatShortDate(ep.dateKey)} · {getPaymentMethodLabel(ep.paymentMethod)}
                        {ep.note ? ` · ${ep.note}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 font-extrabold text-[#DC2626] tabular-nums">
                      {formatRs(ep.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Add / Edit Team Member / Partner Flat Bottom Sheet (Pages 13-14) */}
      <FlatBottomSheet
        open={showAddStaff}
        title={editingStaffId ? 'Edit Team Member' : 'Add Team Member / Partner'}
        onClose={() => {
          setEditingStaffId(null);
          setShowAddStaff(false);
        }}
        onSubmit={handleCreateStaff}
        submitLabel={
          editingStaffId
            ? 'Save Changes'
            : memberRole === 'partner'
            ? 'Add Partner'
            : 'Add Staff Member'
        }
        saving={savingStaff}
      >
        <div className="space-y-4">
          {staffErr && (
            <div className="border-l-2 border-[#C62828] pl-3 py-1 text-xs font-semibold text-[#C62828]">
              {staffErr}
            </div>
          )}

          {!editingStaffId && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-2">
                Role Type
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMemberRole('staff')}
                  className={`min-h-[38px] rounded-full text-xs font-bold transition ${
                    memberRole === 'staff'
                      ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]'
                      : 'border border-[#E5E7EB] text-gray-600'
                  }`}
                >
                  Staff / Employee
                </button>
                <button
                  type="button"
                  onClick={() => setMemberRole('partner')}
                  className={`min-h-[38px] rounded-full text-xs font-bold transition ${
                    memberRole === 'partner'
                      ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]'
                      : 'border border-[#E5E7EB] text-gray-600'
                  }`}
                >
                  Partner (Shareholder)
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Full Name *
            </label>
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder={
                memberRole === 'partner' ? 'e.g. Tariq Mahmood' : 'e.g. Bilal Rider / Shop Helper'
              }
              className="flat-input"
            />
          </div>

          {memberRole === 'partner' && !editingStaffId ? (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Profit Share (%) *
              </label>
              <input
                type="number"
                inputMode="decimal"
                min={1}
                max={100}
                step="any"
                required
                value={partnerSharePct}
                onChange={(e) => setPartnerSharePct(e.target.value)}
                placeholder="e.g. 20"
                className="flat-input tabular-nums"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                  Payment Cycle
                </label>
                <select
                  value={staffCycle}
                  onChange={(e) => setStaffCycle(e.target.value as StaffPayCycle)}
                  className="flat-input"
                >
                  <option value="monthly">Monthly</option>
                  <option value="weekly">Weekly</option>
                  <option value="daily">Daily Wage</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                  Salary Rate (Rs) *
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  required
                  value={staffSalary}
                  onChange={(e) => setStaffSalary(e.target.value)}
                  placeholder="25000"
                  className="flat-input tabular-nums"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Phone (Optional)
            </label>
            <input
              type="tel"
              value={staffPhone}
              onChange={(e) => setStaffPhone(e.target.value)}
              placeholder="03001234567"
              className="flat-input tabular-nums"
            />
          </div>
        </div>
      </FlatBottomSheet>

      {/* Peshgi / Pay Salary Flat Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean(modalMode && activeMember)}
        title={
          modalMode === 'peshgi'
            ? `Give Advance · ${activeMember?.personName ?? ''}`
            : `Pay Salary · ${activeMember?.personName ?? ''}`
        }
        subtitle={`Deducts from ${payMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'} & syncs to Daily Khata`}
        onClose={() => setModalMode(null)}
        onSubmit={handleSaveAction}
        submitLabel="Save Entry"
        saving={savingAction}
      >
        <div className="space-y-4">
          {actionErr && (
            <div className="border-l-2 border-[#C62828] pl-3 py-1 text-xs font-semibold text-[#C62828]">
              {actionErr}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              {modalMode === 'peshgi' ? 'Advance Amount (Rs) *' : 'Gross Salary Amount (Rs) *'}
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
              className="flat-input text-2xl font-extrabold tabular-nums"
            />
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-2">
              Paid From
            </p>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setPayMode(m.value)}
                  className={`min-h-[38px] rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    payMode === m.value
                      ? 'bg-[#E8F5EE] text-[#0D6E3E] border border-[#0D6E3E]'
                      : 'border border-[#E5E7EB] text-gray-600'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Date
              </label>
              <input
                type="date"
                value={actionDate}
                onChange={(e) => setActionDate(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Note (Optional)
              </label>
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Optional note..."
                className="flat-input"
              />
            </div>
          </div>
        </div>
      </FlatBottomSheet>
    </div>
  );
};
