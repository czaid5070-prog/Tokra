import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPartnerStatementEntries,
  buildStaffLedgerRows,
  computeTeamSummaryKpis,
  getPartnerBalanceStatus,
  getStaffBalanceStatus,
} from './teamLedger';

test('computeTeamSummaryKpis consolidates partner and staff totals without double-counting', () => {
  const kpis = computeTeamSummaryKpis(
    [
      { weeklyProfitShare: 12000, withdrawalsThisWeek: 3000, netPayableThisWeek: 9000 },
      { weeklyProfitShare: 4000, withdrawalsThisWeek: 5000, netPayableThisWeek: 0 },
    ],
    [
      { openPeshgiTotal: 2000, summary: { netPayable: 18000 } },
      { openPeshgiTotal: 0, summary: { netPayable: -500 } },
    ]
  );

  assert.equal(kpis.weeklyEarned, 16000);
  assert.equal(kpis.totalAdvance, 10000); // 3000 + 5000 + 2000
  assert.equal(kpis.totalRemaining, 27000); // 9000 + 0 + 18000 + max(0, -500)
});

test('getPartnerBalanceStatus and getStaffBalanceStatus return clear Advance/Due/Settled labels', () => {
  assert.deepEqual(getPartnerBalanceStatus(-2500), { label: 'Advance', tone: 'crimson' });
  assert.deepEqual(getPartnerBalanceStatus(4000), { label: 'Due', tone: 'green' });
  assert.deepEqual(getPartnerBalanceStatus(0), { label: 'Settled', tone: 'muted' });

  assert.deepEqual(getStaffBalanceStatus(-1000, 1000), { label: 'Advance', tone: 'crimson' });
  assert.deepEqual(getStaffBalanceStatus(0, 1500), { label: 'Advance', tone: 'crimson' });
  assert.deepEqual(getStaffBalanceStatus(15000, 0), { label: 'Due', tone: 'green' });
  assert.deepEqual(getStaffBalanceStatus(0, 0), { label: 'Settled', tone: 'muted' });
});

test('buildPartnerStatementEntries maps chronological profit shares and withdrawals accurately', () => {
  const entries = buildPartnerStatementEntries({
    ledger: [
      {
        id: 'pl_1',
        personId: 'p_salman',
        personName: 'Salman',
        role: 'partner',
        entryType: 'profit_share',
        amount: 5000,
        paymentMethod: 'cash',
        dateKey: '2026-12-25',
        note: 'Friday Split',
        settlementId: '',
        delta: 5000,
        runningBalance: 5000,
      },
      {
        id: 'pl_2',
        personId: 'p_salman',
        personName: 'Salman',
        role: 'partner',
        entryType: 'withdrawal',
        amount: 2000,
        paymentMethod: 'bank',
        dateKey: '2026-12-28',
        note: 'Mid-week advance',
        settlementId: '',
        delta: -2000,
        runningBalance: 3000,
      },
    ],
  });

  assert.equal(entries.length, 2);
  assert.equal(entries[0].side, 'got');
  assert.equal(entries[0].runningBalance, 5000);
  assert.equal(entries[1].side, 'gave');
  assert.equal(entries[1].runningBalance, 3000);
  assert.match(entries[1].note || '', /Withdrawal \/ Advance/);
});

test('buildStaffLedgerRows merges advances and salary payouts in chronological order with running balance', () => {
  const { rows, statementEntries } = buildStaffLedgerRows(
    { id: 'st_1', personName: 'Bilal Rider' },
    [
      {
        id: 'adv_1',
        personId: 'st_1',
        personName: 'Bilal Rider',
        role: 'staff',
        amount: 2000,
        paymentMethod: 'cash',
        dateKey: '2026-12-20',
        note: 'Fuel & home advance',
        settledId: '',
      },
      {
        id: 'adv_other',
        personId: 'st_2',
        personName: 'Other Staff',
        role: 'staff',
        amount: 9999,
        paymentMethod: 'cash',
        dateKey: '2026-12-21',
        note: 'Should be excluded',
        settledId: '',
      },
    ],
    [
      {
        id: 'sal_1',
        personId: 'st_1',
        personName: 'Bilal Rider',
        role: 'staff',
        payoutType: 'salary',
        amount: 18000,
        paymentMethod: 'bank',
        dateKey: '2026-12-30',
        note: 'December salary',
      },
    ]
  );

  assert.equal(rows.length, 2);
  assert.equal(rows[0].entryType, 'advance');
  assert.equal(rows[0].delta, -2000);
  assert.equal(rows[0].runningBalance, -2000);
  assert.equal(rows[0].canDelete, true);

  assert.equal(rows[1].entryType, 'salary');
  assert.equal(rows[1].delta, 18000);
  assert.equal(rows[1].runningBalance, 16000);
  assert.equal(rows[1].canDelete, false);

  assert.equal(statementEntries.length, 2);
  assert.equal(statementEntries[0].side, 'gave');
  assert.equal(statementEntries[1].side, 'got');
});
