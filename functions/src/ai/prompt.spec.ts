import { describe, expect, it } from 'vitest';
import {
  atr,
  ema,
  mergeBars,
  mergeGroups,
  parseImage,
  parseRequest,
  rsi,
  systemPrompt,
  timeframeLabel,
  userPrompt,
  utcLabel,
  type Bar,
} from './prompt.js';

const T0 = Date.UTC(2026, 11, 10, 14, 0) / 1000;
function bars(n: number, start = 2000, step = 1): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const o = start + i * step;
    return [T0 + i * 60, o, o + 2, o - 1, o + step, 100 + i] as Bar;
  });
}
const base = (over: Record<string, unknown> = {}) => ({
  action: 'explain',
  symbol: 'XAUUSD',
  barSeconds: 60,
  lang: 'es',
  from: T0 + 250 * 60,
  to: T0 + 299 * 60,
  bars: bars(300),
  ...over,
});

describe('parseRequest', () => {
  it('accepts a range with history', () => {
    const req = parseRequest(base());
    expect(req.action).toBe('explain');
    expect(req.bars).toHaveLength(300);
    expect(req.question).toBeUndefined();
  });

  it('refuses unknown actions, empty questions and long questions', () => {
    expect(() => parseRequest(base({ action: 'trade' }))).toThrow(/Unknown action/);
    expect(() => parseRequest(base({ action: 'question', question: '  ' }))).toThrow(/question/);
    expect(() => parseRequest(base({ action: 'question', question: 'x'.repeat(301) }))).toThrow(
      /too long/,
    );
  });

  it('refuses bars out of order, a single bar and too many bars', () => {
    const swapped = bars(10);
    [swapped[3], swapped[4]] = [swapped[4], swapped[3]];
    expect(() => parseRequest(base({ bars: swapped, from: T0, to: T0 + 600 }))).toThrow(/order/);
    expect(() => parseRequest(base({ from: T0, to: T0 }))).toThrow(/two bars/);
    expect(() => parseRequest(base({ bars: bars(901), from: T0, to: T0 + 900 * 60 }))).toThrow(
      /too long/,
    );
  });

  it('takes the chart RSI length (14 by default) and keeps only 5 bars after the range', () => {
    expect(parseRequest(base()).rsiLength).toBe(14);
    expect(parseRequest(base({ rsiLength: 21 })).rsiLength).toBe(21);
    expect(() => parseRequest(base({ rsiLength: 1 }))).toThrow(/RSI length/);
    expect(() => parseRequest(base({ rsiLength: 14.5 }))).toThrow(/RSI length/);
    const after = { from: T0 + 250 * 60, to: T0 + 290 * 60 };
    expect(parseRequest(base({ ...after, bars: bars(296) })).bars).toHaveLength(296);
    const kept = parseRequest(base({ ...after, bars: bars(300) })).bars;
    expect(kept).toHaveLength(296);
    expect(kept[295][0]).toBe(T0 + 295 * 60);
  });

  it('falls back to Spanish for unknown languages', () => {
    expect(parseRequest(base({ lang: 'fr' })).lang).toBe('es');
  });
});

describe('indicators', () => {
  it('computes the EMA from its simple average seed', () => {
    const out = ema([1, 2, 3, 4], 3);
    expect(out[1]).toBeNaN();
    expect(out[2]).toBe(2);
    expect(out[3]).toBe(3);
  });

  it('gives an RSI of 100 when the price only rises', () => {
    const out = rsi(Array.from({ length: 20 }, (_, i) => i));
    expect(out[13]).toBeNaN();
    expect(out[14]).toBe(100);
  });

  it('averages the true range', () => {
    const out = atr(bars(20), 14);
    expect(out[12]).toBeNaN();
    expect(out[13]).toBeCloseTo(3);
  });
});

describe('prompt', () => {
  it('merges long ranges into the given rows', () => {
    const merged = mergeBars(bars(10), 3);
    expect(merged).toHaveLength(3);
    expect(merged[0][1]).toBe(2000);
    expect(merged[2][4]).toBe(2010);
  });

  it('splits the bars into the same groups it merges', () => {
    expect(mergeGroups(10, 3)).toEqual([
      [0, 2],
      [3, 6],
      [7, 9],
    ]);
    expect(mergeGroups(2, 120)).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('labels times and timeframes', () => {
    expect(utcLabel(T0)).toBe('2026-12-10 14:00 UTC');
    expect(timeframeLabel(60)).toBe('1m');
    expect(timeframeLabel(14400)).toBe('4h');
    expect(timeframeLabel(86400)).toBe('1D');
  });

  it('asks in the user language', () => {
    expect(systemPrompt({ lang: 'pt' })).toContain('Brazilian Portuguese');
    expect(systemPrompt({ lang: 'es' })).toContain('Latin American Spanish');
  });

  it('writes the range, indicators, news and bars', () => {
    const req = parseRequest(base({ action: 'question', question: '¿Por qué subió?' }));
    const text = userPrompt(req, [
      {
        time: T0 + 260 * 60,
        name: 'Nonfarm Payrolls',
        country: 'US',
        impact: 'high',
        actual: '250K',
        forecast: '180K',
        previous: '150K',
      },
    ]);
    expect(text).toContain('¿Por qué subió?');
    expect(text).toContain('(50 bars)');
    expect(text).toContain('EMA200');
    expect(text).toContain('Nonfarm Payrolls');
    expect(text).toContain('actual 250K, forecast 180K');
    expect(text).toContain('2026-12-10 18:10 UTC, 2250.00');
    expect(userPrompt(parseRequest(base()), [])).toContain('- none');
  });

  it('asks for chart patterns on the swing points it lists with their exact bars', () => {
    // A rise to bar 270, a dip to bar 280, a higher high at bar 290 and a fall after it.
    const list = bars(300).map((b, i) => {
      const level =
        i < 270
          ? 2000 + i * 0.1
          : i < 280
            ? 2027 - (i - 270)
            : i < 290
              ? 2017 + (i - 280) * 2
              : 2037 - (i - 290);
      return [b[0], level, level + 2, level - 1, level + 0.5, 0] as Bar;
    });
    const req = parseRequest(base({ action: 'patterns', bars: list }));
    const text = userPrompt(req, []);
    expect(text).toContain('Find the chart patterns and smart money concepts');
    expect(text).toContain('SWING POINTS');
    expect(text).toContain('CHART PATTERNS FOUND BY CODE');
    expect(text).toContain('SMART MONEY CONCEPTS FOUND BY CODE');
    expect(text).toContain(`high ${T0 + 270 * 60} = 2026-12-10 18:30 UTC @ 2029.00`);
    expect(text).toContain(`low ${T0 + 280 * 60} = 2026-12-10 18:40 UTC @ 2016.00`);
    expect(text).toContain(`HH high ${T0 + 290 * 60} = 2026-12-10 18:50 UTC @ 2039.00`);
    expect(systemPrompt(req)).toContain('"headshoulders" (7 points');
  });

  it('asks for the candlestick patterns found by code (Cris, 2026-12-15)', () => {
    const req = parseRequest(base({ action: 'candles' }));
    const text = userPrompt(req, []);
    expect(text).toContain('Find the Japanese candlestick patterns');
    expect(text).toContain('CANDLESTICK PATTERNS FOUND BY CODE');
    // Each question gets only the blocks it reads, to spend less.
    expect(text).not.toContain('CHART PATTERNS FOUND BY CODE');
    expect(userPrompt(parseRequest(base({ action: 'patterns' })), [])).not.toContain(
      'CANDLESTICK PATTERNS FOUND BY CODE',
    );
  });

  it('takes a picture of the chart for the questions about its shapes (Cris, 2026-12-15)', () => {
    const image = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const req = parseRequest(base({ action: 'patterns', image }));
    expect(req.image).toEqual({ mimeType: 'image/jpeg', data: '/9j/4AAQSkZJRg==' });
    expect(userPrompt(req, [])).toContain('A picture of the student’s chart is attached');
    // "¿Cumple mi plan?" goes without; a broken or huge picture is left out.
    expect(parseRequest(base({ action: 'plan', image })).image).toBeUndefined();
    expect(userPrompt(parseRequest(base({ action: 'plan', image })), [])).not.toContain(
      'picture',
    );
    expect(parseImage('data:text/html;base64,PGI+')).toBeUndefined();
    expect(parseImage(`data:image/png;base64,${'A'.repeat(500_000)}`)).toBeUndefined();
    expect(parseImage(42)).toBeUndefined();
  });

  it('lists the RSI divergences the chart marks in the range, with the RSI of each row', () => {
    // Flat bars, then a dip to a low at bar 60 and a lower low at bar 80 on a gentler fall:
    // the RSI makes a higher low, the chart's "Bull".
    const closes = Array.from({ length: 100 }, (_, i) => {
      if (i >= 50 && i <= 60) return 2000 - (i - 50) * 3;
      if (i > 60 && i < 70) return 1970 + (i - 60) * 2;
      if (i >= 70 && i <= 80) return 1988 - (i - 70) * 2;
      if (i > 80) return 1968 + (i - 80) * 2;
      return 2000 + (i % 2);
    });
    const list: Bar[] = closes.map((c, i) => {
      const o = i ? closes[i - 1] : c;
      return [T0 + i * 60, o, Math.max(o, c) + 0.5, Math.min(o, c) - 0.5, c, 0];
    });
    const req = parseRequest(
      base({ bars: list.slice(0, 86), from: T0 + 40 * 60, to: T0 + 85 * 60, action: 'technicals' }),
    );
    const text = userPrompt(req, []);
    expect(text).toContain('RSI14 divergences the student');
    expect(text).toMatch(/- Bullish \("Bull"\) at 2026-12-10 15:20 UTC: price low 1967\.50/);
    expect(text).toContain('below the low 1969.50 of 2026-12-10 15:00 UTC');
    expect(text).toContain('RSI14 at the close');
    // Bar 85 (the range's last) has no 5 bars after it: no pivot there, just its row.
    expect(text).toMatch(/2026-12-10 15:25 UTC, [\d.]+, [\d.]+, [\d.]+, 1978\.00, \d+\.\d/);
    // A range that stops before the second low has none.
    const before = parseRequest(
      base({ bars: list.slice(0, 75), from: T0 + 40 * 60, to: T0 + 70 * 60 }),
    );
    expect(userPrompt(before, [])).toMatch(/chart marks none in the range:\n- none/);
  });

  it("adds the student's indicators as the chart draws them", () => {
    const range = { from: T0 + 250 * 60, to: T0 + 252 * 60, bars: bars(253) };
    const req = parseRequest(
      base({
        ...range,
        indicators: [
          {
            kind: 'rsi',
            name: 'RSI 14',
            pane: 'own',
            lines: [
              { name: 'RSI 14', values: [61.98, 63.123456, null] },
              { name: 'RSI 14 smoothing (SMA)', values: [55, 56, 57] },
            ],
            marks: [],
          },
          {
            kind: 'fvg',
            name: 'FVG',
            pane: 'price',
            lines: [],
            marks: [
              {
                label: 'Bullish fair value gap',
                from: T0 + 250 * 60,
                to: T0 + 252 * 60,
                top: 2252.5,
                bottom: 2251,
              },
            ],
          },
          { kind: 'structure', name: 'BOS/CHoCH 5', pane: 'price', lines: [], marks: [] },
        ],
      }),
    );
    const text = userPrompt(req, []);
    expect(text).toContain('- RSI 14 (lines in the bar rows: RSI 14, RSI 14 smoothing (SMA))');
    expect(text).toContain(
      '  - Bullish fair value gap from 2026-12-10 18:10 UTC to 2026-12-10 18:12 UTC, ' +
        'zone 2251.00 to 2252.50',
    );
    expect(text).toContain('- BOS/CHoCH 5: nothing drawn in this range');
    // The chart's RSI replaces the server's own column; values at each row's bar.
    expect(text).toContain('open, high, low, close, RSI 14, RSI 14 smoothing (SMA), volume');
    expect(text).not.toContain('RSI14 at the close');
    expect(text).toMatch(/18:11 UTC, [\d., ]+, 63\.12, 56, \d+\n/);
    expect(text).toMatch(/18:12 UTC, [\d., ]+, n\/a, 57, \d+\n/);
    // Without any: the list says none and the server's RSI stays.
    const plain = userPrompt(parseRequest(base(range)), []);
    expect(plain).toMatch(/as the chart draws them over the range[^\n]*\n- none/);
    expect(plain).toContain('RSI14 at the close');
  });
});
