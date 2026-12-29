import type { MarketHours, MarketStatus } from './market.js';
/**
 * What the "Operar" tool exchanges with the browser. Prices are plain numbers; volumes stay in
 * cTrader's unit (0.01 of a unit: 100000 = 1,000 units) and the browser turns them into lots
 * with the symbol's `lotSize`.
 */
export type Side = 'buy' | 'sell';
export type OrderKind = 'market' | 'limit' | 'stop';

/** The bar sizes the chart offers, as cTrader names them. */
export const PERIODS = [
  'M1',
  'M2',
  'M3',
  'M4',
  'M5',
  'M10',
  'M15',
  'M30',
  'H1',
  'H4',
  'H12',
  'D1',
  'W1',
  'MN1',
] as const;
export type Period = (typeof PERIODS)[number];

/** cTrader's ProtoOATrendbarPeriod numbers. */
export const PERIOD_NUMBER: Record<Period, number> = {
  M1: 1,
  M2: 2,
  M3: 3,
  M4: 4,
  M5: 5,
  M10: 6,
  M15: 7,
  M30: 8,
  H1: 9,
  H4: 10,
  H12: 11,
  D1: 12,
  W1: 13,
  MN1: 14,
};
export const PERIOD_SECONDS: Record<Period, number> = {
  M1: 60,
  M2: 120,
  M3: 180,
  M4: 240,
  M5: 300,
  M10: 600,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14_400,
  H12: 43_200,
  D1: 86_400,
  // Week and month bars follow the calendar; a month counts as 30 days where a length is needed.
  W1: 604_800,
  MN1: 2_592_000,
};
/** Bar sizes that follow the calendar (a week, a month) rather than a fixed number of seconds. */
export const CALENDAR_PERIODS: ReadonlySet<Period> = new Set(['W1', 'MN1']);

export interface TradeAccountRef {
  ctidTraderAccountId: number;
  isLive: boolean;
}

/** A symbol in the picker. */
export interface SymbolListItem {
  id: number;
  name: string;
  description: string;
}

/** What the order ticket needs to know about a symbol. */
export interface SymbolInfo extends SymbolListItem {
  digits: number;
  pipPosition: number;
  /** Volume of one lot, in cTrader's unit (cents of a unit). */
  lotSize: number;
  minVolume: number;
  maxVolume: number;
  stepVolume: number;
  /** When it trades (cTrader's schedule, holidays and trading mode). */
  hours?: MarketHours;
}

export interface Quote {
  bid: number;
  ask: number;
  /** When INDAB last heard this price (ms). */
  at: number;
  /**
   * cTrader's forming bar of the period asked for (its live trendbar), closing at `bid`. Only
   * this one is right while the bar forms: cTrader's history may lag on it or leave it out.
   */
  bar?: Bar;
}

/** A chart bar; time in seconds, as lightweight-charts takes it. */
export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Tick volume (number of price changes in the bar), when cTrader sends it. */
  volume?: number;
}

/**
 * Partial take profits (Cris, 2026-12-21): an order with 2 to 4 TP goes to cTrader as that many
 * positions or pending orders, each with its own TP, so cTrader closes each part by itself. The
 * parts carry the same cTrader comment ("INDAB TP 2/4 #id"), which ties them together.
 */
export interface TradeGroup {
  id: string;
  /** Which TP this part is, from 1 (the nearest). */
  part: number;
  /** How many parts the order was split into. */
  count: number;
}

/** At most this many take profits (parts) per order. */
export const MAX_TP_PARTS = 4;

export interface OpenPosition {
  id: number;
  symbolId: number;
  side: Side;
  volume: number;
  entry: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: number;
  /** Net unrealized P/L in the account's currency (swap and commission included). */
  pnl: number;
  /** Set when the position is one part of an order with partial take profits. */
  group?: TradeGroup;
}

export interface PendingOrder {
  id: number;
  symbolId: number;
  side: Side;
  kind: 'limit' | 'stop';
  volume: number;
  price: number;
  stopLoss: number | null;
  takeProfit: number | null;
  createdAt: number;
  /** Set when the order is one part of an order with partial take profits. */
  group?: TradeGroup;
}

export interface AccountState {
  balance: number;
  equity: number;
  positions: OpenPosition[];
  orders: PendingOrder[];
  /** The price of the symbol on screen, when one was asked for and cTrader sent it. */
  quote: Quote | null;
  /** Whether the symbol on screen trades now, like TradingView's market status dot. */
  market: MarketStatus | null;
  /** Margin held by the open positions, in the account's currency. */
  usedMargin: number;
  /** The account's currency (e.g. USD), when cTrader names it. */
  currency: string | null;
  /** Money figures of the symbol on screen, when one was asked for. */
  symbolMoney: SymbolMoney | null;
}

/** What one lot of a symbol costs and earns, in the account's currency. */
export interface SymbolMoney {
  /** Margin one lot would hold now (cTrader's expected margin), per side. */
  marginPerLot: { buy: number; sell: number } | null;
  /**
   * Account currency per unit of the symbol's quote currency (1 for XAUUSD on a USD account), so
   * a price move times units times this rate is the P/L in the account's currency.
   */
  quoteRate: number | null;
}

/** A closed trade (a closing deal), for the history tab. */
export interface ClosedTrade {
  /** The closing deal's id. */
  id: number;
  positionId: number;
  symbolId: number;
  /** The side of the position that was closed. */
  side: Side;
  /** Volume closed, in cTrader's unit. */
  volume: number;
  entry: number;
  exit: number;
  /** When the position opened (ms), when its opening deal is in the period read; else null. */
  openedAt: number | null;
  closedAt: number;
  /** Net P/L in the account's currency: gross profit, swap and commission. */
  pnl: number;
  /** P/L from the price move alone, before cTrader's charges. */
  gross: number;
  /** The broker's commission on this trade, as cTrader reports it (0 or less). */
  commission: number;
  /** The broker's swap for holding the position past the daily rollover (either sign). */
  swap: number;
  /**
   * The stop loss and take profit the position had when it closed (Cris, 2026-12-28), read from
   * its orders; null when it had none, missing when they were not read.
   */
  stopLoss?: number | null;
  takeProfit?: number | null;
}

/** How far back the history tab reads, in days (cTrader is asked a week at a time). */
export const HISTORY_DAYS = [1, 7, 30] as const;

export interface OrderInput {
  symbolId: number;
  side: Side;
  kind: OrderKind;
  volume: number;
  /** Entry price of a limit or stop order. */
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  /**
   * Partial take profits: 2 to 4 parts, nearest TP first, whose volumes add up to `volume`. Each
   * goes to cTrader as its own order with its TP and the shared stop loss.
   */
  parts?: OrderPart[];
  /** cTrader's comment on the order (set by the server only, never by the browser). */
  comment?: string;
}

export interface OrderPart {
  volume: number;
  takeProfit: number;
}

/** What happened to an order the user sent. */
export interface OrderResult {
  /** Filled at once (market) or waiting (limit, stop). */
  status: 'filled' | 'accepted';
  positionId: number | null;
  orderId: number | null;
  /** With partial take profits: what happened to each part placed, in order. */
  parts?: { positionId: number | null; orderId: number | null }[];
  /** With partial take profits, when a later part was refused: the parts before it stay. */
  failed?: { part: number; code: string };
}

/** The trading part of cTrader, implemented over the WebSocket API and faked in tests. */
export interface TradingApi {
  symbols(token: string, account: TradeAccountRef): Promise<SymbolListItem[]>;
  symbol(token: string, account: TradeAccountRef, symbolId: number): Promise<SymbolInfo>;
  bars(
    token: string,
    account: TradeAccountRef,
    symbolId: number,
    period: Period,
    count: number,
    /** Only bars that start before this time (ms); the latest ones when left out. */
    before?: number,
  ): Promise<Bar[]>;
  state(token: string, account: TradeAccountRef, symbolId: number | null): Promise<AccountState>;
  /** The streamed price; with `period`, also cTrader's forming bar of that period. */
  quote(
    token: string,
    account: TradeAccountRef,
    symbolId: number,
    period?: Period,
  ): Promise<Quote | null>;
  /** Market orders take relative SL/TP distances (cTrader refuses absolute ones there). */
  placeOrder(token: string, account: TradeAccountRef, order: OrderInput): Promise<OrderResult>;
  closePosition(
    token: string,
    account: TradeAccountRef,
    positionId: number,
    volume: number,
  ): Promise<void>;
  amendPosition(
    token: string,
    account: TradeAccountRef,
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void>;
  /**
   * Moves a pending order's entry, stop loss or take profit (null removes a level), and changes
   * its size when `volume` is given (cTrader's cents of a unit).
   */
  amendOrder(
    token: string,
    account: TradeAccountRef,
    orderId: number,
    levels: OrderAmend,
  ): Promise<void>;
  cancelOrder(token: string, account: TradeAccountRef, orderId: number): Promise<void>;
  /** Trades closed between `from` and `to` (ms), newest first. */
  history(
    token: string,
    account: TradeAccountRef,
    from: number,
    to: number,
  ): Promise<ClosedTrade[]>;
}

/** What a pending order's edit changes; without `volume` its size stays. */
export interface OrderAmend {
  price: number;
  stopLoss: number | null;
  takeProfit: number | null;
  volume?: number;
}
