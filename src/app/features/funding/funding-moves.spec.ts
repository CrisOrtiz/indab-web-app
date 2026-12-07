import { FundingAccount } from '../../core/models/funding';
import {
  accountMoves,
  capitalAt,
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
