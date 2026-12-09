import { CTraderConnection, type SocketFactory } from '../ctrader/connection.js';
import { marketStatus, toMarketHours } from './market.js';
import type { AppCredentials } from '../ctrader/oauth.js';
import { CTraderError, type Envelope, PayloadType, host, money } from '../ctrader/protocol.js';
import {
  OrderInputError,
  type RawOrder,
  type RawPosition,
  type RawTrendbar,
  checkOrder,
  relativeDistance,
  roundPrice,
  toBars,
  toPendingOrder,
  toPosition,
  toQuote,
} from './convert.js';
import {
  type AccountState,
  type Bar,
  type OrderInput,
  type OrderResult,
  PERIOD_NUMBER,
  PERIOD_SECONDS,
  type Period,
  type Quote,
  type SymbolInfo,
  type SymbolListItem,
  type TradeAccountRef,
  type TradingApi,
} from './types.js';

/** A pooled connection closes after this long without use. */
const IDLE_MS = 3 * 60 * 1000;
/** How long a first price may take to arrive after subscribing. */
const FIRST_QUOTE_MS = 2500;
/** A price older than this is not shown (the market may be closed). */
const STALE_QUOTE_MS = 10 * 60 * 1000;
const SYMBOL_TTL_MS = 60 * 60 * 1000;
/**
 * A market order's SL/TP distances are measured from the last price; an older one (a stream that
 * went quiet) would put them in the wrong place, so the order waits for a fresh price instead.
 */
const FRESH_QUOTE_MS = 30 * 1000;

interface Pooled {
  connection: CTraderConnection;
  ready: Promise<void>;
  /** ctidTraderAccountId -> the access token it was signed in with. */
  accounts: Map<number, string>;
  spots: Set<string>;
  idle?: ReturnType<typeof setTimeout>;
}

const key = (account: number, symbolId: number) => `${account}:${symbolId}`;

/**
 * cTrader over one long-lived connection per host (demo, live) and server instance: the app signs
 * in once, accounts sign in on first use, and prices arrive as a stream that is kept in memory, so
 * the browser's polling costs a few small requests and no new connection each time. A connection
 * that drops or sits idle is opened again on the next call.
 */
export class LiveTradingApi implements TradingApi {
  private readonly pool = new Map<boolean, Pooled>();
  private readonly quotes = new Map<string, Quote>();
  private readonly waiters = new Map<string, (() => void)[]>();
  private readonly symbolCache = new Map<string, { info: SymbolInfo; at: number }>();

  constructor(
    private readonly app: () => AppCredentials,
    private readonly socketFactory?: SocketFactory,
    private readonly now: () => number = Date.now,
  ) {}

  private pooled(live: boolean): Pooled {
    const existing = this.pool.get(live);
    if (existing && !existing.connection.closed) return this.touch(existing, live);
    const connection = new CTraderConnection(host(live), this.socketFactory);
    connection.onEvent = (event) => this.event(event);
    const pooled: Pooled = {
      connection,
      accounts: new Map(),
      spots: new Set(),
      ready: connection.open().then(async () => {
        const app = this.app();
        await connection.request(
          PayloadType.ApplicationAuthReq,
          { clientId: app.clientId, clientSecret: app.clientSecret },
          PayloadType.ApplicationAuthRes,
        );
      }),
    };
    // A failed start is not reused.
    pooled.ready.catch(() => {
      if (this.pool.get(live) === pooled) this.pool.delete(live);
      connection.close();
    });
    this.pool.set(live, pooled);
    return this.touch(pooled, live);
  }

  private touch(pooled: Pooled, live: boolean): Pooled {
    clearTimeout(pooled.idle);
    pooled.idle = setTimeout(() => {
      if (this.pool.get(live) === pooled) this.pool.delete(live);
      pooled.connection.close();
    }, IDLE_MS);
    return pooled;
  }

  /** A connection where the account is signed in with this token. */
  private async session(token: string, account: TradeAccountRef): Promise<CTraderConnection> {
    let pooled = this.pooled(account.isLive);
    try {
      await pooled.ready;
    } catch {
      pooled = this.pooled(account.isLive);
      await pooled.ready;
    }
    const id = account.ctidTraderAccountId;
    if (pooled.accounts.get(id) !== token) {
      try {
        await pooled.connection.request(
          PayloadType.AccountAuthReq,
          { ctidTraderAccountId: id, accessToken: token },
          PayloadType.AccountAuthRes,
        );
      } catch (error) {
        // Signed in already on this connection (e.g. by another browser tab): carry on.
        if (!(error instanceof CTraderError && /ALREADY/.test(error.code))) throw error;
      }
      pooled.accounts.set(id, token);
    }
    return pooled.connection;
  }

  private event(event: Envelope): void {
    if (event.payloadType !== PayloadType.SpotEvent) return;
    const p = event.payload ?? {};
    const k = key(Number(p['ctidTraderAccountId']), Number(p['symbolId']));
    const old = this.quotes.get(k);
    // A spot event only carries the side that changed.
    const fresh = toQuote(
      (p['bid'] as number | undefined) ?? (old ? Math.round(old.bid * 100_000) : undefined),
      (p['ask'] as number | undefined) ?? (old ? Math.round(old.ask * 100_000) : undefined),
      this.now(),
    );
    if (!fresh) return;
    this.quotes.set(k, fresh);
    for (const wake of this.waiters.get(k) ?? []) wake();
    this.waiters.delete(k);
  }

  async quote(token: string, account: TradeAccountRef, symbolId: number): Promise<Quote | null> {
    const connection = await this.session(token, account);
    const pooled = this.pool.get(account.isLive)!;
    const k = key(account.ctidTraderAccountId, symbolId);
    if (!pooled.spots.has(k)) {
      const first = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, FIRST_QUOTE_MS);
        const list = this.waiters.get(k) ?? [];
        list.push(() => {
          clearTimeout(timer);
          resolve();
        });
        this.waiters.set(k, list);
      });
      try {
        await connection.request(
          PayloadType.SubscribeSpotsReq,
          { ctidTraderAccountId: account.ctidTraderAccountId, symbolId: [symbolId] },
          PayloadType.SubscribeSpotsRes,
        );
      } catch (error) {
        if (!(error instanceof CTraderError && /ALREADY/.test(error.code))) throw error;
      }
      pooled.spots.add(k);
      if (!this.quotes.has(k)) await first;
    }
    const quote = this.quotes.get(k) ?? null;
    return quote && this.now() - quote.at < STALE_QUOTE_MS ? quote : null;
  }

  async symbols(token: string, account: TradeAccountRef): Promise<SymbolListItem[]> {
    const connection = await this.session(token, account);
    const res = await connection.request<{
      symbol?: { symbolId: number; symbolName?: string; description?: string; enabled?: boolean }[];
    }>(
      PayloadType.SymbolsListReq,
      { ctidTraderAccountId: account.ctidTraderAccountId },
      PayloadType.SymbolsListRes,
    );
    return (res.symbol ?? [])
      .filter((s) => s.enabled !== false && s.symbolName)
      .map((s) => ({
        id: Number(s.symbolId),
        name: String(s.symbolName).slice(0, 40),
        description: String(s.description ?? '').slice(0, 80),
      }));
  }

  async symbol(token: string, account: TradeAccountRef, symbolId: number): Promise<SymbolInfo> {
    const k = key(account.ctidTraderAccountId, symbolId);
    const cached = this.symbolCache.get(k);
    if (cached && this.now() - cached.at < SYMBOL_TTL_MS) return cached.info;
    const connection = await this.session(token, account);
    const [details, list] = await Promise.all([
      connection.request<{ symbol?: Record<string, unknown>[] }>(
        PayloadType.SymbolByIdReq,
        { ctidTraderAccountId: account.ctidTraderAccountId, symbolId: [symbolId] },
        PayloadType.SymbolByIdRes,
      ),
      this.symbols(token, account),
    ]);
    const raw = details.symbol?.[0];
    const light = list.find((s) => s.id === symbolId);
    if (!raw || !light) throw new CTraderError('SYMBOL_NOT_FOUND', 'Unknown symbol.');
    const info: SymbolInfo = {
      ...light,
      digits: Number(raw['digits'] ?? 5),
      pipPosition: Number(raw['pipPosition'] ?? 4),
      lotSize: Number(raw['lotSize'] ?? 10_000_000),
      minVolume: Number(raw['minVolume'] ?? 100),
      maxVolume: Number(raw['maxVolume'] ?? 1e12),
      stepVolume: Number(raw['stepVolume'] ?? 100),
      hours: toMarketHours(raw),
    };
    this.symbolCache.set(k, { info, at: this.now() });
    return info;
  }

  async bars(
    token: string,
    account: TradeAccountRef,
    symbolId: number,
    period: Period,
    count: number,
  ): Promise<Bar[]> {
    const connection = await this.session(token, account);
    const to = this.now();
    // Enough calendar time for `count` bars across weekends and holidays.
    const from = to - PERIOD_SECONDS[period] * 1000 * count * 3;
    const res = await connection.request<{ trendbar?: RawTrendbar[] }>(
      PayloadType.GetTrendbarsReq,
      {
        ctidTraderAccountId: account.ctidTraderAccountId,
        symbolId,
        period: PERIOD_NUMBER[period],
        fromTimestamp: Math.max(0, from),
        toTimestamp: to,
        count,
      },
      PayloadType.GetTrendbarsRes,
    );
    return toBars(res.trendbar ?? []).slice(-count);
  }

  async state(
    token: string,
    account: TradeAccountRef,
    symbolId: number | null,
  ): Promise<AccountState> {
    const connection = await this.session(token, account);
    const id = account.ctidTraderAccountId;
    const [traderRes, reconcile, pnlRes, quote, info] = await Promise.all([
      connection.request<{ trader: { balance: number; moneyDigits?: number } }>(
        PayloadType.TraderReq,
        { ctidTraderAccountId: id },
        PayloadType.TraderRes,
      ),
      connection.request<{ position?: RawPosition[]; order?: RawOrder[] }>(
        PayloadType.ReconcileReq,
        { ctidTraderAccountId: id },
        PayloadType.ReconcileRes,
      ),
      connection.request<{
        positionUnrealizedPnL?: { positionId: number; netUnrealizedPnL: number }[];
        moneyDigits?: number;
      }>(
        PayloadType.GetPositionUnrealizedPnlReq,
        { ctidTraderAccountId: id },
        PayloadType.GetPositionUnrealizedPnlRes,
      ),
      symbolId == null ? Promise.resolve(null) : this.quote(token, account, symbolId),
      // Cached for hours, so the status costs no request on most polls.
      symbolId == null
        ? Promise.resolve(null)
        : this.symbol(token, account, symbolId).catch(() => null),
    ]);
    const pnl = new Map(
      (pnlRes.positionUnrealizedPnL ?? []).map((p) => [
        Number(p.positionId),
        money(p.netUnrealizedPnL, pnlRes.moneyDigits ?? 2),
      ]),
    );
    const positions = (reconcile.position ?? []).map((p) =>
      toPosition(p, pnl.get(Number(p.positionId)) ?? 0),
    );
    const balance = money(traderRes.trader.balance, traderRes.trader.moneyDigits ?? 2);
    const open = positions.reduce((sum, p) => sum + p.pnl, 0);
    return {
      balance,
      equity: Math.round((balance + open) * 100) / 100,
      positions,
      orders: (reconcile.order ?? []).flatMap((o) => toPendingOrder(o) ?? []),
      quote,
      market: info?.hours ? marketStatus(info.hours, this.now()) : null,
    };
  }

  async placeOrder(
    token: string,
    account: TradeAccountRef,
    order: OrderInput,
  ): Promise<OrderResult> {
    const symbol = await this.symbol(token, account, order.symbolId);
    const last = order.kind === 'market' ? await this.quote(token, account, order.symbolId) : null;
    const quote = last && this.now() - last.at < FRESH_QUOTE_MS ? last : null;
    checkOrder(order, symbol, quote);
    const payload: Record<string, unknown> = {
      ctidTraderAccountId: account.ctidTraderAccountId,
      symbolId: order.symbolId,
      orderType: order.kind === 'market' ? 1 : order.kind === 'limit' ? 2 : 3,
      tradeSide: order.side === 'buy' ? 1 : 2,
      volume: order.volume,
      label: 'INDAB',
    };
    if (order.kind === 'market') {
      const entry = order.side === 'buy' ? quote!.ask : quote!.bid;
      if (order.stopLoss != null)
        payload['relativeStopLoss'] = relativeDistance(entry, order.stopLoss);
      if (order.takeProfit != null) {
        payload['relativeTakeProfit'] = relativeDistance(entry, order.takeProfit);
      }
    } else {
      payload[order.kind === 'limit' ? 'limitPrice' : 'stopPrice'] = roundPrice(
        order.price!,
        symbol.digits,
      );
      if (order.stopLoss != null) payload['stopLoss'] = roundPrice(order.stopLoss, symbol.digits);
      if (order.takeProfit != null) {
        payload['takeProfit'] = roundPrice(order.takeProfit, symbol.digits);
      }
    }
    const connection = await this.session(token, account);
    const event = await connection.request<{
      executionType?: number | string;
      errorCode?: string;
      position?: { positionId?: number };
      order?: { orderId?: number };
    }>(PayloadType.NewOrderReq, payload, PayloadType.ExecutionEvent);
    rejectIfRefused(event);
    const filled = event.executionType === 3 || event.executionType === 'ORDER_FILLED';
    return {
      status: order.kind === 'market' || filled ? 'filled' : 'accepted',
      positionId: event.position?.positionId != null ? Number(event.position.positionId) : null,
      orderId: event.order?.orderId != null ? Number(event.order.orderId) : null,
    };
  }

  async closePosition(
    token: string,
    account: TradeAccountRef,
    positionId: number,
    volume: number,
  ): Promise<void> {
    const connection = await this.session(token, account);
    rejectIfRefused(
      await connection.request(
        PayloadType.ClosePositionReq,
        { ctidTraderAccountId: account.ctidTraderAccountId, positionId, volume },
        PayloadType.ExecutionEvent,
      ),
    );
  }

  async amendPosition(
    token: string,
    account: TradeAccountRef,
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void> {
    const connection = await this.session(token, account);
    rejectIfRefused(
      await connection.request(
        PayloadType.AmendPositionSltpReq,
        {
          ctidTraderAccountId: account.ctidTraderAccountId,
          positionId,
          // Leaving a level out removes it.
          ...(stopLoss != null ? { stopLoss } : {}),
          ...(takeProfit != null ? { takeProfit } : {}),
        },
        PayloadType.ExecutionEvent,
      ),
    );
  }

  async amendOrder(
    token: string,
    account: TradeAccountRef,
    orderId: number,
    levels: { price: number; stopLoss: number | null; takeProfit: number | null },
  ): Promise<void> {
    const connection = await this.session(token, account);
    const state = await this.state(token, account, null);
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) throw new CTraderError('ORDER_NOT_FOUND', 'No such order.');
    const symbol = await this.symbol(token, account, order.symbolId);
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
      symbol,
      null,
    );
    const round = (p: number) => roundPrice(p, symbol.digits);
    rejectIfRefused(
      await connection.request(
        PayloadType.AmendOrderReq,
        {
          ctidTraderAccountId: account.ctidTraderAccountId,
          orderId,
          volume: order.volume,
          [order.kind === 'limit' ? 'limitPrice' : 'stopPrice']: round(levels.price),
          ...(levels.stopLoss != null ? { stopLoss: round(levels.stopLoss) } : {}),
          ...(levels.takeProfit != null ? { takeProfit: round(levels.takeProfit) } : {}),
        },
        PayloadType.ExecutionEvent,
      ),
    );
  }

  async cancelOrder(token: string, account: TradeAccountRef, orderId: number): Promise<void> {
    const connection = await this.session(token, account);
    rejectIfRefused(
      await connection.request(
        PayloadType.CancelOrderReq,
        { ctidTraderAccountId: account.ctidTraderAccountId, orderId },
        PayloadType.ExecutionEvent,
      ),
    );
  }
}

/** An execution event can still say no (rejected order, refused cancel). */
function rejectIfRefused(event: { executionType?: unknown; errorCode?: unknown }): void {
  const type = event.executionType;
  if (type === 7 || type === 8 || type === 'ORDER_REJECTED' || type === 'ORDER_CANCEL_REJECTED') {
    throw new CTraderError(String(event.errorCode ?? 'ORDER_REJECTED'), 'cTrader refused it.');
  }
}

export { OrderInputError };
