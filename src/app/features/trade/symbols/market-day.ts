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

/** A day of the tooltip's bar: its sessions and the current time as percents of the day. */
export interface MarketDay {
  /** Midnight starting the day, in the user's zone (ms). */
  start: number;
  open: { from: number; to: number }[];
  /** Where now falls, 0 to 100. */
  now: number;
}

/** Today from 00:00 to 24:00 in `zone`, with the open sessions on it, like TradingView's bar. */
export function marketDay(sessions: readonly [number, number][], now: number, zone: string): MarketDay {
  const day = toZoneInput(now, zone).slice(0, 10);
  const start = fromZoneInput(`${day}T00:00`, zone);
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  const end = fromZoneInput(`${next}T00:00`, zone);
  const pct = (t: number) => Math.round(((t - start) / (end - start)) * 10_000) / 100;
  const open = sessions
    .map(([a, b]) => [Math.max(a, start), Math.min(b, end)])
    .filter(([a, b]) => b > a)
    .map(([a, b]) => ({ from: pct(a), to: pct(b) }));
  return { start, open, now: Math.min(100, Math.max(0, pct(now))) };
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
export function weekdayText(start: number, language: string, zone: string): string {
  return new Intl.DateTimeFormat(language, { timeZone: zone, weekday: 'short' })
    .format(start)
    .replace('.', '')
    .toUpperCase();
}
