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
}

const WEEK = 7 * 24 * 3600;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Local calendar parts of `ms` in `timeZone` (falls back to UTC for an unknown zone). */
function local(ms: number, timeZone: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(ms);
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
  return hours.holidays.some((h) => {
    const at = local(now, h.timeZone || hours.timeZone);
    const date = new Date(h.date * 86_400_000);
    const sameDay =
      date.getUTCMonth() + 1 === at.month &&
      date.getUTCDate() === at.day &&
      (h.recurring || date.getUTCFullYear() === at.year);
    if (!sameDay) return false;
    if (h.start == null && h.end == null) return true;
    return at.daySecond >= (h.start ?? 0) && at.daySecond < (h.end ?? 24 * 3600);
  });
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
