import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Calendar,
  Check,
  FileText,
  Pencil,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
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
import { computeTeamSummaryKpis } from '../../../utils/teamLedger';
import {
  addPeshgiAdvance,
  deletePeshgiAdvance,
  deleteStaffPartner,
  payStaffSalaryWithPeshgi,
  saveStaffAttendance,
  saveStaffPartner,
} from '../../../lib/khataApi';
import { KhataPartnersSubTab } from './KhataPartnersSubTab';
import { KhataTeamLedgerView } from './KhataTeamLedgerView';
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

type TeamSubTab = 'staff' | 'attendance' | 'partners';

type SelectedLedgerRef =
  | { kind: 'partner'; personId: string }
  | { kind: 'staff'; memberId: string }
  | null;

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
  const [selectedLedger, setSelectedLedger] = useState<SelectedLedgerRef>(null);

  // Add / Edit Salaried Staff Flat Bottom Sheet (Staff & Team ONLY — Partners live under Partners & Qarz)
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [jobDesignation, setJobDesignation] = useState('');
  const [staffCycle, setStaffCycle] = useState<StaffPayCycle>('monthly');
  const [staffSalary, setStaffSalary] = useState('');
  const [advanceLimit, setAdvanceLimit] = useState('');
  const [joiningDate, setJoiningDate] = useState(today);
  const [memberNotes, setMemberNotes] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);
  const [staffErr, setStaffErr] = useState('');

  // Inline destructive confirmations + error banner
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<string | null>(null);
  const [deletingStaffId, setDeletingStaffId] = useState<string | null>(null);
  const [confirmDeletePeshgiId, setConfirmDeletePeshgiId] = useState<string | null>(null);
  const [deletingPeshgiId, setDeletingPeshgiId] = useState<string | null>(null);
  const [actionToastError, setActionToastError] = useState('');

  // Staff Advance / Pay Salary Flat Bottom Sheet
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
  const partnerAccounts = workspace?.partnerAccounts ?? [];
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

      return {
        member,
        todayStatus: todayRec?.status || null,
        openPeshgiTotal,
        openPeshgiList,
        summary,
      };
    });
  }, [employees, peshgiAdvances, attendanceRecords, attendanceDate, monthPrefix, equityPayouts]);

  // Consolidated Top 3-Col KPIs (single source of truth, zero double-counting)
  const teamKpis = useMemo(
    () => computeTeamSummaryKpis(partnerAccounts, staffCards),
    [partnerAccounts, staffCards]
  );

  // Resolve full-page Ledger target live from latest state
  const resolvedPartnerAccount = useMemo(() => {
    if (selectedLedger?.kind !== 'partner') return null;
    return partnerAccounts.find((p) => p.personId === selectedLedger.personId) ?? null;
  }, [partnerAccounts, selectedLedger]);

  const resolvedStaffCard = useMemo(() => {
    if (selectedLedger?.kind !== 'staff') return null;
    return staffCards.find((c) => c.member.id === selectedLedger.memberId) ?? null;
  }, [staffCards, selectedLedger]);

  if (resolvedPartnerAccount) {
    return (
      <KhataTeamLedgerView
        target={{ kind: 'partner', account: resolvedPartnerAccount }}
        onBack={() => setSelectedLedger(null)}
        onSaved={onRefresh}
      />
    );
  }

  if (resolvedStaffCard) {
    return (
      <KhataTeamLedgerView
        target={{
          kind: 'staff',
          member: resolvedStaffCard.member,
          openPeshgiTotal: resolvedStaffCard.openPeshgiTotal,
          earnedSalary: resolvedStaffCard.summary.earnedSalary,
          salaryAlreadyPaid: resolvedStaffCard.summary.salaryAlreadyPaid,
          netPayable: resolvedStaffCard.summary.netPayable,
          peshgiAdvances,
          equityPayouts,
        }}
        onBack={() => setSelectedLedger(null)}
        onSaved={onRefresh}
      />
    );
  }

  const openAddStaffSheet = () => {
    setEditingStaffId(null);
    setStaffName('');
    setStaffPhone('');
    setJobDesignation('');
    setStaffCycle('monthly');
    setStaffSalary('');
    setAdvanceLimit('');
    setJoiningDate(today);
    setMemberNotes('');
    setStaffErr('');
    setShowAddStaff(true);
  };

  const openEditStaff = (member: StaffPartner) => {
    setEditingStaffId(member.id);
    setStaffName(member.personName);
    setStaffPhone(member.phone || '');
    setJobDesignation('');
    setStaffCycle(member.payCycle || 'monthly');
    setStaffSalary(String(Math.round(member.sharePercentOrSalary)));
    setAdvanceLimit('');
    setJoiningDate(today);
    setMemberNotes('');
    setStaffErr('');
    setShowAddStaff(true);
  };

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
      setActionToastError(err instanceof Error ? err.message : 'Failed to delete advance.');
    } finally {
      setDeletingPeshgiId(null);
    }
  };

  const handleCreateStaff = async () => {
    if (!staffName.trim()) {
      setStaffErr('Full name is required.');
      return;
    }
    const sal = Math.round(Number(staffSalary));
    if (!Number.isFinite(sal) || sal <= 0) {
      setStaffErr('Enter a positive salary amount.');
      return;
    }
    setSavingStaff(true);
    setStaffErr('');
    try {
      const displayName =
        jobDesignation.trim() && !staffName.includes('/')
          ? `${staffName.trim()} / ${jobDesignation.trim()}`
          : staffName.trim();
      await saveStaffPartner({
        id: editingStaffId || undefined,
        personName: displayName,
        role: 'staff',
        payType: 'fixed_salary',
        sharePercentOrSalary: sal,
        payCycle: staffCycle,
        phone: staffPhone.trim(),
      });
      setEditingStaffId(null);
      setShowAddStaff(false);
      await onRefresh();
    } catch (err) {
      setStaffErr(err instanceof Error ? err.message : 'Failed to save staff member.');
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
          note: noteInput.trim() || 'Staff Advance',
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
      setActionErr(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div className="bg-[#F8F6F0]">
      {/* Top 3-Column KPI Strip (WEEKLY EARNED | TOTAL ADVANCE | REMAINING) */}
      <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]">
        <div className="pr-2 sm:pr-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Weekly Earned</p>
          <p className="mt-1 kpi-value text-[#1E2420]">{formatRs(teamKpis.weeklyEarned)}</p>
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-[#5B635D] truncate">
            Total Partner Shares
          </p>
        </div>
        <div className="px-2 sm:px-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Total Advance</p>
          <p className="mt-1 kpi-value text-[#A63A3A]">{formatRs(teamKpis.totalAdvance)}</p>
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-[#5B635D] truncate">
            Given This Week
          </p>
        </div>
        <div className="pl-2 sm:pl-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Remaining</p>
          <p className="mt-1 kpi-value text-[#2E7D32]">{formatRs(teamKpis.totalRemaining)}</p>
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-[#5B635D] truncate">
            Due for Settlement
          </p>
        </div>
      </div>

      {/* Zero-Dabba Flat Hairline Sub-Navigation */}
      <div
        role="tablist"
        aria-label="Team sections"
        className="flex items-center justify-between sm:justify-start gap-2 sm:gap-6 border-b border-[#E4DFD3] overflow-x-auto whitespace-nowrap no-scrollbar"
      >
        {(
          [
            { id: 'staff', label: `Staff & Team (${employees.length})` },
            { id: 'attendance', label: `Attendance (${employees.length})` },
            { id: 'partners', label: `Partners & Qarz (${partnerAccounts.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={subTab === tab.id}
            onClick={() => setSubTab(tab.id)}
            className={`shrink-0 py-3 text-[11px] sm:text-sm font-semibold whitespace-nowrap border-b-2 transition -mb-px ${
              subTab === tab.id
                ? 'border-[#2E7D32] text-[#2E7D32] font-bold'
                : 'border-transparent text-[#5B635D] hover:text-[#1E2420]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {actionToastError && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-[#F9EFEF] px-3.5 py-2.5 text-xs font-semibold text-[#A63A3A]">
          <span>{actionToastError}</span>
          <button
            type="button"
            onClick={() => setActionToastError('')}
            className="text-[#A63A3A]"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {subTab === 'partners' ? (
        <KhataPartnersSubTab
          workspace={workspace}
          onRefresh={onRefresh}
          onOpenPartnerLedger={(personId) => setSelectedLedger({ kind: 'partner', personId })}
        />
      ) : subTab === 'staff' ? (
        <div>
          {/* Salaried Staff & Team Header + Add Staff Button (Partners excluded here) */}
          <div className="flex items-center justify-between gap-3 py-4 border-b border-[#E4DFD3]">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold text-[#1E2420] tracking-tight truncate">
                Staff &amp; Team
              </h3>
              <p className="text-xs text-[#5B635D]">
                {employees.length} salaried {employees.length === 1 ? 'member' : 'members'} (riders, helpers &amp; staff)
              </p>
            </div>
            <button
              type="button"
              onClick={openAddStaffSheet}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2E7D32] hover:bg-[#256628] px-3 sm:px-3.5 py-1.5 text-xs font-bold text-[#F8F6F0] shrink-0 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Staff</span>
            </button>
          </div>

          <div className="lg:grid lg:grid-cols-2 lg:gap-x-8">
            {staffCards.map(({ member, openPeshgiTotal, summary }) => {
              const cycleText =
                member.payCycle === 'daily'
                  ? 'Daily Wage'
                  : member.payCycle === 'weekly'
                  ? 'Weekly Salary'
                  : 'Monthly Salary';
              const cycleSuffix =
                member.payCycle === 'daily' ? '/day' : member.payCycle === 'weekly' ? '/wk' : '/mo';
              const remainingUnpaid = Math.max(0, summary.earnedSalary - summary.salaryAlreadyPaid);
              const isSettled = summary.netPayable <= 0 && summary.salaryAlreadyPaid > 0;

              return (
                <div key={`staff_${member.id}`} className="py-4 space-y-2.5 border-b border-[#E4DFD3]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm sm:text-base font-bold text-[#1E2420] truncate">
                          {member.personName}
                        </p>
                        <button
                          type="button"
                          onClick={() => openEditStaff(member)}
                          aria-label={`Edit ${member.personName}`}
                          className="p-1 text-[#5B635D] hover:text-[#1E2420] shrink-0"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {confirmDeleteStaffId === member.id ? (
                          <span className="inline-flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={deletingStaffId === member.id}
                              onClick={() => void handleDeleteStaff(member.id)}
                              className="rounded bg-[#A63A3A] px-2 py-0.5 text-[11px] font-bold text-[#F8F6F0]"
                            >
                              {deletingStaffId === member.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStaffId(null)}
                              className="rounded border border-[#E4DFD3] px-2 py-0.5 text-[11px] text-[#5B635D]"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteStaffId(member.id)}
                            aria-label={`Delete ${member.personName}`}
                            className="p-1 text-[#5B635D] hover:text-[#A63A3A] shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-[#5B635D] tabular-nums truncate">
                        {cycleText} · {formatRs(member.sharePercentOrSalary)}
                        {cycleSuffix}
                        {member.phone ? ` · ${member.phone}` : ''}
                      </p>
                    </div>

                    <div className="text-right shrink-0 whitespace-nowrap">
                      <p className="text-sm sm:text-base font-extrabold text-[#1E2420] tabular-nums">
                        {isSettled
                          ? `Paid: ${formatRs(summary.salaryAlreadyPaid)}`
                          : formatRs(Math.abs(summary.netPayable))}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#5B635D] tabular-nums">
                        {isSettled
                          ? 'Rs 0 Balance (Settled)'
                          : openPeshgiTotal > 0
                          ? `${formatRs(openPeshgiTotal)} Adv · Payable`
                          : 'Net Payable'}
                      </p>
                    </div>
                  </div>

                  {/* Inline Salaried Staff Actions */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() =>
                        openActionModal(
                          'salary',
                          member,
                          remainingUnpaid > 0
                            ? remainingUnpaid
                            : summary.earnedSalary > 0
                            ? 0
                            : member.sharePercentOrSalary
                        )
                      }
                      className="inline-flex items-center gap-1 text-[#2E7D32] hover:text-[#256628] whitespace-nowrap"
                    >
                      <Banknote className="h-3.5 w-3.5" />
                      <span>Pay Salary</span>
                    </button>
                    <span className="text-[#5B635D]" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => openActionModal('peshgi', member)}
                      className="inline-flex items-center gap-1 text-[#1E2420] hover:text-[#1E2420] whitespace-nowrap"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      <span>Advance</span>
                    </button>
                    <span className="text-[#5B635D]" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedLedger({ kind: 'staff', memberId: member.id })}
                      className="inline-flex items-center gap-1 text-[#5B635D] hover:text-[#1E2420] whitespace-nowrap"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#5B635D]" />
                      <span>View Ledger</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {employees.length === 0 && (
              <div className="lg:col-span-2 py-10 text-center text-sm text-[#5B635D]">
                No salaried staff members added yet. Equity partners are managed under Partners &amp; Qarz.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Attendance & Payroll View */
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2.5 py-3 border-b border-[#E4DFD3]">
            <label className="inline-flex min-h-[36px] items-center gap-2 text-xs font-semibold text-[#5B635D]">
              <Calendar className="h-4 w-4 text-[#2E7D32]" />
              <span>Attendance Date:</span>
              <input
                type="date"
                value={attendanceDate}
                onChange={(e) => setAttendanceDate(e.target.value)}
                className="bg-transparent font-bold text-[#1E2420] focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={openAddStaffSheet}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2E7D32] hover:bg-[#256628] px-3.5 py-1.5 text-xs font-bold text-[#F8F6F0] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Staff</span>
            </button>
          </div>

          {staffCards.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#5B635D]">
              No salaried staff members added yet.
            </div>
          ) : (
            <div className="lg:grid lg:grid-cols-2 lg:gap-x-8">
              {staffCards.map(({ member, todayStatus, openPeshgiTotal, openPeshgiList, summary }) => (
                <div key={member.id} className="py-4 space-y-3 border-b border-[#E4DFD3]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1E2420] truncate">{member.personName}</p>
                      <p className="text-xs text-[#5B635D] tabular-nums">
                        {formatShortDate(attendanceDate)} · {summary.effectiveDays}d logged · Earned{' '}
                        {formatRs(summary.earnedSalary)} · Paid {formatRs(summary.salaryAlreadyPaid)} ·
                        Advance {formatRs(openPeshgiTotal)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'present', label: 'Present', active: 'bg-[#2E7D32] text-[#F8F6F0] border-[#2E7D32]' },
                        { id: 'half_day', label: 'Half Day', active: 'bg-[#1E2420] text-[#F8F6F0] border-[#1E2420]' },
                        { id: 'absent', label: 'Absent', active: 'bg-[#A63A3A] text-[#F8F6F0] border-[#A63A3A]' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        disabled={markingId !== null}
                        onClick={() => void handleMarkAttendance(member, st.id)}
                        className={`min-h-[34px] rounded-full border px-3.5 py-1 text-xs font-bold transition whitespace-nowrap ${
                          todayStatus === st.id
                            ? st.active
                            : 'border-[#E4DFD3] text-[#5B635D] hover:border-[#CFC8B8]'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  {openPeshgiList.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-[#E4DFD3]">
                      {openPeshgiList.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between text-[11px] text-[#5B635D]"
                        >
                          <span className="truncate">
                            Advance · {formatShortDate(p.dateKey)} ({getPaymentMethodLabel(p.paymentMethod)})
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold text-[#A63A3A] tabular-nums">
                              {formatRs(p.amount)}
                            </span>
                            {confirmDeletePeshgiId === p.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingPeshgiId === p.id}
                                  onClick={() => void handleDeletePeshgi(p.id)}
                                  className="rounded bg-[#A63A3A] px-2 py-0.5 text-[10px] font-bold text-[#F8F6F0]"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePeshgiId(null)}
                                  className="rounded border border-[#E4DFD3] px-1.5 py-0.5 text-[10px] text-[#5B635D]"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePeshgiId(p.id)}
                                className="p-0.5 text-[#5B635D] hover:text-[#A63A3A]"
                                aria-label={`Delete advance for ${member.personName}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Salaried Staff Flat Bottom Sheet */}
      <FlatBottomSheet
        open={showAddStaff}
        title={editingStaffId ? 'Edit Staff Member' : 'Add Staff Member'}
        onClose={() => {
          setEditingStaffId(null);
          setShowAddStaff(false);
        }}
        onSubmit={handleCreateStaff}
        submitLabel={editingStaffId ? 'Save Changes' : '+ Add Staff'}
        helperNote="Salaried staff member will be added immediately to Staff & Team."
        saving={savingStaff}
      >
        <div className="space-y-4">
          {staffErr && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {staffErr}
            </div>
          )}

          <div>
            <label className="flat-label">Full Name *</label>
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="e.g. Bilal Ahmed, Kamran Ali"
              className="flat-input"
            />
          </div>

          <div>
            <label className="flat-label">Phone Number</label>
            <input
              type="tel"
              value={staffPhone}
              onChange={(e) => setStaffPhone(e.target.value)}
              placeholder="e.g. 0301-4567890"
              className="flat-input tabular-nums"
            />
          </div>

          <div>
            <label className="flat-label">Job Role / Designation</label>
            <input
              type="text"
              value={jobDesignation}
              onChange={(e) => setJobDesignation(e.target.value)}
              placeholder="e.g. Delivery Rider, Shop Helper, Mandi Purchaser"
              className="flat-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label className="flat-label">Salary Amount (Rs) *</label>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                value={staffSalary}
                onChange={(e) => setStaffSalary(e.target.value)}
                placeholder="e.g. 20,000"
                className="flat-input tabular-nums"
              />
            </div>
            <div>
              <label className="flat-label">Payment Cycle *</label>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {(
                  [
                    { id: 'monthly', label: 'Monthly' },
                    { id: 'weekly', label: 'Weekly' },
                    { id: 'daily', label: 'Daily' },
                  ] as const
                ).map((c) => {
                  const active = staffCycle === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setStaffCycle(c.id)}
                      className={`inline-flex items-center gap-1 min-h-[34px] rounded-full px-3 py-1 text-xs font-bold transition ${
                        active
                          ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                          : 'border border-[#E4DFD3] text-[#5B635D]'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      <span>{c.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <label className="flat-label">Advance Limit (Rs) - Optional</label>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={advanceLimit}
              onChange={(e) => setAdvanceLimit(e.target.value)}
              placeholder="e.g. 5,000 (maximum advance allowed)"
              className="flat-input tabular-nums"
            />
          </div>

          <div>
            <label className="flat-label">Joining Date</label>
            <input
              type="date"
              value={joiningDate}
              onChange={(e) => setJoiningDate(e.target.value)}
              className="flat-input"
            />
          </div>

          <div>
            <label className="flat-label">Notes / Remarks (Optional)</label>
            <input
              type="text"
              value={memberNotes}
              onChange={(e) => setMemberNotes(e.target.value)}
              placeholder="e.g. Bike delivery rider, Sunday off"
              className="flat-input"
            />
          </div>
        </div>
      </FlatBottomSheet>

      {/* Staff Advance / Pay Salary Flat Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean(modalMode && activeMember)}
        title={
          modalMode === 'peshgi'
            ? `Give Advance · ${activeMember?.personName ?? ''}`
            : `Pay Salary · ${activeMember?.personName ?? ''}`
        }
        subtitle={`Deducts from ${payMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'} & syncs to Daily Khata`}
        onClose={() => {
          setModalMode(null);
          setActiveMember(null);
        }}
        onSubmit={handleSaveAction}
        submitLabel="Save Entry"
        submitTone={modalMode === 'peshgi' ? 'crimson' : 'green'}
        saving={savingAction}
      >
        <div className="space-y-4">
          {actionErr && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {actionErr}
            </div>
          )}

          <div>
            <label className="flat-label">Amount (Rs) *</label>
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
            <label className="flat-label">Paid From *</label>
            <div className="flex flex-wrap gap-2 mt-1.5">
              {PAYMENT_MODES.map((m) => {
                const active = payMode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setPayMode(m.value)}
                    className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-full px-4 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="flat-label">Date</label>
              <input
                type="date"
                value={actionDate}
                onChange={(e) => setActionDate(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="flat-label">Note (Optional)</label>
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
