import type { Candle, PracticeTrade } from '../../core/models/practice';
import type {
  TradeBar,
  TradeClosedTrade,
  TradeOrderKind,
  TradePendingOrder,
  TradePosition,
  TradeQuote,
  TradeSide,
  TradeGroup,
  TradeSymbol,
} from '../../core/models/broker-trading';
import { MAX_TP_PARTS, WEEK_SECONDS } from '../../core/models/broker-trading';

/** Lots as cTrader volume (0.01 of a unit), on the symbol's step and within its limits. */
export function lotsToVolume(lots: number, symbol: TradeSymbol): number {
  if (!(lots > 0)) return 0;
  const raw = Math.round(lots * symbol.lotSize);
  const step = symbol.stepVolume > 0 ? symbol.stepVolume : 1;
  const stepped = symbol.minVolume + Math.round((raw - symbol.minVolume) / step) * step;
  return Math.min(Math.max(stepped, symbol.minVolume), symbol.maxVolume);
}

export function volumeToLots(volume: number, symbol: Pick<TradeSymbol, 'lotSize'>): number {
  return symbol.lotSize > 0 ? volume / symbol.lotSize : 0;
}

/** The lot step of a symbol (e.g. 0.01), for the size field. */
export function lotStep(symbol: TradeSymbol): number {
  return symbol.lotSize > 0 ? (symbol.stepVolume || symbol.minVolume) / symbol.lotSize : 0.01;
}

/** Units bought or sold (cTrader volume is in hundredths of a unit), for P/L on chart lines. */
export const units = (volume: number) => volume / 100;

/**
 * The bars with the latest price: the last bar moves with the bid, and a new bar starts when the
 * price belongs to a later period. When the price brings cTrader's forming bar (of this bar size),
 * that bar is drawn as cTrader has it: its open, high and low are the broker's, not guessed from
 * the prices polled each second (Cris, 2026-12-14: the last candle did not match TradingView).
 */
export function withQuote(bars: TradeBar[], quote: TradeQuote | null, seconds: number): TradeBar[] {
  if (!quote || !bars.length || seconds <= 0) return bars;
  if (seconds >= WEEK_SECONDS) return withCalendarQuote(bars, quote, seconds);
  const price = quote.bid;
  const live = quote.bar && quote.barSeconds === seconds ? quote.bar : null;
  // cTrader's bar says which period the price is in (its clock, not the server's).
  const time = live ? live.time : Math.floor(quote.at / 1000 / seconds) * seconds;
  const last = bars[bars.length - 1];
  if (time < last.time) return bars;
  if (live) {
    const volume = live.volume ?? (time === last.time ? last.volume : undefined);
    const forming: TradeBar = {
      time,
      open: live.open,
      high: Math.max(live.high, price),
      low: Math.min(live.low, price),
      close: price,
      ...(volume != null ? { volume } : {}),
    };
    if (time > last.time) return [...bars, forming];
    if (sameBar(last, forming)) return bars;
    return [...bars.slice(0, -1), forming];
  }
  if (time === last.time) {
    if (last.close === price && last.high >= price && last.low <= price) return bars;
    return [
      ...bars.slice(0, -1),
      { ...last, close: price, high: Math.max(last.high, price), low: Math.min(last.low, price) },
    ];
  }
  // Without cTrader's bar, a new one opens at the last price seen (the bars must be kept moving
  // with every price for that, see Trade), and cTrader's own replaces it a moment later.
  return [
    ...bars,
    {
      time,
      open: last.close,
      high: Math.max(last.close, price),
      low: Math.min(last.close, price),
      close: price,
    },
  ];
}

/**
 * Where the week or month bar after the one starting at `start` starts. cTrader's week and month
 * bars may start a little off midnight UTC (the broker's day): the next one keeps that offset.
 */
export function nextCalendarBar(start: number, seconds: number): number {
  if (seconds < WEEK_SECONDS * 2) return start + WEEK_SECONDS;
  // The month the bar belongs to: two days on from its start clears any offset.
  const month = new Date((start + 2 * 86_400) * 1000);
  const y = month.getUTCFullYear();
  const m = month.getUTCMonth();
  const offset = start - Date.UTC(y, m, 1) / 1000;
  return Date.UTC(y, m + 1, 1) / 1000 + offset;
}

/**
 * withQuote for week and month bars: the price goes in the last bar until the calendar says the
 * next one has started (its start counted from the last bar's, not from the price's seconds).
 * cTrader's forming bar is used only when it belongs to the bar the price is in.
 */
function withCalendarQuote(bars: TradeBar[], quote: TradeQuote, seconds: number): TradeBar[] {
  const price = quote.bid;
  const now = Math.floor(quote.at / 1000);
  const last = bars[bars.length - 1];
  if (now < last.time) return bars;
  let start = last.time;
  let next = nextCalendarBar(start, seconds);
  while (now >= next) {
    start = next;
    next = nextCalendarBar(start, seconds);
  }
  const live =
    quote.bar && quote.barSeconds === seconds && quote.bar.time >= start && quote.bar.time < next
      ? quote.bar
      : null;
  const open = live?.open ?? last.close;
  const base: TradeBar =
    start === last.time ? last : { time: start, open, high: open, low: open, close: open };
  const bar: TradeBar = {
    ...base,
    high: Math.max(base.high, price, live?.high ?? price),
    low: Math.min(base.low, price, live?.low ?? price),
    close: price,
  };
  const volume = live?.volume ?? base.volume;
  if (volume != null) bar.volume = volume;
  if (start !== last.time) return [...bars, bar];
  return sameBar(last, bar) ? bars : [...bars.slice(0, -1), bar];
}

const sameBar = (a: TradeBar, b: TradeBar) =>
  a.time === b.time &&
  a.open === b.open &&
  a.high === b.high &&
  a.low === b.low &&
  a.close === b.close &&
  a.volume === b.volume;

/**
 * The newer of two prices of the same symbol (the account read every 2 s and the price read every
 * second answer out of order, from different servers); on a tie, the one with cTrader's bar.
 */
export function newerQuote(prev: TradeQuote | null, next: TradeQuote | null): TradeQuote | null {
  if (!prev || !next || prev.symbolId !== next.symbolId) return next;
  if (prev.at > next.at || (prev.at === next.at && prev.bar && !next.bar)) return prev;
  return next;
}

/**
 * The bars with cTrader's latest ones in place of what the chart had from that time on: bars
 * drawn from polled prices miss the moves between polls, cTrader's are the real ones. cTrader's
 * history may lag on the bar still forming (`forming`, its start): that one keeps the chart's
 * latest price as its close and the widest range of both.
 */
export function mergeBars(
  bars: TradeBar[],
  fresh: TradeBar[],
  forming?: number | null,
): TradeBar[] {
  if (!fresh.length) return bars;
  const from = fresh[0].time;
  const to = fresh[fresh.length - 1].time;
  // A bar the chart drew after cTrader's last one (still forming there) stays.
  const merged = [
    ...bars.filter((b) => b.time < from),
    ...fresh,
    ...bars.filter((b) => b.time > to),
  ];
  const drawn = bars[bars.length - 1];
  if (forming == null || to !== forming || drawn?.time !== to) return merged;
  const theirs = fresh[fresh.length - 1];
  const at = merged.indexOf(theirs);
  merged[at] = {
    ...theirs,
    high: Math.max(theirs.high, drawn.high),
    low: Math.min(theirs.low, drawn.low),
    close: drawn.close,
  };
  return merged;
}

/**
 * How many of cTrader's latest bars to ask for so every bar since the last one cTrader confirmed
 * (`syncedTo`, a bar's start in seconds) is read again: a missed sync (a tab put away on a phone,
 * a read refused for being too fast) leaves no hole behind. At least 2, at most 500.
 */
export function barsToSync(syncedTo: number | null, nowMs: number, seconds: number): number {
  if (syncedTo == null || seconds <= 0) return 2;
  const missing = Math.ceil((Math.floor(nowMs / 1000 / seconds) * seconds - syncedTo) / seconds);
  return Math.min(500, Math.max(2, missing + 2));
}

/**
 * How many bars to read again when cTrader's answer (`fresh`, oldest first) starts after the last
 * bar it had confirmed (`syncedTo`): the bars between were never read, and the chart would draw
 * the bars on both sides next to each other with a jump that did not happen (Cris, 2026-12-28:
 * "gaps" that went away on changing the timeframe). Null when the answer reaches back far enough.
 */
export function syncShortfall(
  syncedTo: number | null,
  fresh: TradeBar[],
  seconds: number,
  asked: number,
): number | null {
  if (syncedTo == null || !fresh.length || seconds <= 0 || asked >= 500) return null;
  if (fresh[0].time <= syncedTo) return null;
  const count = barsToSync(syncedTo, fresh[fresh.length - 1].time * 1000, seconds);
  return count > asked ? count : null;
}

/** Chart ids: positions and pending orders share the chart's trade lines. */
export const positionKey = (id: number) => `p${id}`;
export const orderKey = (id: number) => `o${id}`;

const side = (s: TradeSide) => (s === 'buy' ? 'long' : 'short');

/**
 * The account's positions and pending orders on the symbol shown, as the practice chart draws
 * trades: entry, stop loss and take profit lines the user can drag and confirm, or close with ×.
 * The parts of an order with partial take profits are drawn as one order (Cris, 2026-12-21): the
 * lead part (lowest TP left) carries the entry and stop loss with the size of every part left,
 * the others only their TP.
 */
export function chartTrades(
  positions: TradePosition[],
  orders: TradePendingOrder[],
  symbolId: number,
  barSeconds: number,
  closed: readonly TradeClosedTrade[] = [],
): PracticeTrade[] {
  const bar = (ms: number) =>
    barSeconds > 0 ? Math.floor(ms / 1000 / barSeconds) * barSeconds : Math.floor(ms / 1000);
  const open: PracticeTrade[] = withParts(positions.filter((p) => p.symbolId === symbolId)).map(
    ({ item: p, part }) => ({
      id: positionKey(p.id),
      uid: '',
      side: side(p.side),
      orderType: 'market',
      orderPrice: null,
      placedTime: bar(p.openedAt),
      quantity: units(part?.lead ? part.total : p.volume),
      entryPrice: p.entry,
      entryTime: bar(p.openedAt),
      stopLoss: p.stopLoss,
      takeProfit: p.takeProfit,
      status: 'open',
      // The lead's P/L is the whole order's, as its entry label stands for every part.
      pnl: part?.lead ? part.pnl : p.pnl,
      ...(part ? { tpPart: tpPart(part, p.volume) } : {}),
      ...(p.group ? { operation: groupKey(p.group.id) } : {}),
    }),
  );
  const pending: PracticeTrade[] = withParts(orders.filter((o) => o.symbolId === symbolId)).map(
    ({ item: o, part }) => ({
      id: orderKey(o.id),
      uid: '',
      side: side(o.side),
      orderType: o.kind,
      orderPrice: o.price,
      placedTime: bar(o.createdAt),
      quantity: units(part?.lead ? part.total : o.volume),
      entryPrice: o.price,
      entryTime: bar(o.createdAt),
      stopLoss: o.stopLoss,
      takeProfit: o.takeProfit,
      status: 'pending',
      ...(part ? { tpPart: tpPart(part, o.volume) } : {}),
      ...(o.group ? { operation: groupKey(o.group.id) } : {}),
    }),
  );
  // Closed trades with a known open time, for their markers and entry-to-exit line.
  const done: PracticeTrade[] = closed
    .filter((c) => c.symbolId === symbolId && c.openedAt !== null)
    .map((c) => ({
      id: `closed-${c.id}`,
      uid: '',
      side: side(c.side),
      orderType: 'market',
      orderPrice: null,
      placedTime: bar(c.openedAt!),
      quantity: units(c.volume),
      entryPrice: c.entry,
      entryTime: bar(c.openedAt!),
      // What it closed with, for its long/short drawing (Cris, 2026-12-28).
      stopLoss: c.stopLoss ?? null,
      takeProfit: c.takeProfit ?? null,
      status: 'closed',
      exitPrice: c.exit,
      exitTime: bar(c.closedAt),
      pnl: c.pnl,
    }));
  return [...open, ...pending, ...done];
}

/**
 * What cTrader's broker charged on closed trades (commission plus swap), to two decimals.
 * Trades kept from before the server sent the parts count as charging nothing.
 */
export function historyFees(closed: readonly TradeClosedTrade[]): number {
  const cents = closed.reduce(
    (sum, c) => sum + Math.round(((c.commission ?? 0) + (c.swap ?? 0)) * 100),
    0,
  );
  return cents / 100;
}

/** The operation of every part of an order with partial take profits, open or pending. */
const groupKey = (id: string) => `group:${id}`;

interface PartInfo {
  n: number;
  of: number;
  lead: boolean;
  /** Volume of every part left (for the lead). */
  total: number;
  /** P/L of every part left (for the lead). */
  pnl: number;
}

const tpPart = (part: PartInfo, volume: number) => ({
  n: part.n,
  of: part.of,
  lead: part.lead,
  quantity: units(volume),
});

/**
 * Each item with where it stands in its order with partial take profits, if it is a part of one
 * that still has two or more parts open; a part left alone is drawn as a plain trade.
 */
function withParts<T extends { volume: number; group?: TradeGroup; pnl?: number }>(
  items: T[],
): { item: T; part?: PartInfo }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    if (!item.group) continue;
    groups.set(item.group.id, [...(groups.get(item.group.id) ?? []), item]);
  }
  return items.map((item) => {
    const parts = item.group ? groups.get(item.group.id)! : [];
    if (parts.length < 2) return { item };
    const lead = parts.reduce((a, b) => (b.group!.part < a.group!.part ? b : a));
    return {
      item,
      part: {
        n: item.group!.part,
        of: item.group!.count,
        lead: item === lead,
        total: parts.reduce((sum, p) => sum + p.volume, 0),
        pnl: Math.round(parts.reduce((sum, p) => sum + (p.pnl ?? 0), 0) * 100) / 100,
      },
    };
  });
}

/** The other open parts of the same order with partial take profits (none for a plain one). */
export function siblings<T extends { id: number; group?: TradeGroup }>(item: T, items: T[]): T[] {
  const id = item.group?.id;
  return id ? items.filter((i) => i !== item && i.id !== item.id && i.group?.id === id) : [];
}

/** A row of the positions or orders list: a plain one, or an order's parts together. */
export interface BookRow<T> {
  key: string;
  /** The lowest part left (or the item itself), which the row's buttons act on. */
  lead: T;
  /** The parts, nearest TP first; one item for a plain row. */
  parts: T[];
  volume: number;
  /** Net P/L of every part (positions only). */
  pnl: number;
  /** Average entry of the parts, by size (their fills may differ by a few points). */
  entry: number;
}

/** Positions or orders as list rows, the parts of an order together, in the order they came. */
export function bookRows<
  T extends {
    id: number;
    volume: number;
    group?: TradeGroup;
    pnl?: number;
    entry?: number;
    price?: number;
  },
>(items: T[]): BookRow<T>[] {
  const rows: BookRow<T>[] = [];
  const byGroup = new Map<string, BookRow<T>>();
  const at = (i: T) => i.entry ?? i.price ?? 0;
  for (const item of items) {
    const group = item.group?.id;
    const row = group ? byGroup.get(group) : undefined;
    if (row) {
      row.parts.push(item);
      continue;
    }
    const fresh: BookRow<T> = {
      key: group ? `g${group}` : `i${item.id}`,
      lead: item,
      parts: [item],
      volume: 0,
      pnl: 0,
      entry: 0,
    };
    rows.push(fresh);
    if (group) byGroup.set(group, fresh);
  }
  for (const row of rows) {
    row.parts.sort((a, b) => (a.group?.part ?? 0) - (b.group?.part ?? 0));
    row.lead = row.parts[0];
    row.volume = row.parts.reduce((sum, p) => sum + p.volume, 0);
    row.pnl = Math.round(row.parts.reduce((sum, p) => sum + (p.pnl ?? 0), 0) * 100) / 100;
    row.entry = row.volume
      ? row.parts.reduce((sum, p) => sum + at(p) * p.volume, 0) / row.volume
      : at(row.lead);
  }
  return rows;
}

/** How much of the order each TP closes by default: equal shares, the rest on the last one. */
export function defaultShares(count: number): number[] {
  const n = Math.min(Math.max(Math.round(count), 1), MAX_TP_PARTS);
  const each = Math.floor(100 / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? 100 - each * (n - 1) : each));
}

/**
 * The order's volume split by the TP shares (percent): each part rounded down to the symbol's
 * lot step (never under its minimum), and what rounding leaves over goes to the last TP. Null when the shares don't add up
 * to 100 or a part would be under the symbol's minimum (each part is an order of its own).
 */
export function splitVolume(
  volume: number,
  shares: readonly number[],
  symbol: Pick<TradeSymbol, 'minVolume' | 'stepVolume'>,
): number[] | null {
  if (shares.length < 2 || shares.some((s) => !(s > 0))) return null;
  if (Math.abs(shares.reduce((a, b) => a + b, 0) - 100) > 1e-6) return null;
  const step = symbol.stepVolume > 0 ? symbol.stepVolume : symbol.minVolume || 1;
  // A share just under a step (33 % of 0.03 lots) still makes a part of the minimum size.
  const parts = shares.map((share) =>
    Math.max(Math.floor((volume * share) / 100 / step + 1e-9) * step, symbol.minVolume),
  );
  parts[parts.length - 1] = volume - parts.slice(0, -1).reduce((a, b) => a + b, 0);
  return parts.every((p) => p >= symbol.minVolume) ? parts : null;
}

/** The smallest order that splits into `count` parts: each part needs the symbol's minimum. */
export const minPartsVolume = (count: number, symbol: Pick<TradeSymbol, 'minVolume'>) =>
  count * symbol.minVolume;

/**
 * Take profits spread evenly from the entry out to `last` (the farthest), nearest first, so a
 * new split starts with sensible levels the user then moves. Rounded to the symbol's digits.
 */
export function spreadTargets(
  entry: number,
  last: number,
  count: number,
  digits: number,
): number[] {
  return Array.from({ length: count }, (_, i) =>
    Number((entry + ((last - entry) * (i + 1)) / count).toFixed(digits)),
  );
}

export type TicketProblem =
  | 'price'
  | 'stopLossSide'
  | 'takeProfitSide'
  | 'pendingSide'
  | 'noQuote'
  | 'stopLossMarket'
  | 'takeProfitMarket'
  | 'partSize'
  | 'partShares'
  | 'partTargets'
  | null;

/**
 * What is wrong with an open position's SL/TP: cTrader checks them against the price the
 * position would close at now (bid for a buy, ask for a sell), not against the entry, so a
 * level the market already passed is refused (TRADING_BAD_STOPS).
 */
export function positionProblem(
  position: { side: TradeSide; stopLoss: number | null; takeProfit: number | null },
  quote: TradeQuote | null,
): TicketProblem {
  if (!quote) return null;
  const up = position.side === 'buy' ? 1 : -1;
  const close = position.side === 'buy' ? quote.bid : quote.ask;
  if (position.stopLoss != null && (close - position.stopLoss) * up <= 0) return 'stopLossMarket';
  if (position.takeProfit != null && (position.takeProfit - close) * up <= 0) {
    return 'takeProfitMarket';
  }
  return null;
}

/**
 * What is wrong with the order on the ticket, before it is sent: a missing price, a stop loss or
 * take profit on the wrong side of the entry, or a limit/stop on the wrong side of the market.
 */
export function ticketProblem(
  order: {
    side: TradeSide;
    kind: TradeOrderKind;
    price: number | null;
    stopLoss: number | null;
    takeProfit: number | null;
  },
  quote: TradeQuote | null,
): TicketProblem {
  const up = order.side === 'buy' ? 1 : -1;
  let entry: number;
  if (order.kind === 'market') {
    if (!quote) return 'noQuote';
    entry = order.side === 'buy' ? quote.ask : quote.bid;
  } else {
    if (!(order.price && order.price > 0)) return 'price';
    entry = order.price;
    if (quote) {
      const market = order.side === 'buy' ? quote.ask : quote.bid;
      // A buy limit waits below the market, a buy stop above; the other way round for sells.
      const below = order.kind === 'limit' ? up > 0 : up < 0;
      if (below ? entry >= market : entry <= market) return 'pendingSide';
    }
  }
  if (order.stopLoss != null && (entry - order.stopLoss) * up <= 0) return 'stopLossSide';
  if (order.takeProfit != null && (order.takeProfit - entry) * up <= 0) return 'takeProfitSide';
  return null;
}

/**
 * What is wrong with the take profits of an order split in parts (Cris, 2026-12-21): every TP
 * set and on the winning side of the entry (checked by `ticketProblem` for each), the shares
 * adding up to 100 % and every part at least the symbol's minimum size.
 */
export function partsProblem(
  order: {
    side: TradeSide;
    kind: TradeOrderKind;
    price: number | null;
    stopLoss: number | null;
    volume: number;
  },
  parts: readonly { takeProfit: number | null; share: number }[],
  symbol: Pick<TradeSymbol, 'minVolume' | 'stepVolume'>,
  quote: TradeQuote | null,
): TicketProblem {
  if (parts.some((p) => p.takeProfit == null)) return 'partTargets';
  for (const part of parts) {
    const problem = ticketProblem({ ...order, takeProfit: part.takeProfit }, quote);
    if (problem) return problem;
  }
  const total = parts.reduce((sum, p) => sum + p.share, 0);
  if (Math.abs(total - 100) > 1e-6 || parts.some((p) => !(p.share > 0))) return 'partShares';
  if (
    !splitVolume(
      order.volume,
      parts.map((p) => p.share),
      symbol,
    )
  )
    return 'partSize';
  return null;
}

/**
 * What is wrong with a position or pending order as the chart shows it (with lines moved but
 * not saved yet), checked against the live price: the chart disables its ✓ and shows why.
 */
export function chartTradeProblem(trade: PracticeTrade, quote: TradeQuote | null): TicketProblem {
  const side: TradeSide = trade.side === 'long' ? 'buy' : 'sell';
  if (trade.status === 'open') {
    return positionProblem({ side, stopLoss: trade.stopLoss, takeProfit: trade.takeProfit }, quote);
  }
  if (trade.status === 'pending' && trade.orderType !== 'market') {
    return ticketProblem(
      {
        side,
        kind: trade.orderType,
        price: trade.orderPrice,
        stopLoss: trade.stopLoss,
        takeProfit: trade.takeProfit,
      },
      quote,
    );
  }
  return null;
}

/** Bars as the practice chart takes them. */
export const toCandles = (bars: TradeBar[]): Candle[] => bars;

/** Decimal places for a symbol's prices (a sensible default while it loads). */
export const priceFormat = (digits: number) => `1.${digits}-${digits}`;

/** The lot shortcuts of the ticket: a share of the balance risked down to the stop loss. */
export const RISK_SHARES = [0.01, 0.05, 0.1, 0.2] as const;

/**
 * Lots that lose `share` of `balance` if the stop loss is hit (Cris, 2026-12-10), rounded down to
 * the symbol's lot step and never under its minimum. Null without a stop loss on the loss side,
 * a balance or a currency rate.
 */
export function riskLots(
  share: number,
  balance: number,
  entry: number | null,
  stopLoss: number | null,
  rate: number | null,
  symbol: TradeSymbol,
): number | null {
  if (entry == null || stopLoss == null || !rate || !(balance > 0)) return null;
  const distance = Math.abs(entry - stopLoss);
  const perLot = distance * units(symbol.lotSize) * rate;
  if (!(perLot > 0)) return null;
  const step = lotStep(symbol);
  const lots = Math.floor((balance * share) / perLot / step + 1e-9) * step;
  const min = volumeToLots(symbol.minVolume, symbol);
  const max = volumeToLots(symbol.maxVolume, symbol);
  return Number(Math.min(Math.max(lots, min), max).toFixed(6));
}

/** Price size of one pip of a symbol (0.0001 for EURUSD, 0.1 for gold at pipPosition 1). */
export const pipSize = (symbol: Pick<TradeSymbol, 'pipPosition'>) => 10 ** -symbol.pipPosition;

/**
 * Where to put the stop loss so that, with `volume` as it is, hitting it loses `share` of
 * `balance` (Cris, 2026-12-10: the other way to use the risk buttons). Rounded to the symbol's
 * digits, never on the entry. Null without an entry, a size, a balance or a rate.
 */
export function riskStop(
  share: number,
  balance: number,
  entry: number | null,
  side: TradeSide,
  volume: number,
  rate: number | null,
  symbol: Pick<TradeSymbol, 'digits'>,
): number | null {
  if (entry == null || !rate || !(balance > 0) || !(volume > 0)) return null;
  const distance = (balance * share) / (units(volume) * rate);
  const tick = 10 ** -symbol.digits;
  const away = Math.max(distance, tick);
  const stop = side === 'buy' ? entry - away : entry + away;
  if (!(stop > 0)) return null;
  return Number(stop.toFixed(symbol.digits));
}

/** When the bar starting at `start` (seconds) closes: its size later, or the next week or month. */
export function barCloseTime(start: number, seconds: number): number {
  return seconds >= WEEK_SECONDS ? nextCalendarBar(start, seconds) : start + seconds;
}
