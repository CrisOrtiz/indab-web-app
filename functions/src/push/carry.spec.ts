import { describe, expect, it } from 'vitest';
import { type CarryAccount, cushionToGoal } from './carry.js';

// The same case as the web app's spec: $2,000, Juan $1,000 at a fixed 5%, +$200 in December.
const account = (extra: Partial<CarryAccount> = {}): CarryAccount => ({
  size: 2000,
  startDate: '2026-12-01',
  days: { '2026-12-31': { balance: 2200 }, '2027-01-15': { balance: 2240 } },
  sources: [{ id: 'a', amount: 1000, mode: 'fixed', pct: 5 }],
  ...extra,
});

describe('cushionToGoal', () => {
  it("counts what December left beyond Juan's return toward January's goal", () => {
    expect(cushionToGoal(account(), '2026-12')).toBe(0);
    // $150 kept, January owes Juan 5% of $1,050 = $52.50, so $97.50 counts.
    expect(cushionToGoal(account(), '2027-01')).toBe(97.5);
  });

  it('takes out money withdrawn this month, and none when started from zero or turned off', () => {
    const withdrawn = account({
      days: {
        '2026-12-31': { balance: 2200 },
        '2027-01-10': { balance: 2190, withdrawal: 50, moves: [{ type: 'profit', amount: 50 }] },
      },
    });
    expect(cushionToGoal(withdrawn, '2027-01')).toBe(47.5);
    expect(cushionToGoal(account({ cushionUse: { '2027-01': false } }), '2027-01')).toBe(0);
    expect(cushionToGoal(account({ carryCushion: false }), '2027-01')).toBe(0);
  });

  it('keeps paid returns out of the capital and counts an account without investors', () => {
    const paid = account({
      days: {
        '2026-12-20': {
          balance: 2150,
          withdrawal: 50,
          moves: [{ type: 'payout', amount: 50, sourceId: 'a' }],
        },
        '2026-12-31': { balance: 2200 },
      },
    });
    // Juan was paid in December: $150 kept, January owes 5% of $1,000 = $50.
    expect(cushionToGoal(paid, '2027-01')).toBe(150);
    expect(cushionToGoal(account({ sources: [] }), '2027-01')).toBe(200);
  });
});
