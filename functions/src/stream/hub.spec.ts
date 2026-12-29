import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SocketLike } from '../ctrader/connection.js';
import { PayloadType } from '../ctrader/protocol.js';
import { CTraderHub, HISTORY_GAP_MS, HISTORY_QUEUE } from './hub.js';

type Sent = { clientMsgId?: string; payloadType: number; payload?: Record<string, unknown> };

/** Answers every request like cTrader would, after a tick. */
class AutoSocket implements SocketLike {
  sent: Sent[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  ticks: { timestamp: number; tick: number }[][] = [];
  constructor() {
    queueMicrotask(() => this.onopen?.({}));
  }
  send(data: string) {
    const m = JSON.parse(data) as Sent;
    this.sent.push(m);
    const answer: Record<number, number> = {
      [PayloadType.ApplicationAuthReq]: PayloadType.ApplicationAuthRes,
      [PayloadType.AccountAuthReq]: PayloadType.AccountAuthRes,
      [PayloadType.SubscribeSpotsReq]: PayloadType.SubscribeSpotsRes,
      [PayloadType.UnsubscribeSpotsReq]: PayloadType.UnsubscribeSpotsRes,
      [PayloadType.GetTickDataReq]: PayloadType.GetTickDataRes,
    };
    const type = answer[m.payloadType];
    if (!type) return;
    const payload =
      type === PayloadType.GetTickDataRes
        ? { tickData: this.ticks.shift() ?? [], hasMore: this.ticks.length > 0 }
        : {};
    queueMicrotask(() => this.push({ clientMsgId: m.clientMsgId, payloadType: type, payload }));
  }
  close() {
    queueMicrotask(() => this.onclose?.({}));
  }
  push(m: object) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  of(type: number) {
    return this.sent.filter((s) => s.payloadType === type);
  }
}

afterEach(() => vi.useRealTimers());

function setup() {
  const sockets: AutoSocket[] = [];
  const hub = new CTraderHub({
    app: () => ({ clientId: 'id', clientSecret: 'secret' }),
    factory: () => {
      const s = new AutoSocket();
      sockets.push(s);
      return s;
    },
    now: () => 1000,
    maxBackoffMs: 10,
  });
  return { hub, sockets };
}

const ACCOUNT = { ctidTraderAccountId: 7, isLive: false };

describe('CTraderHub', () => {
  it('signs the app in once and each account once per token', async () => {
    const { hub, sockets } = setup();
    await hub.authorize(ACCOUNT, 'a');
    await hub.authorize(ACCOUNT, 'a');
    await hub.authorize({ ctidTraderAccountId: 8, isLive: false }, 'b');
    expect(sockets).toHaveLength(1);
    expect(sockets[0].of(PayloadType.ApplicationAuthReq)).toHaveLength(1);
    expect(sockets[0].of(PayloadType.AccountAuthReq)).toHaveLength(2);
    hub.stop();
  });

  it('counts subscriptions and hands prices to listeners by account', async () => {
    const { hub, sockets } = setup();
    const heard: unknown[] = [];
    hub.onSpot((account, symbolId, q) => heard.push([account, symbolId, q.bid, q.ask]));
    await hub.authorize(ACCOUNT, 'a');
    const one = await hub.subscribe(ACCOUNT, 3);
    const two = await hub.subscribe(ACCOUNT, 3);
    expect(sockets[0].of(PayloadType.SubscribeSpotsReq)).toHaveLength(1);
    sockets[0].push({
      payloadType: PayloadType.SpotEvent,
      payload: { ctidTraderAccountId: 7, symbolId: 3, bid: 200_000, ask: 200_100 },
    });
    // Only the side that changed.
    sockets[0].push({
      payloadType: PayloadType.SpotEvent,
      payload: { ctidTraderAccountId: 7, symbolId: 3, ask: 200_200 },
    });
    // Not subscribed: ignored.
    sockets[0].push({
      payloadType: PayloadType.SpotEvent,
      payload: { ctidTraderAccountId: 7, symbolId: 4, bid: 1, ask: 1 },
    });
    expect(heard).toEqual([
      [7, 3, 2, 2.001],
      [7, 3, 2, 2.002],
    ]);
    one.stop();
    one.stop();
    expect(hub.watched(7, 3)).toBe(true);
    two.stop();
    expect(hub.watched(7, 3)).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(sockets[0].of(PayloadType.UnsubscribeSpotsReq)).toHaveLength(1);
    hub.stop();
  });

  it('opens again after a drop, signs in and subscribes again', async () => {
    const { hub, sockets } = setup();
    await hub.authorize(ACCOUNT, 'a');
    await hub.subscribe(ACCOUNT, 3);
    sockets[0].onclose?.({});
    await vi.waitFor(() => {
      expect(sockets).toHaveLength(2);
      expect(sockets[1].of(PayloadType.SubscribeSpotsReq)).toHaveLength(1);
    });
    expect(sockets[1].of(PayloadType.AccountAuthReq)[0].payload).toMatchObject({
      ctidTraderAccountId: 7,
      accessToken: 'a',
    });
    hub.stop();
  });

  it('keeps a bot account signed in after a drop with no prices, and says so', async () => {
    const { hub, sockets } = setup();
    const restored: boolean[] = [];
    hub.onRestored((live) => restored.push(live));
    await hub.keep(ACCOUNT, 'a');
    sockets[0].onclose?.({});
    await vi.waitFor(() => {
      expect(sockets).toHaveLength(2);
      expect(restored).toEqual([false]);
    });
    expect(sockets[1].of(PayloadType.AccountAuthReq)[0].payload).toMatchObject({
      ctidTraderAccountId: 7,
      accessToken: 'a',
    });
    hub.release(7);
    sockets[1].onclose?.({});
    await new Promise((r) => setTimeout(r, 30));
    expect(sockets).toHaveLength(2);
    hub.stop();
  });

  it('passes executions on and forgets accounts cTrader signed out', async () => {
    const { hub, sockets } = setup();
    const executions: unknown[] = [];
    const out: number[] = [];
    hub.onExecution((account, p) => executions.push([account, p['executionType']]));
    hub.onSignedOut((account) => out.push(account));
    await hub.authorize(ACCOUNT, 'a');
    sockets[0].push({
      payloadType: PayloadType.ExecutionEvent,
      payload: { ctidTraderAccountId: 7, executionType: 2 },
    });
    sockets[0].push({
      payloadType: PayloadType.AccountsTokenInvalidatedEvent,
      payload: { ctidTraderAccountIds: [7] },
    });
    expect(executions).toEqual([[7, 2]]);
    expect(out).toEqual([7]);
    await hub.authorize(ACCOUNT, 'a');
    expect(sockets[0].of(PayloadType.AccountAuthReq)).toHaveLength(2);
    hub.stop();
  });

  it('reads tick history page by page, oldest first', async () => {
    const { hub, sockets } = setup();
    await hub.authorize(ACCOUNT, 'a');
    sockets[0].ticks = [
      [
        { timestamp: 9_000, tick: 300_000 },
        { timestamp: -1_000, tick: 100 },
      ],
      [{ timestamp: 7_000, tick: 290_000 }],
    ];
    const ticks = await hub.ticks(ACCOUNT, 3, 5_000, 10_000);
    expect(ticks).toEqual([
      { at: 7_000, bid: 2.9 },
      { at: 8_000, bid: 3.001 },
      { at: 9_000, bid: 3 },
    ]);
    const asks = sockets[0].of(PayloadType.GetTickDataReq);
    expect(asks[1].payload).toMatchObject({ toTimestamp: 7_999, type: 1 });
    hub.stop();
  });

  it('spaces history requests and refuses them past the queue', async () => {
    const { hub, sockets } = setup();
    await hub.authorize(ACCOUNT, 'a');
    vi.useFakeTimers();
    const asks = Array.from({ length: HISTORY_QUEUE + 5 }, () =>
      hub.ticks(ACCOUNT, 3, 0, 10).then(
        () => 'ok',
        (e: { code?: string }) => e.code,
      ),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets[0].of(PayloadType.GetTickDataReq)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(HISTORY_GAP_MS);
    expect(sockets[0].of(PayloadType.GetTickDataReq)).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(HISTORY_GAP_MS * (HISTORY_QUEUE + 5));
    const results = await Promise.all(asks);
    expect(results.filter((r) => r === 'BUSY').length).toBeGreaterThan(0);
    expect(results.filter((r) => r === 'ok').length).toBeGreaterThanOrEqual(HISTORY_QUEUE);
    hub.stop();
  });
});
