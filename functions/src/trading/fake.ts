import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CTraderError } from '../ctrader/protocol.js';
import { checkOrder, parseGroup, roundPrice } from './convert.js';
import {
  type AccountState,
  type Bar,
  type ClosedTrade,
  type OpenPosition,
  type OrderAmend,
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

/**
 * Where the emulator keeps the pretend books. The Functions emulator can serve one function from
 * several worker processes (it starts another when one is busy, and restarts them), so books kept
 * only in memory were lost between calls: a trade closed on one worker was missing from the
 * history read on another, which made the Operar e2e test fail at random. Keyed by the emulator's
 * process (every worker's parent), so each emulator run starts with fresh books.
 */
export function sharedFakeBooksFile(): string {
  return join(tmpdir(), `indab-fake-trading-${process.ppid}.json`);
}

export class FakeTradingApi implements TradingApi {
  private readonly books = new Map<number, Book>();

  /** With `file`, the books live in that JSON file, shared by every process that names it. */
  constructor(
    private readonly now: () => number = Date.now,
    private readonly file?: string,
  ) {}

  /**
   * Runs `fn` on the account's book and keeps what it changed. Every caller is synchronous from
   * reading the book to changing it, so with a file the lock is held only for that moment.
   */
  private withBook<T>(account: TradeAccountRef, fn: (book: Book) => T): T {
    if (!this.file) return fn(this.bookIn(this.books, account));
    const unlock = lockFile(`${this.file}.lock`);
    try {
      const books = existsSync(this.file)
        ? new Map<number, Book>(JSON.parse(readFileSync(this.file, 'utf8')) as [number, Book][])
        : new Map<number, Book>();
      const result = fn(this.bookIn(books, account));
      const temp = `${this.file}.${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify([...books]));
      renameSync(temp, this.file);
      return result;
    } finally {
      unlock();
    }
  }

  private bookIn(books: Map<number, Book>, account: TradeAccountRef): Book {
    let book = books.get(account.ctidTraderAccountId);
    if (!book) {
      book = { balance: 10_000, positions: [], orders: [], closed: [], nextId: 1 };
      books.set(account.ctidTraderAccountId, book);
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

  async quote(t: string, a: TradeAccountRef, symbolId: number, period?: Period): Promise<Quote> {
    const quote = this.priceNow(symbolId);
    if (!period) return quote;
    // The forming bar, as cTrader's live stream sends it: closing at the bid.
    const [last] = await this.bars(t, a, symbolId, period, 1);
    const close = quote.bid;
    return {
      ...quote,
      bar: { ...last, close, high: Math.max(last.high, close), low: Math.min(last.low, close) },
    };
  }

  async state(
    _t: string,
    account: TradeAccountRef,
    symbolId: number | null,
  ): Promise<AccountState> {
    return this.withBook<AccountState>(account, (book) => {
      const positions = book.positions.map((p) => ({ ...p, pnl: this.pnl(p) }));
      const open = positions.reduce((sum, p) => sum + p.pnl, 0);
      return {
        balance: book.balance,
        equity: Math.round((book.balance + open) * 100) / 100,
        positions,
        orders: [...book.orders],
        quote: symbolId == null ? null : this.priceNow(symbolId),
        // The pretend broker never closes, so tests never depend on market hours.
        market:
          symbolId == null
            ? null
            : {
                state: 'open',
                changeAt: null,
                holiday: false,
                // Open all day, every day, so the status tooltip's bar is full.
                sessions: [[this.now() - 2 * 86_400_000, this.now() + 8 * 86_400_000]],
              },
        usedMargin:
          Math.round(positions.reduce((sum, p) => sum + this.margin(p.volume, p.entry), 0) * 100) /
          100,
        currency: 'USD',
        symbolMoney: symbolId == null ? null : this.money(symbolId),
      };
    });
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
    // cTrader keeps the comment on the order and on the position it fills into.
    const group = parseGroup(order.comment);
    return this.withBook<OrderResult>(account, (book) => {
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
          ...(group ? { group } : {}),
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
        ...(group ? { group } : {}),
      });
      return { status: 'accepted', positionId: null, orderId: id };
    });
  }

  async closePosition(
    _t: string,
    account: TradeAccountRef,
    positionId: number,
    volume: number,
  ): Promise<void> {
    return this.withBook(account, (book) => {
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
        // The fake broker charges nothing, so the gross is the net.
        gross: Math.round(pnl * 100) / 100,
        commission: 0,
        swap: 0,
        stopLoss: position.stopLoss,
        takeProfit: position.takeProfit,
      });
      position.volume -= part;
      if (position.volume <= 0) book.positions = book.positions.filter((p) => p !== position);
    });
  }

  async amendPosition(
    _t: string,
    account: TradeAccountRef,
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void> {
    return this.withBook(account, (book) => {
      const position = book.positions.find((p) => p.id === positionId);
      if (!position) throw new CTraderError('POSITION_NOT_FOUND', 'No such position.');
      position.stopLoss = stopLoss;
      position.takeProfit = takeProfit;
    });
  }

  async amendOrder(
    _t: string,
    account: TradeAccountRef,
    orderId: number,
    levels: OrderAmend,
  ): Promise<void> {
    return this.withBook(account, (book) => {
      const order = book.orders.find((o) => o.id === orderId);
      if (!order) throw new CTraderError('ORDER_NOT_FOUND', 'No such order.');
      checkOrder(
        {
          symbolId: order.symbolId,
          side: order.side,
          kind: order.kind,
          volume: levels.volume ?? order.volume,
          price: levels.price,
          stopLoss: levels.stopLoss ?? undefined,
          takeProfit: levels.takeProfit ?? undefined,
        },
        this.info(order.symbolId),
        null,
      );
      order.price = levels.price;
      if (levels.volume !== undefined) order.volume = levels.volume;
      order.stopLoss = levels.stopLoss;
      order.takeProfit = levels.takeProfit;
    });
  }

  async cancelOrder(_t: string, account: TradeAccountRef, orderId: number): Promise<void> {
    return this.withBook(account, (book) => {
      if (!book.orders.some((o) => o.id === orderId)) {
        throw new CTraderError('ORDER_NOT_FOUND', 'No such order.');
      }
      book.orders = book.orders.filter((o) => o.id !== orderId);
    });
  }

  async history(
    _t: string,
    account: TradeAccountRef,
    from: number,
    to: number,
  ): Promise<ClosedTrade[]> {
    return this.withBook(account, (book) =>
      book.closed.filter((c) => c.closedAt >= from && c.closedAt <= to),
    );
  }
}

/** A lock file for the shared books: waits up to 2 s, then takes over a lock left by a crash. */
function lockFile(path: string): () => void {
  const until = Date.now() + 2_000;
  for (;;) {
    try {
      closeSync(openSync(path, 'wx'));
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (Date.now() > until) {
        try {
          unlinkSync(path);
        } catch {
          // Another worker took it over first; try again.
        }
        continue;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  return () => {
    try {
      unlinkSync(path);
    } catch {
      // Already gone (taken over after a crash).
    }
  };
}
