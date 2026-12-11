import { describe, expect, it } from 'vitest';
import {
  atr,
  ema,
  mergeBars,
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
});
