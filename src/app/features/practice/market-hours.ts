import { easter } from '../../core/season/season';

const HOUR = 3_600_000;

/** Start (ms, UTC) of US daylight saving time in `year`: second Sunday of March, 2:00 local. */
function dstStart(year: number): number {
  const march1 = new Date(Date.UTC(year, 2, 1)).getUTCDay();
  const day = 1 + ((7 - march1) % 7) + 7;
  return Date.UTC(year, 2, day, 7);
}

/** End (ms, UTC) of US daylight saving time in `year`: first Sunday of November, 2:00 local. */
function dstEnd(year: number): number {
  const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const day = 1 + ((7 - nov1) % 7);
  return Date.UTC(year, 10, day, 6);
}

/** New York's offset from UTC (hours) at `time` (ms): -4 in summer, -5 in winter. */
export function newYorkOffset(time: number): number {
  const year = new Date(time).getUTCFullYear();
  return time >= dstStart(year) && time < dstEnd(year) ? -4 : -5;
}

/**
 * Holidays start counting here, so replays saved before this fix keep their bars (a Good Friday
 * 2026 replay would otherwise lose candles it was traded on).
 */
const HOLIDAYS_FROM = Date.UTC(2026, 11, 24);

/** "yyyy-mm-dd" of a New York wall-clock date (the `local` Date below). */
function ymd(local: Date): string {
  return local.toISOString().slice(0, 10);
}

/** Whether spot gold trades no session on the New York date `date` ("yyyy-mm-dd"). */
function goldHoliday(date: string): boolean {
  const monthDay = date.slice(5);
  if (monthDay === '12-25' || monthDay === '01-01') return true;
  const sunday = new Date(`${easter(Number(date.slice(0, 4)))}T12:00:00Z`);
  sunday.setUTCDate(sunday.getUTCDate() - 2);
  return ymd(sunday) === date; // Good Friday
}

/**
 * Whether spot gold (XAU/USD) is closed at `time` (ms), as brokers and TradingView show it:
 * from Friday 17:00 to Sunday 18:00 New York time, and the daily break from 17:00 to 18:00.
 * On Christmas, New Year's Day and Good Friday it closes at 17:00 New York the evening before
 * and reopens at 18:00 on the day (or after the weekend). Brokers' earlier closes on 24 and 31
 * December are not kept. Crypto venues keep trading then, on a frozen or thin price, so those
 * bars are dropped.
 */
export function goldClosed(time: number): boolean {
  const local = new Date(time + newYorkOffset(time) * HOUR);
  const day = local.getUTCDay();
  const hour = local.getUTCHours();
  if (hour === 17 || day === 6 || (day === 5 && hour > 17) || (day === 0 && hour < 18)) {
    return true;
  }
  if (time < HOLIDAYS_FROM) return false;
  if (hour < 18) return goldHoliday(ymd(local));
  return goldHoliday(ymd(new Date(local.getTime() + 24 * HOUR)));
}

/** The first time at or after `time` (ms) when gold is open, in steps of `step` ms. */
export function nextGoldOpen(time: number, step: number): number {
  let t = time;
  // A weekend after a holiday is at most 73 hours long.
  for (let i = 0; i < (80 * HOUR) / step && goldClosed(t); i++) {
    t += step;
  }
  return t;
}
