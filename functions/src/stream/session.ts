import { CTraderError } from '../ctrader/protocol.js';
import {
  MAX_HISTORY_MINUTES,
  SECOND_PERIODS,
  type SecondBar,
  type Tick,
  joinTicks,
  ticksToBars,
} from './candles.js';
import { type FundingEvent, type FundingListener, MAX_FUNDING_WATCH } from './funding.js';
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
 * - `{t:'funding', accounts: [id…]}`: the user's own funded accounts (Fondeos, ids of
 *   `users/{uid}/fundingAccounts`) in real time, replacing the ones asked before (an empty list
 *   stops them), at most MAX_FUNDING_WATCH: `{t:'f', id, b, fl, ps: [{i, s, d, l, p}], at}`
 *   (balance, floating result, positions: id, symbol, side, lots, profit), `{t:'f-closed', id}`
 *   when a position closed and `{t:'f-error', id, code}`. Positions also carry `si`, the symbol id.
 * - `{t:'trades', accounts: [ctid…]}` (with the prices feature): the open positions of the user's
 *   own Operar accounts, for the "Volver al gráfico" list while Operar is off screen (Cris,
 *   2026-12-29), the same way: `{t:'o', a, b, fl, ps, at}` and `{t:'o-error', a, code}`.
 *
 * A person may use the prices (Operar's `liveCandles`), Fondeos in real time (`liveFunding`) or
 * both; the socket opens for either, and each message checks its own.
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
  /** Fondeos in real time is on for this user (role, Fondeos access, `liveFunding` flag). */
  fundingAllowed?(uid: string): Promise<boolean>;
  /** Follows a funded account of the user; throws when it isn't theirs or connected. */
  watchFunding?(uid: string, accountId: string, listener: FundingListener): Promise<() => void>;
  /** Follows an Operar account of the user (its open positions); throws when not theirs. */
  watchTrades?(uid: string, account: number, listener: FundingListener): Promise<() => void>;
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
  private candles = false;
  private fundingOn = false;
  /** Funded accounts followed, by id. */
  private readonly funding = new Map<string, () => void>();
  /** Operar accounts followed for the "Volver al gráfico" list, by ctid. */
  private readonly trades = new Map<string, () => void>();
  private fundingQueue: Promise<void> = Promise.resolve();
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
        if (!this.candles) return this.send({ t: 'error', code: 'FORBIDDEN' });
        return this.watch(msg);
      case 'unwatch':
        this.unwatch();
        return;
      case 'history':
        if (!this.candles) return this.send({ t: 'error', code: 'FORBIDDEN', id: msg['id'] });
        return this.history(msg);
      case 'funding':
        return this.followFunding(msg);
      case 'trades':
        return this.followTrades(msg);
      default:
        this.send({ t: 'error', code: 'BAD' });
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.authTimer);
    this.unwatch();
    for (const stop of this.funding.values()) stop();
    this.funding.clear();
    for (const stop of this.trades.values()) stop();
    this.trades.clear();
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
    const [candles, funding] = await Promise.all([
      this.deps.allowed(uid).catch(() => false),
      this.deps.fundingAllowed?.(uid).catch(() => false) ?? Promise.resolve(false),
    ]);
    if (!candles && !funding) return this.fail('FORBIDDEN');
    if (this.closed) return;
    this.candles = candles;
    this.fundingOn = funding && !!this.deps.watchFunding;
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

  /** Follows exactly the funded accounts asked for now; the others stop. One list at a time. */
  private followFunding(msg: Record<string, unknown>): Promise<void> {
    if (!this.fundingOn || !this.deps.watchFunding || !this.uid) {
      this.send({ t: 'error', code: 'FORBIDDEN' });
      return Promise.resolve();
    }
    const list = msg['accounts'];
    if (
      !Array.isArray(list) ||
      list.length > MAX_FUNDING_WATCH ||
      !list.every((id) => typeof id === 'string' && /^[A-Za-z0-9]{1,40}$/.test(id))
    ) {
      this.send({ t: 'error', code: 'BAD' });
      return Promise.resolve();
    }
    const run = this.fundingQueue.then(() => this.applyFunding(new Set(list as string[])));
    this.fundingQueue = run.catch(() => undefined);
    return run;
  }

  private async applyFunding(wanted: Set<string>): Promise<void> {
    const watchFunding = this.deps.watchFunding!;
    const uid = this.uid!;
    for (const [id, stop] of this.funding) {
      if (!wanted.has(id)) {
        stop();
        this.funding.delete(id);
      }
    }
    for (const id of wanted) {
      if (this.closed) return;
      if (this.funding.has(id)) continue;
      try {
        const stop = await watchFunding(uid, id, (event) => this.fundingEvent(id, event));
        if (this.closed) {
          stop();
          return;
        }
        this.funding.set(id, stop);
      } catch (error) {
        this.send({ t: 'f-error', id, code: errorCode(error) });
      }
    }
  }

  private fundingEvent(id: string, event: FundingEvent): void {
    if (event.kind === 'live') {
      this.send({ t: 'f', id, ...liveMessage(event) });
    } else if (event.kind === 'closed') {
      this.send({ t: 'f-closed', id });
    } else {
      this.send({ t: 'f-error', id, code: event.code });
    }
  }

  /** The Operar accounts whose positions the "Volver al gráfico" list shows; [] stops them. */
  private followTrades(msg: Record<string, unknown>): Promise<void> {
    if (!this.candles || !this.deps.watchTrades || !this.uid) {
      this.send({ t: 'error', code: 'FORBIDDEN' });
      return Promise.resolve();
    }
    const list = msg['accounts'];
    if (
      !Array.isArray(list) ||
      list.length > MAX_FUNDING_WATCH ||
      !list.every((id) => positiveInt(id) !== null)
    ) {
      this.send({ t: 'error', code: 'BAD' });
      return Promise.resolve();
    }
    const wanted = new Set((list as number[]).map(String));
    const run = this.fundingQueue.then(() => this.applyTrades(wanted));
    this.fundingQueue = run.catch(() => undefined);
    return run;
  }

  private async applyTrades(wanted: Set<string>): Promise<void> {
    const watchTrades = this.deps.watchTrades!;
    const uid = this.uid!;
    for (const [id, stop] of this.trades) {
      if (!wanted.has(id)) {
        stop();
        this.trades.delete(id);
      }
    }
    for (const id of wanted) {
      if (this.closed) return;
      if (this.trades.has(id)) continue;
      const a = Number(id);
      try {
        const stop = await watchTrades(uid, a, (event) => {
          if (event.kind === 'live') this.send({ t: 'o', a, ...liveMessage(event) });
          else if (event.kind === 'error') this.send({ t: 'o-error', a, code: event.code });
        });
        if (this.closed) {
          stop();
          return;
        }
        this.trades.set(id, stop);
      } catch (error) {
        this.send({ t: 'o-error', a, code: errorCode(error) });
      }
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

/** A live account as the browser reads it (short keys: it goes out about once a second). */
function liveMessage(event: Extract<FundingEvent, { kind: 'live' }>): Record<string, unknown> {
  const l = event.live;
  return {
    b: l.balance,
    fl: l.floating,
    ps: l.positions.map((p) => ({
      i: p.id,
      si: p.symbolId,
      s: p.symbol,
      d: p.side,
      l: p.lots,
      p: p.pnl,
    })),
    at: l.at,
  };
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
