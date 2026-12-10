import { afterEach, describe, expect, it, vi } from 'vitest';
import { CTraderConnection, type SocketLike } from './connection.js';
import { CTraderError, PayloadType } from './protocol.js';

class FakeSocket implements SocketLike {
  sent: { clientMsgId?: string; payloadType: number; payload?: Record<string, unknown> }[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  closed = false;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  reply(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

afterEach(() => vi.useRealTimers());

async function open() {
  const socket = new FakeSocket();
  const connection = new CTraderConnection('wss://x', () => socket, 1000);
  const opened = connection.open();
  socket.onopen?.({});
  await opened;
  return { socket, connection };
}

describe('CTraderConnection', () => {
  it('matches answers to requests by clientMsgId and ignores other messages', async () => {
    const { socket, connection } = await open();
    const answer = connection.request(
      PayloadType.TraderReq,
      { ctidTraderAccountId: 7 },
      PayloadType.TraderRes,
    );
    const sent = socket.sent[0];
    expect(sent).toMatchObject({ payloadType: 2121, payload: { ctidTraderAccountId: 7 } });
    socket.reply({ payloadType: PayloadType.Heartbeat });
    socket.reply({
      clientMsgId: sent.clientMsgId,
      payloadType: 2122,
      payload: { trader: { balance: 5 } },
    });
    await expect(answer).resolves.toEqual({ trader: { balance: 5 } });
    connection.close();
    expect(socket.closed).toBe(true);
  });

  it('rejects with the cTrader error code', async () => {
    const { socket, connection } = await open();
    const answer = connection.request(PayloadType.AccountAuthReq, {}, PayloadType.AccountAuthRes);
    socket.reply({
      clientMsgId: socket.sent[0].clientMsgId,
      payloadType: PayloadType.OaErrorRes,
      payload: { errorCode: 'CH_ACCESS_TOKEN_INVALID', description: 'Invalid token' },
    });
    await expect(answer).rejects.toMatchObject({ code: 'CH_ACCESS_TOKEN_INVALID' });
  });

  it('times out and fails pending requests when the socket closes', async () => {
    vi.useFakeTimers();
    const { socket, connection } = await open();
    const late = connection.request(1, {}, 2);
    const timeout = expect(late).rejects.toMatchObject({ code: 'TIMEOUT' });
    vi.advanceTimersByTime(1001);
    await timeout;
    const cut = connection.request(1, {}, 2);
    socket.onclose?.({});
    await expect(cut).rejects.toBeInstanceOf(CTraderError);
  });

  it('sends heartbeats while open', async () => {
    vi.useFakeTimers();
    const { socket, connection } = await open();
    vi.advanceTimersByTime(10_000);
    expect(socket.sent.some((m) => m.payloadType === PayloadType.Heartbeat)).toBe(true);
    connection.close();
  });

  it('rejects an order with its order error and hands other messages to onEvent', async () => {
    const { socket, connection } = await open();
    const events: number[] = [];
    connection.onEvent = (e) => events.push(e.payloadType);
    const order = connection.request(PayloadType.NewOrderReq, {}, PayloadType.ExecutionEvent);
    socket.reply({ payloadType: PayloadType.SpotEvent, payload: { symbolId: 1, bid: 5 } });
    socket.reply({ payloadType: PayloadType.Heartbeat });
    socket.reply({
      clientMsgId: socket.sent[0].clientMsgId,
      payloadType: PayloadType.OrderErrorEvent,
      payload: { errorCode: 'NOT_ENOUGH_MONEY', description: 'No money' },
    });
    await expect(order).rejects.toMatchObject({ code: 'NOT_ENOUGH_MONEY' });
    expect(events).toEqual([PayloadType.SpotEvent]);
    expect(connection.closed).toBe(false);
    socket.onclose?.({});
    expect(connection.closed).toBe(true);
  });

  it('waits past an accepted market order for its rejection', async () => {
    const { socket, connection } = await open();
    const final = (e: { executionType?: number }) => e.executionType !== 2;
    const order = connection.request<{ executionType?: number; errorCode?: string }>(
      PayloadType.NewOrderReq,
      {},
      PayloadType.ExecutionEvent,
      final,
    );
    const id = socket.sent[0].clientMsgId;
    socket.reply({
      clientMsgId: id,
      payloadType: PayloadType.ExecutionEvent,
      payload: { executionType: 2 },
    });
    socket.reply({
      clientMsgId: id,
      payloadType: PayloadType.ExecutionEvent,
      payload: { executionType: 7, errorCode: 'NOT_ENOUGH_MONEY' },
    });
    await expect(order).resolves.toEqual({ executionType: 7, errorCode: 'NOT_ENOUGH_MONEY' });
  });

  it('settles with the accepted answer when the final one never comes', async () => {
    vi.useFakeTimers();
    const { socket, connection } = await open();
    const order = connection.request<{ executionType?: number }>(
      PayloadType.NewOrderReq,
      {},
      PayloadType.ExecutionEvent,
      (e) => e.executionType !== 2,
    );
    socket.reply({
      clientMsgId: socket.sent[0].clientMsgId,
      payloadType: PayloadType.ExecutionEvent,
      payload: { executionType: 2 },
    });
    vi.advanceTimersByTime(4001);
    await expect(order).resolves.toEqual({ executionType: 2 });
  });
});
