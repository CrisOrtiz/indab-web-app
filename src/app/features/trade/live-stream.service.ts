import { DestroyRef, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import type { TradeBar } from '../../core/models/broker-trading';
import { environment } from '../../../environments/environment';

/** The stream server's WebSocket address (deploy/stream); empty turns the stream off. */
export const STREAM_URL = new InjectionToken<string>('STREAM_URL', {
  providedIn: 'root',
  factory: () => environment.streamUrl,
});

/** Builds the socket; tests pass a fake. */
export const STREAM_SOCKET = new InjectionToken<(url: string) => WebSocket>('STREAM_SOCKET', {
  providedIn: 'root',
  factory: () => (url: string) => new WebSocket(url),
});

/** A current App Check token ('' while App Check is off); tests pass a fake. */
export const STREAM_APP_CHECK = new InjectionToken<() => Promise<string>>('STREAM_APP_CHECK', {
  providedIn: 'root',
  factory: () => async () => (await import('../../core/firebase/app-check')).appCheckToken(),
});

/** The seconds timeframes the stream builds (cTrader has none under a minute). */
export const STREAM_SECONDS: readonly number[] = [1, 5, 15, 30];

/** `off`: no stream (not configured, or not allowed); `down`: lost, trying again. */
export type StreamStatus = 'off' | 'connecting' | 'live' | 'down';

/** The prices heard since the last message: the bids oldest first, and the latest ask. */
export interface StreamPrices {
  symbolId: number;
  ask: number;
  bids: number[];
  at: number;
}

const HISTORY_TIMEOUT_MS = 15_000;
const PING_MS = 25_000;
const MAX_BACKOFF_MS = 60_000;

/**
 * Real-time prices for Operar from INDAB's stream server (Cris, 2026-12-28; behind the `liveCandles` flag since 2026-12-29, the
 * server checks the role). While it is `live`, the page takes prices from here instead of asking
 * the trade function every second, and can show seconds candles. Anything else and the page
 * works as before. Provided by the Trade page.
 */
@Injectable()
export class LiveStream {
  private readonly auth = inject(AuthService);
  private readonly url = inject(STREAM_URL);
  private readonly makeSocket = inject(STREAM_SOCKET);
  private readonly appCheck = inject(STREAM_APP_CHECK);

  private readonly _status = signal<StreamStatus>('off');
  readonly status = this._status.asReadonly();

  /** Called with every batch of prices of the watched symbol. */
  onPrices?: (prices: StreamPrices) => void;

  private socket: WebSocket | null = null;
  private ready = false;
  private stopped = true;
  private want: { account: number; symbolId: number } | null = null;
  private backoff = 2000;
  private retry?: ReturnType<typeof setTimeout>;
  private ping?: ReturnType<typeof setInterval>;
  private nextId = 1;
  private readonly waiting = new Map<
    number,
    {
      resolve: (bars: TradeBar[]) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private readonly onVisibility = () => this.visibility();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Whether this build has a stream server at all. */
  get configured(): boolean {
    return !!this.url;
  }

  start(): void {
    if (!this.url || !this.stopped) return;
    this.stopped = false;
    globalThis.document?.addEventListener('visibilitychange', this.onVisibility);
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    globalThis.document?.removeEventListener('visibilitychange', this.onVisibility);
    this.hangUp();
    this._status.set('off');
  }

  /** Prices of this symbol of the user's account from now on (one symbol at a time). */
  watch(account: number, symbolId: number): void {
    const same = this.want?.account === account && this.want.symbolId === symbolId;
    this.want = { account, symbolId };
    if (!same) this.sendWatch();
  }

  unwatch(): void {
    this.want = null;
    this.send({ t: 'unwatch' });
  }

  /** Seconds candles of the last `minutes` minutes, from the server (cTrader's ticks). */
  history(account: number, symbolId: number, seconds: number, minutes = 60): Promise<TradeBar[]> {
    if (!this.ready) return Promise.reject(new Error('STREAM_DOWN'));
    const id = this.nextId++;
    return new Promise<TradeBar[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error('STREAM_TIMEOUT'));
      }, HISTORY_TIMEOUT_MS);
      this.waiting.set(id, { resolve, reject, timer });
      this.send({ t: 'history', id, account, symbolId, seconds, minutes });
    });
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
      this.failWaiting();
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
    switch (msg['t']) {
      case 'ready':
        this.ready = true;
        this.backoff = 2000;
        this._status.set('live');
        clearInterval(this.ping);
        this.ping = setInterval(() => this.send({ t: 'ping' }), PING_MS);
        this.sendWatch();
        return;
      case 'q': {
        const bids = Array.isArray(msg['p']) ? (msg['p'] as unknown[]).filter(isPrice) : [];
        const ask = msg['a'];
        if (!bids.length || !isPrice(ask) || msg['s'] !== this.want?.symbolId) return;
        this.onPrices?.({
          symbolId: msg['s'] as number,
          ask,
          bids,
          at: Number(msg['at']) || Date.now(),
        });
        return;
      }
      case 'history': {
        const waiting = this.waiting.get(Number(msg['id']));
        if (!waiting) return;
        this.waiting.delete(Number(msg['id']));
        clearTimeout(waiting.timer);
        waiting.resolve(Array.isArray(msg['bars']) ? (msg['bars'] as TradeBar[]) : []);
        return;
      }
      case 'error': {
        const code = String(msg['code'] ?? 'ERROR');
        const waiting = msg['id'] != null ? this.waiting.get(Number(msg['id'])) : undefined;
        if (waiting) {
          this.waiting.delete(Number(msg['id']));
          clearTimeout(waiting.timer);
          waiting.reject(new Error(code));
          return;
        }
        // Not allowed (the flag is off for them): no point trying again on this page.
        if (code === 'FORBIDDEN') this.stop();
        return;
      }
    }
  }

  private sendWatch(): void {
    if (!this.want || document.visibilityState === 'hidden') return;
    this.send({ t: 'watch', ...this.want });
  }

  /** Hidden tab: no prices are sent meanwhile (they cost data); back on screen, again. */
  private visibility(): void {
    if (!this.ready) return;
    if (document.visibilityState === 'hidden') this.send({ t: 'unwatch' });
    else this.sendWatch();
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

  private hangUp(): void {
    const socket = this.socket;
    this.socket = null;
    this.ready = false;
    clearInterval(this.ping);
    this.failWaiting();
    socket?.close();
  }

  private failWaiting(): void {
    for (const [id, w] of this.waiting) {
      clearTimeout(w.timer);
      w.reject(new Error('STREAM_DOWN'));
      this.waiting.delete(id);
    }
  }
}

function isPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
