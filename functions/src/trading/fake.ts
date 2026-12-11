import { CTraderError } from '../ctrader/protocol.js';
import { checkOrder, roundPrice } from './convert.js';
import {
  type AccountState,
  type Bar,
  type ClosedTrade,
  type OpenPosition,
  type OrderInput,
  type OrderResult,
  PERIOD_SECONDS,
  type PendingOrder,
  type Period,
  type Quote,
  type SymbolInfo,
  type SymbolListItem,
  type TradeAccountRef,
  type TradingApi,
} from './types.js';

/**
 * A pretend cTrader for the emulator and e2e tests (CTRADER_FAKE=1): gold and EUR/USD whose price
 * moves on a slow wave, always open (tests never depend on market hours), a 10,000.00 balance per
 * account, market orders that fill at once and pending orders that wait until cancelled.
 */
export const FAKE_SYMBOLS: SymbolInfo[] = [
  {
    id: 41,
    name: 'XAUUSD',
    description: 'Gold vs US Dollar',
    digits: 2,
    pipPosition: 1,
    lotSize: 10_000,
    minVolume: 100,
    maxVolume: 1_000_000,
    stepVolume: 100,
  },
  {
    id: 1,
    name: 'EURUSD',
    description: 'Euro vs US Dollar',
    digits: 5,
    pipPosition: 4,
    lotSize: 10_000_000,
    minVolume: 100_000,
    maxVolume: 1_000_000_000,
    stepVolume: 100_000,
  },
];

const BASE: Record<number, number> = { 41: 2650, 1: 1.08 };
const SPREAD: Record<number, number> = { 41: 0.2, 1: 0.00008 };
/** The pretend accounts trade USD at 1:100, so one lot holds units x price / 100. */
const LEVERAGE = 100;

interface Book {
  balance: number;
  positions: OpenPosition[];
  orders: PendingOrder[];
  closed: ClosedTrade[];
  nextId: number;
}

export class FakeTradingApi implements TradingApi {
  private readonly books = new Map<number, Book>();

  constructor(private readonly now: () => number = Date.now) {}

  private book(account: TradeAccountRef): Book {
    let book = this.books.get(account.ctidTraderAccountId);
    if (!book) {
      book = { balance: 10_000, positions: [], orders: [], closed: [], nextId: 1 };
      this.books.set(account.ctidTraderAccountId, book);
    }
    return book;
  }

  private info(symbolId: number): SymbolInfo {
    const info = FAKE_SYMBOLS.find((s) => s.id === symbolId);
    if (!info) throw new CTraderError('SYMBOL_NOT_FOUND', 'Unknown symbol.');
    return info;
  }

  /** The mid price at a moment: a gentle wave, the same for every caller. */
  private mid(symbolId: number, at: number): number {
    const base = BASE[symbolId];
    return roundPrice(base * (1 + 0.004 * Math.sin(at / 3_600_000)), this.info(symbolId).digits);
  }

  private priceNow(symbolId: number): Quote {
    const at = this.now();
    const mid = this.mid(symbolId, at);
    const half = SPREAD[symbolId] / 2;
    const digits = this.info(symbolId).digits;
    return { bid: roundPrice(mid - half, digits), ask: roundPrice(mid + half, digits), at };
  }

  private units(p: { volume: number; symbolId: number }): number {
    return p.volume / 100;
  }

  /** Margin of `volume` at `price`; both pretend symbols are quoted in USD. */
  private margin(volume: number, price: number): number {
    return Math.round(((volume / 100) * price * 100) / LEVERAGE) / 100;
  }

  private pnl(p: OpenPosition): number {
    const q = this.priceNow(p.symbolId);
    const exit = p.side === 'buy' ? q.bid : q.ask;
    const sign = p.side === 'buy' ? 1 : -1;
    return Math.round((exit - p.entry) * sign * this.units(p) * 100) / 100;
  }

  async symbols(): Promise<SymbolListItem[]> {
    return FAKE_SYMBOLS.map(({ id, name, description }) => ({ id, name, description }));
  }

  async symbol(_t: string, _a: TradeAccountRef, symbolId: number): Promise<SymbolInfo> {
    return this.info(symbolId);
  }

  async bars(
    _t: string,
    _a: TradeAccountRef,
    symbolId: number,
    period: Period,
    count: number,
    before?: number,
  ): Promise<Bar[]> {
    this.info(symbolId);
    const step = PERIOD_SECONDS[period];
    const latest = Math.floor(this.now() / 1000 / step) * step;
    // Older bars end one step before the first bar the chart has.
    const last =
      before == null ? latest : Math.min(latest, Math.ceil(before / 1000 / step) * step - step);
    const bars: Bar[] = [];
    for (let i = count - 1; i >= 0; i--) {
      const time = last - i * step;
      const open = this.mid(symbolId, time * 1000);
      const close = this.mid(symbolId, Math.min((time + step) * 1000, this.now()));
      const wiggle = Math.abs(close - open) * 0.5 + BASE[symbolId] * 0.0002;
      bars.push({
        time,
        open,
        close,
        high: Math.max(open, close) + wiggle,
        low: Math.min(open, close) - wiggle,
        // Bigger moves, more ticks, as on a real feed (volume candles).
        volume: Math.round(200 + (Math.abs(close - open) / BASE[symbolId]) * 2_000_000),
      });
    }
    return bars;
  }

  async quote(_t: string, _a: TradeAccountRef, symbolId: number): Promise<Quote> {
    return this.priceNow(symbolId);
  }

  async state(
    _t: string,
    account: TradeAccountRef,
    symbolId: number | null,
  ): Promise<AccountState> {
    const book = this.book(account);
    const positions = book.positions.map((p) => ({ ...p, pnl: this.pnl(p) }));
    const open = positions.reduce((sum, p) => sum + p.pnl, 0);
    return {
      balance: book.balance,
      equity: Math.round((book.balance + open) * 100) / 100,
      positions,
      orders: [...book.orders],
      quote: symbolId == null ? null : this.priceNow(symbolId),
      // The pretend broker never closes, so tests never depend on market hours.
      market: symbolId == null ? null : { state: 'open', changeAt: null, holiday: false },
      usedMargin:
        Math.round(positions.reduce((sum, p) => sum + this.margin(p.volume, p.entry), 0) * 100) /
        100,
      currency: 'USD',
      symbolMoney: symbolId == null ? null : this.money(symbolId),
    };
  }

  private money(symbolId: number): AccountState['symbolMoney'] {
    const info = this.info(symbolId);
    const q = this.priceNow(symbolId);
    return {
      marginPerLot: {
        buy: this.margin(info.lotSize, q.ask),
        sell: this.margin(info.lotSize, q.bid),
      },
      quoteRate: 1,
    };
  }

  async placeOrder(_t: string, account: TradeAccountRef, order: OrderInput): Promise<OrderResult> {
    const info = this.info(order.symbolId);
    const quote = this.priceNow(order.symbolId);
    checkOrder(order, info, quote);
    const book = this.book(account);
    const id = book.nextId++;
    if (order.kind === 'market') {
      book.positions.push({
        id,
        symbolId: order.symbolId,
        side: order.side,
        volume: order.volume,
        entry: order.side === 'buy' ? quote.ask : quote.bid,
        stopLoss: order.stopLoss ?? null,
        takeProfit: order.takeProfit ?? null,
        openedAt: this.now(),
        pnl: 0,
      });
      return { status: 'filled', positionId: id, orderId: null };
    }
    book.orders.push({
      id,
      symbolId: order.symbolId,
      side: order.side,
      kind: order.kind,
      volume: order.volume,
      price: order.price!,
      stopLoss: order.stopLoss ?? null,
      takeProfit: order.takeProfit ?? null,
      createdAt: this.now(),
    });
    return { status: 'accepted', positionId: null, orderId: id };
  }

  async closePosition(
    _t: string,
    account: TradeAccountRef,
    positionId: number,
    volume: number,
  ): Promise<void> {
    const book = this.book(account);
    const position = book.positions.find((p) => p.id === positionId);
    if (!position) throw new CTraderError('POSITION_NOT_FOUND', 'No such position.');
    const part = Math.min(volume, position.volume);
    const pnl = this.pnl(position) * (part / position.volume);
    book.balance = Math.round((book.balance + pnl) * 100) / 100;
    const q = this.priceNow(position.symbolId);
    book.closed.unshift({
      id: book.nextId++,
      positionId: position.id,
      symbolId: position.symbolId,
      side: position.side,
      volume: part,
      entry: position.entry,
      exit: position.side === 'buy' ? q.bid : q.ask,
      openedAt: position.openedAt,
      closedAt: this.now(),
      pnl: Math.round(pnl * 100) / 100,
    });
    position.volume -= part;
    if (position.volume <= 0) book.positions = book.positions.filter((p) => p !== position);
  }

  async amendPosition(
    _t: string,
    account: TradeAccountRef,
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void> {
    const position = this.book(account).positions.find((p) => p.id === positionId);
    if (!position) throw new CTraderError('POSITION_NOT_FOUND', 'No such position.');
    position.stopLoss = stopLoss;
    position.takeProfit = takeProfit;
  }

  async amendOrder(
    _t: string,
    account: TradeAccountRef,
    orderId: number,
    levels: { price: number; stopLoss: number | null; takeProfit: number | null },
  ): Promise<void> {
    const order = this.book(account).orders.find((o) => o.id === orderId);
    if (!order) throw new CTraderError('ORDER_NOT_FOUND', 'No such order.');
    checkOrder(
      {
        symbolId: order.symbolId,
        side: order.side,
        kind: order.kind,
        volume: order.volume,
        price: levels.price,
        stopLoss: levels.stopLoss ?? undefined,
        takeProfit: levels.takeProfit ?? undefined,
      },
      this.info(order.symbolId),
      null,
    );
    order.price = levels.price;
    order.stopLoss = levels.stopLoss;
    order.takeProfit = levels.takeProfit;
  }

  async cancelOrder(_t: string, account: TradeAccountRef, orderId: number): Promise<void> {
    const book = this.book(account);
    if (!book.orders.some((o) => o.id === orderId)) {
      throw new CTraderError('ORDER_NOT_FOUND', 'No such order.');
    }
    book.orders = book.orders.filter((o) => o.id !== orderId);
  }

  async history(
    _t: string,
    account: TradeAccountRef,
    from: number,
    to: number,
  ): Promise<ClosedTrade[]> {
    return this.book(account).closed.filter((c) => c.closedAt >= from && c.closedAt <= to);
  }
}
