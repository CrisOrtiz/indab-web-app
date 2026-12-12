import type {
  TradeAccount,
  TradeAccountState,
  TradeBar,
  TradeClosedTrade,
  TradePeriod,
  TradeSymbol,
  TradeSymbolItem,
} from '../../core/models/broker-trading';

/** localStorage keys of the last Operar screen, one per signed-in user. */
export const SNAPSHOT_PREFIX = 'indab.trade.snapshot.';
/** Bars kept per symbol and timeframe: enough to fill the chart. */
export const SNAPSHOT_BARS = 300;
/** Symbol and timeframe series kept (the most recent ones). */
export const SNAPSHOT_SERIES = 6;

/**
 * What Operar last showed, kept in this browser so the chart, the positions and the orders stay
 * on screen while cTrader or the broker can't be reached (Cris, 2026-12-12: "como TradingView",
 * which keeps the chart when the market stops). Read only, never used to trade.
 */
export interface TradeSnapshot {
  v: 1;
  /** When the account was last read from cTrader (ms). */
  at: number;
  accounts: TradeAccount[];
  accountId: number;
  symbols: TradeSymbolItem[];
  /** The symbol on screen and those with positions or orders. */
  known: TradeSymbol[];
  symbolId: number | null;
  period: TradePeriod;
  state: TradeAccountState | null;
  history: TradeClosedTrade[] | null;
  /** The last bars of each series, newest series last. */
  bars: { key: string; bars: TradeBar[] }[];
}

/** The key of a series of bars. */
export function seriesKey(symbolId: number, period: TradePeriod): string {
  return `${symbolId}:${period}`;
}

/** `series` with `bars` as the latest of `key` (trimmed), keeping the newest few series. */
export function withSeries(
  series: TradeSnapshot['bars'],
  key: string,
  bars: readonly TradeBar[],
): TradeSnapshot['bars'] {
  if (!bars.length) return series;
  return [
    ...series.filter((s) => s.key !== key),
    { key, bars: bars.slice(-SNAPSHOT_BARS) },
  ].slice(-SNAPSHOT_SERIES);
}

export function readSnapshot(uid: string | null | undefined): TradeSnapshot | null {
  if (!uid) return null;
  try {
    const raw = globalThis.localStorage?.getItem(SNAPSHOT_PREFIX + uid);
    if (!raw) return null;
    const snap = JSON.parse(raw) as Partial<TradeSnapshot>;
    if (
      snap?.v !== 1 ||
      typeof snap.at !== 'number' ||
      typeof snap.accountId !== 'number' ||
      !Array.isArray(snap.accounts) ||
      !snap.accounts.some((a) => a?.ctidTraderAccountId === snap.accountId) ||
      !Array.isArray(snap.symbols) ||
      !Array.isArray(snap.known) ||
      !Array.isArray(snap.bars)
    ) {
      return null;
    }
    return snap as TradeSnapshot;
  } catch {
    return null;
  }
}

export function writeSnapshot(uid: string | null | undefined, snap: TradeSnapshot): void {
  if (!uid) return;
  try {
    globalThis.localStorage?.setItem(SNAPSHOT_PREFIX + uid, JSON.stringify(snap));
  } catch {
    // Storage full or blocked: the page just can't show the last screen when offline.
  }
}

/** Forgets every user's last Operar screen in this browser (sign-out, unlinking cTrader). */
export function clearSnapshots(): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(SNAPSHOT_PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Storage blocked: nothing was kept.
  }
}
