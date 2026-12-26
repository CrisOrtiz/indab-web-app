import { es } from '../../core/i18n/messages/es';
import { FundingAccount } from '../../core/models/funding';
import {
  accountMoves,
  brokerRows,
  capitalAt,
  dayMoveLabels,
  investorLedger,
  investorSchedule,
  monthCarry,
  monthSplit,
  moveTotals,
  movesOf,
} from './funding-moves';
import { monthProgress } from './funding-metrics';

// Investors who keep what is unpaid as owed (the rules before reinvesting, 2026-12-26).
const account = (days: FundingAccount['days']) => ({
  size: 10000,
  days,
  sources: [
    { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed' as const, pct: 5, reinvest: false },
    { id: 'b', name: 'María', amount: 3000, mode: 'profit' as const, pct: 50, reinvest: false },
  ],
});

describe('funding moves', () => {
  it('reads typed moves and counts untyped totals as own deposits or other withdrawals', () => {
    expect(movesOf({ balance: 1, deposit: 100, withdrawal: 50 })).toEqual([
      { type: 'own', amount: 100 },
      { type: 'other', amount: 50 },
    ]);
    expect(
      movesOf({
        balance: 1,
        withdrawal: 300,
        moves: [{ type: 'payout', amount: 200, sourceId: 'a' }],
      }),
    ).toEqual([
      { type: 'payout', amount: 200, sourceId: 'a' },
      { type: 'other', amount: 100 },
    ]);
    expect(
      moveTotals([
        { type: 'contribution', amount: 1000, sourceId: 'a' },
        { type: 'profit', amount: 20.5 },
        { type: 'cashout', amount: 10, sourceId: 'b' },
      ]),
    ).toEqual({ deposit: 1000, withdrawal: 30.5 });
  });

  it('names the investor of each move and filters by month', () => {
    const a = account({
      '2026-11-30': {
        balance: 1,
        deposit: 1000,
        moves: [{ type: 'contribution', amount: 1000, sourceId: 'b' }],
      },
      '2026-12-02': { balance: 1, withdrawal: 50 },
    });
    expect(accountMoves(a)).toEqual([
      {
        date: '2026-11-30',
        type: 'contribution',
        amount: 1000,
        sourceId: 'b',
        sourceName: 'María',
      },
      { date: '2026-12-02', type: 'other', amount: 50 },
    ]);
    expect(accountMoves(a, '2026-12', '2026-12')).toHaveLength(1);
  });

  it('changes capital from the month after a contribution or cash out', () => {
    const a = account({
      '2026-11-10': {
        balance: 1,
        deposit: 2000,
        withdrawal: 1000,
        moves: [
          { type: 'contribution', amount: 2000, sourceId: 'b' },
          { type: 'cashout', amount: 1000, sourceId: 'a' },
        ],
      },
      '2026-11-20': { balance: 1, withdrawal: 400, moves: [{ type: 'profit', amount: 400 }] },
    });
    expect(capitalAt(a, '2026-11').total).toBe(10000);
    const dec = capitalAt(a, '2026-12');
    expect(dec.total).toBe(11000);
    expect(dec.sources.map((s) => s.amount)).toEqual([4000, 5000]);
    // December: Juan fixed 5% of 4000; María 50% of her 5000/11000 share of +1100.
    const split = monthSplit(a, '2026-12', 1100);
    expect(split.rows.map((r) => r.owed)).toEqual([200, 250]);
  });

  it('adds up what was paid and what is pending', () => {
    const a = account({
      '2026-12-05': {
        balance: 1,
        withdrawal: 600,
        moves: [
          { type: 'payout', amount: 250, sourceId: 'a' },
          { type: 'payout', amount: 50, sourceId: 'b' },
          { type: 'profit', amount: 300 },
        ],
      },
    });
    const split = monthSplit(a, '2026-12', 0);
    expect(split.paid.get('a')).toBe(250);
    expect(split.paidTotal).toBe(300);
    expect(split.ownWithdrawn).toBe(300);
    const ledger = investorLedger(a, [{ month: '2026-11', pnl: 1000 }], '', '2026-12');
    expect(ledger.map((r) => [r.owed, r.paid, r.pending])).toEqual([
      [250, 250, 0],
      [150, 50, 100],
    ]);
  });
});

describe('cTrader movements', () => {
  it('gives each movement cTrader recorded the category the owner picked', () => {
    const day = {
      balance: 10300,
      deposit: 500,
      withdrawal: 200,
      flows: [
        { kind: 'deposit' as const, amount: 10000, time: 1, opening: true as const },
        { kind: 'deposit' as const, amount: 500, time: 2 },
        { kind: 'withdrawal' as const, amount: 200, time: 3 },
      ],
      moves: [
        { type: 'contribution' as const, amount: 10000, sourceId: 'a', opening: true as const },
        { type: 'payout' as const, amount: 200, sourceId: 'b' },
      ],
    };
    expect(brokerRows(day)).toEqual([
      {
        kind: 'deposit',
        amount: 10000,
        time: 1,
        opening: true,
        type: 'contribution',
        sourceId: 'a',
      },
      { kind: 'deposit', amount: 500, time: 2, opening: false, type: 'own' },
      { kind: 'withdrawal', amount: 200, time: 3, opening: false, type: 'payout', sourceId: 'b' },
    ]);
    // The opening deposit is the size: never a deposit of the day.
    expect(moveTotals(day.moves)).toEqual({ deposit: 0, withdrawal: 200 });
    expect(brokerRows(undefined)).toEqual([]);
  });

  it('falls back to the day totals when cTrader kept no movement for the day', () => {
    expect(brokerRows({ balance: 1, deposit: 300 })).toEqual([
      { kind: 'deposit', amount: 300, time: null, opening: false, type: 'own' },
    ]);
    // Too many movements to keep: one row per typed part when they add up to the total.
    expect(
      brokerRows({
        balance: 1,
        withdrawal: 300,
        flows: [{ kind: 'deposit', amount: 50, time: 1, opening: true }],
        moves: [
          { type: 'payout', amount: 100, sourceId: 'a' },
          { type: 'profit', amount: 200 },
        ],
      }),
    ).toEqual([
      { kind: 'deposit', amount: 50, time: 1, opening: true, type: 'own' },
      {
        kind: 'withdrawal',
        amount: 100,
        time: null,
        opening: false,
        type: 'payout',
        sourceId: 'a',
      },
      { kind: 'withdrawal', amount: 200, time: null, opening: false, type: 'profit' },
    ]);
  });

  it('starts a few cents from cTrader as a broker adjustment and keeps the broker note', () => {
    // Cris, 2026-12-22: cTrader recorded $0.12 as a plain deposit he never made.
    const day = {
      balance: 289.95,
      deposit: 250.12,
      flows: [
        { kind: 'deposit' as const, amount: 0.12, time: 2, note: 'Commission correction' },
        { kind: 'deposit' as const, amount: 250, time: 3 },
      ],
    };
    expect(brokerRows(day)).toEqual([
      {
        kind: 'deposit',
        amount: 0.12,
        time: 2,
        opening: false,
        note: 'Commission correction',
        type: 'broker',
      },
      { kind: 'deposit', amount: 250, time: 3, opening: false, type: 'own' },
    ]);
    // The owner's pick still wins, and the label changes nothing in the totals.
    const picked = { ...day, moves: [{ type: 'own' as const, amount: 0.12 }] };
    expect(brokerRows(picked)[0].type).toBe('own');
    expect(moveTotals([{ type: 'broker', amount: 0.12 }])).toEqual({
      deposit: 0.12,
      withdrawal: 0,
    });
    // A small opening deposit, or a total with no movement behind it, stays an own deposit.
    expect(
      brokerRows({
        balance: 1,
        flows: [{ kind: 'deposit', amount: 0.5, time: 1, opening: true }],
      })[0].type,
    ).toBe('own');
    expect(brokerRows({ balance: 1, deposit: 0.5 })[0].type).toBe('own');
  });

  it('labels a day money with its category, investor and the opening', () => {
    const t = es.funding.moves;
    const a = account({
      '2026-12-01': {
        balance: 10000,
        flows: [{ kind: 'deposit', amount: 10000, time: 1, opening: true }],
        moves: [{ type: 'contribution', amount: 10000, sourceId: 'a', opening: true }],
      },
      '2026-12-02': { balance: 9900, withdrawal: 100 },
    });
    expect(dayMoveLabels(a, '2026-12-01', t)).toEqual([
      'Apertura · Aporte de inversor · Juan $10,000.00',
    ]);
    expect(dayMoveLabels(a, '2026-12-02', t)).toEqual(['Otro retiro $100.00']);
    expect(dayMoveLabels(a, '2026-12-03', t)).toEqual([]);
    // The opening deposit is already the size: it adds no capital.
    expect(capitalAt(a, '2027-01').total).toBe(10000);
  });
});

describe('investorSchedule', () => {
  it('sets payouts against the oldest unpaid month first', () => {
    const a = account({
      '2027-01-05': {
        balance: 1,
        withdrawal: 400,
        moves: [{ type: 'payout', amount: 400, sourceId: 'a' }],
      },
    });
    const rows = investorSchedule(a, 'a', [
      { month: '2026-11', pnl: 0 },
      { month: '2026-12', pnl: 0 },
      { month: '2027-01', pnl: 0 },
    ]);
    // Juan is owed a fixed 250 a month.
    expect(rows.map((r) => [r.month, r.owed, r.paid, r.status])).toEqual([
      ['2026-11', 250, 250, 'paid'],
      ['2026-12', 250, 150, 'partial'],
      ['2027-01', 250, 0, 'pending'],
    ]);
    expect(investorSchedule(a, 'b', [{ month: '2026-11', pnl: -100 }])[0].status).toBe('none');
  });
});

describe('reinvested returns and the cushion (Cris, 2026-12-26)', () => {
  // $2,000 account, Juan put in $1,000 at a fixed 5%; both switches on by default.
  const cushion = (days: FundingAccount['days'], extra: Partial<FundingAccount> = {}) => ({
    size: 2000,
    startDate: '2026-12-01',
    monthlyGoalPct: 10,
    days,
    sources: [{ id: 'a', name: 'Juan', amount: 1000, mode: 'fixed' as const, pct: 5 }],
    ...extra,
  });
  const december = { '2026-12-31': { balance: 2200 } };

  it("adds an investor's unpaid return to their capital when the month closes", () => {
    const a = cushion({ ...december, '2027-01-15': { balance: 2240 } });
    const jan = capitalAt(a, '2027-01');
    expect(jan.sources[0].amount).toBe(1050);
    expect(jan.total).toBe(2050);
    expect(jan.reinvested.get('a')).toBe(50);
    // January's 5% is on the new capital, and joins it again at the close.
    const split = monthSplit(a, '2027-01', 40);
    expect(split.rows[0].owed).toBe(52.5);
    expect(split.atClose.get('a')).toBe(52.5);
    expect(capitalAt(a, '2027-02').sources[0].amount).toBe(1102.5);
  });

  it("reinvests only what that month's payouts left, and not before the month it starts", () => {
    const paid = cushion({
      '2026-12-20': {
        balance: 2170,
        withdrawal: 30,
        moves: [{ type: 'payout', amount: 30, sourceId: 'a' }],
      },
      ...december,
    });
    expect(capitalAt(paid, '2027-01').sources[0].amount).toBe(1020);
    const later = cushion(december, {
      sources: [
        {
          id: 'a',
          name: 'Juan',
          amount: 1000,
          mode: 'fixed' as const,
          pct: 5,
          reinvestFrom: '2027-01',
        },
      ],
    });
    expect(capitalAt(later, '2027-01').sources[0].amount).toBe(1000);
    const off = cushion(december, {
      sources: [
        { id: 'a', name: 'Juan', amount: 1000, mode: 'fixed' as const, pct: 5, reinvest: false },
      ],
    });
    expect(capitalAt(off, '2027-01').sources[0].amount).toBe(1000);
  });

  it('carries what the trader kept into the next month, covering the investor first', () => {
    const a = cushion({ ...december, '2027-01-15': { balance: 2240 } });
    // December: +$200, Juan's $50 stays in the account as his capital, $150 is the cushion.
    expect(monthCarry(a, '2026-12')).toEqual({
      offered: 0,
      carried: 0,
      covered: 0,
      toGoal: 0,
      closing: 150,
    });
    const carry = monthCarry(a, '2027-01');
    expect(carry).toEqual({
      offered: 150,
      carried: 150,
      covered: 52.5,
      toGoal: 97.5,
      closing: 137.5,
    });
    // The goal is 10% of $2,200: January starts with $97.50 of it.
    const jan = monthProgress(a, '2027-01', undefined, carry);
    expect([jan.goal, jan.pnl, jan.progress, jan.remaining]).toEqual([220, 40, 137.5, 82.5]);
    expect(jan.ratio).toBeCloseTo(0.625);
  });

  it('takes profit withdrawals out of the cushion, never below zero, and can be turned off', () => {
    const withdrawn = cushion({
      ...december,
      '2027-01-10': { balance: 2140, withdrawal: 100, moves: [{ type: 'profit', amount: 100 }] },
    });
    // $100 out of the $150 cushion leaves $50, which only covers part of Juan's $52.50.
    expect(monthCarry(withdrawn, '2027-01')).toMatchObject({
      covered: 50,
      toGoal: 0,
      closing: 37.5,
    });
    expect(monthCarry(withdrawn, '2027-02').carried).toBe(37.5);
    const lost = cushion({ '2026-12-31': { balance: 1900 } });
    expect(monthCarry(lost, '2027-01').carried).toBe(0);
    expect(monthCarry(cushion(december, { carryCushion: false }), '2027-01')).toEqual({
      offered: 0,
      carried: 0,
      covered: 0,
      toGoal: 0,
      closing: 0,
    });
  });

  it('lowers the cushion counted this month as soon as money is taken out', () => {
    const half = cushion({
      ...december,
      '2027-01-10': { balance: 2190, withdrawal: 50, moves: [{ type: 'profit', amount: 50 }] },
    });
    // $97.50 counted toward the goal drops to $47.50 the day $50 is taken out.
    expect(monthCarry(half, '2027-01')).toMatchObject({ covered: 52.5, toGoal: 47.5 });
  });

  it('starts a month from zero when the owner says not to use the cushion', () => {
    const a = cushion(
      { ...december, '2027-01-15': { balance: 2240 } },
      { cushionUse: { '2027-01': false } },
    );
    expect(monthCarry(a, '2027-01')).toEqual({
      offered: 150,
      carried: 0,
      covered: 0,
      toGoal: 0,
      closing: 0,
    });
    // January kept nothing beyond Juan's return, so February starts with no cushion either.
    expect(monthCarry(a, '2027-02').offered).toBe(0);
    const used = cushion(december, { cushionUse: { '2027-01': true } });
    expect(monthCarry(used, '2027-01').carried).toBe(150);
  });

  it('shows reinvested months in the schedule and keeps them out of what is pending', () => {
    const a = cushion({ ...december, '2027-01-15': { balance: 2240 } });
    const months = [
      { month: '2026-12', pnl: 200 },
      { month: '2027-01', pnl: 40 },
    ];
    expect(
      investorSchedule(a, 'a', months).map((r) => [
        r.month,
        r.capital,
        r.owed,
        r.reinvested,
        r.status,
      ]),
    ).toEqual([
      ['2026-12', 1000, 50, 50, 'reinvested'],
      ['2027-01', 1050, 52.5, 52.5, 'reinvested'],
    ]);
    expect(investorLedger(a, [months[0]], '', '2027-01')[0].pending).toBe(0);
  });
});
