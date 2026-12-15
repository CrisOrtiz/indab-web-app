import { describe, expect, it } from 'vitest';
import type { Bar } from './prompt.js';
import { SWINGS_MAX, anchorPoint, rangeSwings, swingLabels, swingsAt } from './swings.js';

const T0 = Date.UTC(2026, 11, 10, 14, 0) / 1000;
/** Bars whose highs follow `highs` (lows 1 below), one minute apart. */
const bars = (highs: number[]): Bar[] =>
  highs.map((h, i) => [T0 + i * 60, h - 0.5, h, h - 1, h - 0.5, 0] as Bar);

describe('swingsAt', () => {
  it('finds alternating pivot highs and lows on exact bars', () => {
    // A head and shoulders: 3 rises, 2 dips between them.
    const list = bars([1, 2, 5, 3, 2, 3, 8, 4, 2, 3, 5, 3, 1, 1, 1]);
    const swings = swingsAt(list, 0, list.length - 1, 2);
    expect(swings.map((s) => `${s.kind[0]}${s.price}`)).toEqual([
      'h5',
      'l1',
      'h8',
      'l1',
      'h5',
      'l0',
    ]);
    expect(swings[2]).toEqual({ kind: 'high', index: 6, time: T0 + 360, price: 8 });
  });

  it('keeps the higher of two highs in a row and leaves the last two bars unconfirmed', () => {
    const list = bars([1, 4, 1, 1, 6, 1, 1, 1, 9, 1]);
    const swings = swingsAt(list, 0, list.length - 1, 2);
    expect(swings.filter((s) => s.kind === 'high').map((s) => s.price)).toEqual([6]);
    expect(swings.some((s) => s.index >= list.length - 2)).toBe(false);
  });
});

describe('rangeSwings', () => {
  it('widens the pivots until the list fits', () => {
    const wave = bars(Array.from({ length: 600 }, (_, i) => 100 + 3 * Math.sin(i / 2) + i * 0.001));
    expect(swingsAt(wave, 0, 599, 2).length).toBeGreaterThan(SWINGS_MAX);
    const swings = rangeSwings(wave, 0, 599);
    expect(swings.length).toBeGreaterThan(10);
    expect(swings.length).toBeLessThanOrEqual(SWINGS_MAX);
  });
});

describe('swingLabels', () => {
  it('names the structure against the previous swing of the same kind', () => {
    const at = (kind: 'high' | 'low', price: number) => ({ kind, index: 0, time: 0, price });
    expect(
      swingLabels([at('high', 10), at('low', 5), at('high', 12), at('low', 6), at('high', 12.05), at('low', 4)], 0.1),
    ).toEqual(['H', 'L', 'HH', 'HL', 'EQH', 'LL']);
  });
});

describe('anchorPoint', () => {
  it('moves a point onto the high or low it meant, within two bars', () => {
    const list = bars([1, 2, 5, 3, 2]);
    const index = new Map(list.map((b, i) => [b[0], i]));
    expect(anchorPoint({ time: T0 + 60, price: 1.9 }, list, index)).toEqual({ time: T0 + 120, price: 5 });
    expect(anchorPoint({ time: T0 + 180, price: 2.1 }, list, index)).toEqual({ time: T0 + 60, price: 1 });
    // Past the last bar it stays.
    expect(anchorPoint({ time: T0 + 900, price: 3 }, list, index)).toEqual({ time: T0 + 900, price: 3 });
  });
});
