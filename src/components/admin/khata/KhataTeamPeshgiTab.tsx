import React, { useMemo, useState } from 'react';
import {
  Banknote,
  Loader2,
  Plus,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  addPeshgiAdvance,
  deletePeshgiAdvance,
  deleteStaffPartner,
  payStaffSalaryWithPeshgi,
  saveStaffPartner,
} from '../../../lib/apiService';
import type {
  EquityPayout,
  PartnerSlot,
  PartnerStatus,
  PaymentChannel,
  PeshgiAdvance,
  StaffPartner,
  StaffPayCycle,
  TeamRole,
} from '../../../types';
import { formatRs } from '../../../utils/calculations';
import { VisibleDateField } from '../AdminSalesProfit';
import { ChannelPillToggle } from './KhataQuickActionSheet';

export interface KhataTeamPeshgiTabProps {
  todayKey: string;
  staffPartners: StaffPartner[];
  peshgiAdvances: PeshgiAdvance[];
  equityPayouts: EquityPayout[];
  onRefresh: (statusMessage?: string) => Promise<void>;
  onError: (msg: string) => void;
}

function getPayCycleLabel(cycle?: StaffPayCycle): string {
  if (cycle === 'daily') return 'Daily (Rozana)';
  if (cycle === 'weekly') return 'Weekly (Haftawar)';
  return 'Monthly (Mahana)';
}

export const KhataTeamPeshgiTab: React.FC<KhataTeamPeshgiTabProps> = ({
  todayKey,
  staffPartners,
  peshgiAdvances,
  equityPayouts,
  onRefresh,
  onError,
}) => {
  const [saving, setSaving] = useState(false);

  // Resolve Partner 1 & Partner 2 slot records
  const partnerSlots = useMemo(() => {
    const explicit1 = staffPartners.find((m) => m.partnerSlot === 'partner_1' || m.id === 'partner_1');
    const explicit2 = staffPartners.find((m) => m.partnerSlot === 'partner_2' || m.id === 'partner_2');
    const fallback = staffPartners.filter(
      (m) => m.role === 'partner' && m.id !== explicit1?.id && m.id !== explicit2?.id
    );
    const p1 = explicit1 ?? fallback[0] ?? null;
    const p2 = explicit2 ?? fallback[1] ?? null;
    return { p1, p2 };
  }, [staffPartners]);

  const workers = useMemo(
    () => staffPartners.filter((m) => m.role === 'staff'),
    [staffPartners]
  );

  // Partner 1 & 2 editable form state (defaults: Salman & Hafiz Akraam)
  const [p1Name, setP1Name] = useState(partnerSlots.p1?.personName || 'Salman');
  const [p1Percent, setP1Percent] = useState(String(partnerSlots.p1?.sharePercentOrSalary ?? 20));
  const [p1Status, setP1Status] = useState<PartnerStatus>(partnerSlots.p1?.status || 'active');

  const [p2Name, setP2Name] = useState(partnerSlots.p2?.personName || 'Hafiz Akraam');
  const [p2Percent, setP2Percent] = useState(String(partnerSlots.p2?.sharePercentOrSalary ?? 20));
  const [p2Status, setP2Status] = useState<PartnerStatus>(partnerSlots.p2?.status || 'active');

  // Keep synced when server data arrives initially
  React.useEffect(() => {
    if (partnerSlots.p1) {
      setP1Name(partnerSlots.p1.personName);
      setP1Percent(String(partnerSlots.p1.sharePercentOrSalary));
      setP1Status(partnerSlots.p1.status || 'active');
    }
    if (partnerSlots.p2) {
      setP2Name(partnerSlots.p2.personName);
      setP2Percent(String(partnerSlots.p2.sharePercentOrSalary));
      setP2Status(partnerSlots.p2.status || 'active');
    }
  }, [partnerSlots.p1, partnerSlots.p2]);

  const effectiveP1Pct = p1Status === 'active' ? Math.max(0, Math.min(80, Number(p1Percent) || 0)) : 0;
  const effectiveP2Pct = p2Status === 'active' ? Math.max(0, Math.min(80, Number(p2Percent) || 0)) : 0;
  const effectiveOwnerPct = Math.max(0, 80 - effectiveP1Pct - effectiveP2Pct);

  // 1. Mid-Week Peshgi form state
  const [peshgiTargetKey, setPeshgiTargetKey] = useState('owner');
  const [peshgiAmount, setPeshgiAmount] = useState('');
  const [peshgiDate, setPeshgiDate] = useState(todayKey);
  const [peshgiMethod, setPeshgiMethod] = useState<PaymentChannel>('cash');
  const [peshgiNote, setPeshgiNote] = useState('');

  const peshgiRecipients = useMemo(() => {
    const list: { key: string; personId: string; personName: string; role: TeamRole; partnerSlot?: PartnerSlot; label: string }[] = [
      { key: 'owner', personId: 'owner_me', personName: 'Me / Bhai (Owner)', role: 'owner', label: 'Me / Bhai (Owner)' },
      {
        key: 'partner_1',
        personId: partnerSlots.p1?.id || 'partner_1',
        personName: partnerSlots.p1?.personName || 'Salman',
        role: 'partner',
        partnerSlot: 'partner_1',
        label: `${partnerSlots.p1?.personName || 'Salman'} (Partner 1)`,
      },
      {
        key: 'partner_2',
        personId: partnerSlots.p2?.id || 'partner_2',
        personName: partnerSlots.p2?.personName || 'Hafiz Akraam',
        role: 'partner',
        partnerSlot: 'partner_2',
        label: `${partnerSlots.p2?.personName || 'Hafiz Akraam'} (Partner 2)`,
      },
    ];
    for (const w of workers) {
      list.push({
        key: `staff:${w.id}`,
        personId: w.id,
        personName: w.personName,
        role: 'staff',
        label: `${w.personName} (Staff · ${getPayCycleLabel(w.payCycle)})`,
      });
    }
    return list;
  }, [partnerSlots.p1, partnerSlots.p2, workers]);

  // 2. Add Worker form state
  const [showAddWorker, setShowAddWorker] = useState(false);
  const [workerName, setWorkerName] = useState('');
  const [workerPhone, setWorkerPhone] = useState('');
  const [workerCycle, setWorkerCycle] = useState<StaffPayCycle>('weekly');
  const [workerRate, setWorkerRate] = useState('');

  // Inline Pay Salary form state
  const [payingWorkerId, setPayingWorkerId] = useState<string | null>(null);
  const [paySalaryGross, setPaySalaryGross] = useState('');
  const [paySalaryDate, setPaySalaryDate] = useState(todayKey);
  const [paySalaryNote, setPaySalaryNote] = useState('');

  const openPeshgiByWorker = useMemo(() => {
    const map = new Map<string, number>();
    for (const adv of peshgiAdvances) {
      if (adv.settledId || adv.role !== 'staff') continue;
      if (adv.personId) {
        map.set(adv.personId, (map.get(adv.personId) ?? 0) + adv.amount);
      } else {
        const nk = adv.personName.trim().toLowerCase();
        map.set(`name:${nk}`, (map.get(`name:${nk}`) ?? 0) + adv.amount);
      }
    }
    return map;
  }, [peshgiAdvances]);

  const getWorkerOpenPeshgi = (w: StaffPartner): number =>
    (openPeshgiByWorker.get(w.id) ?? 0) +
    (openPeshgiByWorker.get(`name:${w.personName.trim().toLowerCase()}`) ?? 0);

  const handleRecordPeshgi = async (e: React.FormEvent) => {
    e.preventDefault();
    const recipient = peshgiRecipients.find((r) => r.key === peshgiTargetKey);
    const amt = Math.round(Number(peshgiAmount));
    if (!recipient) {
      onError('Select a recipient for Peshgi.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      onError('Enter a valid Peshgi amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      await addPeshgiAdvance({
        personId: recipient.personId,
        personName: recipient.personName,
        role: recipient.role,
        partnerSlot: recipient.partnerSlot,
        amount: amt,
        dateKey: peshgiDate || todayKey,
        paymentMethod: peshgiMethod,
        note: peshgiNote.trim() || 'Mid-week Peshgi',
      });
      setPeshgiAmount('');
      setPeshgiNote('');
      await onRefresh(`Peshgi recorded (${recipient.personName} · ${formatRs(amt)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record Peshgi.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePeshgi = async (id: string) => {
    setSaving(true);
    onError('');
    try {
      await deletePeshgiAdvance(id);
      await onRefresh('Peshgi deleted.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete Peshgi.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = workerName.trim();
    const rate = Math.round(Number(workerRate));
    if (!name || !Number.isFinite(rate) || rate <= 0) {
      onError('Enter Worker Name and a valid salary rate.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      await saveStaffPartner({
        personName: name,
        role: 'staff',
        payType: 'fixed_salary',
        payCycle: workerCycle,
        sharePercentOrSalary: rate,
        status: 'active',
        phone: workerPhone.trim(),
      });
      setWorkerName('');
      setWorkerPhone('');
      setWorkerRate('');
      setShowAddWorker(false);
      await onRefresh(`Staff worker added (${name} · ${formatRs(rate)}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to add worker.');
    } finally {
      setSaving(false);
    }
  };

  const handlePayWorkerSalary = async (worker: StaffPartner) => {
    const gross = Math.round(Number(paySalaryGross));
    if (!Number.isFinite(gross) || gross <= 0) {
      onError('Enter a valid gross salary amount.');
      return;
    }
    setSaving(true);
    onError('');
    try {
      const res = await payStaffSalaryWithPeshgi({
        personId: worker.id,
        personName: worker.personName,
        grossSalary: gross,
        dateKey: paySalaryDate || todayKey,
        note: paySalaryNote.trim() || `${getPayCycleLabel(worker.payCycle)} salary`,
      });
      setPayingWorkerId(null);
      setPaySalaryGross('');
      setPaySalaryNote('');
      await onRefresh(
        `Salary paid to ${worker.personName}: Gross ${formatRs(gross)}${
          res.peshgiDeducted > 0
            ? ` − Peshgi ${formatRs(res.peshgiDeducted)} = Net Cash ${formatRs(res.netCashPaid)}`
            : ''
        }.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to pay salary.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePartnerSlot = async (
    slot: 'partner_1' | 'partner_2',
    existing: StaffPartner | null,
    name: string,
    percentStr: string,
    status: PartnerStatus
  ) => {
    const cleanName = name.trim() || (slot === 'partner_1' ? 'Partner 1' : 'Partner 2');
    const pct = Math.max(0, Math.min(80, Math.round(Number(percentStr) || 0)));
    setSaving(true);
    onError('');
    try {
      await saveStaffPartner({
        id: existing?.id || slot,
        personName: cleanName,
        role: 'partner',
        payType: 'profit_share',
        sharePercentOrSalary: pct,
        status,
        partnerSlot: slot,
        phone: existing?.phone || '',
      });
      await onRefresh(
        `${cleanName} updated (${status === 'active' ? `Active · ${pct}%` : 'Inactive / Left — share shifted to Owner'}).`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save partner settings.');
    } finally {
      setSaving(false);
    }
  };

  const recentSalaryPayouts = useMemo(
    () => equityPayouts.filter((p) => p.payoutType === 'salary').slice(0, 10),
    [equityPayouts]
  );

  return (
    <div className="space-y-7" data-testid="khata-team-peshgi-tab">
      {/* SECTION 1: MID-WEEK PESHGI / ADVANCE */}
      <section className="space-y-4 pb-6 border-b border-gray-100" aria-label="Mid-Week Peshgi and Advances">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">Mid-Week Peshgi / Advance</h3>
            <p className="text-xs text-gray-500">
              Auto-deducted from Friday Hisab (Owner/Partners) or Staff Salary without double counting
            </p>
          </div>
        </div>

        <form onSubmit={handleRecordPeshgi} className="space-y-3" data-testid="form-record-peshgi">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <div>
              <label htmlFor="peshgi-person" className="block text-[11px] font-semibold text-gray-600 mb-1">
                Person *
              </label>
              <select
                id="peshgi-person"
                value={peshgiTargetKey}
                onChange={(e) => setPeshgiTargetKey(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold focus:outline-none focus:border-[#1B7F4B]"
              >
                {peshgiRecipients.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="peshgi-amount" className="block text-[11px] font-semibold text-gray-600 mb-1">
                Amount (Rs.) *
              </label>
              <input
                id="peshgi-amount"
                type="number"
                min={1}
                required
                value={peshgiAmount}
                onChange={(e) => setPeshgiAmount(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-semibold tabular-nums focus:outline-none focus:border-[#1B7F4B]"
              />
            </div>
            <div>
              <span className="block text-[11px] font-semibold text-gray-600 mb-1">Date</span>
              <VisibleDateField
                ariaLabel="Peshgi Date"
                value={peshgiDate}
                placeholder="Select Date"
                onChange={(v) => v && setPeshgiDate(v)}
              />
            </div>
            <ChannelPillToggle value={peshgiMethod} onChange={setPeshgiMethod} label="Paid From" />
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end">
            <div className="flex-1">
              <label htmlFor="peshgi-note" className="block text-[11px] font-semibold text-gray-600 mb-1">
                Note
              </label>
              <input
                id="peshgi-note"
                type="text"
                value={peshgiNote}
                onChange={(e) => setPeshgiNote(e.target.value)}
                placeholder="Home expense, advance cash..."
                className="w-full h-10 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm focus:outline-none focus:border-[#1B7F4B]"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Record Peshgi
            </button>
          </div>
        </form>

        {peshgiAdvances.length > 0 && (
          <div className="divide-y divide-gray-100">
            {peshgiAdvances.slice(0, 15).map((adv) => (
              <div key={adv.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-gray-900">{adv.personName}</span>
                    <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[10px] font-semibold uppercase">
                      {adv.role}
                    </span>
                    {adv.isCarryForward && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                        Oper Ke Paise Carry-Forward
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        adv.settledId ? 'bg-emerald-50 text-[#1B7F4B]' : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {adv.settledId ? 'Settled' : 'Open'}
                    </span>
                    <span className="text-[11px] text-gray-400 tabular-nums">{adv.dateKey}</span>
                  </div>
                  {adv.note && <p className="text-gray-500 truncate">{adv.note}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-extrabold text-gray-900 tabular-nums">{formatRs(adv.amount)}</span>
                  {!adv.settledId && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleDeletePeshgi(adv.id)}
                      aria-label={`Delete peshgi ${adv.personName} ${adv.amount}`}
                      className="p-1 text-gray-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 2: STAFF SALARY (DAILY / WEEKLY / MONTHLY) */}
      <section className="space-y-4 pb-6 border-b border-gray-100" aria-label="Staff Salary Management">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Banknote className="w-4 h-4 text-[#1B7F4B]" />
              <h3 className="text-sm font-extrabold text-gray-900">Staff Salary</h3>
            </div>
            <p className="text-xs text-gray-500">
              Paying salary automatically deducts each worker&apos;s open mid-week Peshgi
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddWorker((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Worker
          </button>
        </div>

        {showAddWorker && (
          <form
            onSubmit={handleAddWorker}
            className="p-4 rounded-2xl bg-gray-50 space-y-3"
            data-testid="form-add-worker"
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label htmlFor="worker-name" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Worker Name *
                </label>
                <input
                  id="worker-name"
                  type="text"
                  required
                  value={workerName}
                  onChange={(e) => setWorkerName(e.target.value)}
                  placeholder="e.g. Usman Rider"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
              <div>
                <label htmlFor="worker-cycle" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Pay Cycle
                </label>
                <select
                  id="worker-cycle"
                  value={workerCycle}
                  onChange={(e) => setWorkerCycle(e.target.value as StaffPayCycle)}
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-semibold"
                >
                  <option value="daily">Daily / Rozana</option>
                  <option value="weekly">Weekly / Haftawar</option>
                  <option value="monthly">Monthly / Mahana</option>
                </select>
              </div>
              <div>
                <label htmlFor="worker-rate" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Salary Rate (Rs.) *
                </label>
                <input
                  id="worker-rate"
                  type="number"
                  min={1}
                  required
                  value={workerRate}
                  onChange={(e) => setWorkerRate(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm font-semibold tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="worker-phone" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Phone
                </label>
                <input
                  id="worker-phone"
                  type="tel"
                  value={workerPhone}
                  onChange={(e) => setWorkerPhone(e.target.value)}
                  placeholder="0300-..."
                  className="w-full h-10 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddWorker(false)}
                className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
              >
                Save Worker
              </button>
            </div>
          </form>
        )}

        {workers.length === 0 ? (
          <p className="py-5 text-center text-xs text-gray-500">
            No staff workers added yet. Click &ldquo;Add Worker&rdquo; to track Daily, Weekly, or Monthly salaries.
          </p>
        ) : (
          <div className="divide-y divide-gray-100">
            {workers.map((w) => {
              const openPeshgi = getWorkerOpenPeshgi(w);
              const isPayOpen = payingWorkerId === w.id;
              const grossPreview = Math.max(0, Math.round(Number(paySalaryGross || 0)));
              const netCashPreview = Math.max(0, grossPreview - openPeshgi);
              return (
                <div key={w.id} className="py-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-extrabold text-gray-900">{w.personName}</span>
                        <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-bold">
                          {getPayCycleLabel(w.payCycle)} · {formatRs(w.sharePercentOrSalary)}
                        </span>
                        {openPeshgi > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 text-[10px] font-bold tabular-nums">
                            Open Peshgi: {formatRs(openPeshgi)}
                          </span>
                        )}
                      </div>
                      {w.phone && <p className="text-[11px] text-gray-500 tabular-nums">{w.phone}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPayingWorkerId(isPayOpen ? null : w.id);
                          setPaySalaryGross(String(w.sharePercentOrSalary));
                          setPaySalaryDate(todayKey);
                          setPaySalaryNote('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                      >
                        Pay Salary
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={async () => {
                          setSaving(true);
                          try {
                            await deleteStaffPartner(w.id);
                            await onRefresh(`Removed ${w.personName}.`);
                          } catch (err) {
                            onError(err instanceof Error ? err.message : 'Failed to remove worker.');
                          } finally {
                            setSaving(false);
                          }
                        }}
                        aria-label={`Remove worker ${w.personName}`}
                        className="p-1.5 text-gray-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isPayOpen && (
                    <div className="p-3 rounded-xl bg-emerald-50/60 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            Gross Salary (Rs.)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={paySalaryGross}
                            onChange={(e) => setPaySalaryGross(e.target.value)}
                            className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                          />
                        </div>
                        <div>
                          <span className="block text-[11px] font-semibold text-gray-700 mb-1">Date</span>
                          <VisibleDateField
                            ariaLabel={`Salary date for ${w.personName}`}
                            value={paySalaryDate}
                            placeholder="Date"
                            onChange={(v) => v && setPaySalaryDate(v)}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                            Note
                          </label>
                          <input
                            type="text"
                            value={paySalaryNote}
                            onChange={(e) => setPaySalaryNote(e.target.value)}
                            placeholder="Optional note..."
                            className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-gray-700 tabular-nums">
                          Gross {formatRs(grossPreview)} − Open Peshgi {formatRs(openPeshgi)} ={' '}
                          <strong className="text-[#1B7F4B]">Net Cash to Hand Over: {formatRs(netCashPreview)}</strong>
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handlePayWorkerSalary(w)}
                            className="h-9 px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold"
                          >
                            Confirm Salary
                          </button>
                          <button
                            type="button"
                            onClick={() => setPayingWorkerId(null)}
                            className="h-9 px-3 rounded-xl bg-white text-gray-600 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {recentSalaryPayouts.length > 0 && (
          <div className="pt-2 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
              Recent Salary Payouts
            </p>
            <div className="divide-y divide-gray-100">
              {recentSalaryPayouts.map((p) => (
                <div key={p.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-gray-900">{p.personName}</span>
                    <span className="ms-2 text-[11px] text-gray-400 tabular-nums">{p.dateKey}</span>
                    {p.note && <p className="text-gray-500 truncate">{p.note}</p>}
                  </div>
                  <span className="font-extrabold text-gray-900 tabular-nums">{formatRs(p.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* SECTION 3: PARTNERS SETUP & EXIT CONTROL */}
      <section className="space-y-4" aria-label="Partners Setup and Exit Control">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#1B7F4B]" />
              <h3 className="text-sm font-extrabold text-gray-900">Partners Setup &amp; Exit Control</h3>
            </div>
            <p className="text-xs text-gray-500">
              Marking a partner Inactive (Left) sets their future share to 0% and automatically adds it to Me / Bhai (Owner) while preserving historical payouts
            </p>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-emerald-50 text-[#1B7F4B] text-xs font-extrabold tabular-nums" data-testid="live-owner-share-badge">
            Owner Share: {effectiveOwnerPct}% · Fund 10% · Allah 10%
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Partner 1 Card */}
          <div className="p-4 rounded-2xl bg-gray-50 space-y-3" data-testid="partner-card-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-gray-900">Partner 1</span>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const nextStatus: PartnerStatus = p1Status === 'active' ? 'inactive' : 'active';
                  setP1Status(nextStatus);
                  void handleSavePartnerSlot('partner_1', partnerSlots.p1, p1Name, p1Percent, nextStatus);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  p1Status === 'active'
                    ? 'bg-emerald-100 text-[#1B7F4B]'
                    : 'bg-rose-100 text-rose-700'
                }`}
              >
                {p1Status === 'active' ? (
                  <>
                    <UserCheck className="w-3.5 h-3.5" /> Active
                  </>
                ) : (
                  <>
                    <UserMinus className="w-3.5 h-3.5" /> Inactive (Left)
                  </>
                )}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label htmlFor="p1-name" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Name
                </label>
                <input
                  id="p1-name"
                  type="text"
                  value={p1Name}
                  onChange={(e) => setP1Name(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
              <div>
                <label htmlFor="p1-pct" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Share %
                </label>
                <input
                  id="p1-pct"
                  type="number"
                  min={0}
                  max={80}
                  value={p1Percent}
                  onChange={(e) => setP1Percent(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-gray-500">
                Effective Friday Share: <strong className="text-gray-900">{effectiveP1Pct}%</strong>
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void handleSavePartnerSlot('partner_1', partnerSlots.p1, p1Name, p1Percent, p1Status)
                }
                className="px-3.5 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold"
              >
                Save Partner 1
              </button>
            </div>
          </div>

          {/* Partner 2 Card */}
          <div className="p-4 rounded-2xl bg-gray-50 space-y-3" data-testid="partner-card-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-gray-900">Partner 2</span>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const nextStatus: PartnerStatus = p2Status === 'active' ? 'inactive' : 'active';
                  setP2Status(nextStatus);
                  void handleSavePartnerSlot('partner_2', partnerSlots.p2, p2Name, p2Percent, nextStatus);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  p2Status === 'active'
                    ? 'bg-emerald-100 text-[#1B7F4B]'
                    : 'bg-rose-100 text-rose-700'
                }`}
              >
                {p2Status === 'active' ? (
                  <>
                    <UserCheck className="w-3.5 h-3.5" /> Active
                  </>
                ) : (
                  <>
                    <UserMinus className="w-3.5 h-3.5" /> Inactive (Left)
                  </>
                )}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label htmlFor="p2-name" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Name
                </label>
                <input
                  id="p2-name"
                  type="text"
                  value={p2Name}
                  onChange={(e) => setP2Name(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm"
                />
              </div>
              <div>
                <label htmlFor="p2-pct" className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Share %
                </label>
                <input
                  id="p2-pct"
                  type="number"
                  min={0}
                  max={80}
                  value={p2Percent}
                  onChange={(e) => setP2Percent(e.target.value)}
                  className="w-full h-9 px-3 rounded-xl bg-white border border-gray-200 text-sm font-bold tabular-nums"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-gray-500">
                Effective Friday Share: <strong className="text-gray-900">{effectiveP2Pct}%</strong>
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void handleSavePartnerSlot('partner_2', partnerSlots.p2, p2Name, p2Percent, p2Status)
                }
                className="px-3.5 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold"
              >
                Save Partner 2
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
