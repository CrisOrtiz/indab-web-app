import type { TradeMarketStatus } from '../../../core/models/broker-trading';
import { MAX_BAR_DAYS, marketDay, seenText, statusAt, weekdayText } from './market-day';

const at = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m);

// Gold's week: Friday until 22:00, closed Saturday, open again Sunday 23:00 (UTC).
const gold: TradeMarketStatus = {
  state: 'open',
  changeAt: at(11, 22),
  holiday: false,
  sessions: [
    [at(11, 0), at(11, 22)],
    [at(13, 23), at(14, 22)],
  ],
};

describe('statusAt', () => {
  it('counts down to the next open from the kept sessions', () => {
    expect(statusAt(gold, at(12, 20))).toEqual({
      ...gold,
      state: 'closed',
      changeAt: at(13, 23),
    });
    expect(statusAt(gold, at(14, 1))).toEqual({ ...gold, state: 'open', changeAt: at(14, 22) });
    expect(statusAt(gold, at(20, 0))!.changeAt).toBeNull();
  });

  it('leaves what it cannot work out as it was', () => {
    expect(statusAt(null, at(12, 0))).toBeNull();
    const plain: TradeMarketStatus = { state: 'open', changeAt: null, holiday: false };
    expect(statusAt(plain, at(12, 0))).toBe(plain);
    const disabled = { ...gold, state: 'disabled' as const };
    expect(statusAt(disabled, at(14, 1))).toBe(disabled);
    expect(statusAt({ ...gold, state: 'closeOnly' }, at(14, 1))!.state).toBe('closeOnly');
  });
});

describe('marketDay', () => {
  it('lays today’s sessions on a 00:00-24:00 bar in the user’s zone', () => {
    expect(marketDay(gold.sessions!, at(11, 12), 'UTC')).toEqual({
      start: at(11, 0),
      days: [{ start: at(11, 0), at: 0 }],
      open: [{ from: 0, to: 91.67 }],
      now: 50,
    });
    // Closing later today keeps a single day.
    expect(marketDay(gold.sessions!, at(11, 12), 'UTC', at(11, 22)).days).toHaveLength(1);
    // Sunday: only the last hour is open.
    expect(marketDay(gold.sessions!, at(13, 6), 'UTC').open).toEqual([{ from: 95.83, to: 100 }]);
    // Saturday is closed all day.
    expect(marketDay(gold.sessions!, at(12, 6), 'UTC').open).toEqual([]);
  });

  it('uses the day of the user’s zone, not UTC', () => {
    // 02:00 UTC on Saturday is still Friday 22:00 in La Paz (UTC-4).
    const day = marketDay(gold.sessions!, at(12, 2), 'America/La_Paz');
    expect(day.start).toBe(at(11, 4));
    expect(day.open).toEqual([{ from: 0, to: 75 }]);
    expect(day.now).toBe(91.67);
  });
});

describe('marketDay up to the next open', () => {
  it('runs on to the day the market opens, so the gap matches the countdown', () => {
    // Saturday 20:00 UTC, opening Sunday 23:00: two days on the bar.
    expect(marketDay(gold.sessions!, at(12, 20), 'UTC', at(13, 23))).toEqual({
      start: at(12, 0),
      days: [
        { start: at(12, 0), at: 0 },
        { start: at(13, 0), at: 50 },
      ],
      open: [{ from: 97.92, to: 100 }],
      now: 41.67,
    });
  });

  it('counts the days in the user’s zone', () => {
    // Friday 23:00 in La Paz (Saturday 03:00 UTC), opening Sunday 19:00 there: three days.
    const bar = marketDay(gold.sessions!, at(12, 3), 'America/La_Paz', at(13, 23));
    expect(bar.days.map((d) => d.start)).toEqual([at(11, 4), at(12, 4), at(13, 4)]);
    expect(bar.open.at(-1)).toEqual({ from: 93.06, to: 100 });
  });

  it('stops at a week for an opening further away', () => {
    expect(marketDay(gold.sessions!, at(12, 20), 'UTC', at(30, 0)).days).toHaveLength(MAX_BAR_DAYS);
  });
});

describe('seenText and weekdayText', () => {
  it('says when the data was read, with the date once it is old', () => {
    expect(seenText(at(12, 15, 40), at(12, 18), 'es-419', 'UTC')).toBe('15:40');
    expect(seenText(at(11, 15, 40), at(12, 18), 'es-419', 'UTC')).toMatch(/11.*dic.*15:40/);
  });

  it('names the day like the bar shows it', () => {
    expect(weekdayText(at(12, 0), 'es-419', 'UTC')).toBe('SÁB');
    expect(weekdayText(at(12, 0), 'en', 'UTC')).toBe('SAT');
    expect(weekdayText(at(13, 0), 'es-419', 'UTC', 'long')).toBe('domingo');
  });
});
