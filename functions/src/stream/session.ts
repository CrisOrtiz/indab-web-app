import { CTraderError } from '../ctrader/protocol.js';
import {
  MAX_HISTORY_MINUTES,
  SECOND_PERIODS,
  type SecondBar,
  type Tick,
  joinTicks,
  ticksToBars,
} from './candles.js';
import type { HubAccount, HubQuote } from './hub.js';

/**
 * One browser on the stream server. The browser speaks small JSON messages (`t` is the type):
 *
 * - `{t:'auth', idToken, appCheck}` first, within AUTH_MS: a Firebase ID token and an App Check
 *   token. Answer `{t:'ready', at}` or `{t:'error', code}` and the socket closes.
 * - `{t:'watch', account, symbolId}`: prices of that symbol of the user's own account, as
 *   `{t:'q', s, a, p, at}` (ask, the bids heard since the last message, oldest first) at most
 *   every FLUSH_MS. One symbol at a time; `{t:'unwatch'}` stops.
 * - `{t:'history', id, account, symbolId, seconds, minutes}`: seconds candles from cTrader's tick
 *   history plus the prices heard live, as `{t:'history', id, bars}`.
 * - `{t:'ping'}`: `{t:'pong', at}` (keeps proxies from closing a quiet socket).
 *
 * Error codes: AUTH (bad tokens), FORBIDDEN (not allowed the feature), NOT_LINKED (no cTrader
 * link or not their account), BAD (malformed), TOO_FAST (rate limit), UNAVAILABLE (cTrader down).
 */

export const AUTH_MS = 10_000;
export const FLUSH_MS = 200;
/** Messages a browser may send per RATE_WINDOW_MS, and history requests among them. */
export const RATE = { messages: 30, history: 4 } as const;
export const RATE_WINDOW_MS = 10_000;
/** At most this many bids in one price message (a burst keeps its first and last ones). */
const MAX_BIDS = 40;

export interface Verified {
  uid: string;
}

export interface SessionDeps {
  verify(idToken: string, appCheck: string): Promise<Verified>;
  /** The feature is on for this user (role, Operar access, feature flag). */
  allowed(uid: string): Promise<boolean>;
  /** The user's own linked cTrader account with that id, or null. */
  account(uid: string, ctid: number): Promise<HubAccount | null>;
  /** The user's current cTrader access token (never refreshed here, see README). */
  token(uid: string): Promise<string>;
  authorize(account: HubAccount, token: string): Promise<void>;
  subscribe(
    account: HubAccount,
    symbolId: number,
  ): Promise<{ stop: () => void; last: HubQuote | null }>;
  /** Past bid ticks from cTrader, oldest first. */
  ticks(account: HubAccount, symbolId: number, from: number, to: number): Promise<Tick[]>;
  /** Bid ticks heard live since `from`, oldest first. */
  heard(account: number, symbolId: number, from: number): Tick[];
  now?: () => number;
}

export type Outgoing = Record<string, unknown> & { t: string };

const positiveInt = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null;

export class StreamSession {
  uid: string | null = null;
  private watching: {
    account: HubAccount;
    symbolId: number;
    stop: () => void;
    bids: number[];
    ask: number;
    at: number;
  } | null = null;
  private flushTimer?: ReturnType<typeof setInterval>;
  private authTimer?: ReturnType<typeof setTimeout>;
  private readonly hits: number[] = [];
  private readonly historyHits: number[] = [];
  private closed = false;
  private busy = false;
  private readonly now: () => number;

  constructor(
    private readonly deps: SessionDeps,
    private readonly send: (message: Outgoing) => void,
    /** Closes the browser's socket (after an error the session cannot carry on from). */
    private readonly hangUp: () => void,
  ) {
    this.now = deps.now ?? Date.now;
    this.authTimer = setTimeout(() => this.fail('AUTH'), AUTH_MS);
  }

  /** A price of any account and symbol from the hub; only the one watched goes out. */
  spot(account: number, symbolId: number, quote: HubQuote): void {
    const w = this.watching;
    if (!w || w.account.ctidTraderAccountId !== account || w.symbolId !== symbolId) return;
    if (w.bids.length >= MAX_BIDS) w.bids.splice(MAX_BIDS - 2, 1);
    w.bids.push(quote.bid);
    w.ask = quote.ask;
    w.at = quote.at;
  }

  /** The hub signed this account out (token revoked): the browser is told to read again. */
  signedOut(account: number): void {
    if (this.watching?.account.ctidTraderAccountId === account) {
      this.unwatch();
      this.send({ t: 'error', code: 'NOT_LINKED' });
    }
  }

  async handle(raw: string): Promise<void> {
    if (this.closed) return;
    if (raw.length > 8_000) return this.fail('BAD');
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return this.fail('BAD');
    }
    if (!msg || typeof msg !== 'object') return this.fail('BAD');
    if (!this.allow(this.hits, RATE.messages)) {
      this.send({ t: 'error', code: 'TOO_FAST' });
      return;
    }
    if (!this.uid) {
      if (msg['t'] !== 'auth') return this.fail('AUTH');
      return this.auth(msg);
    }
    switch (msg['t']) {
      case 'ping':
        this.send({ t: 'pong', at: this.now() });
        return;
      case 'watch':
        return this.watch(msg);
      case 'unwatch':
        this.unwatch();
        return;
      case 'history':
        return this.history(msg);
      default:
        this.send({ t: 'error', code: 'BAD' });
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.authTimer);
    this.unwatch();
  }

  private async auth(msg: Record<string, unknown>): Promise<void> {
    if (this.busy) return;
    const idToken = msg['idToken'];
    const appCheck = msg['appCheck'];
    if (typeof idToken !== 'string' || typeof appCheck !== 'string') return this.fail('AUTH');
    if (idToken.length > 4000 || appCheck.length > 4000) return this.fail('AUTH');
    this.busy = true;
    let uid: string;
    try {
      uid = (await this.deps.verify(idToken, appCheck)).uid;
    } catch {
      return this.fail('AUTH');
    } finally {
      this.busy = false;
    }
    if (this.closed) return;
    if (!(await this.deps.allowed(uid).catch(() => false))) return this.fail('FORBIDDEN');
    if (this.closed) return;
    clearTimeout(this.authTimer);
    this.uid = uid;
    this.send({ t: 'ready', at: this.now() });
  }

  private async ownAccount(value: unknown): Promise<HubAccount | null> {
    const ctid = positiveInt(value);
    if (!ctid || !this.uid) return null;
    const account = await this.deps.account(this.uid, ctid);
    if (!account) return null;
    await this.deps.authorize(account, await this.deps.token(this.uid));
    return account;
  }

  private async watch(msg: Record<string, unknown>): Promise<void> {
    const symbolId = positiveInt(msg['symbolId']);
    if (!symbolId) {
      this.send({ t: 'error', code: 'BAD' });
      return;
    }
    try {
      const account = await this.ownAccount(msg['account']);
      if (!account) {
        this.send({ t: 'error', code: 'NOT_LINKED' });
        return;
      }
      const sub = await this.deps.subscribe(account, symbolId);
      if (this.closed) {
        sub.stop();
        return;
      }
      this.unwatch();
      this.watching = {
        account,
        symbolId,
        stop: sub.stop,
        bids: sub.last ? [sub.last.bid] : [],
        ask: sub.last?.ask ?? 0,
        at: sub.last?.at ?? 0,
      };
      this.send({ t: 'watching', s: symbolId });
      this.flushTimer = setInterval(() => this.flush(), FLUSH_MS);
      this.flush();
    } catch (error) {
      this.send({ t: 'error', code: errorCode(error) });
    }
  }

  private unwatch(): void {
    clearInterval(this.flushTimer);
    this.flushTimer = undefined;
    this.watching?.stop();
    this.watching = null;
  }

  private flush(): void {
    const w = this.watching;
    if (!w || !w.bids.length || !w.ask) return;
    this.send({ t: 'q', s: w.symbolId, a: w.ask, p: w.bids, at: w.at });
    w.bids = [];
  }

  private async history(msg: Record<string, unknown>): Promise<void> {
    const id = positiveInt(msg['id']);
    const symbolId = positiveInt(msg['symbolId']);
    const seconds = positiveInt(msg['seconds']);
    const minutes = Math.min(positiveInt(msg['minutes']) ?? 60, MAX_HISTORY_MINUTES);
    if (!id || !symbolId || !seconds || !SECOND_PERIODS.includes(seconds)) {
      this.send({ t: 'error', code: 'BAD', id });
      return;
    }
    if (!this.allow(this.historyHits, RATE.history)) {
      this.send({ t: 'error', code: 'TOO_FAST', id });
      return;
    }
    try {
      const account = await this.ownAccount(msg['account']);
      if (!account) {
        this.send({ t: 'error', code: 'NOT_LINKED', id });
        return;
      }
      const to = this.now();
      const from = to - minutes * 60_000;
      const past = await this.deps.ticks(account, symbolId, from, to);
      const heard = this.deps.heard(account.ctidTraderAccountId, symbolId, from);
      const bars: SecondBar[] = ticksToBars(joinTicks(past, heard), seconds);
      if (!this.closed) this.send({ t: 'history', id, bars });
    } catch (error) {
      this.send({ t: 'error', code: errorCode(error), id });
    }
  }

  private allow(list: number[], max: number): boolean {
    const now = this.now();
    while (list.length && now - list[0] >= RATE_WINDOW_MS) list.shift();
    if (list.length >= max) return false;
    list.push(now);
    return true;
  }

  private fail(code: string): void {
    if (this.closed) return;
    this.send({ t: 'error', code });
    this.close();
    this.hangUp();
  }
}

/** A short code for the browser; cTrader's own text stays in the server log. */
export function errorCode(error: unknown): string {
  if (error instanceof CTraderError) {
    if (
      error.code === 'NOT_LINKED' ||
      /TOKEN|ACCESS_DENIED|ACCOUNT_NOT_AUTHORIZED/.test(error.code)
    )
      return 'NOT_LINKED';
    return 'UNAVAILABLE';
  }
  return 'UNAVAILABLE';
}
