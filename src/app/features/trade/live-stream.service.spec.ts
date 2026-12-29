import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import {
  LiveStream,
  STREAM_APP_CHECK,
  STREAM_SOCKET,
  STREAM_URL,
  type StreamPrices,
} from './live-stream.service';

class FakeSocket {
  static last: FakeSocket;
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  say(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}

function setup(url = 'wss://stream.test/stream') {
  TestBed.configureTestingModule({
    providers: [
      LiveStream,
      { provide: STREAM_URL, useValue: url },
      { provide: STREAM_APP_CHECK, useValue: async () => 'app-check' },
      {
        provide: STREAM_SOCKET,
        useValue: (u: string) => new FakeSocket(u) as unknown as WebSocket,
      },
      {
        provide: AuthService,
        useValue: { user: () => ({ getIdToken: async () => 'id-token' }) },
      },
    ],
  });
  return TestBed.inject(LiveStream);
}

async function connected(stream: LiveStream) {
  stream.start();
  await vi.waitFor(() => expect(FakeSocket.last).toBeTruthy());
  const socket = FakeSocket.last;
  socket.open();
  socket.say({ t: 'ready', at: 1 });
  return socket;
}

beforeEach(() => {
  (FakeSocket as unknown as { last: FakeSocket | undefined }).last = undefined;
  vi.stubGlobal('WebSocket', Object.assign(FakeSocket, { OPEN: 1 }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('LiveStream', () => {
  it('stays off without a server address', () => {
    const stream = setup('');
    stream.start();
    expect(stream.configured).toBe(false);
    expect(stream.status()).toBe('off');
  });

  it('signs in with the ID and App Check tokens, then watches the symbol', async () => {
    const stream = setup();
    stream.watch(7, 3);
    const socket = await connected(stream);
    expect(socket.url).toBe('wss://stream.test/stream');
    expect(socket.sent[0]).toEqual({ t: 'auth', idToken: 'id-token', appCheck: 'app-check' });
    expect(stream.status()).toBe('live');
    expect(socket.sent[1]).toEqual({ t: 'watch', account: 7, symbolId: 3 });
  });

  it('hands on prices of the watched symbol only', async () => {
    const stream = setup();
    const heard: StreamPrices[] = [];
    stream.onPrices = (p) => heard.push(p);
    stream.watch(7, 3);
    const socket = await connected(stream);
    socket.say({ t: 'q', s: 3, a: 2.1, p: [2, 2.05], at: 10 });
    socket.say({ t: 'q', s: 4, a: 9, p: [9], at: 11 });
    socket.say({ t: 'q', s: 3, a: 'x', p: [2], at: 12 });
    expect(heard).toEqual([{ symbolId: 3, ask: 2.1, bids: [2, 2.05], at: 10 }]);
  });

  it('asks for seconds candles and gets the answer by id', async () => {
    const stream = setup();
    const socket = await connected(stream);
    const bars = stream.history(7, 3, 5, 30);
    const ask = socket.sent.at(-1)!;
    expect(ask).toMatchObject({ t: 'history', account: 7, symbolId: 3, seconds: 5, minutes: 30 });
    const bar = { time: 5, open: 1, high: 2, low: 1, close: 2, volume: 3 };
    socket.say({ t: 'history', id: ask['id'], bars: [bar] });
    await expect(bars).resolves.toEqual([bar]);
    const failing = stream.history(7, 3, 5);
    socket.say({ t: 'error', code: 'TOO_FAST', id: socket.sent.at(-1)!['id'] });
    await expect(failing).rejects.toThrow('TOO_FAST');
  });

  it('refuses history while not connected', async () => {
    const stream = setup();
    await expect(stream.history(7, 3, 5)).rejects.toThrow('STREAM_DOWN');
  });

  it('stops for good when the server says the user may not use it', async () => {
    const stream = setup();
    const socket = await connected(stream);
    socket.say({ t: 'error', code: 'FORBIDDEN' });
    expect(stream.status()).toBe('off');
    expect(socket.readyState).toBe(3);
  });

  it('tries again after a drop and watches again', async () => {
    vi.useFakeTimers();
    const stream = setup();
    stream.watch(7, 3);
    const first = await connected(stream);
    first.close();
    expect(stream.status()).toBe('down');
    await vi.advanceTimersByTimeAsync(2000);
    const second = FakeSocket.last;
    expect(second).not.toBe(first);
    second.open();
    second.say({ t: 'ready', at: 2 });
    expect(stream.status()).toBe('live');
    expect(second.sent.at(-1)).toEqual({ t: 'watch', account: 7, symbolId: 3 });
    stream.stop();
  });

  it('closes with the page', async () => {
    const stream = setup();
    const socket = await connected(stream);
    TestBed.resetTestingModule();
    expect(socket.readyState).toBe(3);
    expect(stream.status()).toBe('off');
  });
});
