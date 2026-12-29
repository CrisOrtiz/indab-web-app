import { CTraderError, type Envelope, PayloadType } from './protocol.js';

/** What the connection needs from a WebSocket (the global one in Node 22+, or a fake in tests). */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
}

export type SocketFactory = (url: string) => SocketLike;

const defaultFactory: SocketFactory = (url) => new WebSocket(url) as unknown as SocketLike;

/**
 * A short-lived cTrader connection: open, ask, close. Each request waits for the answer with the
 * same clientMsgId (or an error), with a timeout, and a heartbeat keeps long syncs alive.
 */
export class CTraderConnection {
  private socket?: SocketLike;
  private nextId = 1;
  private heartbeat?: ReturnType<typeof setInterval>;
  /** True once the socket closed or failed; a pooled connection is then opened again. */
  closed = false;
  /** Messages nobody asked for (prices, executions), for long-lived connections. */
  onEvent?: (envelope: Envelope) => void;
  /** Called once when the socket closes or fails, for connections that open again by themselves. */
  onClose?: () => void;
  private readonly pending = new Map<
    string,
    {
      resolve: (e: Envelope) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
      /** False while more answers to the same request are expected (an order's execution). */
      done?: (e: Envelope) => boolean;
      /** The last answer that was not final, given back if the final one never comes. */
      last?: Envelope;
    }
  >();

  constructor(
    private readonly url: string,
    private readonly factory: SocketFactory = defaultFactory,
    private readonly timeoutMs = 15_000,
    /** How long to wait for the final answer once a first, not final one came. */
    private readonly followMs = 4_000,
  ) {}

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = this.factory(this.url);
      this.socket = socket;
      socket.onopen = () => {
        this.heartbeat = setInterval(
          () => this.write({ payloadType: PayloadType.Heartbeat }),
          10_000,
        );
        resolve();
      };
      socket.onerror = () => {
        this.closed = true;
        reject(new CTraderError('CONNECTION', 'Could not reach cTrader.'));
        this.closedOnce();
      };
      socket.onclose = () => {
        this.closed = true;
        clearInterval(this.heartbeat);
        this.failAll(new CTraderError('CONNECTION', 'cTrader closed the connection.'));
        this.closedOnce();
      };
      socket.onmessage = (event) => this.receive(String(event.data));
    });
  }

  /**
   * Sends a request and resolves with the matching answer of type `expect`. With `done`, later
   * answers to the same request are awaited until one is final (a market order is first accepted,
   * then filled or rejected); if none comes in time, the last answer is given.
   */
  request<T = Record<string, unknown>>(
    payloadType: number,
    payload: Record<string, unknown>,
    expect: number,
    done?: (payload: T) => boolean,
  ): Promise<T> {
    const clientMsgId = `m${this.nextId++}`;
    return new Promise<Envelope>((resolve, reject) => {
      const timer = setTimeout(() => {
        const waiting = this.pending.get(clientMsgId);
        this.pending.delete(clientMsgId);
        if (waiting?.last) resolve(waiting.last);
        else reject(new CTraderError('TIMEOUT', 'cTrader did not answer in time.'));
      }, this.timeoutMs);
      this.pending.set(clientMsgId, {
        resolve,
        reject,
        timer,
        done: done ? (e) => done((e.payload ?? {}) as T) : undefined,
      });
      this.write({ clientMsgId, payloadType, payload });
    }).then((envelope) => {
      if (envelope.payloadType !== expect) {
        throw new CTraderError('UNEXPECTED', `Unexpected answer ${envelope.payloadType}.`);
      }
      return (envelope.payload ?? {}) as T;
    });
  }

  private closeNoted = false;
  private closedOnce(): void {
    if (this.closeNoted) return;
    this.closeNoted = true;
    this.onClose?.();
  }

  close(): void {
    this.closed = true;
    clearInterval(this.heartbeat);
    this.failAll(new CTraderError('CLOSED', 'Connection closed.'));
    this.socket?.close();
  }

  private write(envelope: Envelope): void {
    this.socket?.send(JSON.stringify(envelope));
  }

  private receive(raw: string): void {
    let envelope: Envelope;
    try {
      envelope = JSON.parse(raw) as Envelope;
    } catch {
      return;
    }
    const waiting = envelope.clientMsgId ? this.pending.get(envelope.clientMsgId) : undefined;
    if (!waiting) {
      // Heartbeats, prices and executions nobody is waiting for.
      if (envelope.payloadType !== PayloadType.Heartbeat) this.onEvent?.(envelope);
      return;
    }
    const isError =
      envelope.payloadType === PayloadType.OaErrorRes ||
      envelope.payloadType === PayloadType.ErrorRes ||
      envelope.payloadType === PayloadType.OrderErrorEvent;
    if (!isError && waiting.done && !waiting.done(envelope)) {
      // Not final yet: wait a little longer for the rest, then settle with this one.
      waiting.last = envelope;
      clearTimeout(waiting.timer);
      const id = envelope.clientMsgId!;
      waiting.timer = setTimeout(() => {
        this.pending.delete(id);
        waiting.resolve(envelope);
      }, this.followMs);
      return;
    }
    this.pending.delete(envelope.clientMsgId!);
    clearTimeout(waiting.timer);
    if (
      envelope.payloadType === PayloadType.OaErrorRes ||
      envelope.payloadType === PayloadType.ErrorRes ||
      envelope.payloadType === PayloadType.OrderErrorEvent
    ) {
      const p = envelope.payload ?? {};
      waiting.reject(
        new CTraderError(
          String(p['errorCode'] ?? 'ERROR'),
          String(p['description'] ?? 'cTrader error.'),
        ),
      );
    } else {
      waiting.resolve(envelope);
    }
  }

  private failAll(error: Error): void {
    for (const [id, waiting] of this.pending) {
      clearTimeout(waiting.timer);
      waiting.reject(error);
      this.pending.delete(id);
    }
  }
}
