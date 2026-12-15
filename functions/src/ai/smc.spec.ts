import { describe, expect, it } from 'vitest';
import type { Bar } from './prompt.js';
import { detectSmc, sessionOf, smcBlock } from './smc.js';
import { rangeSwings } from './swings.js';

const T0 = Date.UTC(2026, 11, 10, 0, 0) / 1000;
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
const smc = (bars: Bar[], atr = 2) =>
  detectSmc(bars, rangeSwings(bars, 0, bars.length - 1), { first: 0, last: bars.length - 1, atr });

describe('detectSmc', () => {
  it('marks a BOS, then a CHoCH against it, with the order block of the break', () => {
    const bars = path([
      [0, 100],
      [10, 110],
      [20, 104],
      [30, 115],
      [45, 95],
    ]);
    const f = smc(bars);
    expect(f.structure.map((b) => `${b.kind} ${b.dir}`)).toEqual(['BOS bullish', 'CHoCH bearish']);
    expect(f.structure[0].swing.price).toBe(110.5);
    expect(f.trend).toBe('bearish');
    const bull = f.orderBlocks.find((z) => z.dir === 'bullish')!;
    expect(bull.start).toBe(20);
    expect(bull.touched).toBe(true);
  });

  it('finds a fair value gap and whether price came back into it', () => {
    const t = (i: number) => T0 + i * 60;
    const bars: Bar[] = [
      [t(0), 100, 101, 99, 100, 0],
      [t(1), 100, 110.5, 99.5, 110, 0],
      [t(2), 110, 111, 105, 110.5, 0],
      [t(3), 110.5, 111, 103, 104, 0],
      [t(4), 104, 106, 103.5, 105, 0],
      [t(5), 105, 106, 104, 105.5, 0],
    ];
    const fvg = smc(bars).fvgs.find((z) => z.dir === 'bullish')!;
    expect([fvg.bottom, fvg.top]).toEqual([101, 105]);
    expect(fvg.touched).toBe(true);
    expect(fvg.filled).toBe(false);
  });

  it('finds a sweep of the highs that closed back below them', () => {
    const bars = path([
      [0, 100],
      [10, 110],
      [20, 104],
      [30, 109],
    ]);
    bars.push([T0 + 31 * 60, 109, 112, 108.5, 109.5, 0]);
    bars.push([T0 + 32 * 60, 109.5, 109.8, 107, 107.5, 0]);
    const sweep = smc(bars).sweeps.find((s) => s.side === 'buy-side')!;
    expect(sweep.index).toBe(31);
    expect(sweep.swing.price).toBe(110.5);
    expect(sweep.extreme).toBe(112);
  });

  it('reads AMD: a tight box, a false break below it and the real move up', () => {
    const t = (i: number) => T0 + i * 60;
    const bars: Bar[] = Array.from({ length: 20 }, (_, i) => [t(i), 100, 100.5, 99.5, 100.2, 0] as Bar);
    bars.push([t(20), 100, 100.2, 97, 99.8, 0]);
    for (let i = 21; i < 30; i++) {
      const c = 100 + (i - 20);
      bars.push([t(i), c - 1, c + 0.3, c - 1.3, c, 0]);
    }
    const a = smc(bars, 1).amd.find((x) => x.start === 0)!;
    expect([a.end, a.low, a.high]).toEqual([19, 99.5, 100.5]);
    expect(a.manipulation).toEqual({ index: 20, side: 'below', extreme: 97 });
    expect(a.distribution).toEqual({ index: 21, dir: 'bullish' });
  });

  it('writes every kind in the prompt with ready drawings and the session', () => {
    const bars = path([
      [0, 100],
      [10, 110],
      [20, 104],
      [30, 115],
      [45, 95],
    ]);
    const lines = smcBlock(smc(bars), bars, 60, (n) => n.toFixed(2), String, 'es').join('\n');
    expect(lines).toContain('CHoCH bearish');
    expect(lines).toContain('"label":"Order block alcista"');
    expect(lines).toContain('(Asia session)');
    expect(sessionOf(Date.UTC(2026, 11, 10, 13) / 1000)).toBe('New York');
  });
});
