import type { Candle } from '../../core/models/practice';
import { aiIndicators } from './chart-ai-indicators';
import { INDICATORS, readConfig } from './indicators';

const shown = (...ids: string[]) =>
  ids.map((id) => {
    const indicator = INDICATORS.find((i) => i.id === id)!;
    return { indicator, config: readConfig(indicator, undefined) };
  });

// Flat at 100, an impulse to 110 at bar 20, flat at 110: a bullish gap from bar 19 to bar 21.
const candles: Candle[] = Array.from({ length: 30 }, (_, i) => {
  const level = i < 20 ? 100 : 110;
  return {
    time: i * 60,
    open: i === 20 ? 100 : level,
    high: level + 0.2,
    low: i === 20 ? 99.8 : level - 0.2,
    close: level,
  };
});

describe('aiIndicators', () => {
  it("sends each indicator on the chart as drawn over the range, with the user's setup", () => {
    const sent = aiIndicators(shown('ema20', 'fvg', 'volume'), candles, 15 * 60, 25 * 60);
    // Volume is left out: the bars carry it.
    expect(sent.map((i) => i.name)).toEqual(['EMA 20', 'FVG']);
    const [ema, fvg] = sent;
    expect(ema).toMatchObject({ kind: 'ema', pane: 'price', marks: [] });
    expect(ema.lines).toHaveLength(1);
    // One value per bar of the range; none before the EMA has its 20 bars.
    expect(ema.lines[0].values).toHaveLength(11);
    expect(ema.lines[0].values.slice(0, 4)).toEqual([null, null, null, null]);
    expect(ema.lines[0].values[4]).toBe(100);
    expect(fvg.lines).toEqual([]);
    expect(fvg.marks).toHaveLength(1);
    expect(fvg.marks[0]).toMatchObject({ label: 'Bullish fair value gap', from: 19 * 60 });
    expect(fvg.marks[0].bottom).toBeCloseTo(100.2);
    expect(fvg.marks[0].top).toBeCloseTo(109.8);
  });

  it('leaves out marks outside the range and names each line of a multi-line indicator', () => {
    const [fvg, macd] = aiIndicators(shown('fvg', 'macd'), candles, 0, 10 * 60);
    expect(fvg.marks).toEqual([]);
    expect(macd.pane).toBe('own');
    expect(macd.lines.length).toBeGreaterThan(1);
    expect(macd.lines.every((l) => l.name.startsWith('MACD 12 26 9 '))).toBe(true);
  });
});
