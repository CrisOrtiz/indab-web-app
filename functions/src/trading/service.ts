import { randomBytes } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import type { Store } from '../broker/store.js';
import { type Keys, encrypt, open } from '../crypto.js';
import {
  type AppCredentials,
  TRADING_SCOPE,
  type Tokens,
  authorizeUrl,
  exchangeCode,
  refreshTokens,
} from '../ctrader/oauth.js';
import { CTraderError, type CtidTraderAccount, isBrokerDown } from '../ctrader/protocol.js';
import { OrderInputError, checkOrder, groupComment } from './convert.js';
import {
  type ClosedTrade,
  HISTORY_DAYS,
  MAX_TP_PARTS,
  type AccountState,
  type Bar,
  type OrderInput,
  type OrderPart,
  type OrderResult,
  type Quote,
  PERIODS,
  type Period,
  type SymbolInfo,
  type SymbolListItem,
  type TradingApi,
} from './types.js';

/** Admin-only audit log of every trading action (`firestore.rules`: admins read, nobody writes). */
export const TRADE_LOG = 'tradeLog';
export type TradeLogAction = 'order' | 'close' | 'amend' | 'amendOrder' | 'cancel';
export interface TradeLogEntry {
  uid: string;
  action: TradeLogAction;
  ctid: number | null;
  live: boolean | null;
  ok: boolean;
  at: number;
  error?: string;
  /** cTrader's own text of a refusal, for staff only (never shown to the user). */
  detail?: string;
  symbolId?: number;
  symbolName?: string;
  /** The symbol's lot size, so the log shows lots (`volume / lotSize`). */
  lotSize?: number;
  side?: string;
  kind?: string;
  volume?: number | null;
  price?: number | null;
  stopLoss?: number | null;
  takeProfit?: number | null;
  positionId?: number | null;
  orderId?: number | null;
  status?: string;
}

/** Pages cTrader may send the user back to; they must also be registered in its portal. */
export const TRADE_REDIRECT_URIS = [
  'https://indab-academy.web.app/academy/trade/broker',
  'https://indab-academy.firebaseapp.com/academy/trade/broker',
];
export const TRADE_EMULATOR_REDIRECT_URI = 'http://localhost:4200/academy/trade/broker';

/** Bumped when the consent text changes, so users agree to the new one. */
export const CONSENT_VERSION = 1;
const STATE_TTL_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Access checks and tokens are kept in memory this long, so polling costs no Firestore reads. */
const CACHE_MS = 60 * 1000;
export const MAX_BARS = 500;
/**
 * Calls a user may make in 10 seconds, per server: reads cover the page's polling (one every 2 s)
 * with room for picking symbols; quotes cover the price polling (one a second, memory only); trading actions are few, so a stuck button or a script cannot
 * flood cTrader, whose rate limit is shared by everyone on the same connection.
 */
export const RATE_LIMITS = { read: 20, quote: 15, trade: 6 } as const;
const RATE_WINDOW_MS = 10_000;

/** Server-only document with the user's trading tokens (rules deny every client). */
export interface TradingTokenDoc {
  provider: 'ctrader';
  access?: string;
  refresh?: string;
  expiresAt?: number;
  consentVersion?: number;
  consentAt?: number;
  pending?: { state: string; redirectUri: string; expiresAt: number } | null;
}

/** A cTrader account the user can see in the tool; `tradable` says if they may place orders. */
export interface TradeAccount {
  ctidTraderAccountId: number;
  isLive: boolean;
  traderLogin: number | null;
  brokerName: string;
  tradable: boolean;
}

export interface TradingDeps {
  store: Store;
  api: TradingApi;
  accounts: (accessToken: string) => Promise<CtidTraderAccount[]>;
  app: () => AppCredentials;
  keys: () => Keys;
  fetcher?: typeof fetch;
  now?: () => number;
  allowEmulatorRedirect?: boolean;
}

const tokensPath = (uid: string) => `tradingTokens/${uid}`;
/** Owner-readable list of the accounts, next to the Fondeos link (`ctrader`). */
export const tradeLinkPath = (uid: string) => `users/${uid}/brokerLinks/ctraderTrading`;

/** A message for the user that never echoes tokens, with cTrader's code to translate. */
function toHttps(error: unknown): HttpsError {
  if (error instanceof HttpsError) return error;
  if (error instanceof OrderInputError) {
    return new HttpsError('invalid-argument', error.code, { code: error.code });
  }
  if (error instanceof CTraderError) {
    const message = `${error.code}: ${error.message}`.slice(0, 200);
    // cTrader or the broker down (often a scheduled maintenance) is `unavailable` too; the code
    // tells the page to show the maintenance notice.
    const status =
      error.code === 'TIMEOUT' || error.code === 'CONNECTION' || isBrokerDown(error.code)
        ? 'unavailable'
        : 'failed-precondition';
    return new HttpsError(status, message, { code: error.code.slice(0, 60) });
  }
  return new HttpsError('internal', 'Unexpected error.');
}

const positiveInt = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
const price = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1e9 ? value : null;

/**
 * "Operar": the user trades their own cTrader accounts from INDAB (Cris, 2026-12-09). Separate
 * from the Fondeos link: its own consent, its own `trading` scope tokens. Demo and live accounts
 * for everyone with the tool (Cris, 2026-12-15; live was admins only during the pilot).
 */
export class TradingService {
  private readonly now: () => number;
  private readonly access = new Map<string, { admin: boolean; at: number }>();
  private readonly tokens = new Map<string, { token: string; at: number }>();
  private readonly linked = new Map<
    string,
    { accounts: Omit<TradeAccount, 'tradable'>[]; at: number }
  >();

  private readonly hits = new Map<string, number[]>();

  constructor(private readonly deps: TradingDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** The tool is on for this user: admins always, others once an admin enabled it. */
  async assertTrading(uid: string, emailVerified: boolean): Promise<{ admin: boolean }> {
    const cached = this.access.get(uid);
    if (cached && this.now() - cached.at < CACHE_MS) return cached;
    const user = await this.deps.store.get<{ role?: string }>(`users/${uid}`);
    const admin = user?.role === 'admin' || user?.role === 'superadmin';
    if (!admin) {
      const enrollment = await this.deps.store.get<{ trading?: boolean }>(`enrollments/${uid}`);
      if (!emailVerified || enrollment?.trading !== true) {
        this.access.delete(uid);
        throw new HttpsError('permission-denied', 'The trading tool is not enabled for this user.');
      }
    }
    const result = { admin, at: this.now() };
    this.access.set(uid, result);
    return result;
  }

  /** Step 1: after the user agreed, the cTrader page where they grant trading access. */
  async start(uid: string, redirectUri: unknown, consentVersion: unknown): Promise<string> {
    const allowed = this.deps.allowEmulatorRedirect
      ? [...TRADE_REDIRECT_URIS, TRADE_EMULATOR_REDIRECT_URI]
      : TRADE_REDIRECT_URIS;
    if (typeof redirectUri !== 'string' || !allowed.includes(redirectUri)) {
      throw new HttpsError('invalid-argument', 'Unknown redirect page.');
    }
    if (consentVersion !== CONSENT_VERSION) {
      throw new HttpsError('failed-precondition', 'Accept the terms first.');
    }
    const state = randomBytes(24).toString('hex');
    const pending = { state, redirectUri, expiresAt: this.now() + STATE_TTL_MS };
    const consent = { consentVersion: CONSENT_VERSION, consentAt: this.now() };
    if (await this.deps.store.get(tokensPath(uid))) {
      await this.deps.store.update(tokensPath(uid), { pending, ...consent });
    } else {
      await this.deps.store.set(tokensPath(uid), { provider: 'ctrader', pending, ...consent });
    }
    return authorizeUrl(this.deps.app().clientId, redirectUri, state, TRADING_SCOPE);
  }

  /** Step 2: back from cTrader with a code; keep the tokens and list the accounts. */
  async complete(uid: string, code: unknown, state: unknown, admin: boolean) {
    const doc = await this.deps.store.get<TradingTokenDoc>(tokensPath(uid));
    const pending = doc?.pending;
    if (
      !pending ||
      typeof state !== 'string' ||
      state !== pending.state ||
      pending.expiresAt < this.now()
    ) {
      throw new HttpsError('failed-precondition', 'The link request expired. Start again.');
    }
    if (typeof code !== 'string' || !code || code.length > 2000) {
      throw new HttpsError('invalid-argument', 'Missing authorization code.');
    }
    await this.deps.store.update(tokensPath(uid), { pending: null });
    let tokens: Tokens;
    let raw: CtidTraderAccount[];
    try {
      tokens = await exchangeCode(
        code,
        pending.redirectUri,
        this.deps.app(),
        this.deps.fetcher,
        this.now(),
      );
      raw = await this.deps.accounts(tokens.accessToken);
    } catch (error) {
      throw toHttps(error);
    }
    await this.saveTokens(uid, tokens);
    const accounts = raw.map((a) => ({
      ctidTraderAccountId: Number(a.ctidTraderAccountId),
      isLive: a.isLive === true,
      traderLogin: a.traderLogin == null ? null : Number(a.traderLogin),
      brokerName: (a.brokerTitleShort ?? '').slice(0, 60),
    }));
    await this.deps.store.set(tradeLinkPath(uid), {
      provider: 'ctrader',
      accounts,
      linkedAt: this.now(),
    });
    this.linked.delete(uid);
    return accounts.map((a) => ({ ...a, tradable: true }));
  }

  /** The user's linked accounts, with what they may do on each. */
  async accounts(uid: string, admin: boolean, fresh = false): Promise<TradeAccount[]> {
    let cached = this.linked.get(uid);
    if (fresh || !cached || this.now() - cached.at >= CACHE_MS) {
      const link = await this.deps.store.get<{ accounts?: Omit<TradeAccount, 'tradable'>[] }>(
        tradeLinkPath(uid),
      );
      cached = { accounts: link?.accounts ?? [], at: this.now() };
      // An empty list is not kept: the user may be linking right now.
      if (cached.accounts.length) this.linked.set(uid, cached);
      else this.linked.delete(uid);
    }
    // Everyone with the tool trades demo and live accounts (Cris, 2026-12-15).
    return cached.accounts.map((a) => ({ ...a, tradable: true }));
  }

  private async account(uid: string, admin: boolean, ctid: unknown, trading: boolean) {
    const account = (await this.accounts(uid, admin)).find(
      (a) => a.ctidTraderAccountId === Number(ctid),
    );
    if (!account)
      throw new HttpsError('failed-precondition', 'That cTrader account is not linked.');
    return { ctidTraderAccountId: account.ctidTraderAccountId, isLive: account.isLive };
  }

  /** Refuses a call past the user's limit for its kind (see `RATE_LIMITS`). */
  private throttle(uid: string, kind: keyof typeof RATE_LIMITS): void {
    const key = `${kind}:${uid}`;
    const now = this.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= RATE_LIMITS[kind]) {
      this.hits.set(key, recent);
      throw new HttpsError('resource-exhausted', 'TOO_FAST', { code: 'TOO_FAST' });
    }
    recent.push(now);
    this.hits.set(key, recent);
    // Forget users who stopped calling, so the map stays small.
    if (this.hits.size > 2000) {
      for (const [k, times] of this.hits) {
        if (!times.length || now - times[times.length - 1] >= RATE_WINDOW_MS) this.hits.delete(k);
      }
    }
  }

  private async run<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      throw toHttps(error);
    }
  }

  async symbols(uid: string, admin: boolean, ctid: unknown): Promise<SymbolListItem[]> {
    this.throttle(uid, 'read');
    const account = await this.account(uid, admin, ctid, false);
    return this.run(async () => this.deps.api.symbols(await this.accessToken(uid), account));
  }

  async symbol(uid: string, admin: boolean, ctid: unknown, symbolId: unknown): Promise<SymbolInfo> {
    this.throttle(uid, 'read');
    const account = await this.account(uid, admin, ctid, false);
    const id = positiveInt(symbolId);
    if (!id) throw new HttpsError('invalid-argument', 'Unknown symbol.');
    return this.run(async () => this.deps.api.symbol(await this.accessToken(uid), account, id));
  }

  async bars(
    uid: string,
    admin: boolean,
    ctid: unknown,
    symbolId: unknown,
    period: unknown,
    count: unknown,
    before?: unknown,
  ): Promise<Bar[]> {
    this.throttle(uid, 'read');
    const account = await this.account(uid, admin, ctid, false);
    const id = positiveInt(symbolId);
    if (!id) throw new HttpsError('invalid-argument', 'Unknown symbol.');
    if (!PERIODS.includes(period as Period))
      throw new HttpsError('invalid-argument', 'Bad period.');
    const n = Math.min(positiveInt(count) ?? 300, MAX_BARS);
    // Older bars, for scrolling back on the chart: those that end before this time (ms).
    const end = positiveInt(before) ?? undefined;
    return this.run(async () =>
      this.deps.api.bars(await this.accessToken(uid), account, id, period as Period, n, end),
    );
  }

  /**
   * The last one-minute bars of a symbol, for the price alert check that runs on the server
   * every minute. Not throttled (the check reads each symbol once per run) and still refused when
   * the user no longer has the tool or the account.
   */
  async recentBars(uid: string, ctid: number, symbolId: number, count = 3): Promise<Bar[]> {
    const { admin } = await this.assertTrading(uid, true);
    const account = await this.account(uid, admin, ctid, false);
    return this.run(async () =>
      this.deps.api.bars(await this.accessToken(uid), account, symbolId, 'M1', count),
    );
  }

  /** Trades closed in the last `days` (1, 7 or 30), newest first. */
  async history(uid: string, admin: boolean, ctid: unknown, days: unknown): Promise<ClosedTrade[]> {
    this.throttle(uid, 'read');
    const account = await this.account(uid, admin, ctid, false);
    const span = HISTORY_DAYS.includes(Number(days) as (typeof HISTORY_DAYS)[number])
      ? Number(days)
      : 7;
    const to = this.now();
    return this.run(async () =>
      this.deps.api.history(await this.accessToken(uid), account, to - span * 86_400_000, to),
    );
  }

  async state(
    uid: string,
    admin: boolean,
    ctid: unknown,
    symbolId: unknown,
  ): Promise<AccountState> {
    this.throttle(uid, 'read');
    const account = await this.account(uid, admin, ctid, false);
    return this.run(async () =>
      this.deps.api.state(await this.accessToken(uid), account, positiveInt(symbolId)),
    );
  }

  /**
   * Runs a trading action and writes it to `tradeLog` for admins (Cris, 2026-12-09): who, which
   * account, what was asked and whether cTrader took it. Refused attempts are logged too. A failed
   * log write never fails the trade.
   */
  private async audit<T>(
    uid: string,
    action: TradeLogAction,
    ctid: unknown,
    work: (entry: TradeLogEntry) => Promise<T>,
  ): Promise<T> {
    const entry: TradeLogEntry = {
      uid,
      action,
      ctid: positiveInt(Number(ctid)),
      live: null,
      ok: false,
      at: this.now(),
    };
    try {
      const result = await work(entry);
      entry.ok = true;
      return result;
    } catch (error) {
      const failure = toHttps(error);
      const details = failure.details as { code?: unknown } | undefined;
      entry.error = String(details?.code ?? failure.code).slice(0, 60);
      if (error instanceof CTraderError) {
        entry.detail = error.message.slice(0, 200);
        console.warn('trade refused', action, error.code, entry.detail);
      }
      throw failure;
    } finally {
      await this.writeLog(entry);
    }
  }

  private async writeLog(entry: TradeLogEntry): Promise<void> {
    const doc: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(entry)) if (value !== undefined) doc[key] = value;
    try {
      await this.deps.store.set(`${TRADE_LOG}/${randomBytes(10).toString('hex')}`, doc);
    } catch (error) {
      console.error('tradeLog write failed', error instanceof Error ? error.message : error);
    }
  }

  private async tradingAccount(entry: TradeLogEntry, uid: string, admin: boolean, ctid: unknown) {
    const account = await this.account(uid, admin, ctid, true);
    entry.live = account.isLive;
    return account;
  }

  /**
   * Just the latest price of a symbol, from the stream this server keeps (no cTrader request once
   * subscribed), so the page can show prices every second without loading cTrader.
   */
  async quote(
    uid: string,
    admin: boolean,
    ctid: unknown,
    symbolId: unknown,
    period?: unknown,
  ): Promise<Quote | null> {
    this.throttle(uid, 'quote');
    const account = await this.account(uid, admin, ctid, false);
    const id = positiveInt(symbolId);
    if (!id) throw new HttpsError('invalid-argument', 'Unknown symbol.');
    // With the chart's period, cTrader's forming bar of it comes along (anything else: none).
    const bars = PERIODS.includes(period as Period) ? (period as Period) : undefined;
    return this.run(async () =>
      this.deps.api.quote(await this.accessToken(uid), account, id, bars),
    );
  }

  async order(uid: string, admin: boolean, ctid: unknown, input: unknown): Promise<OrderResult> {
    this.throttle(uid, 'trade');
    const parsed = parseOrder(input);
    if (parsed.parts) return this.orderInParts(uid, admin, ctid, parsed, parsed.parts);
    return this.placeOne(uid, admin, ctid, parsed);
  }

  /** One order to cTrader, logged; `order` has passed `parseOrder`. */
  private placeOne(
    uid: string,
    admin: boolean,
    ctid: unknown,
    order: OrderInput,
  ): Promise<OrderResult> {
    return this.audit(uid, 'order', ctid, async (entry) => {
      const account = await this.tradingAccount(entry, uid, admin, ctid);
      const { symbolId, side, kind, volume, price, stopLoss, takeProfit } = order;
      Object.assign(entry, { symbolId, side, kind, volume, price, stopLoss, takeProfit });
      const token = await this.accessToken(uid);
      // Cached by the API after the first look, so naming the symbol costs no extra request.
      const symbol = await this.deps.api.symbol(token, account, order.symbolId).catch(() => null);
      if (symbol) Object.assign(entry, { symbolName: symbol.name, lotSize: symbol.lotSize });
      const result = await this.deps.api.placeOrder(token, account, order);
      entry.status = result.status;
      entry.positionId = result.positionId;
      entry.orderId = result.orderId;
      return result;
    });
  }

  /**
   * Partial take profits (Cris, 2026-12-21): one order to cTrader per part, each with its own TP
   * and the shared stop loss, tied together by their comment. Every part is checked against the
   * symbol and the price before the first is sent, so a bad size or level refuses the whole
   * order. If cTrader refuses a later part anyway (no margin left, say), the parts already placed
   * stay, as they would in cTrader, and the answer says which part failed and why.
   */
  private async orderInParts(
    uid: string,
    admin: boolean,
    ctid: unknown,
    order: OrderInput,
    parts: OrderPart[],
  ): Promise<OrderResult> {
    const id = randomBytes(6).toString('hex');
    const orders = parts.map((part, i): OrderInput => ({
      symbolId: order.symbolId,
      side: order.side,
      kind: order.kind,
      volume: part.volume,
      ...(order.price != null ? { price: order.price } : {}),
      ...(order.stopLoss != null ? { stopLoss: order.stopLoss } : {}),
      takeProfit: part.takeProfit,
      comment: groupComment({ id, part: i + 1, count: parts.length }),
    }));
    await this.checkParts(uid, admin, ctid, orders);
    const placed: OrderResult[] = [];
    for (const [i, part] of orders.entries()) {
      try {
        placed.push(await this.placeOne(uid, admin, ctid, part));
      } catch (error) {
        if (!placed.length) throw error;
        const details = (error instanceof HttpsError ? error.details : undefined) as
          { code?: unknown } | undefined;
        const code = String(details?.code ?? (error as { code?: unknown })?.code ?? 'internal');
        return { ...summary(placed), failed: { part: i + 1, code: code.slice(0, 60) } };
      }
    }
    return summary(placed);
  }

  /** Every part against the symbol's sizes and the live price, before any is sent. */
  private async checkParts(
    uid: string,
    admin: boolean,
    ctid: unknown,
    orders: OrderInput[],
  ): Promise<void> {
    const account = await this.account(uid, admin, ctid, true);
    const token = await this.accessToken(uid);
    const first = orders[0];
    await this.run(async () => {
      const symbol = await this.deps.api.symbol(token, account, first.symbolId);
      const quote =
        first.kind === 'market'
          ? await this.deps.api.quote(token, account, first.symbolId).catch(() => null)
          : null;
      // A market order's price is checked again by cTrader for each part as it is sent.
      try {
        for (const part of orders) checkOrder(part, symbol, quote);
      } catch (error) {
        if (error instanceof OrderInputError) {
          throw new HttpsError('invalid-argument', error.code, { code: error.code });
        }
        throw error;
      }
    });
  }

  async close(
    uid: string,
    admin: boolean,
    ctid: unknown,
    positionId: unknown,
    volume: unknown,
  ): Promise<void> {
    this.throttle(uid, 'trade');
    await this.audit(uid, 'close', ctid, async (entry) => {
      const account = await this.tradingAccount(entry, uid, admin, ctid);
      const id = positiveInt(positionId);
      const v = positiveInt(volume);
      entry.positionId = id;
      entry.volume = v;
      if (!id || !v) throw new HttpsError('invalid-argument', 'Unknown position.');
      await this.deps.api.closePosition(await this.accessToken(uid), account, id, v);
    });
  }

  async amend(
    uid: string,
    admin: boolean,
    ctid: unknown,
    positionId: unknown,
    stopLoss: unknown,
    takeProfit: unknown,
  ): Promise<void> {
    this.throttle(uid, 'trade');
    await this.audit(uid, 'amend', ctid, async (entry) => {
      const account = await this.tradingAccount(entry, uid, admin, ctid);
      const id = positiveInt(positionId);
      entry.positionId = id;
      if (!id) throw new HttpsError('invalid-argument', 'Unknown position.');
      const sl = stopLoss == null ? null : price(stopLoss);
      const tp = takeProfit == null ? null : price(takeProfit);
      if ((stopLoss != null && sl == null) || (takeProfit != null && tp == null)) {
        throw new HttpsError('invalid-argument', 'BAD_PRICE', { code: 'BAD_PRICE' });
      }
      entry.stopLoss = sl;
      entry.takeProfit = tp;
      await this.deps.api.amendPosition(await this.accessToken(uid), account, id, sl, tp);
    });
  }

  /** Moves a pending order's entry and levels, and changes its size when `volume` is given. */
  async amendOrder(
    uid: string,
    admin: boolean,
    ctid: unknown,
    orderId: unknown,
    entryPrice: unknown,
    stopLoss: unknown,
    takeProfit: unknown,
    volume?: unknown,
  ): Promise<void> {
    this.throttle(uid, 'trade');
    await this.audit(uid, 'amendOrder', ctid, async (entry) => {
      const account = await this.tradingAccount(entry, uid, admin, ctid);
      const id = positiveInt(orderId);
      entry.orderId = id;
      if (!id) throw new HttpsError('invalid-argument', 'Unknown order.');
      const p = price(entryPrice);
      const sl = stopLoss == null ? null : price(stopLoss);
      const tp = takeProfit == null ? null : price(takeProfit);
      if (p == null || (stopLoss != null && sl == null) || (takeProfit != null && tp == null)) {
        throw new HttpsError('invalid-argument', 'BAD_PRICE', { code: 'BAD_PRICE' });
      }
      // A new size (Cris, 2026-12-20); cTrader's symbol limits are checked with the order.
      const v = volume == null ? undefined : positiveInt(volume);
      if (v === null) {
        throw new HttpsError('invalid-argument', 'BAD_VOLUME', { code: 'BAD_VOLUME' });
      }
      Object.assign(entry, { price: p, stopLoss: sl, takeProfit: tp });
      if (v !== undefined) entry.volume = v;
      await this.deps.api.amendOrder(await this.accessToken(uid), account, id, {
        price: p,
        stopLoss: sl,
        takeProfit: tp,
        ...(v !== undefined ? { volume: v } : {}),
      });
    });
  }

  async cancel(uid: string, admin: boolean, ctid: unknown, orderId: unknown): Promise<void> {
    this.throttle(uid, 'trade');
    await this.audit(uid, 'cancel', ctid, async (entry) => {
      const account = await this.tradingAccount(entry, uid, admin, ctid);
      const id = positiveInt(orderId);
      entry.orderId = id;
      if (!id) throw new HttpsError('invalid-argument', 'Unknown order.');
      await this.deps.api.cancelOrder(await this.accessToken(uid), account, id);
    });
  }

  /** Forgets the user's trading access. Their Fondeos link stays. */
  async unlink(uid: string): Promise<void> {
    await this.deps.store.delete(tokensPath(uid));
    await this.deps.store.delete(tradeLinkPath(uid));
    this.tokens.delete(uid);
    this.linked.delete(uid);
  }

  private async saveTokens(uid: string, tokens: Tokens): Promise<void> {
    const secret = this.deps.keys().current;
    await this.deps.store.update(tokensPath(uid), {
      access: encrypt(tokens.accessToken, secret),
      refresh: encrypt(tokens.refreshToken, secret),
      expiresAt: tokens.expiresAt,
    });
    this.tokens.set(uid, { token: tokens.accessToken, at: this.now() });
  }

  /** A working access token, refreshed when it has less than a day left. */
  private async accessToken(uid: string): Promise<string> {
    const cached = this.tokens.get(uid);
    if (cached && this.now() - cached.at < CACHE_MS) return cached.token;
    const doc = await this.deps.store.get<TradingTokenDoc>(tokensPath(uid));
    if (!doc?.access || !doc.refresh) {
      throw new CTraderError('NOT_LINKED', 'Connect cTrader again.');
    }
    const keys = this.deps.keys();
    if ((doc.expiresAt ?? 0) - this.now() > DAY_MS) {
      const token = open(doc.access, keys).plain;
      this.tokens.set(uid, { token, at: this.now() });
      return token;
    }
    const tokens = await refreshTokens(
      open(doc.refresh, keys).plain,
      this.deps.app(),
      this.deps.fetcher,
      this.now(),
    );
    await this.saveTokens(uid, tokens);
    return tokens.accessToken;
  }
}

/** The order as the browser sent it, checked for shape; the symbol's limits are checked later. */
export function parseOrder(input: unknown): OrderInput {
  const d = (input ?? {}) as Record<string, unknown>;
  const symbolId = positiveInt(d['symbolId']);
  const volume = positiveInt(d['volume']);
  const side = d['side'];
  const kind = d['kind'];
  if (!symbolId || !volume || (side !== 'buy' && side !== 'sell')) {
    throw new HttpsError('invalid-argument', 'BAD_ORDER', { code: 'BAD_ORDER' });
  }
  if (kind !== 'market' && kind !== 'limit' && kind !== 'stop') {
    throw new HttpsError('invalid-argument', 'BAD_ORDER', { code: 'BAD_ORDER' });
  }
  const order: OrderInput = { symbolId, side, kind, volume };
  for (const field of ['price', 'stopLoss', 'takeProfit'] as const) {
    if (d[field] == null) continue;
    const value = price(d[field]);
    if (value == null) throw new HttpsError('invalid-argument', 'BAD_PRICE', { code: 'BAD_PRICE' });
    order[field] = value;
  }
  if (d['parts'] != null) {
    const parts = parseParts(d['parts'], volume);
    // The parts carry the take profits; one for the whole order would be ambiguous.
    delete order.takeProfit;
    order.parts = parts;
  }
  return order;
}

/** 2 to 4 parts, each a size and a TP, adding up to the order's volume, nearest TP first. */
function parseParts(input: unknown, volume: number): OrderPart[] {
  const bad = () => new HttpsError('invalid-argument', 'BAD_PARTS', { code: 'BAD_PARTS' });
  if (!Array.isArray(input) || input.length < 2 || input.length > MAX_TP_PARTS) throw bad();
  const parts = input.map((raw): OrderPart => {
    const p = (raw ?? {}) as Record<string, unknown>;
    const size = positiveInt(p['volume']);
    const takeProfit = price(p['takeProfit']);
    if (!size || takeProfit == null) throw bad();
    return { volume: size, takeProfit };
  });
  if (parts.reduce((sum, p) => sum + p.volume, 0) !== volume) throw bad();
  return parts;
}

/** The answer for an order placed in parts: the first part's ids, and every part's. */
function summary(placed: OrderResult[]): OrderResult {
  return {
    status: placed[0].status,
    positionId: placed[0].positionId,
    orderId: placed[0].orderId,
    parts: placed.map((p) => ({ positionId: p.positionId, orderId: p.orderId })),
  };
}
