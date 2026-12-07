import { FundingSource } from '../../core/models/funding';
import { splitMonth } from './funding-sources';

const source = (extra: Partial<FundingSource>): FundingSource => ({
  id: 's',
  name: 'Inversor',
  amount: 5000,
  mode: 'fixed',
  pct: 5,
  ...extra,
});

describe('splitMonth', () => {
  const sources = [
    source({ id: 'a', name: 'A', amount: 5000, mode: 'fixed', pct: 5 }),
    source({ id: 'b', name: 'B', amount: 3000, mode: 'profit', pct: 50 }),
  ];

  it('owes fixed returns on the capital and profit returns on the investor share', () => {
    const split = splitMonth(sources, 10000, 1000);
    expect(split.rows.map((r) => r.owed)).toEqual([250, 150]);
    expect(split.rows.map((r) => r.share)).toEqual([0.5, 0.3]);
    expect(split.own).toEqual({ amount: 2000, share: 0.2 });
    expect(split.owedTotal).toBe(400);
    expect(split.keeps).toBe(600);
    expect(split.fixedTotal).toBe(250);
  });

  it('owes profit investors nothing in a losing month, fixed ones still', () => {
    const split = splitMonth(sources, 10000, -300);
    expect(split.rows.map((r) => r.owed)).toEqual([250, 0]);
    expect(split.keeps).toBe(-550);
  });

  it('treats an account without sources as all the trader own', () => {
    expect(splitMonth([], 10000, 500)).toMatchObject({
      rows: [],
      own: { amount: 10000, share: 1 },
      owedTotal: 0,
      keeps: 500,
    });
  });
});
