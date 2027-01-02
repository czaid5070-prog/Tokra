import type {
  EquityPayout,
  PartnerAccountSummary,
  PaymentChannel,
  PeshgiAdvance,
  StaffPartner,
} from '../types';
import type { PartyChatEntry } from './calculations';

export interface TeamSummaryKpis {
  weeklyEarned: number;
  totalAdvance: number;
  totalRemaining: number;
}

export interface LedgerBalanceStatus {
  label: 'Advance' | 'Due' | 'Settled';
  tone: 'crimson' | 'green' | 'muted';
}

export interface StaffLedgerRow {
  id: string;
  sourceId: string;
  entryType: 'advance' | 'salary';
  label: string;
  dateKey: string;
  createdAt?: unknown;
  paymentMethod?: PaymentChannel;
  amount: number;
  /** Positive for salary payout, negative for advance/peshgi */
  delta: number;
  runningBalance: number;
  note: string;
  settled: boolean;
  canDelete: boolean;
}

export function computeTeamSummaryKpis(
  partnerAccounts: Pick<
    PartnerAccountSummary,
    'weeklyProfitShare' | 'withdrawalsThisWeek' | 'netPayableThisWeek'
  >[],
  staffCards: Array<{
    openPeshgiTotal: number;
    summary: { netPayable: number };
  }>
): TeamSummaryKpis {
  const weeklyEarned = partnerAccounts.reduce(
    (sum, a) => sum + Math.max(0, Math.round(a.weeklyProfitShare || 0)),
    0
  );
  const partnerAdv = partnerAccounts.reduce(
    (sum, a) => sum + Math.max(0, Math.round(a.withdrawalsThisWeek || 0)),
    0
  );
  const staffAdv = staffCards.reduce(
    (sum, c) => sum + Math.max(0, Math.round(c.openPeshgiTotal || 0)),
    0
  );
  const partnerRem = partnerAccounts.reduce(
    (sum, a) => sum + Math.max(0, Math.round(a.netPayableThisWeek || 0)),
    0
  );
  const staffRem = staffCards.reduce(
    (sum, c) => sum + Math.max(0, Math.round(c.summary.netPayable || 0)),
    0
  );

  return {
    weeklyEarned,
    totalAdvance: partnerAdv + staffAdv,
    totalRemaining: partnerRem + staffRem,
  };
}

export function getPartnerBalanceStatus(balance: number): LedgerBalanceStatus {
  const rounded = Math.round(balance || 0);
  if (rounded < 0) return { label: 'Advance', tone: 'crimson' };
  if (rounded > 0) return { label: 'Due', tone: 'green' };
  return { label: 'Settled', tone: 'muted' };
}

export function getStaffBalanceStatus(
  netPayable: number,
  openAdvance: number
): LedgerBalanceStatus {
  const roundedPayable = Math.round(netPayable || 0);
  const roundedAdv = Math.round(openAdvance || 0);
  if (roundedPayable < 0) return { label: 'Advance', tone: 'crimson' };
  if (roundedPayable > 0) return { label: 'Due', tone: 'green' };
  if (roundedAdv > 0) return { label: 'Advance', tone: 'crimson' };
  return { label: 'Settled', tone: 'muted' };
}

export function getPartnerLedgerEntryLabel(entryType: string): string {
  switch (entryType) {
    case 'profit_share':
      return 'Weekly Profit Share';
    case 'withdrawal':
      return 'Withdrawal / Advance';
    case 'reinvest':
    case 'reinvest_to_capital':
      return 'Reinvested into Capital';
    case 'qarz_deduction':
      return 'Qarz Paid from Profit';
    case 'payout':
    case 'settlement_payout':
      return 'Friday Payout';
    default:
      return entryType.replace(/_/g, ' ');
  }
}

export function buildPartnerStatementEntries(
  account: Pick<PartnerAccountSummary, 'ledger'>
): PartyChatEntry[] {
  return account.ledger.map((row) => ({
    id: row.id,
    dateKey: row.dateKey,
    createdAt: row.createdAt,
    side: row.delta >= 0 ? 'got' : 'gave',
    amount: Math.round(Math.abs(row.amount)),
    paymentMode: row.paymentMethod,
    note: row.note
      ? `${getPartnerLedgerEntryLabel(row.entryType)} · ${row.note}`
      : getPartnerLedgerEntryLabel(row.entryType),
    receiptImage: '',
    runningBalance: Math.round(row.runningBalance),
  }));
}

function toSortTimestamp(val: unknown, dateKey: string): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return ms;
  }
  const dkMs = Date.parse(`${dateKey}T00:00:00Z`);
  return Number.isFinite(dkMs) ? dkMs : 0;
}

export function buildStaffLedgerRows(
  member: Pick<StaffPartner, 'id' | 'personName'>,
  peshgiAdvances: PeshgiAdvance[],
  equityPayouts: EquityPayout[]
): { rows: StaffLedgerRow[]; statementEntries: PartyChatEntry[] } {
  const normName = member.personName.trim().toLowerCase();

  const matchedAdvances = peshgiAdvances.filter(
    (p) =>
      p.role === 'staff' &&
      (p.personId === member.id || p.personName.trim().toLowerCase() === normName)
  );

  const matchedSalaries = equityPayouts.filter(
    (ep) =>
      ep.payoutType === 'salary' &&
      (ep.personId === member.id || ep.personName.trim().toLowerCase() === normName)
  );

  const raw: Array<{
    id: string;
    sourceId: string;
    entryType: 'advance' | 'salary';
    label: string;
    dateKey: string;
    createdAt?: unknown;
    paymentMethod?: PaymentChannel;
    amount: number;
    delta: number;
    note: string;
    settled: boolean;
    canDelete: boolean;
  }> = [
    ...matchedAdvances.map((p) => {
      const amt = Math.max(0, Math.round(p.amount));
      const settled = Boolean(p.settledId);
      return {
        id: `adv_${p.id}`,
        sourceId: p.id,
        entryType: 'advance' as const,
        label: settled ? 'Advance (Settled)' : 'Staff Advance',
        dateKey: p.dateKey,
        createdAt: p.createdAt,
        paymentMethod: p.paymentMethod,
        amount: amt,
        delta: -amt,
        note: p.note || 'Staff Advance / Peshgi',
        settled,
        canDelete: !settled,
      };
    }),
    ...matchedSalaries.map((ep) => {
      const amt = Math.max(0, Math.round(ep.amount));
      return {
        id: `sal_${ep.id}`,
        sourceId: ep.id,
        entryType: 'salary' as const,
        label: 'Salary Paid',
        dateKey: ep.dateKey,
        createdAt: ep.createdAt,
        paymentMethod: ep.paymentMethod,
        amount: amt,
        delta: amt,
        note: ep.note || 'Salary Payment',
        settled: true,
        canDelete: false,
      };
    }),
  ];

  raw.sort((a, b) => {
    const dk = a.dateKey.localeCompare(b.dateKey);
    if (dk !== 0) return dk;
    return toSortTimestamp(a.createdAt, a.dateKey) - toSortTimestamp(b.createdAt, b.dateKey);
  });

  let running = 0;
  const rows: StaffLedgerRow[] = raw.map((item) => {
    running += item.delta;
    return {
      ...item,
      runningBalance: running,
    };
  });

  const statementEntries: PartyChatEntry[] = rows.map((row) => ({
    id: row.id,
    dateKey: row.dateKey,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : undefined,
    side: row.entryType === 'advance' ? 'gave' : 'got',
    amount: row.amount,
    paymentMode: row.paymentMethod,
    note: row.note ? `${row.label} · ${row.note}` : row.label,
    receiptImage: '',
    runningBalance: row.runningBalance,
  }));

  return { rows, statementEntries };
}
