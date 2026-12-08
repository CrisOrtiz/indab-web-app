import { FundingGoalLine, FundingSource } from '../../core/models/funding';
import { agreedReturn, chartGoals, goalLevel, profitFor } from './goal-lines';

const fixed: FundingSource = { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 };
const profit: FundingSource = { id: 'b', name: 'Ana', amount: 2500, mode: 'profit', pct: 40 };
const account = { size: 10000, sources: [fixed, profit] };
const line = (extra: Partial<FundingGoalLine>): FundingGoalLine => ({
  id: 'l',
  label: 'Meta',
  kind: 'pct',
  value: 10,
  ...extra,
});

describe('goal lines', () => {
  it('works out what investors need', () => {
    expect(agreedReturn(fixed)).toBe(250);
    expect(agreedReturn(profit)).toBeNull();
    expect(profitFor(fixed, 10000, 250)).toBe(250);
    // Ana owns 25% and gets 40% of her part: $100 needs $1,000 of profit.
    expect(profitFor(profit, 10000, 100)).toBe(1000);
    expect(profitFor({ ...profit, pct: 0 }, 10000, 100)).toBeNull();
  });

  it('places each kind of line from the month start', () => {
    expect(goalLevel(line({ kind: 'pct', value: 5 }), account, 12000)).toBe(12600);
    expect(goalLevel(line({ kind: 'balance', value: 15000 }), account, 12000)).toBe(15000);
    expect(goalLevel(line({ kind: 'investor', value: 250, sourceId: 'a' }), account, 12000)).toBe(
      12250,
    );
    expect(goalLevel(line({ kind: 'investor', value: 100, sourceId: 'b' }), account, 12000)).toBe(
      13000,
    );
    expect(goalLevel(line({ kind: 'investor', value: 1, sourceId: 'gone' }), account, 12000)).toBe(
      null,
    );
  });

  it('shows monthly lines only in the month view and keeps each color', () => {
    const goalLines = [
      line({ id: 'p', kind: 'pct', value: 5 }),
      line({ id: 'g', kind: 'investor', value: 1, sourceId: 'gone' }),
      line({ id: 'b', kind: 'balance', value: 15000 }),
    ];
    expect(chartGoals({ ...account, goalLines }, 10000, true)).toEqual([
      { id: 'p', label: 'Meta', level: 10500, tone: 0 },
      { id: 'b', label: 'Meta', level: 15000, tone: 2 },
    ]);
    expect(chartGoals({ ...account, goalLines }, 10000, false).map((g) => g.id)).toEqual(['b']);
    expect(chartGoals(account, 10000, true)).toEqual([]);
  });
});
