import { describe, expect, it } from 'vitest';
import { LiveCTraderApi } from './api.js';
import type { SocketLike } from './connection.js';
import { CTraderError, PayloadType } from './protocol.js';

type Handler = (payloadType: number, payload: Record<string, unknown>) => object;

/** A socket that opens at once and answers each request with `handler`. */
function socket(handler: Handler): SocketLike {
  const s: SocketLike = {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(data: string) {
      const { clientMsgId, payloadType, payload } = JSON.parse(data);
      if (payloadType === PayloadType.Heartbeat) return;
      const answer = handler(payloadType, payload ?? {});
      queueMicrotask(() => s.onmessage?.({ data: JSON.stringify({ clientMsgId, ...answer }) }));
    },
    close() {},
  };
  queueMicrotask(() => s.onopen?.({}));
  return s;
}

const cantRoute = {
  payloadType: PayloadType.OaErrorRes,
  payload: { errorCode: 'CANT_ROUTE_REQUEST', description: 'Cannot route request' },
};

/** A host that answers everything: app and account auth, and the trader. */
const working: Handler = (type) => {
  if (type === PayloadType.ApplicationAuthReq)
    return { payloadType: PayloadType.ApplicationAuthRes };
  if (type === PayloadType.AccountAuthReq) return { payloadType: PayloadType.AccountAuthRes };
  return {
    payloadType: PayloadType.TraderRes,
    payload: { trader: { balance: 1000, moneyDigits: 2 } },
  };
};

/** Like `working`, but the account can't be reached on it. */
const unroutable: Handler = (type) =>
  type === PayloadType.AccountAuthReq ? cantRoute : working(type, {});

const app = { clientId: 'id', clientSecret: 'secret' };
const account = { ctidTraderAccountId: 7, isLive: true };

describe('LiveCTraderApi routing', () => {
  it('reads a live account on the live host', async () => {
    const urls: string[] = [];
    const api = new LiveCTraderApi(app, (url) => (urls.push(url), socket(working)), 0);
    await expect(api.trader('t', account)).resolves.toMatchObject({ balance: 1000 });
    expect(urls).toEqual(['wss://live.ctraderapi.com:5036']);
  });

  it('tries the other host when cTrader cannot route the request', async () => {
    const urls: string[] = [];
    const api = new LiveCTraderApi(
      app,
      (url) => (urls.push(url), socket(url.includes('live') ? unroutable : working)),
      0,
    );
    await expect(api.trader('t', account)).resolves.toMatchObject({ balance: 1000 });
    expect(urls).toEqual(['wss://live.ctraderapi.com:5036', 'wss://demo.ctraderapi.com:5036']);
  });

  it('tries its own host once more after a pause', async () => {
    const urls: string[] = [];
    const api = new LiveCTraderApi(
      app,
      (url) => (urls.push(url), socket(urls.length < 3 ? unroutable : working)),
      0,
    );
    await expect(api.trader('t', account)).resolves.toMatchObject({ balance: 1000 });
    expect(urls).toHaveLength(3);
    expect(urls[2]).toBe('wss://live.ctraderapi.com:5036');
  });

  it('gives up with cTrader’s error after three tries, and never retries other errors', async () => {
    let opened = 0;
    const api = new LiveCTraderApi(app, () => (opened++, socket(unroutable)), 0);
    await expect(api.trader('t', account)).rejects.toMatchObject({ code: 'CANT_ROUTE_REQUEST' });
    expect(opened).toBe(3);

    opened = 0;
    const denied = new LiveCTraderApi(
      app,
      () => (
        opened++,
        socket((type) =>
          type === PayloadType.AccountAuthReq
            ? {
                payloadType: PayloadType.OaErrorRes,
                payload: { errorCode: 'CH_ACCESS_TOKEN_INVALID', description: 'x' },
              }
            : working(type, {}),
        )
      ),
      0,
    );
    await expect(denied.trader('t', account)).rejects.toBeInstanceOf(CTraderError);
    expect(opened).toBe(1);
  });
});

describe('LiveCTraderApi.equity', () => {
  it('adds up the floating result of the open positions, reading only', async () => {
    const asked: number[] = [];
    const host: Handler = (type) => {
      asked.push(type);
      if (type === PayloadType.ReconcileReq)
        return {
          payloadType: PayloadType.ReconcileRes,
          payload: { position: [{ positionId: 1 }, { positionId: 2 }] },
        };
      if (type === PayloadType.GetPositionUnrealizedPnlReq)
        return {
          payloadType: PayloadType.GetPositionUnrealizedPnlRes,
          payload: {
            moneyDigits: 2,
            positionUnrealizedPnL: [{ netUnrealizedPnL: -15050 }, { netUnrealizedPnL: '3000' }],
          },
        };
      return working(type, {});
    };
    const api = new LiveCTraderApi(app, () => socket(host), 0);
    await expect(api.equity('t', account)).resolves.toEqual({
      balance: 10,
      floating: -120.5,
      positions: 2,
    });
    expect(asked).not.toContain(PayloadType.NewOrderReq);
    expect(asked).not.toContain(PayloadType.ClosePositionReq);
  });

  it('skips the floating read without open positions', async () => {
    const asked: number[] = [];
    const host: Handler = (type) => {
      asked.push(type);
      if (type === PayloadType.ReconcileReq) return { payloadType: PayloadType.ReconcileRes };
      return working(type, {});
    };
    const api = new LiveCTraderApi(app, () => socket(host), 0);
    await expect(api.equity('t', account)).resolves.toEqual({
      balance: 10,
      floating: 0,
      positions: 0,
    });
    expect(asked).not.toContain(PayloadType.GetPositionUnrealizedPnlReq);
  });
});
