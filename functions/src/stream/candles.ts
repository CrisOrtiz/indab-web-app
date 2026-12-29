import type { Num } from '../ctrader/protocol.js';

/**
 * Seconds candles for "Operar" (Cris, 2026-12-28): cTrader has no bars shorter than a minute, so
 * the stream server builds them from ticks, the past ones from cTrader's tick history and the
 * new ones from the live prices.
 */

/** Prices on the wire are integers scaled by 10^5 (as in trading/convert.ts). */
export const PRICE_SCALE = 100_000;

/** The seconds timeframes the stream offers (the page shows them only while it is connected). */
export const SECOND_PERIODS: readonly number[] = [1, 5, 15, 30];

/** The most minutes of seconds candles one history request may ask for. */
export const MAX_HISTORY_MINUTES = 120;

export interface Tick {
  /** Unix time in milliseconds. */
  at: number;
  bid: number;
}

export interface SecondBar {
  /** Start of the bar in Unix seconds, a multiple of its length. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Ticks in the bar (cTrader's bars count ticks too). */
  volume: number;
}

/**
 * cTrader's tick history (ProtoOAGetTickDataRes.tickData): newest first, the first entry absolute
 * and each later one a difference from the entry before it. The proto does not say which way the
 * differences point, so the times decide: going back in time from the newest tick is the right
 * reading, and the prices are read the same way. Returns the ticks oldest first.
 */
export function decodeTicks(rows: readonly { timestamp: Num; tick: Num }[]): Tick[] {
  if (!rows.length) return [];
  const read = (sign: 1 | -1) => {
    const out: { at: number; raw: number }[] = [];
    let at = Number(rows[0].timestamp);
    let raw = Number(rows[0].tick);
    out.push({ at, raw });
    for (let i = 1; i < rows.length; i++) {
      at += sign * Number(rows[i].timestamp);
      raw += sign * Number(rows[i].tick);
      out.push({ at, raw });
    }
    return out;
  };
  let ticks = read(1);
  const goesBack = ticks.every((t, i) => i === 0 || t.at <= ticks[i - 1].at);
  if (!goesBack) ticks = read(-1);
  return ticks
    .filter((t) => Number.isFinite(t.at) && t.raw > 0)
    .map((t) => ({ at: t.at, bid: t.raw / PRICE_SCALE }))
    .reverse();
}

/** Ticks (oldest first) as candles of `seconds`; a candle without ticks is left out. */
export function ticksToBars(ticks: readonly Tick[], seconds: number): SecondBar[] {
  const bars: SecondBar[] = [];
  if (seconds <= 0) return bars;
  for (const tick of ticks) {
    const time = Math.floor(tick.at / 1000 / seconds) * seconds;
    const last = bars[bars.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, tick.bid);
      last.low = Math.min(last.low, tick.bid);
      last.close = tick.bid;
      last.volume++;
    } else if (!last || time > last.time) {
      bars.push({
        time,
        open: tick.bid,
        high: tick.bid,
        low: tick.bid,
        close: tick.bid,
        volume: 1,
      });
    }
  }
  return bars;
}

/** Two tick lists (oldest first) as one, without repeating the stretch both cover. */
export function joinTicks(older: readonly Tick[], newer: readonly Tick[]): Tick[] {
  if (!newer.length) return [...older];
  const from = newer[0].at;
  return [...older.filter((t) => t.at < from), ...newer];
}

/**
 * The live prices of one symbol heard lately, so a history request includes the ticks cTrader's
 * history may not have yet. Old ticks drop off; the list stays bounded.
 */
export class TickBuffer {
  private ticks: Tick[] = [];

  constructor(
    private readonly keepMs = 10 * 60 * 1000,
    private readonly max = 20_000,
  ) {}

  push(tick: Tick): void {
    const last = this.ticks[this.ticks.length - 1];
    if (last && tick.at < last.at) return;
    this.ticks.push(tick);
    const from = tick.at - this.keepMs;
    let drop = 0;
    while (drop < this.ticks.length && this.ticks[drop].at < from) drop++;
    if (this.ticks.length - drop > this.max) drop = this.ticks.length - this.max;
    if (drop) this.ticks = this.ticks.slice(drop);
  }

  since(at: number): Tick[] {
    return this.ticks.filter((t) => t.at >= at);
  }

  get size(): number {
    return this.ticks.length;
  }
}
