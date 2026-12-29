import {
  type Bar,
  type ClosedTrade,
  type OpenPosition,
  type OrderInput,
  type PendingOrder,
  PERIOD_NUMBER,
  type Period,
  type Quote,
  type Side,
  type SymbolInfo,
  type TradeGroup,
  MAX_TP_PARTS,
} from './types.js';

/** cTrader sends spot prices and bars as integers in 1/100000 of a unit. */
export const PRICE_SCALE = 100_000;

type Num = number | string | undefined | null;
const num = (value: Num, fallback = 0) => (value == null ? fallback : Number(value));
const scaled = (value: Num) => num(value) / PRICE_SCALE;
const optional = (value: Num) => (value == null || Number(value) === 0 ? null : Number(value));

/** Enum values come as numbers or as their names, depending on the server. */
export function sideOf(value: unknown): Side {
  return value === 2 || value === '2' || value === 'SELL' ? 'sell' : 'buy';
}

export interface RawTrendbar {
  low?: Num;
  deltaOpen?: Num;
  deltaClose?: Num;
  deltaHigh?: Num;
  utcTimestampInMinutes?: Num;
  volume?: Num;
}

/** cTrader's bars (low plus deltas) as chart bars, oldest first. */
export function toBars(trendbars: RawTrendbar[]): Bar[] {
  return trendbars
    .map((b) => {
      const low = num(b.low);
      const volume = num(b.volume);
      return {
        time: num(b.utcTimestampInMinutes) * 60,
        open: (low + num(b.deltaOpen)) / PRICE_SCALE,
        high: (low + num(b.deltaHigh)) / PRICE_SCALE,
        low: low / PRICE_SCALE,
        close: (low + num(b.deltaClose)) / PRICE_SCALE,
        ...(volume > 0 ? { volume } : {}),
      };
    })
    .filter((b) => b.time > 0)
    .sort((a, b) => a.time - b.time);
}

/** A bar of cTrader's live stream (a SpotEvent's `trendbar`): no close, it is the bid. */
export interface RawLiveTrendbar extends RawTrendbar {
  /** ProtoOATrendbarPeriod, as a number or its name; M1 when left out (the proto default). */
  period?: unknown;
}

const WEEK_SECONDS = 604_800;

/** cTrader's period number of a live bar (names like "M15" too). */
export function periodNumberOf(value: unknown): number | null {
  if (value == null) return PERIOD_NUMBER.M1;
  if (typeof value === 'string' && Object.hasOwn(PERIOD_NUMBER, value))
    return PERIOD_NUMBER[value as Period];
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * The forming bar from cTrader's live stream, closing at `bid` (cTrader sends no close for it:
 * it is always the bid). Its time is the start of its period, whatever minute its first tick came.
 */
export function liveBar(raw: RawLiveTrendbar, bid: number, step: number): Bar | null {
  const minutes = num(raw.utcTimestampInMinutes);
  if (raw.low == null || minutes <= 0 || step <= 0) return null;
  const low = num(raw.low);
  const open = (low + num(raw.deltaOpen)) / PRICE_SCALE;
  const high = (low + num(raw.deltaHigh)) / PRICE_SCALE;
  const volume = num(raw.volume);
  return {
    // Week and month bars start on the calendar, not on a multiple of their length: cTrader's time
    // is kept, and the page puts the bar on the chart's own week or month.
    time: step >= WEEK_SECONDS ? minutes * 60 : Math.floor((minutes * 60) / step) * step,
    open,
    high: Math.max(high, open, bid),
    low: Math.min(low / PRICE_SCALE, bid),
    close: bid,
    ...(volume > 0 ? { volume } : {}),
  };
}

export interface RawTradeData {
  symbolId: Num;
  volume: Num;
  tradeSide: unknown;
  openTimestamp?: Num;
  label?: string;
  comment?: string;
}

/**
 * The cTrader comment that ties the parts of an order with partial take profits together, also
 * readable in cTrader itself: "INDAB TP 2/4 #k3x9q2ab". A position filled from a pending order
 * keeps the order's comment, so the parts stay together through a fill and any reload.
 */
export function groupComment(group: TradeGroup): string {
  return `INDAB TP ${group.part}/${group.count} #${group.id}`;
}

const GROUP_COMMENT = /^INDAB TP ([1-9])\/([1-9]) #([a-z0-9]{6,16})$/;

/** The group of a part, from its cTrader comment; undefined for anything else. */
export function parseGroup(comment: unknown): TradeGroup | undefined {
  if (typeof comment !== 'string') return undefined;
  const match = GROUP_COMMENT.exec(comment.trim());
  if (!match) return undefined;
  const part = Number(match[1]);
  const count = Number(match[2]);
  if (count < 2 || count > MAX_TP_PARTS || part > count) return undefined;
  return { id: match[3], part, count };
}

export interface RawPosition {
  positionId: Num;
  tradeData: RawTradeData;
  price?: Num;
  stopLoss?: Num;
  takeProfit?: Num;
  /** Margin the position holds, scaled by 10^moneyDigits. */
  usedMargin?: Num;
  moneyDigits?: number;
}

export interface RawOrder {
  orderId: Num;
  tradeData: RawTradeData;
  orderType: unknown;
  limitPrice?: Num;
  stopPrice?: Num;
  stopLoss?: Num;
  takeProfit?: Num;
  closingOrder?: boolean;
}

export function toPosition(raw: RawPosition, pnl: number): OpenPosition {
  return {
    id: num(raw.positionId),
    symbolId: num(raw.tradeData.symbolId),
    side: sideOf(raw.tradeData.tradeSide),
    volume: num(raw.tradeData.volume),
    entry: num(raw.price),
    stopLoss: optional(raw.stopLoss),
    takeProfit: optional(raw.takeProfit),
    openedAt: num(raw.tradeData.openTimestamp),
    pnl,
    ...withGroup(raw.tradeData.comment),
  };
}

const withGroup = (comment: unknown) => {
  const group = parseGroup(comment);
  return group ? { group } : {};
};

/** Pending limit and stop orders; SL/TP orders that belong to a position are left out. */
export function toPendingOrder(raw: RawOrder): PendingOrder | null {
  const type = raw.orderType;
  const kind =
    type === 2 || type === 'LIMIT' ? 'limit' : type === 3 || type === 'STOP' ? 'stop' : null;
  if (!kind || raw.closingOrder) return null;
  return {
    id: num(raw.orderId),
    symbolId: num(raw.tradeData.symbolId),
    side: sideOf(raw.tradeData.tradeSide),
    kind,
    volume: num(raw.tradeData.volume),
    price: num(kind === 'limit' ? raw.limitPrice : raw.stopPrice),
    stopLoss: optional(raw.stopLoss),
    takeProfit: optional(raw.takeProfit),
    createdAt: num(raw.tradeData.openTimestamp),
    ...withGroup(raw.tradeData.comment),
  };
}

export function toQuote(bid: Num, ask: Num, at: number): Quote | null {
  if (!bid || !ask) return null;
  return { bid: scaled(bid), ask: scaled(ask), at };
}

/** A problem with an order the user typed, found before it reaches cTrader. */
export class OrderInputError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'OrderInputError';
  }
}

/**
 * Checks an order against the symbol and the current price: volume within the symbol's limits and
 * steps, an entry price for pending orders, stops on the losing side and targets on the winning
 * side of the entry.
 */
export function checkOrder(order: OrderInput, symbol: SymbolInfo, quote: Quote | null): void {
  const { volume } = order;
  if (
    !Number.isInteger(volume) ||
    volume < symbol.minVolume ||
    volume > symbol.maxVolume ||
    (symbol.stepVolume > 0 && (volume - symbol.minVolume) % symbol.stepVolume !== 0)
  ) {
    throw new OrderInputError('BAD_VOLUME');
  }
  let entry: number | undefined;
  if (order.kind === 'market') {
    if (!quote) throw new OrderInputError('NO_QUOTE');
    entry = order.side === 'buy' ? quote.ask : quote.bid;
  } else {
    if (!(typeof order.price === 'number' && order.price > 0)) {
      throw new OrderInputError('BAD_PRICE');
    }
    entry = order.price;
  }
  const up = order.side === 'buy' ? 1 : -1;
  if (order.stopLoss != null && (order.stopLoss <= 0 || (entry - order.stopLoss) * up <= 0)) {
    throw new OrderInputError('BAD_STOP_LOSS');
  }
  if (order.takeProfit != null && (order.takeProfit <= 0 || (order.takeProfit - entry) * up <= 0)) {
    throw new OrderInputError('BAD_TAKE_PROFIT');
  }
}

/** A distance from the entry for a market order's SL/TP, in cTrader's 1/100000 units. */
export function relativeDistance(entry: number, level: number): number {
  return Math.round(Math.abs(entry - level) * PRICE_SCALE);
}

/** Rounds a price to the symbol's digits, which cTrader requires. */
export function roundPrice(price: number, digits: number): number {
  return Number(price.toFixed(Math.max(0, Math.min(digits, 10))));
}

export interface RawDeal {
  dealId: Num;
  positionId: Num;
  symbolId: Num;
  tradeSide: unknown;
  executionTimestamp: Num;
  executionPrice?: Num;
  dealStatus?: unknown;
  moneyDigits?: number;
  closePositionDetail?: {
    entryPrice?: Num;
    grossProfit?: Num;
    swap?: Num;
    commission?: Num;
    closedVolume?: Num;
    moneyDigits?: number;
  };
}

/** One order of a position, as cTrader lists them by position id. */
export interface RawPositionOrder {
  orderType?: unknown;
  stopLoss?: Num;
  takeProfit?: Num;
  utcLastUpdateTimestamp?: Num;
}

/** Order types that carry a position's protection: STOP_LOSS_TAKE_PROFIT. */
const PROTECTION = new Set<unknown>([4, 'STOP_LOSS_TAKE_PROFIT']);

/**
 * The SL and TP a position closed with, from its orders (Cris, 2026-12-28): the last updated
 * protection order (STOP_LOSS_TAKE_PROFIT) holds them; without one, the last order that set
 * either (an order opened with SL/TP that were never moved). Null where none was set.
 */
export function closingLevels(orders: readonly RawPositionOrder[]): {
  stopLoss: number | null;
  takeProfit: number | null;
} {
  const latest = (list: readonly RawPositionOrder[]) =>
    [...list].sort((a, b) => num(b.utcLastUpdateTimestamp) - num(a.utcLastUpdateTimestamp))[0];
  const setting = orders.filter(
    (o) => optional(o.stopLoss) !== null || optional(o.takeProfit) !== null,
  );
  const order = latest(setting.filter((o) => PROTECTION.has(o.orderType))) ?? latest(setting);
  return {
    stopLoss: optional(order?.stopLoss),
    takeProfit: optional(order?.takeProfit),
  };
}

/** When each position opened: its first filled deal without close detail. */
export function openingTimes(deals: readonly RawDeal[]): Map<number, number> {
  const times = new Map<number, number>();
  for (const deal of deals) {
    if (deal.closePositionDetail) continue;
    const id = num(deal.positionId);
    const at = num(deal.executionTimestamp);
    if (!times.has(id) || at < times.get(id)!) times.set(id, at);
  }
  return times;
}

/**
 * A closing deal as a closed trade; deals that opened a position (no close detail) or did not
 * fill are left out. The deal's side is the closing one, so the position's side is the other.
 */
export function toClosedTrade(raw: RawDeal): ClosedTrade | null {
  const detail = raw.closePositionDetail;
  const status = raw.dealStatus;
  const filled =
    status == null ||
    status === 2 ||
    status === 3 ||
    status === 'FILLED' ||
    status === 'PARTIALLY_FILLED';
  if (!detail || !filled) return null;
  const digits = detail.moneyDigits ?? raw.moneyDigits ?? 2;
  const gross = num(detail.grossProfit);
  const swap = num(detail.swap);
  const commission = num(detail.commission);
  const money = (amount: number) => Math.round((amount / 10 ** digits) * 100) / 100;
  return {
    id: num(raw.dealId),
    positionId: num(raw.positionId),
    symbolId: num(raw.symbolId),
    side: sideOf(raw.tradeSide) === 'buy' ? 'sell' : 'buy',
    volume: num(detail.closedVolume),
    entry: num(detail.entryPrice),
    exit: num(raw.executionPrice),
    openedAt: null,
    closedAt: num(raw.executionTimestamp),
    // The net comes from the exact sum, so it matches cTrader even when the parts round.
    pnl: money(gross + swap + commission),
    gross: money(gross),
    commission: money(commission),
    swap: money(swap),
  };
}
