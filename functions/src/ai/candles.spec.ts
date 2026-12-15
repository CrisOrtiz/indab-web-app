import { describe, expect, it } from 'vitest';
import type { Bar } from './prompt.js';
import { candlesBlock, detectCandles } from './candles.js';

const T0 = Date.UTC(2026, 11, 10, 14, 0) / 1000;
/** Five falling bars, then the given ones. */
function after(...last: [number, number, number, number][]): Bar[] {
  const fall = Array.from(
    { length: 6 },
    (_, i) => [T0 + i * 60, 110 - 2 * i, 110.5 - 2 * i, 107.5 - 2 * i, 108 - 2 * i, 0] as Bar,
  );
  return [...fall, ...last.map(([o, h, l, c], i) => [T0 + (6 + i) * 60, o, h, l, c, 0] as Bar)];
}
const detect = (bars: Bar[]) =>
  detectCandles(bars, [], { first: 0, last: bars.length - 1, atr: 2, lang: 'es' });

describe('detectCandles', () => {
  it('finds a bullish engulfing after a fall, confirmed by the next close', () => {
    const bars = after([98, 98.5, 95.5, 96], [95.5, 99.5, 95, 99], [99, 101, 98.5, 100.5]);
    const found = detect(bars).find((c) => c.id === 'bullishEngulfing')!;
    expect([found.start, found.end]).toEqual([6, 7]);
    expect(found.before).toBe('down');
    expect(found.confirmed).toBe(true);
    expect(found.draw.kind).toBe('rect');
    expect(found.draw.label).toBe('Envolvente alcista');
    expect(found.draw.points.map((p) => p.price)).toEqual([99.5, 95]);
  });

  it('finds a hammer after a fall, with a box that takes in its neighbours', () => {
    const bars = after([96, 96.6, 92, 96.5], [96.5, 97, 96, 96.8]);
    const hammer = detect(bars).find((c) => c.id === 'hammer')!;
    expect(hammer.end).toBe(6);
    expect(hammer.draw.points.map((p) => p.time)).toEqual([T0 + 5 * 60, T0 + 7 * 60]);
  });

  it('writes the patterns in the prompt', () => {
    const bars = after([98, 98.5, 95.5, 96], [95.5, 99.5, 95, 99]);
    const text = candlesBlock(detect(bars), bars, (n) => n.toFixed(2), String).join('\n');
    expect(text).toContain('Bullish engulfing (bullish)');
    expect(text).toContain('no next bar yet');
  });
});
