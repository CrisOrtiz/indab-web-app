import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { FeatureKey } from '../../core/models/feature-flags';
import { AuthService } from '../../core/auth/auth.service';
import { FeatureFlags } from '../../core/features/feature-flags.service';
import type { LiveFunding, LivePosition } from '../../core/models/funding';
import { STREAM_APP_CHECK, STREAM_SOCKET, STREAM_URL } from '../trade/live-stream.service';

/** `off`: not used here (no server, not allowed); `down`: lost, trying again. */
export type FundingStreamStatus = 'off' | 'connecting' | 'live' | 'down';

const PING_MS = 25_000;
const MAX_BACKOFF_MS = 60_000;

/**
 * Accounts in real time from INDAB's stream server (the same one as Operar's real-time candles,
 * `functions/src/stream/funding.ts`): the balance, open positions and their profit, about once a
 * second. The server checks the feature too. While it is not `live`, pages work as before.
 */
export abstract class AccountStream<K extends string | number> {
  private readonly auth = inject(AuthService);
  private readonly flags = inject(FeatureFlags);
  private readonly url = inject(STREAM_URL);
  private readonly makeSocket = inject(STREAM_SOCKET);
  private readonly appCheck = inject(STREAM_APP_CHECK);

  private readonly _status = signal<FundingStreamStatus>('off');
  readonly status = this._status.asReadonly();
  /** What the server is asked for and answers with, and the feature that lets it in. */
  protected abstract readonly ask: string;
  protected abstract readonly answer: { live: string; closed?: string; error: string; key: string };
  protected abstract readonly feature: FeatureKey;
  protected abstract keyOf(value: unknown): K | null;

  /** The latest of each followed account, by its key. */
  private readonly _live = signal<ReadonlyMap<K, LiveFunding>>(new Map());
  readonly live = this._live.asReadonly();
  /** Accounts the server could not follow (not connected, link expired), by id. */
  private readonly _failed = signal<ReadonlySet<K>>(new Set());
  readonly failed = this._failed.asReadonly();

  /** A position of this account closed: the page saves the day (Cris, 2026-12-29). */
  onClosed?: (key: K) => void;

  private socket: WebSocket | null = null;
  private ready = false;
  private stopped = true;
  private want: K[] = [];
  private backoff = 2000;
  private retry?: ReturnType<typeof setTimeout>;
  private ping?: ReturnType<typeof setInterval>;
  private readonly onVisibility = () => this.sendWant();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** This build has a stream server and the feature is on for this person. */
  available(): boolean {
    return !!this.url && this.flags.shown(this.feature);
  }

  /** Follows exactly these funded accounts (connected to cTrader) from now on; none stops. */
  follow(ids: readonly K[]): void {
    const next = [...new Set(ids)].slice(0, 10);
    if (next.join() === this.want.join() && !this.stopped) return;
    this.want = next;
    const keep = new Set(next);
    this._live.update((m) => new Map([...m].filter(([id]) => keep.has(id))));
    if (!next.length || !this.available()) {
      this.stop();
      return;
    }
    if (this.stopped) this.start();
    else this.sendWant();
  }

  private start(): void {
    this.stopped = false;
    globalThis.document?.addEventListener('visibilitychange', this.onVisibility);
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    globalThis.document?.removeEventListener('visibilitychange', this.onVisibility);
    const socket = this.socket;
    this.socket = null;
    this.ready = false;
    clearInterval(this.ping);
    socket?.close();
    this._status.set('off');
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    this._status.set(this._status() === 'live' ? 'down' : 'connecting');
    const user = this.auth.user();
    if (!user) {
      this.stop();
      return;
    }
    let idToken: string;
    let appCheck: string;
    try {
      [idToken, appCheck] = await Promise.all([user.getIdToken(), this.appCheck()]);
    } catch {
      this.later();
      return;
    }
    if (this.stopped) return;
    let socket: WebSocket;
    try {
      socket = this.makeSocket(this.url);
    } catch {
      this.later();
      return;
    }
    this.socket = socket;
    socket.onopen = () => socket.send(JSON.stringify({ t: 'auth', idToken, appCheck }));
    socket.onmessage = (event) => this.receive(socket, String(event.data));
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.ready = false;
      clearInterval(this.ping);
      if (!this.stopped) {
        this._status.set('down');
        this.later();
      }
    };
    socket.onerror = () => socket.close();
  }

  private receive(socket: WebSocket, raw: string): void {
    if (socket !== this.socket) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const id = this.keyOf(msg[this.answer.key]);
    const type = msg['t'];
    if (id !== null && type === this.answer.live) {
      const live = readLive(msg);
      if (!live || !this.want.includes(id)) return;
      this._live.update((m) => new Map(m).set(id, live));
      if (this._failed().has(id)) this._failed.update((s) => without(s, id));
      return;
    }
    if (id !== null && type === this.answer.closed) {
      if (this.want.includes(id)) this.onClosed?.(id);
      return;
    }
    if (id !== null && type === this.answer.error) {
      if (msg['code'] === 'NOT_LINKED') {
        this._failed.update((s) => new Set(s).add(id));
        this._live.update((m) => {
          const next = new Map(m);
          next.delete(id);
          return next;
        });
      }
      return;
    }
    switch (type) {
      case 'ready':
        this.ready = true;
        this.backoff = 2000;
        this._status.set('live');
        clearInterval(this.ping);
        this.ping = setInterval(() => this.send({ t: 'ping' }), PING_MS);
        this.sendWant();
        return;
      case 'error':
        // Not allowed (the flag is off for them): no point trying again on this page.
        if (msg['code'] === 'FORBIDDEN' || msg['code'] === 'AUTH') this.stop();
        return;
    }
  }

  /** Hidden tab: nothing is followed meanwhile (it costs data); back on screen, again. */
  private sendWant(): void {
    if (!this.ready) return;
    const hidden = globalThis.document?.visibilityState === 'hidden';
    this.send({ t: this.ask, accounts: hidden ? [] : this.want });
  }

  private send(message: Record<string, unknown>): void {
    if (this.ready && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private later(): void {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.connect(), this.backoff);
    this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS);
  }
}

/**
 * Fondeos in real time (Cris, 2026-12-29): the funded accounts on screen connected to cTrader,
 * by funded account id, behind the `liveFunding` flag. Provided by the pages that show it.
 */
@Injectable()
export class FundingStream extends AccountStream<string> {
  protected readonly ask = 'funding';
  protected readonly answer = { live: 'f', closed: 'f-closed', error: 'f-error', key: 'id' };
  protected readonly feature = 'liveFunding' as const;
  protected keyOf(value: unknown): string | null {
    return typeof value === 'string' && value ? value : null;
  }
}

const without = <K>(set: ReadonlySet<K>, id: K) => {
  const next = new Set(set);
  next.delete(id);
  return next;
};

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A server message read safely; null when it is not one. */
export function readLive(msg: Record<string, unknown>): LiveFunding | null {
  if (!isNumber(msg['b']) || !isNumber(msg['fl']) || !Array.isArray(msg['ps'])) return null;
  const positions: LivePosition[] = [];
  for (const raw of msg['ps'] as Record<string, unknown>[]) {
    if (!raw || !isNumber(raw['i']) || !isNumber(raw['p'])) continue;
    positions.push({
      id: raw['i'],
      symbolId: isNumber(raw['si']) ? raw['si'] : 0,
      symbol: String(raw['s'] ?? '').slice(0, 20),
      side: raw['d'] === 'sell' ? 'sell' : 'buy',
      lots: isNumber(raw['l']) ? raw['l'] : 0,
      pnl: raw['p'],
    });
  }
  return {
    balance: msg['b'],
    floating: msg['fl'],
    positions,
    at: isNumber(msg['at']) ? msg['at'] : Date.now(),
  };
}
