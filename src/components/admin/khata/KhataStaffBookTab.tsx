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
  PartnerAccountSummary,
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
  createCapitalTransaction,
  createPartnerWithdrawal,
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

type TeamSubTab = 'overview' | 'attendance' | 'qarz';

export const KhataStaffBookTab: React.FC<KhataStaffBookTabProps> = ({
  staffMembers,
  peshgiAdvances,
  equityPayouts,
  attendanceRecords,
  workspace,
  onRefresh,
}) => {
  const today = getTodayDateKey();
  const [subTab, setSubTab] = useState<TeamSubTab>('overview');
  const [attendanceDate, setAttendanceDate] = useState(today);
  const [markingId, setMarkingId] = useState<string | null>(null);

  // Add / Edit Team Member / Partner Flat Bottom Sheet (Pages 13-14)
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [memberRole, setMemberRole] = useState<'partner' | 'staff'>('partner');
  const [staffName, setStaffName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [jobDesignation, setJobDesignation] = useState('');
  const [staffCycle, setStaffCycle] = useState<StaffPayCycle>('monthly');
  const [staffSalary, setStaffSalary] = useState('');
  const [partnerSharePct, setPartnerSharePct] = useState('');
  const [initialCapital, setInitialCapital] = useState('');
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

  // Staff Peshgi / Salary Modal
  const [modalMode, setModalMode] = useState<'peshgi' | 'salary' | null>(null);
  const [activeMember, setActiveMember] = useState<StaffPartner | null>(null);
  const [amtInput, setAmtInput] = useState('');
  const [payMode, setPayMode] = useState<PaymentChannel>('cash');
  const [noteInput, setNoteInput] = useState('');
  const [actionDate, setActionDate] = useState(today);
  const [savingAction, setSavingAction] = useState(false);
  const [actionErr, setActionErr] = useState('');

  // Partner Quick Advance / Pay Share / Ledger Sheets (Page 12 inline actions)
  const [partnerAction, setPartnerAction] = useState<{
    mode: 'advance' | 'pay_share';
    account: PartnerAccountSummary;
  } | null>(null);
  const [partnerLedgerId, setPartnerLedgerId] = useState<string | null>(null);
  const [staffLedgerMember, setStaffLedgerMember] = useState<StaffPartner | null>(null);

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

      const allMemberPayouts = equityPayouts.filter(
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
        allMemberPayouts,
      };
    });
  }, [employees, peshgiAdvances, attendanceRecords, attendanceDate, monthPrefix, equityPayouts]);

  // Page 12 Top 3-Col KPI numbers
  const totalPartnerWeeklyEarned = useMemo(
    () => partnerAccounts.reduce((s, a) => s + Math.max(0, Math.round(a.weeklyProfitShare)), 0),
    [partnerAccounts]
  );
  const totalAdvancesThisWeek = useMemo(() => {
    const partnerAdv = partnerAccounts.reduce(
      (s, a) => s + Math.max(0, Math.round(a.withdrawalsThisWeek)),
      0
    );
    const staffAdv = staffCards.reduce((s, c) => s + c.openPeshgiTotal, 0);
    return partnerAdv + staffAdv;
  }, [partnerAccounts, staffCards]);
  const totalRemainingToPay = useMemo(() => {
    const partnerRem = partnerAccounts.reduce(
      (s, a) => s + Math.max(0, Math.round(a.netPayableThisWeek)),
      0
    );
    const staffRem = staffCards.reduce((s, c) => s + Math.max(0, c.summary.netPayable), 0);
    return partnerRem + staffRem;
  }, [partnerAccounts, staffCards]);

  const activeLedgerPartner = useMemo(
    () => partnerAccounts.find((p) => p.personId === partnerLedgerId) ?? null,
    [partnerAccounts, partnerLedgerId]
  );

  const activeLedgerStaffCard = useMemo(
    () => (staffLedgerMember ? staffCards.find((c) => c.member.id === staffLedgerMember.id) ?? null : null),
    [staffCards, staffLedgerMember]
  );

  const openAddMemberSheet = (defaultRole: 'partner' | 'staff' = 'partner') => {
    setEditingStaffId(null);
    setMemberRole(defaultRole);
    setStaffName('');
    setStaffPhone('');
    setJobDesignation('');
    setStaffCycle('monthly');
    setStaffSalary('');
    setPartnerSharePct('');
    setInitialCapital('');
    setAdvanceLimit('');
    setJoiningDate(today);
    setMemberNotes('');
    setStaffErr('');
    setShowAddStaff(true);
  };

  const openEditStaff = (member: StaffPartner) => {
    setEditingStaffId(member.id);
    setMemberRole('staff');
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
        const saved = await saveStaffPartner({
          personName: staffName.trim(),
          role: 'partner',
          payType: 'profit_share',
          sharePercentOrSalary: share,
          phone: staffPhone.trim(),
        });
        const initCap = Math.round(Number(initialCapital) || 0);
        if (initCap > 0) {
          await createCapitalTransaction({
            personId: saved.member?.id || `partner_${Date.now()}`,
            personName: staffName.trim(),
            role: 'partner',
            txType: 'in',
            amount: initCap,
            paymentMethod: 'bank',
            dateKey: joiningDate || today,
            note: memberNotes.trim() || 'Initial Partner Capital Invested',
          });
        }
      } else {
        const sal = Math.round(Number(staffSalary));
        if (!Number.isFinite(sal) || sal <= 0) {
          setStaffErr('Enter a positive salary amount.');
          setSavingStaff(false);
          return;
        }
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
      }
      setEditingStaffId(null);
      setShowAddStaff(false);
      await onRefresh();
    } catch (err) {
      setStaffErr(err instanceof Error ? err.message : 'Failed to save team member.');
    } finally {
      setSavingStaff(false);
    }
  };

  const openActionModal = (mode: 'peshgi' | 'salary', member: StaffPartner, suggestedAmt?: number) => {
    setPartnerAction(null);
    setModalMode(mode);
    setActiveMember(member);
    setAmtInput(suggestedAmt && suggestedAmt > 0 ? String(suggestedAmt) : '');
    setPayMode('cash');
    setNoteInput('');
    setActionDate(today);
    setActionErr('');
  };

  const openPartnerActionSheet = (mode: 'advance' | 'pay_share', account: PartnerAccountSummary) => {
    setModalMode(null);
    setActiveMember(null);
    setPartnerAction({ mode, account });
    setAmtInput(mode === 'pay_share' && account.netPayableThisWeek > 0 ? String(Math.round(account.netPayableThisWeek)) : '');
    setPayMode('cash');
    setNoteInput(mode === 'pay_share' ? 'Weekly Profit Share Payout' : 'Mid-week Partner Advance');
    setActionDate(today);
    setActionErr('');
  };

  const handleSaveAction = async () => {
    const amt = Math.round(Number(amtInput));
    if (!Number.isFinite(amt) || amt <= 0) {
      setActionErr('Enter a valid positive amount.');
      return;
    }
    setSavingAction(true);
    setActionErr('');
    try {
      if (partnerAction) {
        await createPartnerWithdrawal({
          personId: partnerAction.account.personId,
          personName: partnerAction.account.personName,
          role: partnerAction.account.role === 'owner' ? 'owner' : 'partner',
          amount: amt,
          paymentMethod: payMode,
          dateKey: actionDate,
          note:
            noteInput.trim() ||
            (partnerAction.mode === 'pay_share' ? 'Profit Share Payout' : 'Partner Advance'),
        });
        setPartnerAction(null);
      } else if (modalMode && activeMember) {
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
      }
      await onRefresh();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to save entry.');
    } finally {
      setSavingAction(false);
    }
  };

  const activeTeamCount = partnerAccounts.length + employees.length;
  const openLoanCount = (workspace?.ownerLoans ?? []).filter((l) => l.remainingBalance > 0).length;

  return (
    <div className="bg-[#F8F6F0]">
      {/* Page 12: Top 3-Column KPI Strip (WEEKLY EARNED | TOTAL ADVANCE | REMAINING TO PAY) */}
      <div className="grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]">
        <div className="pr-2 sm:pr-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Weekly Earned</p>
          <p className="mt-1 kpi-value text-[#1E2420]">{formatRs(totalPartnerWeeklyEarned)}</p>
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-[#5B635D] truncate">Total Partner Shares</p>
        </div>
        <div className="px-2 sm:px-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Total Advance</p>
          <p className="mt-1 kpi-value text-[#A63A3A]">{formatRs(totalAdvancesThisWeek)}</p>
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-[#5B635D] truncate">Given This Week</p>
        </div>
        <div className="pl-2 sm:pl-5 py-4 text-center sm:text-left min-w-0">
          <p className="kpi-label">Remaining</p>
          <p className="mt-1 kpi-value text-[#2E7D32]">{formatRs(totalRemainingToPay)}</p>
          <p className="mt-0.5 text-[10px] sm:text-[11px] text-[#5B635D] truncate">Due for Settlement</p>
        </div>
      </div>

      {/* Zero-Dabba Flat Hairline Sub-Navigation (Scrollable) */}
      <div
        role="tablist"
        aria-label="Team sections"
        className="flex items-center gap-5 border-b border-[#E4DFD3] overflow-x-auto whitespace-nowrap no-scrollbar"
      >
        {(
          [
            { id: 'overview', label: `Partners & Team (${activeTeamCount})` },
            { id: 'attendance', label: `Attendance (${employees.length})` },
            { id: 'qarz', label: `Owner Qarz${openLoanCount > 0 ? ` (${openLoanCount})` : ''}` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={subTab === tab.id}
            onClick={() => setSubTab(tab.id)}
            className={`shrink-0 py-3 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition -mb-px ${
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

      {subTab === 'qarz' ? (
        <KhataPartnersSubTab workspace={workspace} onRefresh={onRefresh} />
      ) : subTab === 'overview' ? (
        <div>
          {/* Page 12: Partners & Team Members Header + Add Member / Partner Button */}
          <div className="flex items-center justify-between gap-3 py-4 border-b border-[#E4DFD3]">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold text-[#1E2420] tracking-tight truncate">
                Partners &amp; Team Members
              </h3>
              <p className="text-xs text-[#5B635D]">{activeTeamCount} active</p>
            </div>
            <button
              type="button"
              onClick={() => openAddMemberSheet('partner')}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2E7D32] hover:bg-[#256628] px-3 sm:px-3.5 py-1.5 text-xs font-bold text-[#F8F6F0] shrink-0 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="sm:hidden">Add Member</span>
              <span className="hidden sm:inline">Add Member / Partner</span>
            </button>
          </div>

          <div className="lg:grid lg:grid-cols-2 lg:gap-x-8">
            {/* Equity Partners */}
            {partnerAccounts.map((acc) => {
              const isOwner = acc.role === 'owner';
              return (
                <div key={`partner_${acc.personId}`} className="py-4 space-y-2.5 border-b border-[#E4DFD3]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm sm:text-base font-bold text-[#1E2420] truncate">
                        {acc.personName}
                      </p>
                      <p className="mt-0.5 text-xs text-[#5B635D] truncate">
                        {isOwner ? 'Managing Partner' : 'Partner'} · {acc.sharePercent}% Share
                      </p>
                    </div>
                    <div className="text-right shrink-0 whitespace-nowrap">
                      <p className="text-sm sm:text-base font-extrabold text-[#2E7D32] tabular-nums">
                        {formatRs(acc.weeklyProfitShare)} Earned
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#5B635D] tabular-nums">
                        {formatRs(acc.withdrawalsThisWeek)} Adv · {formatRs(acc.netPayableThisWeek)} Rem
                      </p>
                    </div>
                  </div>

                  {/* Page 12 Inline Partner Actions */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => openPartnerActionSheet('advance', acc)}
                      className="inline-flex items-center gap-1 text-[#1E2420] hover:text-[#1E2420] whitespace-nowrap"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      <span>Give Advance</span>
                    </button>
                    <span className="text-[#5B635D]" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => openPartnerActionSheet('pay_share', acc)}
                      className="inline-flex items-center gap-1 text-[#2E7D32] hover:text-[#256628] whitespace-nowrap"
                    >
                      <Banknote className="h-3.5 w-3.5" />
                      <span>Pay Share</span>
                    </button>
                    <span className="text-[#5B635D]" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setPartnerLedgerId(acc.personId)}
                      className="inline-flex items-center gap-1 text-[#5B635D] hover:text-[#1E2420] whitespace-nowrap"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#5B635D]" />
                      <span>View Ledger</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Salaried Staff & Riders */}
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

                  {/* Page 12 Inline Salaried Staff Actions */}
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
                      onClick={() => setStaffLedgerMember(member)}
                      className="inline-flex items-center gap-1 text-[#5B635D] hover:text-[#1E2420] whitespace-nowrap"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#5B635D]" />
                      <span>View Ledger</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {activeTeamCount === 0 && (
              <div className="lg:col-span-2 py-10 text-center text-sm text-[#5B635D]">
                No partners or staff members added yet.
              </div>
            )}
          </div>

          <p className="py-5 text-center text-xs text-[#5B635D]">
            All partner earnings auto-sync from Friday Settlement in Tijori.
          </p>
        </div>
      ) : (
        /* Attendance & Payroll View (Pure Zero-Dabba Hairlines) */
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
              onClick={() => openAddMemberSheet('staff')}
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

      {/* Pages 13-14: Add / Edit Team Member / Partner Flat Bottom Sheet */}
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
            ? '+ Add to Team'
            : '+ Add Staff to Team'
        }
        helperNote={
          memberRole === 'partner'
            ? 'Member will be added immediately to your Team ledger.'
            : 'Employee will be added immediately to your Team ledger.'
        }
        saving={savingStaff}
      >
        <div className="space-y-4">
          {staffErr && (
            <div className="border-l-2 border-[#A63A3A] pl-3 py-1 text-xs font-semibold text-[#A63A3A]">
              {staffErr}
            </div>
          )}

          {!editingStaffId && (
            <div>
              <label className="flat-label">Role / Type *</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {(
                  [
                    { id: 'partner', label: 'Partner (Shareholder)' },
                    { id: 'staff', label: 'Staff / Employee (Monthly Salary)' },
                  ] as const
                ).map((opt) => {
                  const active = memberRole === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMemberRole(opt.id)}
                      className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]/40'
                          : 'border border-[#E4DFD3] text-[#5B635D]'
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5" />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="flat-label">Full Name *</label>
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder={
                memberRole === 'partner'
                  ? 'e.g. Shahzad Khan, Bilal Ahmed'
                  : 'e.g. Bilal Ahmed, Kamran Ali'
              }
              className="flat-input"
            />
          </div>

          <div>
            <label className="flat-label">Phone Number *</label>
            <input
              type="tel"
              value={staffPhone}
              onChange={(e) => setStaffPhone(e.target.value)}
              placeholder={memberRole === 'partner' ? 'e.g. 0300-1234567' : 'e.g. 0301-4567890'}
              className="flat-input tabular-nums"
            />
          </div>

          {memberRole === 'partner' && !editingStaffId ? (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="flat-label">Profit Share (%)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={100}
                    step="any"
                    required
                    value={partnerSharePct}
                    onChange={(e) => setPartnerSharePct(e.target.value)}
                    placeholder="e.g. 20%"
                    className="flat-input tabular-nums"
                  />
                  <p className="mt-1 text-[10px] text-[#5B635D]">Weekly profit split %</p>
                </div>
                <div>
                  <label className="flat-label">Monthly Salary (Rs)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={staffSalary}
                    onChange={(e) => setStaffSalary(e.target.value)}
                    placeholder="e.g. 20,000"
                    className="flat-input tabular-nums"
                  />
                  <p className="mt-1 text-[10px] text-[#5B635D]">For staff (0 for Partner)</p>
                </div>
              </div>

              <div>
                <label className="flat-label">Initial Capital Invested (Rs) - Optional</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={initialCapital}
                  onChange={(e) => setInitialCapital(e.target.value)}
                  placeholder="e.g. Rs 100,000 (if partner invested capital)"
                  className="flat-input tabular-nums"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="flat-label">Job Role / Designation *</label>
                <input
                  type="text"
                  value={jobDesignation}
                  onChange={(e) => setJobDesignation(e.target.value)}
                  placeholder="e.g. Delivery Rider, Shop Helper, Mandi Purchaser, Cashier"
                  className="flat-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label className="flat-label">Monthly Salary (Rs) *</label>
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
                  placeholder="e.g. Rs 5,000 (maximum advance allowed)"
                  className="flat-input tabular-nums"
                />
              </div>
            </>
          )}

          <div>
            <label className="flat-label">Joining Date *</label>
            <input
              type="date"
              value={joiningDate}
              onChange={(e) => setJoiningDate(e.target.value)}
              className="flat-input"
            />
          </div>

          <div>
            <label className="flat-label">
              {memberRole === 'partner' ? 'Role Details / Notes (Optional)' : 'Notes / Remarks (Optional)'}
            </label>
            <input
              type="text"
              value={memberNotes}
              onChange={(e) => setMemberNotes(e.target.value)}
              placeholder={
                memberRole === 'partner'
                  ? 'e.g. 20% equity partner, daily evening supervisor, rider'
                  : 'e.g. Bike delivery rider, fuel allowance Rs 1,500/mo, Sunday off'
              }
              className="flat-input"
            />
          </div>
        </div>
      </FlatBottomSheet>

      {/* Advance / Pay Salary / Pay Partner Share Flat Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean((modalMode && activeMember) || partnerAction)}
        title={
          partnerAction
            ? partnerAction.mode === 'pay_share'
              ? `Pay Share · ${partnerAction.account.personName}`
              : `Give Advance · ${partnerAction.account.personName}`
            : modalMode === 'peshgi'
            ? `Give Advance · ${activeMember?.personName ?? ''}`
            : `Pay Salary · ${activeMember?.personName ?? ''}`
        }
        subtitle={`Deducts from ${payMode === 'bank' ? 'Bank Balance' : 'Cash in Hand'} & syncs to Daily Khata`}
        onClose={() => {
          setModalMode(null);
          setPartnerAction(null);
        }}
        onSubmit={handleSaveAction}
        submitLabel="Save Entry"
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

      {/* Partner View Ledger Flat Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean(activeLedgerPartner)}
        title={`${activeLedgerPartner?.personName ?? ''} — Ledger`}
        subtitle={`Running Balance: ${formatRs(activeLedgerPartner?.currentRunningBalance ?? 0)}`}
        onClose={() => setPartnerLedgerId(null)}
        hideFooter
      >
        {activeLedgerPartner && (
          <div className="divide-y divide-[#E4DFD3]">
            {activeLedgerPartner.ledger.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#5B635D]">
                No ledger entries recorded yet for {activeLedgerPartner.personName}.
              </p>
            ) : (
              [...activeLedgerPartner.ledger].reverse().map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-[#1E2420] capitalize">
                      {row.entryType.replace(/_/g, ' ')}
                    </p>
                    <p className="text-[11px] text-[#5B635D] truncate">
                      {formatShortDate(row.dateKey)} · {getPaymentMethodLabel(row.paymentMethod)}
                      {row.note ? ` · ${row.note}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-extrabold tabular-nums ${
                        row.delta >= 0 ? 'text-[#2E7D32]' : 'text-[#A63A3A]'
                      }`}
                    >
                      {row.delta >= 0 ? `+${formatRs(row.amount)}` : `-${formatRs(row.amount)}`}
                    </p>
                    <p className="text-[11px] text-[#5B635D] tabular-nums">
                      Bal: {formatRs(row.runningBalance)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </FlatBottomSheet>

      {/* Staff View Ledger Flat Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean(activeLedgerStaffCard)}
        title={`${activeLedgerStaffCard?.member.personName ?? ''} — Salary Ledger`}
        subtitle={
          activeLedgerStaffCard
            ? `Open Advance: ${formatRs(activeLedgerStaffCard.openPeshgiTotal)} · Net Payable: ${formatRs(
                activeLedgerStaffCard.summary.netPayable
              )}`
            : undefined
        }
        onClose={() => setStaffLedgerMember(null)}
        hideFooter
      >
        {activeLedgerStaffCard && (
          <div className="space-y-4">
            {activeLedgerStaffCard.openPeshgiList.length > 0 && (
              <div>
                <p className="flat-label mb-1">Open Advances</p>
                <div className="divide-y divide-[#E4DFD3]">
                  {activeLedgerStaffCard.openPeshgiList.map((p) => (
                    <div key={p.id} className="flex items-center justify-between py-2.5 text-xs">
                      <div>
                        <p className="font-semibold text-[#1E2420]">{p.note || 'Staff Advance'}</p>
                        <p className="text-[11px] text-[#5B635D]">
                          {formatShortDate(p.dateKey)} · {getPaymentMethodLabel(p.paymentMethod)}
                        </p>
                      </div>
                      <span className="font-extrabold text-[#A63A3A] tabular-nums">
                        -{formatRs(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="flat-label mb-1">Salary Payments</p>
              {activeLedgerStaffCard.allMemberPayouts.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#5B635D]">
                  No salary payments recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-[#E4DFD3]">
                  {activeLedgerStaffCard.allMemberPayouts.map((ep) => (
                    <div key={ep.id} className="flex items-center justify-between py-2.5 text-xs">
                      <div>
                        <p className="font-semibold text-[#1E2420]">{ep.note || 'Salary Paid'}</p>
                        <p className="text-[11px] text-[#5B635D]">
                          {formatShortDate(ep.dateKey)} · {getPaymentMethodLabel(ep.paymentMethod)}
                        </p>
                      </div>
                      <span className="font-extrabold text-[#2E7D32] tabular-nums">
                        {formatRs(ep.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </FlatBottomSheet>
    </div>
  );
};
