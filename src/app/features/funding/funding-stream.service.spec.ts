import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { quietFeatureFlags } from '../../core/features/testing';
import { STREAM_APP_CHECK, STREAM_SOCKET, STREAM_URL } from '../trade/live-stream.service';
import { FundingStream, readLive } from './funding-stream.service';

class FakeSocket {
  static last: FakeSocket | undefined;
  static count = 0;
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.last = this;
    FakeSocket.count++;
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

function setup(url = 'wss://stream.test/stream', role: 'student' | 'superadmin' = 'superadmin') {
  TestBed.configureTestingModule({
    providers: [
      FundingStream,
      { provide: STREAM_URL, useValue: url },
      { provide: STREAM_APP_CHECK, useValue: async () => 'app-check' },
      {
        provide: STREAM_SOCKET,
        useValue: (u: string) => new FakeSocket(u) as unknown as WebSocket,
      },
      ...quietFeatureFlags({}, role).providers,
      {
        provide: AuthService,
        useValue: { user: () => ({ getIdToken: async () => 'id-token' }) },
      },
    ],
  });
  return TestBed.inject(FundingStream);
}

async function connected(stream: FundingStream, ids: string[]) {
  stream.follow(ids);
  await vi.waitFor(() => expect(FakeSocket.last).toBeTruthy());
  const socket = FakeSocket.last!;
  socket.open();
  socket.say({ t: 'ready', at: 1 });
  return socket;
}

const message = {
  t: 'f',
  id: 'a1',
  b: 314,
  fl: 1.76,
  ps: [{ i: 1, si: 41, s: 'XAUUSD', d: 'buy', l: 0.01, p: 1.76 }],
  at: 50,
};

beforeEach(() => {
  FakeSocket.last = undefined;
  FakeSocket.count = 0;
  vi.stubGlobal('WebSocket', Object.assign(FakeSocket, { OPEN: 1 }));
});
afterEach(() => vi.unstubAllGlobals());

describe('FundingStream', () => {
  it('stays off without a server or without the flag', () => {
    const a = setup('');
    a.follow(['a1']);
    expect(a.available()).toBe(false);
    expect(a.status()).toBe('off');
    TestBed.resetTestingModule();
    // liveFunding starts for the superadmin only.
    const b = setup('wss://stream.test/stream', 'student');
    b.follow(['a1']);
    expect(b.available()).toBe(false);
    expect(FakeSocket.count).toBe(0);
  });

  it('signs in, asks for the accounts and keeps what the server sends', async () => {
    const stream = setup();
    const socket = await connected(stream, ['a1', 'a2']);
    expect(socket.sent).toEqual([
      { t: 'auth', idToken: 'id-token', appCheck: 'app-check' },
      { t: 'funding', accounts: ['a1', 'a2'] },
    ]);
    expect(stream.status()).toBe('live');
    socket.say(message);
    expect(stream.live().get('a1')).toEqual({
      balance: 314,
      floating: 1.76,
      positions: [{ id: 1, symbolId: 41, symbol: 'XAUUSD', side: 'buy', lots: 0.01, pnl: 1.76 }],
      at: 50,
    });
    // Accounts not asked for are ignored.
    socket.say({ ...message, id: 'zz' });
    expect(stream.live().has('zz')).toBe(false);
  });

  it('tells the page when a trade closed and marks accounts it cannot follow', async () => {
    const stream = setup();
    const closed = vi.fn();
    stream.onClosed = closed;
    const socket = await connected(stream, ['a1']);
    socket.say({ t: 'f-closed', id: 'a1' });
    expect(closed).toHaveBeenCalledWith('a1');
    socket.say(message);
    socket.say({ t: 'f-error', id: 'a1', code: 'NOT_LINKED' });
    expect(stream.failed().has('a1')).toBe(true);
    expect(stream.live().has('a1')).toBe(false);
  });

  it('changes the list in place and stops with an empty one', async () => {
    const stream = setup();
    const socket = await connected(stream, ['a1']);
    socket.say(message);
    stream.follow(['a2']);
    expect(socket.sent.at(-1)).toEqual({ t: 'funding', accounts: ['a2'] });
    expect(stream.live().has('a1')).toBe(false);
    stream.follow([]);
    expect(stream.status()).toBe('off');
    expect(socket.readyState).toBe(3);
  });

  it('gives up on this page when the server says no', async () => {
    const stream = setup();
    const socket = await connected(stream, ['a1']);
    socket.say({ t: 'error', code: 'FORBIDDEN' });
    expect(stream.status()).toBe('off');
  });
});

describe('readLive', () => {
  it('reads only well-formed messages', () => {
    expect(readLive({ t: 'f', b: 'x', fl: 1, ps: [] })).toBeNull();
    expect(readLive({ t: 'f', b: 1, fl: 0, ps: [{ i: 'x' }, { i: 2, p: -1, d: 'sell' }] })).toEqual(
      {
        balance: 1,
        floating: 0,
        positions: [{ id: 2, symbolId: 0, symbol: '', side: 'sell', lots: 0, pnl: -1 }],
        at: expect.any(Number),
      },
    );
  });
});
