import { compactMoney, dayDate, money, monthDate, percent, tone } from './funding-format';

describe('funding format', () => {
  it('formats money and percents in en-US', () => {
    expect(money(1250)).toBe('$1,250.00');
    expect(money(-40.5)).toBe('-$40.50');
    expect(money(12, true)).toBe('+$12.00');
    expect(money(0, true)).toBe('$0.00');
    expect(percent(1.256)).toBe('+1.26%');
    expect(percent(-0.4)).toBe('-0.40%');
    expect(percent(3, false)).toBe('3.00%');
    expect(compactMoney(121341.6)).toBe('$121.3k');
    expect(compactMoney(-950)).toBe('-$950');
  });

  it('turns days and months into dates at noon UTC', () => {
    expect(dayDate('2026-12-04').toISOString()).toBe('2026-12-04T12:00:00.000Z');
    expect(monthDate('2026-12').toISOString()).toBe('2026-12-01T12:00:00.000Z');
  });

  it('names the tone of a result', () => {
    expect(tone(3)).toBe('up');
    expect(tone(-3)).toBe('down');
    expect(tone(0)).toBe('');
  });
});
