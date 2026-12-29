import { CTraderError, type Num, PayloadType } from '../ctrader/protocol.js';
import { type RawPosition, toPosition } from '../trading/convert.js';
import type { HubAccount } from './hub.js';

/**
 * Fondeos in real time (Cris, 2026-12-29): while a funded account connected to cTrader is on
 * screen, the stream server reads its open positions and their floating result about once a
 * second and sends them to the owner's browser. Read-only: the Fondeos link has cTrader's
 * `accounts` scope, never `trading`. Nothing is written to Firestore.
 *
 * One tracker per cTrader account, shared by every tab of its owner that watches it. Each beat
 * asks cTrader for the positions' floating result (`GetPositionUnrealizedPnlReq`, cTrader's own
 * figure, swaps and commissions included); the balance and the positions themselves are read
 * again only when something changed (a position opened or closed, an execution arrived) or every
 * REFRESH_MS. A position gone since the last beat tells the browser, which saves the closed day.
 */

/** One beat per account at most this often... */
export const BEAT_MS = 1_000;
/** ...and slower with many accounts watched, so the beats stay under BEATS_PER_SECOND. */
export const BEATS_PER_SECOND = 20;
/** Balance and positions are read again at least this often. */
export const REFRESH_MS = 30_000;
/** After a failed beat, the next one waits this long. */
export const RETRY_MS = 5_000;
/** At most this many funded accounts per browser. */
export const MAX_FUNDING_WATCH = 10;

export interface LivePosition {
  id: number;
  symbolId: number;
  symbol: string;
  side: 'buy' | 'sell';
  lots: number;
  /** Floating result in the account's money. */
  pnl: number;
}

export interface LiveAccount {
  balance: number;
  /** Net floating result of the open positions. */
  floating: number;
  positions: LivePosition[];
  /** When cTrader answered, in milliseconds. */
  at: number;
}

export type FundingEvent =
  | { kind: 'live'; live: LiveAccount }
  /** A position closed: the browser syncs the day. */
  | { kind: 'closed' }
  | { kind: 'error'; code: string };

export type FundingListener = (event: FundingEvent) => void;

export interface FundingLink {
  account: HubAccount;
  token: string;
}

export interface FundingDeskDeps {
  /** The owner's funded account's cTrader account and a token to read it; null when not linked. */
  link(uid: string, accountId: string): Promise<FundingLink | null>;
  /** Signs the account in on its host (nothing to do when it already is). */
  authorize(account: HubAccount, token: string): Promise<void>;
  request<T>(
    isLive: boolean,
    payloadType: number,
    payload: Record<string, unknown>,
    expect: number,
  ): Promise<T>;
  now?: () => number;
  /** Timers, for tests. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

interface SymbolInfo {
  name: string;
  lotSize: number;
}

const money = (value: Num | undefined, digits: number) =>
  Math.round((Number(value ?? 0) / 10 ** digits) * 100) / 100;

/** Lots of a position: cTrader's volume (cents of a unit) over the symbol's lot size. */
export function lotsOf(volume: number, lotSize: number): number {
  if (!lotSize) return 0;
  return Math.round((volume / lotSize) * 100) / 100;
}

class Tracker {
  readonly listeners = new Set<FundingListener>();
  private timer: unknown = null;
  private stopped = false;
  /** Stopped beating after the link was refused; a new watcher wakes it. */
  private idle = false;
  private dirty = true;
  private refreshedAt = 0;
  private balance = 0;
  private moneyDigits = 2;
  private positions = new Map<number, { symbolId: number; side: 'buy' | 'sell'; volume: number }>();
  private names: Map<number, string> | null = null;
  private readonly symbols = new Map<number, SymbolInfo>();
  private last = '';
  private lastSentAt = 0;

  constructor(
    readonly link: FundingLink,
    private readonly deps: FundingDeskDeps,
    private readonly gap: () => number,
  ) {}

  start(): void {
    this.schedule(0);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer != null) (this.deps.clearTimer ?? clearTimeout)(this.timer as never);
    this.timer = null;
  }

  /** An execution on the account (an order filled, a position closed): read it all again. */
  touch(): void {
    this.dirty = true;
    if (this.idle && !this.stopped) {
      this.idle = false;
      this.schedule(0);
    }
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    this.timer = (this.deps.setTimer ?? setTimeout)(() => void this.beat(), ms);
  }

  private emit(event: FundingEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  /** Exposed for tests: one beat now. */
  async beat(): Promise<void> {
    if (this.stopped) return;
    const { account, token } = this.link;
    try {
      await this.deps.authorize(account, token);
      if (this.dirty || this.now() - this.refreshedAt >= REFRESH_MS) await this.refresh();
      const pnl = await this.ask<{
        positionUnrealizedPnL?: { positionId: Num; netUnrealizedPnL?: Num }[];
        moneyDigits?: number;
      }>(PayloadType.GetPositionUnrealizedPnlReq, PayloadType.GetPositionUnrealizedPnlRes);
      const digits = pnl.moneyDigits ?? this.moneyDigits;
      const floating = new Map(
        (pnl.positionUnrealizedPnL ?? []).map(
          (p) => [Number(p.positionId), money(p.netUnrealizedPnL, digits)] as const,
        ),
      );
      // A position opened or closed since the positions were read: read them now.
      const same =
        floating.size === this.positions.size &&
        [...floating.keys()].every((id) => this.positions.has(id));
      if (!same) {
        const before = new Set(this.positions.keys());
        await this.refresh();
        if ([...before].some((id) => !this.positions.has(id))) this.emit({ kind: 'closed' });
      }
      if (this.stopped) return;
      this.send(floating);
      this.schedule(this.gap());
    } catch (error) {
      if (this.stopped) return;
      const code = errorCode(error);
      this.emit({ kind: 'error', code });
      // A link that is gone stays gone until the owner opens the page again.
      if (code !== 'NOT_LINKED') this.schedule(RETRY_MS);
      else this.idle = true;
    }
  }

  private ask<T>(type: number, expect: number, extra: Record<string, unknown> = {}): Promise<T> {
    const { account } = this.link;
    return this.deps.request<T>(
      account.isLive,
      type,
      { ctidTraderAccountId: account.ctidTraderAccountId, ...extra },
      expect,
    );
  }

  /** Balance and open positions, and the names and lot sizes of their symbols. */
  private async refresh(): Promise<void> {
    const [traderRes, reconcile] = await Promise.all([
      this.ask<{ trader: { balance: Num; moneyDigits?: number } }>(
        PayloadType.TraderReq,
        PayloadType.TraderRes,
      ),
      this.ask<{ position?: RawPosition[] }>(PayloadType.ReconcileReq, PayloadType.ReconcileRes),
    ]);
    this.moneyDigits = traderRes.trader.moneyDigits ?? 2;
    this.balance = money(traderRes.trader.balance, this.moneyDigits);
    const positions = new Map<number, { symbolId: number; side: 'buy' | 'sell'; volume: number }>();
    for (const raw of reconcile.position ?? []) {
      const p = toPosition(raw, 0);
      positions.set(p.id, { symbolId: p.symbolId, side: p.side, volume: p.volume });
    }
    this.positions = positions;
    const unknown = [...new Set([...positions.values()].map((p) => p.symbolId))].filter(
      (id) => !this.symbols.has(id),
    );
    if (unknown.length) await this.learnSymbols(unknown);
    this.dirty = false;
    this.refreshedAt = this.now();
  }

  private async learnSymbols(ids: number[]): Promise<void> {
    try {
      if (!this.names) {
        const list = await this.ask<{ symbol?: { symbolId: Num; symbolName?: string }[] }>(
          PayloadType.SymbolsListReq,
          PayloadType.SymbolsListRes,
        );
        this.names = new Map(
          (list.symbol ?? []).map((s) => [Number(s.symbolId), String(s.symbolName ?? '')] as const),
        );
      }
      const details = await this.ask<{ symbol?: { symbolId: Num; lotSize?: Num }[] }>(
        PayloadType.SymbolByIdReq,
        PayloadType.SymbolByIdRes,
        { symbolId: ids },
      );
      for (const s of details.symbol ?? []) {
        const id = Number(s.symbolId);
        this.symbols.set(id, {
          name: (this.names.get(id) || `#${id}`).slice(0, 20),
          lotSize: Number(s.lotSize ?? 10_000_000),
        });
      }
    } catch (error) {
      // Names are nice to have: without them the positions show the symbol's number.
      if (errorCode(error) === 'NOT_LINKED') throw error;
    }
  }

  /** Sends the account when it changed, and every few seconds anyway (the "En vivo" time). */
  private send(floating: Map<number, number>): void {
    const positions: LivePosition[] = [...this.positions.entries()].map(([id, p]) => {
      const info = this.symbols.get(p.symbolId);
      return {
        id,
        symbolId: p.symbolId,
        symbol: info?.name ?? `#${p.symbolId}`,
        side: p.side,
        lots: info ? lotsOf(p.volume, info.lotSize) : 0,
        pnl: floating.get(id) ?? 0,
      };
    });
    const total = Math.round(positions.reduce((s, p) => s + p.pnl, 0) * 100) / 100;
    const live: LiveAccount = {
      balance: this.balance,
      floating: total,
      positions,
      at: this.now(),
    };
    const key = JSON.stringify({ ...live, at: 0 });
    if (key === this.last && live.at - this.lastSentAt < 10_000) return;
    this.last = key;
    this.lastSentAt = live.at;
    this.emit({ kind: 'live', live });
  }
}

/** Every funded account watched on this server, one tracker per cTrader account. */
export class FundingDesk {
  private readonly trackers = new Map<number, Tracker>();

  constructor(private readonly deps: FundingDeskDeps) {}

  /** How many accounts are followed now, for the health page. */
  get size(): number {
    return this.trackers.size;
  }

  /** Beats spaced so all accounts together stay under BEATS_PER_SECOND. */
  private gap(): number {
    return Math.max(BEAT_MS, Math.ceil((this.trackers.size / BEATS_PER_SECOND) * 1000));
  }

  /**
   * Follows the owner's funded account until the returned function is called. Throws
   * NOT_LINKED when it is not theirs or not connected to cTrader.
   */
  async watch(uid: string, accountId: string, listener: FundingListener): Promise<() => void> {
    const link = await this.deps.link(uid, accountId);
    if (!link) throw new CTraderError('NOT_LINKED', 'This funded account is not connected.');
    const id = link.account.ctidTraderAccountId;
    let tracker = this.trackers.get(id);
    if (tracker && tracker.link.token !== link.token) {
      // Linked again since (a new token): start over with it.
      tracker.stop();
      this.trackers.delete(id);
      tracker = undefined;
    }
    if (!tracker) {
      tracker = new Tracker(link, this.deps, () => this.gap());
      this.trackers.set(id, tracker);
      tracker.start();
    } else {
      // A second tab: the next beat sends it the whole account.
      tracker.touch();
    }
    tracker.listeners.add(listener);
    const t = tracker;
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      t.listeners.delete(listener);
      if (!t.listeners.size && this.trackers.get(id) === t) {
        t.stop();
        this.trackers.delete(id);
      }
    };
  }

  /** An execution event of the account (from the hub). */
  execution(account: number): void {
    this.trackers.get(account)?.touch();
  }

  /** The hub says the account was signed out (token revoked): its watchers are told. */
  signedOut(account: number): void {
    const tracker = this.trackers.get(account);
    if (!tracker) return;
    for (const listener of [...tracker.listeners]) listener({ kind: 'error', code: 'NOT_LINKED' });
    tracker.stop();
    this.trackers.delete(account);
  }

  stop(): void {
    for (const t of this.trackers.values()) t.stop();
    this.trackers.clear();
  }
}

function errorCode(error: unknown): string {
  if (error instanceof CTraderError) {
    if (
      error.code === 'NOT_LINKED' ||
      /TOKEN|ACCESS_DENIED|ACCOUNT_NOT_AUTHORIZED/.test(error.code)
    )
      return 'NOT_LINKED';
  }
  return 'UNAVAILABLE';
}
