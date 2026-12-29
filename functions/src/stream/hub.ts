import { CTraderConnection, type SocketFactory } from '../ctrader/connection.js';
import type { AppCredentials } from '../ctrader/oauth.js';
import { CTraderError, type Envelope, PayloadType, host } from '../ctrader/protocol.js';
import { PRICE_SCALE, type Tick, decodeTicks } from './candles.js';

/**
 * The stream server's cTrader side: one long-lived Open API connection per host (demo, live),
 * signed in once as INDAB's app, with every account a user opened on it. It opens again by itself
 * after a drop, signs the accounts back in and subscribes their prices again.
 *
 * Shared by the real-time candles of "Operar" and the INDAB Bot (functions/src/copier), which
 * listens to `onExecution` and sends orders with `request`.
 *
 * Licence (2026-12-08, see project notes): each user only ever gets the prices of their OWN
 * account. Prices are keyed by account and never handed to a session of another account.
 */

export interface HubAccount {
  ctidTraderAccountId: number;
  isLive: boolean;
}

export interface HubQuote {
  bid: number;
  ask: number;
  at: number;
}

export type SpotListener = (account: number, symbolId: number, quote: HubQuote) => void;
export type ExecutionListener = (account: number, payload: Record<string, unknown>) => void;
/** An account was signed out by cTrader (token revoked or expired, broker sign-out). */
export type SignedOutListener = (account: number) => void;
/** A host's connection opened again after a drop and its accounts are signed in again. */
export type RestoredListener = (live: boolean) => void;

export interface HubDeps {
  app: () => AppCredentials;
  factory?: SocketFactory;
  now?: () => number;
  /** Waits before opening again after a drop: 1 s, 2 s, 4 s ... up to this. */
  maxBackoffMs?: number;
  log?: (message: string, detail?: Record<string, unknown>) => void;
}

interface Link {
  connection: CTraderConnection;
  ready: Promise<void>;
  /** ctidTraderAccountId -> the token it is signed in with on this connection. */
  signedIn: Map<number, string>;
}

const key = (account: number, symbolId: number) => `${account}:${symbolId}`;

/** Gap between historical requests (cTrader: at most 5 a second per connection). */
export const HISTORY_GAP_MS = 250;
/** History requests that may wait their turn before more are refused. */
export const HISTORY_QUEUE = 40;

export class CTraderHub {
  private readonly links = new Map<boolean, Link>();
  /** Every account asked for, with its latest token, to sign in again after a drop. */
  private readonly tokens = new Map<number, { token: string; isLive: boolean }>();
  /** Price subscriptions by account:symbol, counted (several tabs, several features). */
  private readonly spots = new Map<
    string,
    { account: HubAccount; symbolId: number; count: number }
  >();
  private readonly quotes = new Map<string, { bid: number; ask: number }>();
  private readonly spotListeners = new Set<SpotListener>();
  private readonly executionListeners = new Set<ExecutionListener>();
  private readonly signedOutListeners = new Set<SignedOutListener>();
  private readonly restoredListeners = new Set<RestoredListener>();
  /**
   * Accounts kept signed in with no price subscription (the INDAB Bot's master and copies), so
   * their executions keep arriving and the connection opens again after a drop.
   */
  private readonly kept = new Map<number, boolean>();
  private readonly backoff = new Map<boolean, number>();
  private readonly reopen = new Map<boolean, ReturnType<typeof setTimeout>>();
  private stopped = false;
  private readonly now: () => number;

  constructor(private readonly deps: HubDeps) {
    this.now = deps.now ?? Date.now;
  }

  onSpot(listener: SpotListener): () => void {
    this.spotListeners.add(listener);
    return () => this.spotListeners.delete(listener);
  }

  onExecution(listener: ExecutionListener): () => void {
    this.executionListeners.add(listener);
    return () => this.executionListeners.delete(listener);
  }

  onSignedOut(listener: SignedOutListener): () => void {
    this.signedOutListeners.add(listener);
    return () => this.signedOutListeners.delete(listener);
  }

  onRestored(listener: RestoredListener): () => void {
    this.restoredListeners.add(listener);
    return () => this.restoredListeners.delete(listener);
  }

  /**
   * Signs the account in and keeps it signed in, after drops too, until `release`: for the INDAB
   * Bot, which needs the account's executions with no price on screen.
   */
  async keep(account: HubAccount, token: string): Promise<void> {
    this.kept.set(account.ctidTraderAccountId, account.isLive);
    await this.authorize(account, token);
  }

  release(account: number): void {
    this.kept.delete(account);
  }

  /** Whether each host's connection is up, for the health page. */
  status(): { demo: boolean; live: boolean; accounts: number; spots: number } {
    const up = (live: boolean) => {
      const link = this.links.get(live);
      return !!link && !link.connection.closed;
    };
    return { demo: up(false), live: up(true), accounts: this.tokens.size, spots: this.spots.size };
  }

  /** Someone still subscribes to this account's symbol. */
  watched(account: number, symbolId: number): boolean {
    return this.spots.has(key(account, symbolId));
  }

  /** Signs the account in on its host's connection with this token (again only if it changed). */
  async authorize(account: HubAccount, token: string): Promise<void> {
    const id = account.ctidTraderAccountId;
    this.tokens.set(id, { token, isLive: account.isLive });
    const link = await this.link(account.isLive);
    if (link.signedIn.get(id) === token) return;
    try {
      await link.connection.request(
        PayloadType.AccountAuthReq,
        { ctidTraderAccountId: id, accessToken: token },
        PayloadType.AccountAuthRes,
      );
    } catch (error) {
      if (!(error instanceof CTraderError && /ALREADY/.test(error.code))) throw error;
    }
    link.signedIn.set(id, token);
  }

  /**
   * Prices of one symbol of a signed-in account until the returned function is called. The last
   * known price, if any, is given back at once.
   */
  async subscribe(
    account: HubAccount,
    symbolId: number,
  ): Promise<{
    stop: () => void;
    last: HubQuote | null;
  }> {
    const k = key(account.ctidTraderAccountId, symbolId);
    const entry = this.spots.get(k);
    if (entry) {
      entry.count++;
    } else {
      this.spots.set(k, { account, symbolId, count: 1 });
      try {
        await this.sendSubscribe(account, symbolId);
      } catch (error) {
        const now = this.spots.get(k);
        if (now && --now.count <= 0) this.spots.delete(k);
        throw error;
      }
    }
    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      const now = this.spots.get(k);
      if (!now) return;
      if (--now.count > 0) return;
      this.spots.delete(k);
      this.quotes.delete(k);
      void this.sendUnsubscribe(account, symbolId).catch(() => undefined);
    };
    const q = this.quotes.get(k);
    return { stop, last: q ? { ...q, at: this.now() } : null };
  }

  /**
   * Past ticks (bid side) between two times, oldest first. cTrader answers in chunks, newest
   * first; up to `pages` requests go back until `from` is reached.
   */
  async ticks(
    account: HubAccount,
    symbolId: number,
    from: number,
    to: number,
    pages = 4,
  ): Promise<Tick[]> {
    const link = await this.link(account.isLive);
    let end = to;
    let out: Tick[] = [];
    for (let page = 0; page < pages && end > from; page++) {
      const res = await this.historical(() =>
        link.connection.request<{
          tickData?: { timestamp: number; tick: number }[];
          hasMore?: boolean;
        }>(
          PayloadType.GetTickDataReq,
          {
            ctidTraderAccountId: account.ctidTraderAccountId,
            symbolId,
            type: 1,
            fromTimestamp: from,
            toTimestamp: end,
          },
          PayloadType.GetTickDataRes,
        ),
      );
      const ticks = decodeTicks(res.tickData ?? []);
      out = [
        ...ticks.filter((t) => t.at >= from),
        ...out.filter((t) => !ticks.length || t.at > ticks[ticks.length - 1].at),
      ];
      if (!res.hasMore || !ticks.length) break;
      end = ticks[0].at - 1;
    }
    return out;
  }

  /**
   * cTrader allows 5 historical requests a second per connection; with many people opening seconds
   * charts at once they wait their turn, HISTORY_GAP_MS apart, and past HISTORY_QUEUE waiting the
   * next is refused at once (the page says the server is busy and keeps its minute bars).
   */
  private historyTail: Promise<unknown> = Promise.resolve();
  private historyWaiting = 0;
  private historical<T>(work: () => Promise<T>): Promise<T> {
    if (this.historyWaiting >= HISTORY_QUEUE) {
      return Promise.reject(new CTraderError('BUSY', 'Too many history requests waiting.'));
    }
    this.historyWaiting++;
    const run = this.historyTail.then(async () => {
      try {
        return await work();
      } finally {
        this.historyWaiting--;
      }
    });
    this.historyTail = run
      .catch(() => undefined)
      .then(() => new Promise((done) => setTimeout(done, HISTORY_GAP_MS)));
    return run;
  }

  /** Any other request on the account's host connection (orders, for the INDAB Bot). */
  async request<T = Record<string, unknown>>(
    isLive: boolean,
    payloadType: number,
    payload: Record<string, unknown>,
    expect: number,
    done?: (payload: T) => boolean,
  ): Promise<T> {
    const link = await this.link(isLive);
    return link.connection.request<T>(payloadType, payload, expect, done);
  }

  stop(): void {
    this.stopped = true;
    for (const timer of this.reopen.values()) clearTimeout(timer);
    for (const link of this.links.values()) link.connection.close();
    this.links.clear();
  }

  private async sendSubscribe(account: HubAccount, symbolId: number): Promise<void> {
    const link = await this.link(account.isLive);
    try {
      await link.connection.request(
        PayloadType.SubscribeSpotsReq,
        { ctidTraderAccountId: account.ctidTraderAccountId, symbolId: [symbolId] },
        PayloadType.SubscribeSpotsRes,
      );
    } catch (error) {
      if (!(error instanceof CTraderError && /ALREADY/.test(error.code))) throw error;
    }
  }

  private async sendUnsubscribe(account: HubAccount, symbolId: number): Promise<void> {
    const link = this.links.get(account.isLive);
    if (!link || link.connection.closed) return;
    await link.connection.request(
      PayloadType.UnsubscribeSpotsReq,
      { ctidTraderAccountId: account.ctidTraderAccountId, symbolId: [symbolId] },
      PayloadType.UnsubscribeSpotsRes,
    );
  }

  /** The host's connection, opened and signed in as the app (once per drop). */
  private async link(live: boolean): Promise<Link> {
    if (this.stopped) throw new CTraderError('CLOSED', 'The hub is stopped.');
    let link = this.links.get(live);
    if (!link || link.connection.closed) link = this.open(live);
    await link.ready;
    return link;
  }

  private open(live: boolean): Link {
    const connection = new CTraderConnection(host(live), this.deps.factory);
    const link: Link = {
      connection,
      signedIn: new Map(),
      ready: connection.open().then(async () => {
        const app = this.deps.app();
        await connection.request(
          PayloadType.ApplicationAuthReq,
          { clientId: app.clientId, clientSecret: app.clientSecret },
          PayloadType.ApplicationAuthRes,
        );
      }),
    };
    connection.onEvent = (event) => this.event(event);
    connection.onClose = () => this.dropped(live, link);
    link.ready.then(
      () => this.backoff.delete(live),
      () => connection.close(),
    );
    this.links.set(live, link);
    return link;
  }

  /** The connection went away: open it again later if anything still needs it. */
  private dropped(live: boolean, link: Link): void {
    if (this.links.get(live) === link) this.links.delete(live);
    if (this.stopped) return;
    this.deps.log?.('cTrader connection dropped', { live });
    this.reopenLater(live);
  }

  private reopenLater(live: boolean): void {
    const needed =
      [...this.spots.values()].some((s) => s.account.isLive === live) ||
      [...this.kept.values()].some((isLive) => isLive === live);
    if (this.stopped || !needed || this.reopen.has(live)) return;
    const wait = Math.min(this.backoff.get(live) ?? 1000, this.deps.maxBackoffMs ?? 60_000);
    this.backoff.set(live, wait * 2);
    this.reopen.set(
      live,
      setTimeout(() => {
        this.reopen.delete(live);
        void this.restore(live);
      }, wait),
    );
  }

  /** After a drop: sign the accounts in again and subscribe their prices again. */
  private async restore(live: boolean): Promise<void> {
    try {
      const spots = [...this.spots.values()].filter((s) => s.account.isLive === live);
      const accounts = new Set(spots.map((s) => s.account.ctidTraderAccountId));
      for (const [id, isLive] of this.kept) if (isLive === live) accounts.add(id);
      for (const id of accounts) {
        const saved = this.tokens.get(id);
        if (!saved) continue;
        await this.authorize({ ctidTraderAccountId: id, isLive: live }, saved.token);
      }
      for (const s of spots) await this.sendSubscribe(s.account, s.symbolId);
      this.deps.log?.('cTrader connection restored', { live, spots: spots.length });
      for (const listener of this.restoredListeners) listener(live);
    } catch (error) {
      this.deps.log?.('cTrader restore failed', { live, error: String(error) });
      const link = this.links.get(live);
      // Closing calls `dropped`, which tries again later; with no connection, try again here.
      if (link && !link.connection.closed) link.connection.close();
      else this.reopenLater(live);
    }
  }

  private event(event: Envelope): void {
    const p = event.payload ?? {};
    const account = Number(p['ctidTraderAccountId']);
    switch (event.payloadType) {
      case PayloadType.SpotEvent: {
        const symbolId = Number(p['symbolId']);
        const k = key(account, symbolId);
        if (!this.spots.has(k)) return;
        const old = this.quotes.get(k);
        // A spot event carries only the side that changed.
        const bid = p['bid'] != null ? Number(p['bid']) / PRICE_SCALE : old?.bid;
        const ask = p['ask'] != null ? Number(p['ask']) / PRICE_SCALE : old?.ask;
        if (!bid || !ask) return;
        this.quotes.set(k, { bid, ask });
        const quote = { bid, ask, at: this.now() };
        for (const listener of this.spotListeners) listener(account, symbolId, quote);
        return;
      }
      case PayloadType.ExecutionEvent:
        for (const listener of this.executionListeners) listener(account, p);
        return;
      case PayloadType.AccountDisconnectEvent:
        this.signedOut([account]);
        return;
      case PayloadType.AccountsTokenInvalidatedEvent: {
        const ids = Array.isArray(p['ctidTraderAccountIds'])
          ? (p['ctidTraderAccountIds'] as unknown[]).map(Number)
          : [];
        this.signedOut(ids);
        return;
      }
    }
  }

  private signedOut(ids: number[]): void {
    for (const id of ids) {
      for (const link of this.links.values()) link.signedIn.delete(id);
      this.tokens.delete(id);
      for (const listener of this.signedOutListeners) listener(id);
    }
  }
}
