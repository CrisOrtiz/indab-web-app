/**
 * The RSI divergences the chart draws, so the chart AI talks about the same "Bull" and "Bear"
 * marks the student sees. A copy of `rsiDivergences` in
 * `src/app/features/practice/indicators.ts` (the functions package cannot import the app): keep
 * both in step. Regular divergences only, as TradingView's built-in RSI "Calculate divergence"
 * (lookback left and right 5, range 5 to 60): an RSI pivot low (below the 5 values before it, not
 * above the 5 after it) higher than the previous RSI pivot low while the price's low at that bar
 * is lower than at the previous one is bullish; pivot highs mirror it for bearish ones. Pivots are
 * 6 to 61 bars apart, and a pivot is only known 5 bars later.
 */

/** Bars left and right of an RSI pivot (the chart's `PIVOT_BARS`). */
export const PIVOT_BARS = 5;
const RANGE_MIN = 5;
const RANGE_MAX = 60;

/** A divergence from one RSI pivot to the next, as indexes into the bars. */
export interface RsiDivergence {
  kind: 'bull' | 'bear';
  from: number;
  to: number;
}

/** The price's low and high of each bar. */
export interface LowHigh {
  low: number;
  high: number;
}

/**
 * The divergences of `rsi` (one value per bar, NaN until the RSI has its period) against the
 * bars' lows and highs. The RSI's first values are skipped as the chart skips them: it has no
 * point there at all.
 */
export function rsiDivergences(bars: readonly LowHigh[], rsi: readonly number[]): RsiDivergence[] {
  const start = rsi.findIndex(Number.isFinite);
  if (start < 0) return [];
  const values = rsi.slice(start, bars.length);
  const pivot = (i: number, low: boolean) => {
    if (i < PIVOT_BARS || i + PIVOT_BARS >= values.length) return false;
    for (let k = 1; k <= PIVOT_BARS; k++) {
      const left = values[i - k];
      const right = values[i + k];
      if (
        low ? !(values[i] < left && values[i] <= right) : !(values[i] > left && values[i] >= right)
      ) {
        return false;
      }
    }
    return true;
  };
  const result: RsiDivergence[] = [];
  let lastLow: number | null = null;
  let lastHigh: number | null = null;
  for (let i = 0; i < values.length; i++) {
    for (const low of [true, false]) {
      if (!pivot(i, low)) continue;
      const previous = low ? lastLow : lastHigh;
      const apart = previous === null ? 0 : i - previous - 1;
      if (previous !== null && apart >= RANGE_MIN && apart <= RANGE_MAX) {
        const bar = bars[start + i];
        const before = bars[start + previous];
        const bull = low && values[i] > values[previous] && bar.low < before.low;
        const bear = !low && values[i] < values[previous] && bar.high > before.high;
        if (bull || bear) {
          result.push({ kind: bull ? 'bull' : 'bear', from: start + previous, to: start + i });
        }
      }
      if (low) lastLow = i;
      else lastHigh = i;
    }
  }
  return result;
}
