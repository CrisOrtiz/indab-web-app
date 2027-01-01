/**
 * The "Operar" tool (/academy/trade): the user trades their own cTrader accounts through the
 * trading Cloud Functions (functions/src/trading). Mirrors functions/src/trading/types.ts.
 * Volumes are in cTrader's unit (0.01 of a unit); lots = volume / `lotSize`.
 */
export type TradeSide = 'buy' | 'sell';
export type TradeOrderKind = 'market' | 'limit' | 'stop';
export type TradePeriod =
  | 'M1'
  | 'M2'
  | 'M3'
  | 'M4'
  | 'M5'
  | 'M10'
  | 'M15'
  | 'M30'
  | 'H1'
  | 'H4'
  | 'H12'
  | 'D1'
  | 'W1'
  | 'MN1'
  | 'ALL';

/** Where a timeframe sits in the menu (Cris, 2026-12-29: grouped, so the list isn't so long). */
export type TradePeriodGroup = 'minutes' | 'hours' | 'days';

export interface TradePeriodInfo {
  period: TradePeriod;
  label: string;
  seconds: number;
  group: TradePeriodGroup;
}

/**
 * The chart's timeframes: all of cTrader's own bar sizes (Cris, 2026-12-29: only those; sizes
 * joined from smaller bars and seconds were left out). Week and month
 * bars follow the calendar (a month counts as 30 days where a length is needed); "ALL" is the
 * month chart with the whole history in view (Cris, 2026-12-15). The month comes before "ALL" so
 * a bar size found by its seconds is the month.
 */
export const TRADE_PERIODS: readonly TradePeriodInfo[] = [
  { period: 'M1', label: '1m', seconds: 60, group: 'minutes' },
  { period: 'M2', label: '2m', seconds: 120, group: 'minutes' },
  { period: 'M3', label: '3m', seconds: 180, group: 'minutes' },
  { period: 'M4', label: '4m', seconds: 240, group: 'minutes' },
  { period: 'M5', label: '5m', seconds: 300, group: 'minutes' },
  { period: 'M10', label: '10m', seconds: 600, group: 'minutes' },
  { period: 'M15', label: '15m', seconds: 900, group: 'minutes' },
  { period: 'M30', label: '30m', seconds: 1800, group: 'minutes' },
  { period: 'H1', label: '1h', seconds: 3600, group: 'hours' },
  { period: 'H4', label: '4h', seconds: 14_400, group: 'hours' },
  { period: 'H12', label: '12h', seconds: 43_200, group: 'hours' },
  { period: 'D1', label: '1D', seconds: 86_400, group: 'days' },
  { period: 'W1', label: '1W', seconds: 604_800, group: 'days' },
  { period: 'MN1', label: '1M', seconds: 2_592_000, group: 'days' },
  { period: 'ALL', label: 'ALL', seconds: 2_592_000, group: 'days' },
];

/** Bars at least this long (a week, a month) start on the calendar, not every N seconds. */
export const WEEK_SECONDS = 604_800;

/** The bar size cTrader is asked for: "all time" is the month chart. */
export const apiPeriod = (period: TradePeriod): Exclude<TradePeriod, 'ALL'> =>
  period === 'ALL' ? 'MN1' : period;

/**
 * cTrader's codes for cTrader or the broker's server being down, usually a
 * scheduled maintenance (Pepperstone runs short ones at weekends). Mirrors BROKER_DOWN_CODES in
 * functions/src/ctrader/protocol.ts. The pages show a maintenance notice for them.
 */
export const BROKER_DOWN_CODES: ReadonlySet<string> = new Set([
  'SERVER_IS_UNDER_MAINTENANCE',
  'CH_SERVER_NOT_REACHABLE',
  'CANT_ROUTE_REQUEST',
]);

/** True for a code above, or a stored "CODE: message" text that starts with one. */
export function isBrokerDown(code: string | null | undefined): boolean {
  if (!code) return false;
  return BROKER_DOWN_CODES.has(code.split(':')[0].trim());
}

/** A cTrader account linked for trading; `tradable` is false for live accounts of non-admins. */
export interface TradeAccount {
  ctidTraderAccountId: number;
  isLive: boolean;
  traderLogin: number | null;
  brokerName: string;
  tradable: boolean;
}

export interface TradeSymbolItem {
  id: number;
  name: string;
  description: string;
}

export interface TradeSymbol extends TradeSymbolItem {
  digits: number;
  pipPosition: number;
  lotSize: number;
  minVolume: number;
  maxVolume: number;
  stepVolume: number;
}

export interface TradeQuote {
  bid: number;
  ask: number;
  at: number;
  /**
   * cTrader's forming bar (its live trendbar), closing at `bid`, when the price was asked with
   * the chart's period. The only right source for that bar: cTrader's history lags on it.
   */
  bar?: TradeBar;
  /** Set by the page: the symbol the price is for, and the bar size `bar` belongs to. */
  symbolId?: number;
  barSeconds?: number;
}

export interface TradeBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** cTrader's tick volume of the bar (volume candles), when it came with one. */
  volume?: number;
}

export interface TradePosition {
  id: number;
  symbolId: number;
  side: TradeSide;
  volume: number;
  entry: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: number;
  pnl: number;
  /** Set when the position is one part of an order with partial take profits. */
  group?: TradeGroup;
}

/** A closed trade (cTrader closing deal): `side` is the closed position's side; `pnl` is net. */
export interface TradeClosedTrade {
  id: number;
  positionId: number;
  symbolId: number;
  side: TradeSide;
  volume: number;
  entry: number;
  exit: number;
  /** When the position opened (ms), if its opening deal was in the period read. */
  openedAt: number | null;
  closedAt: number;
  pnl: number;
  /**
   * The parts of `pnl` (Cris, 2026-12-22): the price move, and what cTrader's broker charged.
   * Missing on history kept from before the server sent them.
   */
  gross?: number;
  /** The broker's commission (0 or less). */
  commission?: number;
  /** The broker's swap for holding past the daily rollover (either sign). */
  swap?: number;
  /**
   * The stop loss and take profit the position had when it closed (Cris, 2026-12-28); null when
   * it had none, missing when the server did not read them.
   */
  stopLoss?: number | null;
  takeProfit?: number | null;
}

/** How far back the history tab looks, in days. */
export const TRADE_HISTORY_DAYS = [1, 7, 30] as const;
export type TradeHistoryDays = (typeof TRADE_HISTORY_DAYS)[number];

export interface TradePendingOrder {
  id: number;
  symbolId: number;
  side: TradeSide;
  kind: 'limit' | 'stop';
  volume: number;
  price: number;
  stopLoss: number | null;
  takeProfit: number | null;
  createdAt: number;
  /** Set when the order is one part of an order with partial take profits. */
  group?: TradeGroup;
}

export interface TradeAccountState {
  balance: number;
  equity: number;
  positions: TradePosition[];
  orders: TradePendingOrder[];
  quote: TradeQuote | null;
  /** Whether the symbol on screen trades now (cTrader's schedule); null when unknown. */
  market?: TradeMarketStatus | null;
  /** Margin held by open positions, in the account's currency. */
  usedMargin?: number;
  /** The account's currency (USD, EUR…), when cTrader names it. */
  currency?: string | null;
  /** Margin and currency rate of the symbol on screen. */
  symbolMoney?: TradeSymbolMoney | null;
}

/** What one lot of the symbol on screen costs and earns, in the account's currency. */
export interface TradeSymbolMoney {
  /** cTrader's margin for one lot now, per side; null when it did not say. */
  marginPerLot: { buy: number; sell: number } | null;
  /** Account currency per unit of the symbol's quote currency; null when unknown. */
  quoteRate: number | null;
}

/** Like TradingView's market dot: open, closed, close only or disabled, and when it changes. */
export interface TradeMarketStatus {
  state: 'open' | 'closed' | 'closeOnly' | 'disabled';
  changeAt: number | null;
  holiday: boolean;
  /** The schedule says open but the price hasn't moved for 5 minutes (an unlisted holiday). */
  quiet?: boolean;
  /**
   * When it is open, from a day and a half ago to a week ahead, as `[start, end]` in ms (the
   * tooltip's day bar; the status can be worked out from it while cTrader can't be reached).
   * Null when cTrader sent no schedule.
   */
  sessions?: [number, number][] | null;
}

export interface TradeOrderInput {
  symbolId: number;
  side: TradeSide;
  kind: TradeOrderKind;
  volume: number;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  /** Partial take profits: 2 to 4 parts, nearest TP first, adding up to `volume`. */
  parts?: TradeOrderPart[];
}

export interface TradeOrderPart {
  volume: number;
  takeProfit: number;
}

export interface TradeOrderResult {
  status: 'filled' | 'accepted';
  positionId: number | null;
  orderId: number | null;
  /** With partial take profits: each part placed. */
  parts?: { positionId: number | null; orderId: number | null }[];
  /** With partial take profits: the part cTrader refused (the ones before it stay). */
  failed?: { part: number; code: string };
}

/**
 * Partial take profits (Cris, 2026-12-21): an order with 2 to 4 TP is sent to cTrader as that
 * many positions or orders, one per TP, tied by their cTrader comment. Mirrors TradeGroup in
 * functions/src/trading/types.ts.
 */
export interface TradeGroup {
  id: string;
  /** Which TP the part is, from 1 (the nearest). */
  part: number;
  count: number;
}

/** At most this many take profits per order. */
export const MAX_TP_PARTS = 4;
