import { describe, expect, it } from 'vitest';
import { atr, type Bar } from './prompt.js';
import { detectPatterns, patternsBlock } from './patterns.js';
import { rangeSwings } from './swings.js';

const T0 = Date.UTC(2026, 11, 10, 14, 0) / 1000;
/** Bars along straight lines between the knots [bar, price]: wicks half a point past the body. */
function path(knots: [number, number][]): Bar[] {
  const prices: number[] = [];
  for (let k = 1; k < knots.length; k++) {
    const [[i0, p0], [i1, p1]] = [knots[k - 1], knots[k]];
    for (let i = i0; i < i1; i++) prices.push(p0 + ((p1 - p0) * (i - i0)) / (i1 - i0));
  }
  prices.push(knots[knots.length - 1][1]);
  return prices.map((c, i) => {
    const o = i ? prices[i - 1] : c;
    return [T0 + i * 60, o, Math.max(o, c) + 0.5, Math.min(o, c) - 0.5, c, 0] as Bar;
  });
}
const find = (knots: [number, number][], lang: 'es' | 'en' = 'es') => {
  const bars = path(knots);
  const last = bars.length - 1;
  return {
    bars,
    patterns: detectPatterns(bars, rangeSwings(bars, 0, last), {
      last,
      barSeconds: 60,
      atr: atr(bars)[last],
      lang,
    }),
  };
};

describe('detectPatterns', () => {
  it('finds a confirmed double top with its neckline and measured target', () => {
    const { patterns } = find([
      [0, 100],
      [20, 120],
      [30, 108],
      [40, 120],
      [55, 100],
      [60, 98],
    ]);
    const top = patterns.find((p) => p.id === 'doubleTop')!;
    expect(top.confirmed).toBe(true);
    expect(top.level).toBe(107.5);
    expect(top.height).toBe(13);
    expect(top.target).toBe(94.5);
    expect(top.reached).toBe(false);
    expect(top.draw.map((d) => d.kind)).toEqual(['trend', 'hray', 'arrow']);
    expect(top.draw[0].label).toBe('Doble techo');
    expect(top.draw[0].points.map((p) => p.price)).toEqual([120.5, 120.5]);
  });

  it('finds an inverse head and shoulders, broken above its neckline', () => {
    const { bars, patterns } = find(
      [
        [0, 110],
        [5, 120],
        [12, 100],
        [20, 110],
        [30, 92],
        [38, 110],
        [48, 101],
        [56, 112],
        [62, 114],
      ],
      'en',
    );
    const hs = patterns.find((p) => p.id === 'headShouldersBottom')!;
    expect(hs.bias).toBe('bullish');
    expect(hs.confirmed).toBe(true);
    expect(hs.height).toBe(19);
    expect(hs.target).toBe(129.5);
    const [shape, neck] = hs.draw;
    expect(shape.kind).toBe('headshoulders');
    expect(shape.label).toBe('Inverse H&S');
    expect(shape.points.map((p) => p.price)).toEqual([120.5, 99.5, 110.5, 91.5, 110.5, 100.5, 110.5]);
    // The pattern ends on the bar that closed above the neckline.
    expect(shape.points[6].time).toBe(bars[hs.breakout!.index][0]);
    expect(neck.kind).toBe('trend');
  });

  it('finds a symmetrical triangle still forming', () => {
    const { patterns } = find([
      [0, 100],
      [8, 120],
      [16, 104],
      [24, 116],
      [32, 108],
      [40, 112],
    ]);
    const triangle = patterns.find((p) => p.id === 'symmetricalTriangle')!;
    expect(triangle.confirmed).toBe(false);
    expect(triangle.draw).toHaveLength(1);
    expect(triangle.draw[0].kind).toBe('trianglepattern');
    expect(triangle.draw[0].points).toHaveLength(4);
  });

  it('finds nothing in a straight rise, and writes that in the prompt', () => {
    const { bars, patterns } = find([
      [0, 100],
      [60, 160],
    ]);
    expect(patterns).toEqual([]);
    const lines = patternsBlock(patterns, bars, (n) => n.toFixed(2), String);
    expect(lines[1]).toContain('none');
  });
});
