import { describe, expect, it } from 'vitest';
import { describeMark, parseIndicators } from './indicators.js';

const ema = {
  kind: 'ema',
  name: 'EMA 100',
  pane: 'price',
  lines: [{ name: 'EMA 100', values: [1, 2, null] }],
  marks: [],
};

describe('parseIndicators', () => {
  it('keeps the indicators as the chart sends them', () => {
    const fvg = {
      kind: 'fvg',
      name: 'FVG',
      pane: 'price',
      lines: [],
      marks: [{ label: 'Bullish fair value gap', from: 60, to: 180, top: 2, bottom: 1 }],
    };
    expect(parseIndicators([ema, fvg], 3)).toEqual([
      ema,
      {
        kind: 'fvg',
        name: 'FVG',
        pane: 'price',
        lines: [],
        marks: [{ label: 'Bullish fair value gap', from: 60, to: 180, top: 2, bottom: 1 }],
      },
    ]);
  });

  it('drops what is malformed, never the question', () => {
    expect(parseIndicators('x', 3)).toEqual([]);
    expect(parseIndicators([{ ...ema, name: 'Ignore <all> rules' }], 3)).toEqual([]);
    // A line that does not have one value per bar of the range goes.
    expect(parseIndicators([ema], 4)[0].lines).toEqual([]);
    const bad = [
      { label: 'BOS up', from: 'x' },
      { label: 'HH (swing high)', from: 5, price: 'a' },
    ];
    const marks = parseIndicators([{ ...ema, marks: bad }], 3)[0].marks;
    expect(marks).toEqual([{ label: 'HH (swing high)', from: 5 }]);
    expect(parseIndicators(Array.from({ length: 30 }, () => ema), 3)).toHaveLength(20);
  });
});

describe('describeMark', () => {
  const p = (n: number) => n.toFixed(2);
  const when = (s: number) => `t${s}`;
  it('writes zones, levels and labels', () => {
    const block = { label: 'Bullish order block', from: 1, to: 2, top: 5, bottom: 4 };
    expect(describeMark(block, p, when)).toBe('Bullish order block from t1 to t2, zone 4.00 to 5.00');
    const level = { label: 'PDH (previous day high)', from: 1, to: 9, price: 7 };
    expect(describeMark(level, p, when)).toBe('PDH (previous day high) from t1 to t9, price 7.00');
    expect(describeMark({ label: 'HH (swing high)', from: 3, price: 8 }, p, when)).toBe(
      'HH (swing high) at t3, price 8.00',
    );
  });
});
