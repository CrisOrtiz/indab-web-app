import { es } from '../../core/i18n/messages/es';
import { FundingAccount } from '../../core/models/funding';
import {
  accountMoves,
  brokerRows,
  capitalAt,
  dayMoveLabels,
  investorLedger,
  investorSchedule,
  monthSplit,
  moveTotals,
  movesOf,
} from './funding-moves';

const account = (days: FundingAccount['days']) => ({
  size: 10000,
  days,
  sources: [
    { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed' as const, pct: 5 },
    { id: 'b', name: 'María', amount: 3000, mode: 'profit' as const, pct: 50 },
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
