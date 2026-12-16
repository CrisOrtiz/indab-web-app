import { dayRange, formatBarCountdown, inRange } from './practice-format';

describe('replay start day range', () => {
  const range = { min: '2026-01-11', max: '2026-10-11' };

  it('accepts only days inside the range', () => {
    expect(inRange('2026-01-11', range)).toBe(true);
    expect(inRange('2026-10-11', range)).toBe(true);
    expect(inRange('2026-11-09', range)).toBe(false);
    expect(inRange('2025-12-31', range)).toBe(false);
    expect(inRange('', range)).toBe(false);
  });

  it('writes the first and last days out in the site language, in UTC', () => {
    expect(dayRange(range, 'en-US')).toEqual({ from: 'Jan 11, 2026', to: 'Oct 11, 2026' });
  });
});

describe('bar countdown', () => {
  it('counts down as TradingView shows it under the last price', () => {
    expect(formatBarCountdown(59_900)).toBe('00:59');
    expect(formatBarCountdown(4 * 60_000 + 5_000)).toBe('04:05');
    expect(formatBarCountdown(3_725_000)).toBe('01:02:05');
    expect(formatBarCountdown((2 * 86_400 + 5 * 3600 + 13 * 60 + 40) * 1000)).toBe('2d 05:13');
    expect(formatBarCountdown(-5)).toBe('00:00');
  });
});
