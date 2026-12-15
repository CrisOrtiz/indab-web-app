import type { Bar } from './prompt.js';

/**
 * The range's swing highs and lows (a zigzag of pivots), written in the prompt so the chart AI
 * draws chart patterns on the real highs and lows: with more than PROMPT_ROWS bars the rows are
 * merged and their times no longer say which bar made a high (Cris, 2026-12-15).
 */

export interface Swing {
  kind: 'high' | 'low';
  /** Index into the bars. */
  index: number;
  time: number;
  price: number;
}

/** Swings listed in the prompt at most: a larger range uses wider pivots. */
export const SWINGS_MAX = 40;
/** Bars each side of a pivot at least: the last bars of the range need fewer than `depth`. */
const RIGHT_MIN = 2;

/**
 * Pivot highs and lows of `bars[start..end]` that stand out over `depth` bars each side
 * (fewer at either end of the bars, at least RIGHT_MIN), alternating high and low: of two highs
 * in a row the higher stays, of two lows the lower.
 */
export function swingsAt(bars: readonly Bar[], start: number, end: number, depth: number): Swing[] {
  const out: Swing[] = [];
  for (let i = start; i <= end; i++) {
    // Bars before the range (the history sent with it) count on the left.
    const right = Math.min(depth, end - i);
    const from = Math.max(0, i - depth);
    if (right < RIGHT_MIN || i - from < RIGHT_MIN) continue;
    let high = true;
    let low = true;
    for (let j = from; j <= i + right; j++) {
      if (j === i) continue;
      // Ties: the first bar of a flat top or bottom is the pivot.
      if (j < i ? bars[j][2] >= bars[i][2] : bars[j][2] > bars[i][2]) high = false;
      if (j < i ? bars[j][3] <= bars[i][3] : bars[j][3] < bars[i][3]) low = false;
    }
    // An outside bar can be both; it counts as the side the zigzag needs next.
    const kinds: Swing['kind'][] = [];
    if (high) kinds.push('high');
    if (low) kinds.push('low');
    if (kinds.length === 2 && out.length && out[out.length - 1].kind === 'high') kinds.reverse();
    for (const kind of kinds) {
      const swing: Swing = {
        kind,
        index: i,
        time: bars[i][0],
        price: kind === 'high' ? bars[i][2] : bars[i][3],
      };
      const prev = out[out.length - 1];
      if (prev && prev.kind === kind) {
        const better = kind === 'high' ? swing.price > prev.price : swing.price < prev.price;
        if (better) out[out.length - 1] = swing;
      } else {
        out.push(swing);
      }
    }
  }
  return out;
}

/** The swings of the range, with pivots wide enough to list at most SWINGS_MAX of them. */
export function rangeSwings(bars: readonly Bar[], start: number, end: number): Swing[] {
  const length = end - start + 1;
  let depth = Math.min(8, Math.max(2, Math.round(length / 30)));
  let swings = swingsAt(bars, start, end, depth);
  while (swings.length > SWINGS_MAX && depth < 30) {
    depth += 2;
    swings = swingsAt(bars, start, end, depth);
  }
  return swings.slice(-SWINGS_MAX);
}

/**
 * Each swing's place in the structure against the previous one of its kind: HH (higher high),
 * LH, HL (higher low), LL, or EQH/EQL when within `tolerance` of it.
 */
export function swingLabels(swings: readonly Swing[], tolerance: number): string[] {
  return swings.map((s, i) => {
    const prev = swings.slice(0, i).reverse().find((x) => x.kind === s.kind);
    if (!prev) return s.kind === 'high' ? 'H' : 'L';
    if (Math.abs(s.price - prev.price) <= tolerance) return s.kind === 'high' ? 'EQH' : 'EQL';
    if (s.kind === 'high') return s.price > prev.price ? 'HH' : 'LH';
    return s.price > prev.price ? 'HL' : 'LL';
  });
}

/** Bars each side where a pattern's point looks for the high or low it meant. */
export const ANCHOR_BARS = 2;

/**
 * A pattern's point moved onto the wick it meant: the highest high (or lowest low, whichever
 * side of the bar the price is nearer) within ANCHOR_BARS of its bar. A point past the last bar
 * stays as it is.
 */
export function anchorPoint(
  point: { time: number; price: number },
  bars: readonly Bar[],
  index: ReadonlyMap<number, number>,
): { time: number; price: number } {
  const i = index.get(point.time);
  if (i === undefined) return point;
  const high = Math.abs(point.price - bars[i][2]) <= Math.abs(point.price - bars[i][3]);
  let best = i;
  for (let j = Math.max(0, i - ANCHOR_BARS); j <= Math.min(bars.length - 1, i + ANCHOR_BARS); j++) {
    if (high ? bars[j][2] > bars[best][2] : bars[j][3] < bars[best][3]) best = j;
  }
  return { time: bars[best][0], price: high ? bars[best][2] : bars[best][3] };
}
