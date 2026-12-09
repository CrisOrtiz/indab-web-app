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
  private readonly pending = new Map<
    string,
    {
      resolve: (e: Envelope) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();

  constructor(
    private readonly url: string,
    private readonly factory: SocketFactory = defaultFactory,
    private readonly timeoutMs = 15_000,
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
      };
      socket.onclose = () => {
        this.closed = true;
        clearInterval(this.heartbeat);
        this.failAll(new CTraderError('CONNECTION', 'cTrader closed the connection.'));
      };
      socket.onmessage = (event) => this.receive(String(event.data));
    });
  }

  /** Sends a request and resolves with the matching answer of type `expect`. */
  request<T = Record<string, unknown>>(
    payloadType: number,
    payload: Record<string, unknown>,
    expect: number,
  ): Promise<T> {
    const clientMsgId = `m${this.nextId++}`;
    return new Promise<Envelope>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(clientMsgId);
        reject(new CTraderError('TIMEOUT', 'cTrader did not answer in time.'));
      }, this.timeoutMs);
      this.pending.set(clientMsgId, { resolve, reject, timer });
      this.write({ clientMsgId, payloadType, payload });
    }).then((envelope) => {
      if (envelope.payloadType !== expect) {
        throw new CTraderError('UNEXPECTED', `Unexpected answer ${envelope.payloadType}.`);
      }
      return (envelope.payload ?? {}) as T;
    });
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
