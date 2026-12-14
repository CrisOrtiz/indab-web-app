/**
 * The "Operar" tool (/academy/trade): the user trades their own cTrader accounts through the
 * trading Cloud Functions (functions/src/trading). Mirrors functions/src/trading/types.ts.
 * Volumes are in cTrader's unit (0.01 of a unit); lots = volume / `lotSize`.
 */
export type TradeSide = 'buy' | 'sell';
export type TradeOrderKind = 'market' | 'limit' | 'stop';
export type TradePeriod = 'M1' | 'M5' | 'M15' | 'H1' | 'H4' | 'D1';

export const TRADE_PERIODS: readonly { period: TradePeriod; label: string; seconds: number }[] = [
  { period: 'M1', label: '1m', seconds: 60 },
  { period: 'M5', label: '5m', seconds: 300 },
  { period: 'M15', label: '15m', seconds: 900 },
  { period: 'H1', label: '1h', seconds: 3600 },
  { period: 'H4', label: '4h', seconds: 14_400 },
  { period: 'D1', label: '1D', seconds: 86_400 },
];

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
}

export interface TradeOrderResult {
  status: 'filled' | 'accepted';
  positionId: number | null;
  orderId: number | null;
}
