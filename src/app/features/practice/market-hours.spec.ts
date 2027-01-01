import { goldClosed, newYorkOffset, nextGoldOpen } from './market-hours';

const HOUR = 3_600_000;

describe('newYorkOffset', () => {
  it('follows US daylight saving time', () => {
    // 2026: summer time from 8 March 07:00 UTC to 1 November 06:00 UTC.
    expect(newYorkOffset(Date.UTC(2026, 2, 8, 6, 59))).toBe(-5);
    expect(newYorkOffset(Date.UTC(2026, 2, 8, 7))).toBe(-4);
    expect(newYorkOffset(Date.UTC(2026, 9, 31, 12))).toBe(-4);
    expect(newYorkOffset(Date.UTC(2026, 10, 1, 6))).toBe(-5);
  });
});

describe('goldClosed', () => {
  it('closes from Friday 17:00 to Sunday 18:00 New York time, in summer and winter', () => {
    // Friday 23 October 2026 (summer): open until 20:59 UTC.
    expect(goldClosed(Date.UTC(2026, 9, 23, 20, 59))).toBe(false);
    expect(goldClosed(Date.UTC(2026, 9, 23, 21))).toBe(true);
    expect(goldClosed(Date.UTC(2026, 9, 24, 12))).toBe(true);
    expect(goldClosed(Date.UTC(2026, 9, 25, 21, 59))).toBe(true);
    expect(goldClosed(Date.UTC(2026, 9, 25, 22))).toBe(false);
    // Winter: an hour later in UTC.
    expect(goldClosed(Date.UTC(2026, 0, 9, 21, 30))).toBe(false);
    expect(goldClosed(Date.UTC(2026, 0, 9, 22))).toBe(true);
    expect(goldClosed(Date.UTC(2026, 0, 11, 22, 30))).toBe(true);
    expect(goldClosed(Date.UTC(2026, 0, 11, 23))).toBe(false);
  });

  it('closes for the daily break from 17:00 to 18:00 New York time', () => {
    // Wednesday 21 October 2026.
    expect(goldClosed(Date.UTC(2026, 9, 21, 20, 59))).toBe(false);
    expect(goldClosed(Date.UTC(2026, 9, 21, 21, 30))).toBe(true);
    expect(goldClosed(Date.UTC(2026, 9, 21, 22))).toBe(false);
  });
});

describe('gold holidays', () => {
  it('closes from 17:00 New York the evening before Christmas, New Year and Good Friday', () => {
    // New Year 2027: Thursday 31 Dec 17:00 NY (22:00 UTC) until Sunday 3 Jan 18:00 NY.
    expect(goldClosed(Date.UTC(2026, 11, 31, 21, 59))).toBe(false);
    expect(goldClosed(Date.UTC(2026, 11, 31, 23, 59))).toBe(true); // 19:59 La Paz
    expect(goldClosed(Date.UTC(2027, 0, 1, 15))).toBe(true);
    expect(goldClosed(Date.UTC(2027, 0, 1, 23, 30))).toBe(true); // Friday evening: weekend
    expect(goldClosed(Date.UTC(2027, 0, 3, 23))).toBe(false);
    // Christmas 2027 is a Saturday; Christmas 2028 a Monday: reopens 18:00 NY on the day.
    expect(goldClosed(Date.UTC(2028, 11, 25, 15))).toBe(true);
    expect(goldClosed(Date.UTC(2028, 11, 25, 23, 30))).toBe(false);
    // Good Friday 2027 is 26 March (summer time): closed from Thursday 21:00 UTC.
    expect(goldClosed(Date.UTC(2027, 2, 25, 20, 59))).toBe(false);
    expect(goldClosed(Date.UTC(2027, 2, 25, 22, 30))).toBe(true);
    expect(goldClosed(Date.UTC(2027, 2, 26, 12))).toBe(true);
  });

  it('keeps holidays before the fix open, so old replays keep their bars', () => {
    // Good Friday 2026 (3 April).
    expect(goldClosed(Date.UTC(2026, 3, 3, 12))).toBe(false);
  });

  it('finds the reopening after a holiday weekend', () => {
    expect(nextGoldOpen(Date.UTC(2026, 11, 31, 23, 59), 60_000)).toBe(Date.UTC(2027, 0, 3, 23));
  });
});

describe('nextGoldOpen', () => {
  it('moves a closed time to the first open step', () => {
    const saturday = Date.UTC(2026, 9, 24, 8);
    expect(nextGoldOpen(saturday, 4 * HOUR)).toBe(Date.UTC(2026, 9, 26, 0));
    expect(nextGoldOpen(saturday, 60_000)).toBe(Date.UTC(2026, 9, 25, 22));
    const tuesday = Date.UTC(2026, 9, 20, 12);
    expect(nextGoldOpen(tuesday, 4 * HOUR)).toBe(tuesday);
  });
});
