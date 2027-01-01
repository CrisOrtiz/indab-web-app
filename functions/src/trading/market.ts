/** When a symbol trades, from cTrader's `ProtoOASymbol` (schedule, holidays, trading mode). */
export interface MarketHours {
  /** IANA time zone of the schedule, e.g. "UTC" or "America/New_York". */
  timeZone: string;
  /** Trading intervals in seconds from Sunday 00:00 in `timeZone`; start inclusive, end exclusive. */
  schedule: { start: number; end: number }[];
  holidays: {
    timeZone: string;
    /** Days since 1970-01-01. */
    date: number;
    recurring: boolean;
    /** Seconds from 00:00 of that day; both missing means the whole day. */
    start: number | null;
    end: number | null;
  }[];
  /** 0 enabled; 1 and 2 disabled; 3 close only. */
  tradingMode: number;
}

export type MarketState = 'open' | 'closed' | 'closeOnly' | 'disabled';

export interface MarketStatus {
  state: MarketState;
  /** When the schedule next opens or closes the market (ms), if it says. */
  changeAt: number | null;
  /** A holiday keeps it closed now. */
  holiday: boolean;
  /**
   * The schedule says open but no price has moved for a while: a holiday the broker did not list
   * (Pepperstone sent none for New Year 2027), or a halted feed.
   */
  quiet?: boolean;
  /**
   * When it is open from a day and a half ago to a week ahead, as `[start, end]` in ms (holidays
   * cut out), so the page can draw the day's sessions and keep counting while it can't reach
   * cTrader. Null when cTrader sends no schedule; empty when the symbol can't be traded.
   */
  sessions?: [number, number][] | null;
}

const WEEK = 7 * 24 * 3600;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** One formatter per time zone: building one costs far more than using it. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Local calendar parts of `ms` in `timeZone` (falls back to UTC for an unknown zone). */
function local(
  ms: number,
  timeZone: string,
): {
  weekSecond: number;
  daySecond: number;
  year: number;
  month: number;
  day: number;
} {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = formatter(timeZone).formatToParts(ms);
  } catch {
    return local(ms, 'UTC');
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '0';
  const seconds = Number(get('hour')) * 3600 + Number(get('minute')) * 60 + Number(get('second'));
  return {
    weekSecond: DAY_NAMES.indexOf(get('weekday')) * 24 * 3600 + seconds,
    daySecond: seconds,
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
  };
}

function onHoliday(hours: MarketHours, now: number): boolean {
  return holidayIntervals(hours, now, now).some(([a, b]) => now >= a && now < b);
}

/**
 * Whether the symbol trades at `now`, like TradingView's market status dot, and when that
 * changes. An empty schedule means cTrader sent none: then only the trading mode counts.
 */
export function marketStatus(hours: MarketHours, now: number): MarketStatus {
  if (hours.tradingMode === 1 || hours.tradingMode === 2) {
    return { state: 'disabled', changeAt: null, holiday: false };
  }
  if (!hours.schedule.length) {
    return {
      state: hours.tradingMode === 3 ? 'closeOnly' : 'open',
      changeAt: null,
      holiday: false,
    };
  }
  const second = local(now, hours.timeZone).weekSecond;
  const current = hours.schedule.find((i) => second >= i.start && second < i.end);
  const ahead = (target: number) => now + ((((target - second) % WEEK) + WEEK) % WEEK) * 1000;
  if (current) {
    const holiday = onHoliday(hours, now);
    // A session that runs into the next one (end == next start) closes at the later end.
    let end = current.end;
    for (let guard = 0; guard < hours.schedule.length; guard++) {
      const next = hours.schedule.find((i) => i.start === end % WEEK && i !== current);
      if (!next) break;
      end = next.end;
    }
    if (holiday) return { state: 'closed', changeAt: null, holiday: true };
    return {
      state: hours.tradingMode === 3 ? 'closeOnly' : 'open',
      changeAt: ahead(end),
      holiday: false,
    };
  }
  const starts = hours.schedule.map((i) => i.start);
  const next = starts.reduce(
    (best, s) => {
      const wait = (((s - second) % WEEK) + WEEK) % WEEK;
      return wait < best.wait ? { s, wait } : best;
    },
    { s: starts[0], wait: Infinity },
  );
  return { state: 'closed', changeAt: ahead(next.s), holiday: false };
}

const DAY_MS = 24 * 3600 * 1000;

/** The instant (ms) a wall-clock time of a calendar day means in `timeZone`. */
function wallToUtc(timeZone: string, y: number, m: number, d: number, second: number): number {
  const wall = Date.UTC(y, m - 1, d) + second * 1000;
  const shift = (t: number) => {
    const p = local(t, timeZone);
    return Date.UTC(p.year, p.month - 1, p.day) + p.daySecond * 1000 - Math.floor(t / 1000) * 1000;
  };
  // Guess with the offset at the wall time, then correct once (enough around DST changes).
  return wall - shift(wall - shift(wall));
}

/** Each calendar day in `timeZone` from the day before `from` until one starts after `to`. */
function* days(timeZone: string, from: number, to: number) {
  const start = local(from, timeZone);
  for (let i = -1; i < 400; i++) {
    const date = new Date(Date.UTC(start.year, start.month - 1, start.day + i));
    const y = date.getUTCFullYear();
    const m = date.getUTCMonth() + 1;
    const d = date.getUTCDate();
    if (wallToUtc(timeZone, y, m, d, 0) > to) return;
    yield { y, m, d, weekday: date.getUTCDay() };
  }
}

/** How far back a holiday may start and still reach into the time asked about. */
const HOLIDAY_REACH_DAYS = 7;

/**
 * When the holidays close the market around `from`..`to`, as `[start, end)` in ms. cTrader counts
 * a holiday's seconds from 00:00 of its day in its own zone, and `endSecond` may pass 24:00: a
 * year-end close starts on 31 December and runs on to the Sunday reopening. So each holiday is
 * laid on its calendar day as a real interval, from days before `from` when it is that long.
 */
function holidayIntervals(hours: MarketHours, from: number, to: number): [number, number][] {
  const closed: [number, number][] = [];
  for (const h of hours.holidays) {
    const hz = h.timeZone || hours.timeZone;
    const date = new Date(h.date * DAY_MS);
    for (const { y, m, d } of days(hz, from - HOLIDAY_REACH_DAYS * DAY_MS, to)) {
      const same =
        date.getUTCMonth() + 1 === m &&
        date.getUTCDate() === d &&
        (h.recurring || date.getUTCFullYear() === y);
      if (!same) continue;
      const start = wallToUtc(hz, y, m, d, h.start ?? 0);
      const end = wallToUtc(hz, y, m, d, h.end ?? 24 * 3600);
      if (end > start && end > from && start <= to) closed.push([start, end]);
    }
  }
  return merge(closed);
}

/** Sorted, with touching or overlapping intervals joined. */
function merge(intervals: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1000) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * When the symbol is open between `from` and `to` (ms), as TradingView draws a day's sessions:
 * the weekly schedule laid on the calendar of its own time zone, holidays cut out. Null when
 * cTrader sent no schedule; empty when the trading mode doesn't allow trading.
 */
export function openSessions(
  hours: MarketHours,
  from: number,
  to: number,
): [number, number][] | null {
  if (hours.tradingMode === 1 || hours.tradingMode === 2) return [];
  if (!hours.schedule.length) return null;
  const zone = hours.timeZone;
  const open: [number, number][] = [];
  for (const { y, m, d, weekday } of days(zone, from, to)) {
    for (const s of hours.schedule) {
      // An interval may run past Saturday's end into the next week.
      for (const shift of [0, -WEEK]) {
        const lo = Math.max(s.start + shift, weekday * 24 * 3600);
        const hi = Math.min(s.end + shift, (weekday + 1) * 24 * 3600);
        if (hi <= lo) continue;
        const base = weekday * 24 * 3600;
        open.push([wallToUtc(zone, y, m, d, lo - base), wallToUtc(zone, y, m, d, hi - base)]);
      }
    }
  }
  const closed = holidayIntervals(hours, from, to);
  let result = merge(open);
  for (const [a, b] of merge(closed)) {
    result = result.flatMap(([s, e]): [number, number][] => {
      if (b <= s || a >= e) return [[s, e]];
      const parts: [number, number][] = [];
      if (a > s) parts.push([s, a]);
      if (b < e) parts.push([b, e]);
      return parts;
    });
  }
  return result
    .map(([s, e]): [number, number] => [Math.max(s, from), Math.min(e, to)])
    .filter(([s, e]) => e > s);
}

const H = 3600;

/**
 * INDAB's own year-end closes, on top of cTrader's holidays (Cris chose "Las dos", 2027-01-01:
 * Pepperstone listed none for New Year): from 17:00 New York on 24 and 31 December until 18:00 on
 * the 25th and the 1st, as gold, forex and US indices trade. Good Friday is left out: forex
 * trades at many brokers then, and the quiet-price check covers the rest.
 */
const YEAR_END: MarketHours['holidays'] = [24, 31].map((day) => ({
  timeZone: 'America/New_York',
  date: Date.UTC(2020, 11, day) / DAY_MS,
  recurring: true,
  start: 17 * H,
  end: 24 * H + 18 * H,
}));

/** The longest stretch (seconds) the weekly schedule is closed. */
function longestGap(schedule: MarketHours['schedule']): number {
  const sorted = [...schedule].sort((a, b) => a.start - b.start);
  let gap = 0;
  for (let i = 0; i < sorted.length; i++) {
    const next = sorted[(i + 1) % sorted.length];
    const nextStart = i + 1 < sorted.length ? next.start : next.start + WEEK;
    gap = Math.max(gap, nextStart - sorted[i].end);
  }
  return gap;
}

/**
 * `hours` with INDAB's year-end closes added, for symbols that rest on weekends. Symbols that
 * trade around the clock (crypto) and ones with no schedule keep cTrader's own list.
 */
export function withIndabHolidays(hours: MarketHours): MarketHours {
  if (!hours.schedule.length || longestGap(hours.schedule) < 24 * H) return hours;
  return { ...hours, holidays: [...hours.holidays, ...YEAR_END] };
}

/** The market status with the sessions around `now` (a day and a half back, eight days on). */
export function marketDetail(hours: MarketHours, now: number): MarketStatus {
  return {
    ...marketStatus(hours, now),
    sessions: openSessions(hours, now - 1.5 * DAY_MS, now + 8 * DAY_MS),
  };
}

/** Reads the market hours from a raw `ProtoOASymbol` (JSON). */
export function toMarketHours(raw: Record<string, unknown>): MarketHours {
  const schedule = ((raw['schedule'] as Record<string, number>[] | undefined) ?? []).map((i) => ({
    start: Number(i['startSecond'] ?? 0),
    end: Number(i['endSecond'] ?? 0),
  }));
  const holidays = ((raw['holiday'] as Record<string, unknown>[] | undefined) ?? []).map((h) => ({
    timeZone: String(h['scheduleTimeZone'] ?? ''),
    date: Number(h['holidayDate'] ?? 0),
    recurring: h['isRecurring'] === true,
    start: h['startSecond'] == null ? null : Number(h['startSecond']),
    end: h['endSecond'] == null ? null : Number(h['endSecond']),
  }));
  return {
    timeZone: String(raw['scheduleTimeZone'] ?? 'UTC') || 'UTC',
    schedule: schedule.filter((i) => i.end > i.start),
    holidays,
    tradingMode: Number(raw['tradingMode'] ?? 0),
  };
}
