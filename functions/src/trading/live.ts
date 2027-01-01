import { CTraderConnection, type SocketFactory } from '../ctrader/connection.js';
import {
  type MarketHours,
  type MarketStatus,
  marketDetail,
  toMarketHours,
  withIndabHolidays,
} from './market.js';
import type { AppCredentials } from '../ctrader/oauth.js';
import { CTraderError, type Envelope, PayloadType, host, money } from '../ctrader/protocol.js';
import {
  OrderInputError,
  type RawDeal,
  type RawPositionOrder,
  closingLevels,
  type RawOrder,
  type RawPosition,
  type RawLiveTrendbar,
  type RawTrendbar,
  checkOrder,
  liveBar,
  openingTimes,
  relativeDistance,
  roundPrice,
  toBars,
  toClosedTrade,
  toPendingOrder,
  periodNumberOf,
  toPosition,
  toQuote,
} from './convert.js';
import {
  type AccountState,
  type Bar,
  type ClosedTrade,
  type OrderAmend,
  type OrderInput,
  type OrderResult,
  CALENDAR_PERIODS,
  PERIOD_NUMBER,
  PERIOD_SECONDS,
  type Period,
  type Quote,
  type SymbolInfo,
  type SymbolListItem,
  type SymbolMoney,
  type TradeAccountRef,
  type TradingApi,
} from './types.js';

/** Week and month bars are read back this far per request, and in at most LONG_WINDOWS requests. */
const LONG_WINDOW_MS = 5 * 365 * 86_400_000;
const LONG_WINDOWS = 10;
/** cTrader answers deal lists a page at a time; a week of one account's deals fits in one. */
const HISTORY_ROWS = 1000;
/**
 * The SL and TP of at most this many of the newest closed positions are read per history call
 * (one order list each); the rest come on later calls. A closed position never changes, so what
 * was read is kept (LEVELS_KEPT positions per server).
 */
const LEVELS_PER_CALL = 40;
const LEVELS_KEPT = 5000;
const closedLevels = new Map<string, { stopLoss: number | null; takeProfit: number | null }>();
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** A pooled connection closes after this long without use. */
const IDLE_MS = 3 * 60 * 1000;
/** How long a first price may take to arrive after subscribing. */
const FIRST_QUOTE_MS = 2500;
/** A price older than this is not shown (the market may be closed). */
const STALE_QUOTE_MS = 10 * 60 * 1000;
/** A forming bar heard longer before its price than this is not used with it. */
const LIVE_BAR_MS = 15 * 1000;
const SYMBOL_TTL_MS = 60 * 60 * 1000;
/**
 * The schedule says open but the price hasn't moved for this long: the market shows as quiet (a
 * holiday the broker didn't list). Gold and major pairs move many times a minute.
 */
export const QUIET_MS = 5 * 60 * 1000;
/**
 * A market order's SL/TP distances are measured from the last price; an older one (a stream that
 * went quiet) would put them in the wrong place, so the order waits for a fresh price instead.
 */
const FRESH_QUOTE_MS = 30 * 1000;
/** Expected margin moves slowly with the price; asking once a minute is plenty. */
const MARGIN_TTL_MS = 60 * 1000;

/** A symbol as cTrader lists it, with the assets it is priced in. */
interface LightSymbol extends SymbolListItem {
  baseAssetId: number | null;
  quoteAssetId: number | null;
}

interface Pooled {
  connection: CTraderConnection;
  ready: Promise<void>;
  /** ctidTraderAccountId -> the access token it was signed in with. */
  accounts: Map<number, string>;
  spots: Set<string>;
  /** Live bars asked for on this connection (account:symbol:period number). */
  liveBars: Set<string>;
  idle?: ReturnType<typeof setTimeout>;
}

const key = (account: number, symbolId: number) => `${account}:${symbolId}`;

/**
 * The symbol that prices asset `from` in asset `to`: `from`/`to` itself, or `to`/`from` (then the
 * rate is one over its price). Null when the account lists neither.
 */
export function conversionPair(
  list: readonly { id: number; baseAssetId: number | null; quoteAssetId: number | null }[],
  from: number,
  to: number,
): { symbolId: number; invert: boolean } | null {
  const direct = list.find((s) => s.baseAssetId === from && s.quoteAssetId === to);
  if (direct) return { symbolId: direct.id, invert: false };
  const inverse = list.find((s) => s.baseAssetId === to && s.quoteAssetId === from);
  return inverse ? { symbolId: inverse.id, invert: true } : null;
}

/**
 * cTrader over one long-lived connection per host (demo, live) and server instance: the app signs
 * in once, accounts sign in on first use, and prices arrive as a stream that is kept in memory, so
 * the browser's polling costs a few small requests and no new connection each time. A connection
 * that drops or sits idle is opened again on the next call.
 */
export class LiveTradingApi implements TradingApi {
  private readonly pool = new Map<boolean, Pooled>();
  private readonly quotes = new Map<string, Quote>();
  /** cTrader's forming bar per account:symbol:period number, from the spot stream. */
  private readonly forming = new Map<string, { raw: RawLiveTrendbar; at: number }>();
  private readonly waiters = new Map<string, (() => void)[]>();
  /** When the price of account:symbol last moved, or its spots were subscribed (ms). */
  private readonly moved = new Map<string, number>();
  private readonly symbolCache = new Map<string, { info: SymbolInfo; at: number }>();
  private readonly lightCache = new Map<number, { list: LightSymbol[]; at: number }>();
  private readonly assetCache = new Map<number, { names: Map<number, string>; at: number }>();
  private readonly marginCache = new Map<
    string,
    { margin: SymbolMoney['marginPerLot']; at: number }
  >();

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
      liveBars: new Set(),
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
    // The first spot after subscribing is the last price, not a move.
    if (old && (old.bid !== fresh.bid || old.ask !== fresh.ask)) this.moved.set(k, fresh.at);
    this.quotes.set(k, fresh);
    // Subscribed live bars ride on the spot event: one per period, without a close (the bid).
    const bars = Array.isArray(p['trendbar']) ? (p['trendbar'] as RawLiveTrendbar[]) : [];
    for (const bar of bars) {
      const period = periodNumberOf(bar.period);
      if (period != null) this.forming.set(`${k}:${period}`, { raw: bar, at: fresh.at });
    }
    for (const wake of this.waiters.get(k) ?? []) wake();
    this.waiters.delete(k);
  }

  async quote(
    token: string,
    account: TradeAccountRef,
    symbolId: number,
    period?: Period,
  ): Promise<Quote | null> {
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
      this.moved.set(k, this.now());
      if (!this.quotes.has(k)) await first;
    }
    const quote = this.quotes.get(k) ?? null;
    if (!quote || this.now() - quote.at >= STALE_QUOTE_MS) return null;
    if (period) this.watchBars(connection, pooled, account, symbolId, period);
    if (!period) return quote;
    const step = PERIOD_SECONDS[period];
    const kept = this.forming.get(`${k}:${PERIOD_NUMBER[period]}`);
    const bar = kept ? liveBar(kept.raw, quote.bid, step) : null;
    // Only the bar of the price's own period, heard lately: one of a period already over (the
    // stream not yet in the new one, or gone quiet) is not the forming bar.
    const forming =
      bar &&
      kept!.at >= quote.at - LIVE_BAR_MS &&
      // A week or month bar starts on the calendar: the page checks it against its own bars.
      (CALENDAR_PERIODS.has(period) || bar.time === Math.floor(quote.at / 1000 / step) * step);
    return forming ? { ...quote, bar } : quote;
  }

  /**
   * Asks cTrader once per connection to add the period's forming bar to the symbol's spot events
   * (it needs the spot subscription first). Not awaited: cTrader may never answer it, and the
   * price must not wait; a refusal other than "already subscribed" lets the next call ask again.
   */
  private watchBars(
    connection: CTraderConnection,
    pooled: Pooled,
    account: TradeAccountRef,
    symbolId: number,
    period: Period,
  ): void {
    const id = `${key(account.ctidTraderAccountId, symbolId)}:${PERIOD_NUMBER[period]}`;
    if (pooled.liveBars.has(id)) return;
    pooled.liveBars.add(id);
    connection
      .request(
        PayloadType.SubscribeLiveTrendbarReq,
        {
          ctidTraderAccountId: account.ctidTraderAccountId,
          symbolId,
          period: PERIOD_NUMBER[period],
        },
        PayloadType.SubscribeLiveTrendbarRes,
      )
      .catch((error: unknown) => {
        const already = error instanceof CTraderError && /ALREADY/.test(error.code);
        // No answer in time while the bars arrive is fine; anything else is asked again.
        const quiet = error instanceof CTraderError && error.code === 'TIMEOUT';
        const heard = (this.forming.get(id)?.at ?? 0) > this.now() - LIVE_BAR_MS;
        if (!already && !(quiet && heard)) pooled.liveBars.delete(id);
      });
  }

  async symbols(token: string, account: TradeAccountRef): Promise<SymbolListItem[]> {
    const list = await this.lightSymbols(token, account);
    return list.map(({ id, name, description }) => ({ id, name, description }));
  }

  /** The account's symbols with their assets, kept for an hour like symbol details. */
  private async lightSymbols(token: string, account: TradeAccountRef): Promise<LightSymbol[]> {
    const cached = this.lightCache.get(account.ctidTraderAccountId);
    if (cached && this.now() - cached.at < SYMBOL_TTL_MS) return cached.list;
    const connection = await this.session(token, account);
    const res = await connection.request<{
      symbol?: {
        symbolId: number;
        symbolName?: string;
        description?: string;
        enabled?: boolean;
        baseAssetId?: number | string;
        quoteAssetId?: number | string;
      }[];
    }>(
      PayloadType.SymbolsListReq,
      { ctidTraderAccountId: account.ctidTraderAccountId },
      PayloadType.SymbolsListRes,
    );
    const list = (res.symbol ?? [])
      .filter((s) => s.enabled !== false && s.symbolName)
      .map((s) => ({
        id: Number(s.symbolId),
        name: String(s.symbolName).slice(0, 40),
        description: String(s.description ?? '').slice(0, 80),
        baseAssetId: s.baseAssetId == null ? null : Number(s.baseAssetId),
        quoteAssetId: s.quoteAssetId == null ? null : Number(s.quoteAssetId),
      }));
    this.lightCache.set(account.ctidTraderAccountId, { list, at: this.now() });
    return list;
  }

  /** Asset names (USD, EUR, XAU...) by id, kept for an hour. */
  private async assetNames(token: string, account: TradeAccountRef): Promise<Map<number, string>> {
    const cached = this.assetCache.get(account.ctidTraderAccountId);
    if (cached && this.now() - cached.at < SYMBOL_TTL_MS) return cached.names;
    const connection = await this.session(token, account);
    const res = await connection.request<{
      asset?: { assetId: number | string; name?: string; displayName?: string }[];
    }>(
      PayloadType.AssetListReq,
      { ctidTraderAccountId: account.ctidTraderAccountId },
      PayloadType.AssetListRes,
    );
    const names = new Map(
      (res.asset ?? []).map((a) => [
        Number(a.assetId),
        String(a.displayName || a.name || '').slice(0, 12),
      ]),
    );
    this.assetCache.set(account.ctidTraderAccountId, { names, at: this.now() });
    return names;
  }

  /** cTrader's margin for one lot of the symbol, per side, refreshed once a minute. */
  private async marginPerLot(
    token: string,
    account: TradeAccountRef,
    info: SymbolInfo,
  ): Promise<SymbolMoney['marginPerLot']> {
    const k = key(account.ctidTraderAccountId, info.id);
    const cached = this.marginCache.get(k);
    if (cached && this.now() - cached.at < MARGIN_TTL_MS) return cached.margin;
    const connection = await this.session(token, account);
    const res = await connection.request<{
      margin?: {
        volume: number | string;
        buyMargin: number | string;
        sellMargin: number | string;
      }[];
      moneyDigits?: number;
    }>(
      PayloadType.ExpectedMarginReq,
      {
        ctidTraderAccountId: account.ctidTraderAccountId,
        symbolId: info.id,
        volume: [info.lotSize],
      },
      PayloadType.ExpectedMarginRes,
    );
    const row = res.margin?.[0];
    const digits = res.moneyDigits ?? 2;
    const margin = row
      ? { buy: money(row.buyMargin, digits), sell: money(row.sellMargin, digits) }
      : null;
    this.marginCache.set(k, { margin, at: this.now() });
    return margin;
  }

  /**
   * Account currency per unit of `from` (an asset id): 1 when they match, else the mid price of a
   * symbol that pairs them either way round. Null when cTrader lists no such pair.
   */
  private async rate(
    token: string,
    account: TradeAccountRef,
    list: LightSymbol[],
    from: number,
    to: number,
  ): Promise<number | null> {
    if (from === to) return 1;
    const pair = conversionPair(list, from, to);
    if (!pair) return null;
    const q = await this.quote(token, account, pair.symbolId);
    if (!q) return null;
    const mid = (q.bid + q.ask) / 2;
    return pair.invert ? 1 / mid : mid;
  }

  /** Margin and currency rate of the symbol on screen; never fails the account's state. */
  private async symbolMoney(
    token: string,
    account: TradeAccountRef,
    info: SymbolInfo,
    depositAssetId: number | null,
  ): Promise<SymbolMoney> {
    const [marginPerLot, quoteRate] = await Promise.all([
      this.marginPerLot(token, account, info).catch(() => null),
      (async () => {
        if (depositAssetId == null) return null;
        const list = await this.lightSymbols(token, account);
        const quoteAsset = list.find((s) => s.id === info.id)?.quoteAssetId;
        return quoteAsset == null
          ? null
          : this.rate(token, account, list, quoteAsset, depositAssetId);
      })().catch(() => null),
    ]);
    return { marginPerLot, quoteRate };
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
      this.lightSymbols(token, account),
    ]);
    const raw = details.symbol?.[0];
    const light = list.find((s) => s.id === symbolId);
    if (!raw || !light) throw new CTraderError('SYMBOL_NOT_FOUND', 'Unknown symbol.');
    const info: SymbolInfo = {
      id: light.id,
      name: light.name,
      description: light.description,
      digits: Number(raw['digits'] ?? 5),
      pipPosition: Number(raw['pipPosition'] ?? 4),
      lotSize: Number(raw['lotSize'] ?? 10_000_000),
      minVolume: Number(raw['minVolume'] ?? 100),
      maxVolume: Number(raw['maxVolume'] ?? 1e12),
      stepVolume: Number(raw['stepVolume'] ?? 100),
      hours: withIndabHolidays(toMarketHours(raw)),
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
    before?: number,
  ): Promise<Bar[]> {
    const connection = await this.session(token, account);
    const to = before ?? this.now();
    if (CALENDAR_PERIODS.has(period))
      return this.longBars(connection, account, symbolId, period, count, to);
    // Enough calendar time for `count` bars across weekends and holidays.
    const from = to - PERIOD_SECONDS[period] * 1000 * count * 3;
    const bars = await this.trendbars(connection, account, symbolId, period, from, to, count);
    return bars.filter((b) => before == null || b.time * 1000 < before).slice(-count);
  }

  /**
   * Week and month bars, read back in windows of LONG_WINDOW_MS (cTrader may cap how far one
   * request reaches) until `count` are in or the symbol's history ends. Only bars that start
   * before `to`.
   */
  private async longBars(
    connection: CTraderConnection,
    account: TradeAccountRef,
    symbolId: number,
    period: Period,
    count: number,
    to: number,
  ): Promise<Bar[]> {
    let bars: Bar[] = [];
    let end = to;
    for (let i = 0; i < LONG_WINDOWS && bars.length < count && end > 0; i++) {
      const start = Math.max(0, end - LONG_WINDOW_MS);
      const first = bars[0]?.time ?? Infinity;
      // One more than needed: a bar starting at `end` itself may come back, and is not wanted.
      const asked = count - bars.length + 1;
      const raw = await this.trendbars(connection, account, symbolId, period, start, end, asked);
      const got = raw.filter((b) => b.time * 1000 < end && b.time < first);
      if (!got.length) break;
      bars = [...got, ...bars];
      // A full answer may have left bars of this window out (cTrader counts back from `end`):
      // the next request goes on from the oldest bar it gave.
      end = raw.length >= asked ? raw[0].time * 1000 : start;
    }
    return bars.slice(-count);
  }

  private async trendbars(
    connection: CTraderConnection,
    account: TradeAccountRef,
    symbolId: number,
    period: Period,
    from: number,
    to: number,
    count: number,
  ): Promise<Bar[]> {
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
    return toBars(res.trendbar ?? []);
  }

  async state(
    token: string,
    account: TradeAccountRef,
    symbolId: number | null,
  ): Promise<AccountState> {
    const connection = await this.session(token, account);
    const id = account.ctidTraderAccountId;
    const [traderRes, reconcile, pnlRes, quote, info] = await Promise.all([
      connection.request<{
        trader: { balance: number; moneyDigits?: number; depositAssetId?: number | string };
      }>(PayloadType.TraderReq, { ctidTraderAccountId: id }, PayloadType.TraderRes),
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
    const trader = traderRes.trader;
    const balance = money(trader.balance, trader.moneyDigits ?? 2);
    const open = positions.reduce((sum, p) => sum + p.pnl, 0);
    const usedMargin = (reconcile.position ?? []).reduce(
      (sum, p) => sum + (p.usedMargin == null ? 0 : money(p.usedMargin, p.moneyDigits ?? 2)),
      0,
    );
    const depositAssetId = trader.depositAssetId == null ? null : Number(trader.depositAssetId);
    const [currency, symbolMoney] = await Promise.all([
      depositAssetId == null
        ? null
        : this.assetNames(token, account)
            .then((names) => names.get(depositAssetId) || null)
            .catch(() => null),
      info ? this.symbolMoney(token, account, info, depositAssetId) : null,
    ]);
    return {
      balance,
      equity: Math.round((balance + open) * 100) / 100,
      positions,
      orders: (reconcile.order ?? []).flatMap((o) => toPendingOrder(o) ?? []),
      quote,
      market: info?.hours ? this.marketNow(info.hours, account, symbolId!) : null,
      usedMargin: Math.round(usedMargin * 100) / 100,
      currency,
      symbolMoney,
    };
  }

  /** The schedule's status, marked quiet when it says open but the price has stood still. */
  private marketNow(hours: MarketHours, account: TradeAccountRef, symbolId: number): MarketStatus {
    const status = marketDetail(hours, this.now());
    const since = this.moved.get(key(account.ctidTraderAccountId, symbolId));
    if (status.state === 'open' && since != null && this.now() - since >= QUIET_MS) {
      return { ...status, quiet: true };
    }
    return status;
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
      // Ties the parts of an order with partial take profits together (see `groupComment`).
      ...(order.comment ? { comment: order.comment } : {}),
    };
    if (order.kind === 'market') {
      const entry = order.side === 'buy' ? quote!.ask : quote!.bid;
      // cTrader refuses levels with more decimals than the symbol has (TRADING_BAD_STOPS).
      const round = (p: number) => roundPrice(p, symbol.digits);
      if (order.stopLoss != null)
        payload['relativeStopLoss'] = relativeDistance(round(entry), round(order.stopLoss));
      if (order.takeProfit != null) {
        payload['relativeTakeProfit'] = relativeDistance(round(entry), round(order.takeProfit));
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
      position?: { positionId?: number; stopLoss?: number; takeProfit?: number };
      order?: { orderId?: number };
    }>(
      PayloadType.NewOrderReq,
      payload,
      PayloadType.ExecutionEvent,
      // A market order is accepted first; wait for its fill or its rejection (e.g. no margin).
      order.kind === 'market' ? (e) => FINAL_MARKET.has(String(e.executionType)) : undefined,
    );
    rejectIfRefused(event);
    const filled = event.executionType === 3 || event.executionType === 'ORDER_FILLED';
    if (order.kind === 'market' && filled && event.position?.positionId != null) {
      await this.exactLevels(connection, account, symbol.digits, event.position, order);
    }
    return {
      status: order.kind === 'market' || filled ? 'filled' : 'accepted',
      positionId: event.position?.positionId != null ? Number(event.position.positionId) : null,
      orderId: event.order?.orderId != null ? Number(event.order.orderId) : null,
    };
  }

  /**
   * A market order's SL/TP go as distances from the price it fills at, so a fill a few points
   * away (slippage) moves them too: put them back on the exact prices the user chose. If cTrader
   * refuses (the market already passed one), the levels it set stay; the order did fill.
   */
  private async exactLevels(
    connection: CTraderConnection,
    account: TradeAccountRef,
    digits: number,
    position: { positionId?: number; stopLoss?: number; takeProfit?: number },
    order: OrderInput,
  ): Promise<void> {
    const wanted = (level: number | undefined) =>
      level == null ? undefined : roundPrice(level, digits);
    const stopLoss = wanted(order.stopLoss);
    const takeProfit = wanted(order.takeProfit);
    const off = (want: number | undefined, got: number | undefined) =>
      want != null && (got == null || roundPrice(got, digits) !== want);
    if (!off(stopLoss, position.stopLoss) && !off(takeProfit, position.takeProfit)) return;
    try {
      rejectIfRefused(
        await connection.request(
          PayloadType.AmendPositionSltpReq,
          {
            ctidTraderAccountId: account.ctidTraderAccountId,
            positionId: Number(position.positionId),
            ...(stopLoss != null ? { stopLoss } : {}),
            ...(takeProfit != null ? { takeProfit } : {}),
          },
          PayloadType.ExecutionEvent,
        ),
      );
    } catch {
      // Keep the filled position with cTrader's levels.
    }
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
    // A level dragged on the chart has many decimals; cTrader refuses any price with more digits
    // than the symbol allows, as TRADING_BAD_STOPS ("too close"), so round to the symbol first.
    const reconcile = await connection.request<{ position?: RawPosition[] }>(
      PayloadType.ReconcileReq,
      { ctidTraderAccountId: account.ctidTraderAccountId },
      PayloadType.ReconcileRes,
    );
    const raw = (reconcile.position ?? []).find((p) => Number(p.positionId) === positionId);
    if (!raw) throw new CTraderError('POSITION_NOT_FOUND', 'No such position.');
    const symbol = await this.symbol(token, account, Number(raw.tradeData.symbolId));
    const round = (p: number) => roundPrice(p, symbol.digits);
    rejectIfRefused(
      await connection.request(
        PayloadType.AmendPositionSltpReq,
        {
          ctidTraderAccountId: account.ctidTraderAccountId,
          positionId,
          // Leaving a level out removes it.
          ...(stopLoss != null ? { stopLoss: round(stopLoss) } : {}),
          ...(takeProfit != null ? { takeProfit: round(takeProfit) } : {}),
        },
        PayloadType.ExecutionEvent,
      ),
    );
  }

  async amendOrder(
    token: string,
    account: TradeAccountRef,
    orderId: number,
    levels: OrderAmend,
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
        volume: levels.volume ?? order.volume,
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
          volume: levels.volume ?? order.volume,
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

  async history(
    token: string,
    account: TradeAccountRef,
    from: number,
    to: number,
  ): Promise<ClosedTrade[]> {
    const connection = await this.session(token, account);
    const deals: RawDeal[] = [];
    // A week at a time, as cTrader caps the span of one deal list.
    for (let start = from; start < to; start += WEEK_MS) {
      const res = await connection.request<{ deal?: RawDeal[] }>(
        PayloadType.DealListReq,
        {
          ctidTraderAccountId: account.ctidTraderAccountId,
          fromTimestamp: start,
          toTimestamp: Math.min(start + WEEK_MS, to),
          maxRows: HISTORY_ROWS,
        },
        PayloadType.DealListRes,
      );
      deals.push(...(res.deal ?? []));
    }
    const opened = openingTimes(deals);
    const trades = deals
      .flatMap((d) => toClosedTrade(d) ?? [])
      .map((t) => ({ ...t, openedAt: opened.get(t.positionId) ?? null }))
      .sort((a, b) => b.closedAt - a.closedAt);
    await this.readLevels(connection, account, trades);
    return trades.map((t) => {
      const levels = closedLevels.get(`${account.ctidTraderAccountId}:${t.positionId}`);
      return levels ? { ...t, ...levels } : t;
    });
  }

  /**
   * The SL and TP each closed position had (Cris, 2026-12-28), from its orders, newest first and
   * one at a time (cTrader limits history requests per second). A failed read leaves it out.
   */
  private async readLevels(
    connection: CTraderConnection,
    account: TradeAccountRef,
    trades: readonly ClosedTrade[],
  ): Promise<void> {
    const key = (positionId: number) => `${account.ctidTraderAccountId}:${positionId}`;
    const wanted = [...new Set(trades.map((t) => t.positionId))]
      .filter((id) => !closedLevels.has(key(id)))
      .slice(0, LEVELS_PER_CALL);
    for (const positionId of wanted) {
      try {
        const res = await connection.request<{ order?: RawPositionOrder[] }>(
          PayloadType.OrderListByPositionIdReq,
          { ctidTraderAccountId: account.ctidTraderAccountId, positionId },
          PayloadType.OrderListByPositionIdRes,
        );
        if (closedLevels.size >= LEVELS_KEPT) closedLevels.clear();
        closedLevels.set(key(positionId), closingLevels(res.order ?? []));
      } catch {
        // Without them the trade shows from its entry to its exit, as before.
        return;
      }
    }
  }
}

/** Execution types that end a market order: filled, partly filled, cancelled, expired, rejected. */
const FINAL_MARKET = new Set([
  '3',
  '5',
  '6',
  '7',
  '11',
  'ORDER_FILLED',
  'ORDER_CANCELLED',
  'ORDER_EXPIRED',
  'ORDER_REJECTED',
  'ORDER_PARTIAL_FILL',
]);

/** An execution event can still say no (rejected order, refused cancel). */
function rejectIfRefused(event: {
  executionType?: unknown;
  errorCode?: unknown;
  description?: unknown;
}): void {
  const type = event.executionType;
  if (type === 7 || type === 8 || type === 'ORDER_REJECTED' || type === 'ORDER_CANCEL_REJECTED') {
    // cTrader's own words (e.g. "Take profit has more digits than symbol allows"): for the
    // order log only, users see a plain message for the code.
    throw new CTraderError(
      String(event.errorCode ?? 'ORDER_REJECTED'),
      String(event.description ?? 'cTrader refused it.'),
    );
  }
}

export { OrderInputError };
