import { describe, expect, it } from 'vitest';
import { rsiDivergences, type LowHigh } from './divergence.js';

// The same cases as `rsiDivergences` in src/app/features/practice/indicators.spec.ts, so both
// copies find the same divergences: a V in the RSI at bars 6 and 16 and a peak at 26 and 36.
const rsiAt = (i: number) => (i === 6 ? 20 : i === 16 ? 30 : i === 26 ? 80 : i === 36 ? 70 : 50);
const series = (lows: Record<number, number>, highs: Record<number, number>, length = 45) => ({
  bars: Array.from({ length }, (_, i): LowHigh => ({ low: lows[i] ?? 95, high: highs[i] ?? 105 })),
  rsi: Array.from({ length }, (_, i) => rsiAt(i)),
});

describe('rsiDivergences', () => {
  it('finds a bullish one where the price makes a lower low and the RSI a higher one', () => {
    const { bars, rsi } = series({ 6: 90, 16: 85 }, {});
    expect(rsiDivergences(bars, rsi)).toEqual([{ kind: 'bull', from: 6, to: 16 }]);
  });

  it('finds a bearish one where the price makes a higher high and the RSI a lower one', () => {
    const { bars, rsi } = series({}, { 26: 110, 36: 115 });
    expect(rsiDivergences(bars, rsi)).toEqual([{ kind: 'bear', from: 26, to: 36 }]);
  });

  it('needs the pivots 6 to 61 bars apart, as TradingView counts its range', () => {
    const bars = Array.from({ length: 20 }, (_, i) => ({
      low: i === 6 ? 90 : i === 11 ? 85 : 95,
      high: 105,
    }));
    const rsi = bars.map((_, i) => (i === 6 ? 20 : i === 11 ? 30 : 50));
    expect(rsiDivergences(bars, rsi)).toEqual([]);
  });

  it('finds none when the price agrees with the RSI or the pivot is not confirmed yet', () => {
    const agree = series({ 6: 85, 16: 90 }, {});
    expect(rsiDivergences(agree.bars, agree.rsi)).toEqual([]);
    // Only 3 bars after the second low: it is not a pivot yet.
    const early = series({ 6: 90, 16: 85 }, {}, 20);
    expect(rsiDivergences(early.bars, early.rsi)).toEqual([]);
  });

  it('skips the bars before the RSI has its period, as the chart has no point there', () => {
    const { bars, rsi } = series({ 9: 90, 19: 85 }, {}, 48);
    // Three NaN in front: the V moves to bars 9 and 19, and indexes stay the bars'.
    const shifted = [NaN, NaN, NaN, ...rsi.slice(0, 45)];
    expect(rsiDivergences(bars, shifted)).toEqual([{ kind: 'bull', from: 9, to: 19 }]);
    expect(rsiDivergences(bars, bars.map(() => NaN))).toEqual([]);
  });
});
