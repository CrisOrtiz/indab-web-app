import { describe, expect, it } from 'vitest';
import {
  type MarketHours,
  marketDetail,
  marketStatus,
  openSessions,
  toMarketHours,
  withIndabHolidays,
} from './market.js';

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
  it('keeps a holiday that runs past midnight or over several days closed (New Year 2027)', () => {
    // Pepperstone's year-end close: 31 Dec 2026 21:55 GMT+2 until the Sunday reopening.
    const eve = Date.UTC(2026, 11, 31) / 86_400_000;
    const hours: MarketHours = {
      ...gold,
      holidays: [
        {
          timeZone: 'Europe/Athens',
          date: eve,
          recurring: false,
          start: 21 * H + 55 * 60,
          end: 3 * D + 1 * H,
        },
      ],
    };
    expect(marketStatus(hours, at('2026-12-31T19:00:00Z')).state).toBe('open'); // 21:00 Athens
    for (const now of ['2026-12-31T23:59:00Z', '2027-01-01T12:00:00Z', '2027-01-01T21:00:00Z']) {
      expect(marketStatus(hours, at(now))).toMatchObject({ state: 'closed', holiday: true });
    }
    // The tooltip's bar agrees: nothing open from the early close to the Sunday reopening.
    expect(openSessions(hours, at('2026-12-31T00:00:00Z'), at('2027-01-04T00:00:00Z'))).toEqual([
      [at('2026-12-31T00:00:00Z'), at('2026-12-31T19:55:00Z')],
      [at('2027-01-03T23:00:00Z'), at('2027-01-04T00:00:00Z')],
    ]);
  });
});

describe('openSessions', () => {
  it('lays the weekly schedule on the calendar, joining sessions that run into each other', () => {
    // Friday 2026-12-11 to Tuesday 2026-12-15: Friday until 22:00, then Sunday 23:00 on.
    expect(openSessions(gold, at('2026-12-11T00:00:00Z'), at('2026-12-15T00:00:00Z'))).toEqual([
      [at('2026-12-11T00:00:00Z'), at('2026-12-11T22:00:00Z')],
      [at('2026-12-13T23:00:00Z'), at('2026-12-14T22:00:00Z')],
      [at('2026-12-14T23:00:00Z'), at('2026-12-15T00:00:00Z')],
    ]);
  });

  it('reads the schedule in its own time zone, across a daylight saving change', () => {
    // 09:30-16:00 New York, Monday to Friday; New York left summer time on 2026-11-01.
    const ny: MarketHours = {
      ...gold,
      timeZone: 'America/New_York',
      schedule: [1, 2, 3, 4, 5].map((d) => ({ start: d * D + 9.5 * H, end: d * D + 16 * H })),
    };
    expect(openSessions(ny, at('2026-10-30T00:00:00Z'), at('2026-11-03T00:00:00Z'))).toEqual([
      [at('2026-10-30T13:30:00Z'), at('2026-10-30T20:00:00Z')],
      [at('2026-11-02T14:30:00Z'), at('2026-11-02T21:00:00Z')],
    ]);
  });

  it('cuts holidays out, follows the trading mode and says when there is no schedule', () => {
    const christmas = Date.UTC(2020, 11, 25) / 86_400_000;
    const hours: MarketHours = {
      ...gold,
      holidays: [{ timeZone: 'UTC', date: christmas, recurring: true, start: 0, end: 12 * H }],
    };
    expect(openSessions(hours, at('2026-12-25T00:00:00Z'), at('2026-12-26T00:00:00Z'))).toEqual([
      [at('2026-12-25T12:00:00Z'), at('2026-12-25T22:00:00Z')],
    ]);
    expect(openSessions({ ...gold, tradingMode: 2 }, 0, D * 1000)).toEqual([]);
    expect(openSessions({ ...gold, schedule: [] }, 0, D * 1000)).toBeNull();
  });

  it('comes with the status, a day and a half back and eight days ahead', () => {
    const now = at('2026-12-09T12:00:00Z');
    const detail = marketDetail(gold, now);
    expect(detail.state).toBe('open');
    expect(detail.sessions![0][0]).toBe(now - 1.5 * D * 1000);
    expect(detail.sessions!.at(-1)![1]).toBe(now + 8 * D * 1000);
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

describe('withIndabHolidays', () => {
  it('closes symbols that rest on weekends from 17:00 New York on 31 Dec to the reopening', () => {
    // Pepperstone sent no holiday for New Year 2027 (Cris's screenshot, 2027-01-01).
    const hours = withIndabHolidays(gold);
    expect(marketStatus(hours, at('2026-12-31T21:59:00Z')).state).toBe('open'); // 16:59 NY
    expect(marketStatus(hours, at('2027-01-01T01:42:00Z'))).toMatchObject({
      state: 'closed',
      holiday: true,
    });
    expect(marketStatus(hours, at('2027-01-01T21:00:00Z')).state).toBe('closed');
    expect(marketStatus(hours, at('2027-01-03T23:00:00Z')).state).toBe('open');
    // Christmas 2028 is a Monday: reopens 18:00 New York on the day.
    expect(marketStatus(hours, at('2028-12-25T15:00:00Z')).holiday).toBe(true);
    expect(marketStatus(hours, at('2028-12-25T23:30:00Z')).state).toBe('open');
    expect(openSessions(hours, at('2026-12-31T00:00:00Z'), at('2027-01-04T00:00:00Z'))).toEqual([
      [at('2026-12-31T00:00:00Z'), at('2026-12-31T22:00:00Z')],
      [at('2027-01-03T23:00:00Z'), at('2027-01-04T00:00:00Z')],
    ]);
  });

  it('leaves round-the-clock symbols and ones with no schedule alone', () => {
    const crypto: MarketHours = { ...gold, schedule: [{ start: 0, end: 7 * D }] };
    expect(withIndabHolidays(crypto)).toBe(crypto);
    const none: MarketHours = { ...gold, schedule: [] };
    expect(withIndabHolidays(none)).toBe(none);
  });
});
