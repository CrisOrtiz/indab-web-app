import type { TradeMarketStatus } from '../../../core/models/broker-trading';
import { fromZoneInput, toZoneInput } from '../../../core/time-zone/time-zone.service';

const DAY_MS = 86_400_000;

/**
 * The status at `now` worked out from the sessions cTrader's schedule gave (open inside one,
 * closed between them), for when the last answer is old: offline, the page keeps counting down
 * to the next open. Without sessions, or for a symbol that can't be traded, it stays as it was.
 */
export function statusAt(
  market: TradeMarketStatus | null,
  now: number,
): TradeMarketStatus | null {
  const sessions = market?.sessions;
  if (!market || !sessions || market.state === 'disabled') return market;
  const current = sessions.find(([start, end]) => now >= start && now < end);
  if (current) {
    return {
      ...market,
      state: market.state === 'closeOnly' ? 'closeOnly' : 'open',
      changeAt: current[1],
      holiday: false,
    };
  }
  const next = sessions.find(([start]) => start > now);
  return { ...market, state: 'closed', changeAt: next ? next[0] : null, holiday: false };
}

/** The tooltip's bar: the open sessions and the time now, as percents of the days it covers. */
export interface MarketDay {
  /** Midnight starting the bar, in the user's zone (ms). */
  start: number;
  /** Midnight starting each day on the bar (the first is `start`), and where it falls, 0 to 100. */
  days: { start: number; at: number }[];
  open: { from: number; to: number }[];
  /** Where now falls, 0 to 100. */
  now: number;
}

/** Days the bar shows at most: the open coming after a long holiday still fits. */
export const MAX_BAR_DAYS = 7;

const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/**
 * Today from 00:00 to 24:00 in `zone`, with the open sessions on it, like TradingView's bar.
 * When the market opens (or closes) on a later day, the bar runs on to the end of that day, so
 * the empty stretch up to the opening matches the "Abre en 1 día y 1 hora" above it (Cris,
 * 2026-12-12).
 */
export function marketDay(
  sessions: readonly [number, number][],
  now: number,
  zone: string,
  until: number | null = null,
): MarketDay {
  let day = toZoneInput(now, zone).slice(0, 10);
  const starts = [fromZoneInput(`${day}T00:00`, zone)];
  for (;;) {
    day = nextDay(day);
    const next = fromZoneInput(`${day}T00:00`, zone);
    if (until == null || until < next || starts.length >= MAX_BAR_DAYS) {
      starts.push(next);
      break;
    }
    starts.push(next);
  }
  const start = starts[0];
  const end = starts[starts.length - 1];
  const pct = (t: number) => Math.round(((t - start) / (end - start)) * 10_000) / 100;
  const open = sessions
    .map(([a, b]) => [Math.max(a, start), Math.min(b, end)])
    .filter(([a, b]) => b > a)
    .map(([a, b]) => ({ from: pct(a), to: pct(b) }));
  return {
    start,
    days: starts.slice(0, -1).map((at) => ({ start: at, at: pct(at) })),
    open,
    now: Math.min(100, Math.max(0, pct(now))),
  };
}

/** "15:40", or "11 dic, 15:40" when it is not from the last hours: when the data was read. */
export function seenText(at: number, now: number, language: string, zone: string): string {
  const old = now - at > 20 * 3_600_000;
  return new Intl.DateTimeFormat(language, {
    timeZone: zone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    ...(old ? { day: 'numeric', month: 'short' } : {}),
  }).format(at);
}

/** "SÁB": the day's short name, as the tooltip's bar labels it. */
export function weekdayText(
  start: number,
  language: string,
  zone: string,
  width: 'short' | 'long' = 'short',
): string {
  if (width === 'long') {
    return new Intl.DateTimeFormat(language, { timeZone: zone, weekday: 'long' }).format(start);
  }
  return new Intl.DateTimeFormat(language, { timeZone: zone, weekday: 'short' })
    .format(start)
    .replace('.', '')
    .toUpperCase();
}
