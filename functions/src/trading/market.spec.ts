import { describe, expect, it } from 'vitest';
import { type MarketHours, marketStatus, toMarketHours } from './market.js';

const H = 3600;
const D = 24 * H;
// Gold-like week in UTC: Sunday 23:00 to Friday 22:00, with a daily break 22:00-23:00.
const gold: MarketHours = {
  timeZone: 'UTC',
  schedule: [0, 1, 2, 3, 4].map((day) => ({
    start: day * D + 23 * H,
    end: (day + 1) * D + 22 * H,
  })),
  holidays: [],
  tradingMode: 0,
};
// Wednesday 2026-12-09.
const at = (iso: string) => Date.parse(iso);

describe('marketStatus', () => {
  it('is open inside a session and says when it closes', () => {
    const s = marketStatus(gold, at('2026-12-09T15:00:00Z'));
    expect(s).toEqual({ state: 'open', changeAt: at('2026-12-09T22:00:00Z'), holiday: false });
  });

  it('is closed in the daily break and on the weekend, and says when it opens', () => {
    expect(marketStatus(gold, at('2026-12-09T22:30:00Z'))).toEqual({
      state: 'closed',
      changeAt: at('2026-12-09T23:00:00Z'),
      holiday: false,
    });
    expect(marketStatus(gold, at('2026-12-12T12:00:00Z'))).toEqual({
      state: 'closed',
      changeAt: at('2026-12-13T23:00:00Z'),
      holiday: false,
    });
  });

  it('joins sessions that run into each other', () => {
    const week: MarketHours = {
      ...gold,
      schedule: [
        { start: 0, end: 3 * D },
        { start: 3 * D, end: 5 * D },
      ],
    };
    expect(marketStatus(week, at('2026-12-07T12:00:00Z')).changeAt).toBe(
      at('2026-12-11T00:00:00Z'),
    );
  });

  it('reads the schedule in its own time zone', () => {
    // 09:30-16:00 New York, Monday to Friday.
    const ny: MarketHours = {
      ...gold,
      timeZone: 'America/New_York',
      schedule: [1, 2, 3, 4, 5].map((d) => ({ start: d * D + 9.5 * H, end: d * D + 16 * H })),
    };
    expect(marketStatus(ny, at('2026-12-09T15:00:00Z')).state).toBe('open'); // 10:00 NY
    expect(marketStatus(ny, at('2026-12-09T13:00:00Z')).state).toBe('closed'); // 08:00 NY
  });

  it('is closed on a holiday, also a recurring one, and follows the trading mode', () => {
    const christmas = Date.UTC(2020, 11, 25) / 86_400_000;
    const hours = {
      ...gold,
      holidays: [{ timeZone: 'UTC', date: christmas, recurring: true, start: null, end: null }],
    };
    expect(marketStatus(hours, at('2026-12-25T12:00:00Z'))).toMatchObject({
      state: 'closed',
      holiday: true,
    });
    expect(marketStatus(hours, at('2026-12-24T12:00:00Z')).state).toBe('open');
    expect(marketStatus({ ...gold, tradingMode: 3 }, at('2026-12-09T15:00:00Z')).state).toBe(
      'closeOnly',
    );
    expect(marketStatus({ ...gold, tradingMode: 1 }, at('2026-12-09T15:00:00Z')).state).toBe(
      'disabled',
    );
    expect(marketStatus({ ...gold, schedule: [] }, at('2026-12-12T12:00:00Z')).state).toBe('open');
  });
});

describe('toMarketHours', () => {
  it('reads cTrader symbol fields', () => {
    expect(
      toMarketHours({
        scheduleTimeZone: 'Europe/London',
        schedule: [{ startSecond: 10, endSecond: 20 }],
        holiday: [{ scheduleTimeZone: 'UTC', holidayDate: 5, isRecurring: true }],
        tradingMode: 0,
      }),
    ).toEqual({
      timeZone: 'Europe/London',
      schedule: [{ start: 10, end: 20 }],
      holidays: [{ timeZone: 'UTC', date: 5, recurring: true, start: null, end: null }],
      tradingMode: 0,
    });
  });
});
