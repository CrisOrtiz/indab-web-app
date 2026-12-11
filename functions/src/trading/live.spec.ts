import { describe, expect, it } from 'vitest';
import type { SocketLike } from '../ctrader/connection.js';
import { PayloadType } from '../ctrader/protocol.js';
import { LiveTradingApi, conversionPair } from './live.js';

type Sent = { clientMsgId?: string; payloadType: number; payload?: Record<string, unknown> };

/** A cTrader server that answers what the tool asks, over a fake socket. */
class FakeServer implements SocketLike {
  static sockets: FakeServer[] = [];
  sent: Sent[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  constructor() {
    FakeServer.sockets.push(this);
    queueMicrotask(() => this.onopen?.({}));
  }
  close() {}
  private reply(m: object) {
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(m) }));
  }
  send(data: string) {
    const m = JSON.parse(data) as Sent;
    this.sent.push(m);
    const id = m.clientMsgId;
    const answer = (payloadType: number, payload: object = {}) =>
      this.reply({ clientMsgId: id, payloadType, payload });
    switch (m.payloadType) {
      case PayloadType.ApplicationAuthReq:
        return answer(PayloadType.ApplicationAuthRes);
      case PayloadType.AccountAuthReq:
        return answer(PayloadType.AccountAuthRes);
      case PayloadType.SubscribeSpotsReq:
        answer(PayloadType.SubscribeSpotsRes);
        return this.reply({
          payloadType: PayloadType.SpotEvent,
          payload: { ctidTraderAccountId: 7, symbolId: 41, bid: 265000000, ask: 265020000 },
        });
      case PayloadType.SymbolsListReq:
        return answer(PayloadType.SymbolsListRes, {
          symbol: [
            { symbolId: 41, symbolName: 'XAUUSD', enabled: true, baseAssetId: 5, quoteAssetId: 1 },
          ],
        });
      case PayloadType.SymbolByIdReq:
        return answer(PayloadType.SymbolByIdRes, {
          symbol: [
            {
              symbolId: 41,
              digits: 2,
              pipPosition: 1,
              lotSize: 10000,
              minVolume: 100,
              maxVolume: 100000,
              stepVolume: 100,
            },
          ],
        });
      case PayloadType.NewOrderReq:
        return answer(PayloadType.ExecutionEvent, {
          executionType: 3,
          position: { positionId: 55 },
        });
      case PayloadType.TraderReq:
        return answer(PayloadType.TraderRes, {
          trader: { balance: 1000000, moneyDigits: 2, depositAssetId: 1 },
        });
      case PayloadType.AssetListReq:
        return answer(PayloadType.AssetListRes, {
          asset: [
            { assetId: 1, name: 'USD' },
            { assetId: 5, name: 'XAU' },
          ],
        });
      case PayloadType.ExpectedMarginReq:
        return answer(PayloadType.ExpectedMarginRes, {
          margin: [{ volume: 10000, buyMargin: 1325100, sellMargin: 1325000 }],
          moneyDigits: 2,
        });
      case PayloadType.ReconcileReq:
        return answer(PayloadType.ReconcileRes, {
          position: [
            {
              positionId: 55,
              tradeData: { symbolId: 41, volume: 100, tradeSide: 1 },
              price: 2650.2,
              usedMargin: 1325,
              moneyDigits: 2,
            },
          ],
          order: [],
        });
      case PayloadType.GetPositionUnrealizedPnlReq:
        return answer(PayloadType.GetPositionUnrealizedPnlRes, {
          positionUnrealizedPnL: [{ positionId: 55, netUnrealizedPnL: -150 }],
          moneyDigits: 2,
        });
      case PayloadType.AmendPositionSltpReq:
        return answer(PayloadType.ExecutionEvent, { executionType: 4 });
      case PayloadType.CancelOrderReq:
        return answer(PayloadType.ExecutionEvent, {
          executionType: 8,
          errorCode: 'ORDER_NOT_FOUND',
        });
    }
  }
}

const account = { ctidTraderAccountId: 7, isLive: false };

describe('LiveTradingApi', () => {
  it('signs in once, keeps streamed prices and sends market SL/TP as distances', async () => {
    FakeServer.sockets = [];
    let clock = 1000;
    const api = new LiveTradingApi(
      () => ({ clientId: 'c', clientSecret: 's' }),
      () => new FakeServer(),
      () => clock,
    );
    const result = await api.placeOrder('tok', account, {
      symbolId: 41,
      side: 'buy',
      kind: 'market',
      volume: 100,
      stopLoss: 2640.2,
      takeProfit: 2670.2,
    });
    expect(result).toEqual({ status: 'filled', positionId: 55, orderId: null });
    const state = await api.state('tok', account, 41);
    expect(state).toMatchObject({
      balance: 10000,
      equity: 9998.5,
      quote: { bid: 2650, ask: 2650.2 },
      positions: [{ id: 55, side: 'buy', pnl: -1.5 }],
      usedMargin: 13.25,
      currency: 'USD',
      symbolMoney: { marginPerLot: { buy: 13251, sell: 13250 }, quoteRate: 1 },
    });
    // Expected margin is asked once a minute, not on every poll.
    await api.state('tok', account, 41);
    expect(FakeServer.sockets).toHaveLength(1);
    const sent = FakeServer.sockets[0].sent;
    const count = (type: number) => sent.filter((m) => m.payloadType === type).length;
    expect(count(PayloadType.ApplicationAuthReq)).toBe(1);
    expect(count(PayloadType.AccountAuthReq)).toBe(1);
    expect(count(PayloadType.SubscribeSpotsReq)).toBe(1);
    expect(count(PayloadType.ExpectedMarginReq)).toBe(1);
    expect(count(PayloadType.AssetListReq)).toBe(1);
    const order = sent.find((m) => m.payloadType === PayloadType.NewOrderReq)!.payload!;
    expect(order).toMatchObject({
      orderType: 1,
      tradeSide: 1,
      volume: 100,
      relativeStopLoss: 1_000_000,
      relativeTakeProfit: 2_000_000,
    });
    expect(order['stopLoss']).toBeUndefined();
    // The fill came back without the exact levels: they are put on the chosen prices.
    const exact = sent.find((m) => m.payloadType === PayloadType.AmendPositionSltpReq)!.payload!;
    expect(exact).toMatchObject({ positionId: 55, stopLoss: 2640.2, takeProfit: 2670.2 });
    // A price that stopped coming (30 s or more) is not used for a market order.
    clock = 1000 + 31_000;
    await expect(
      api.placeOrder('tok', account, { symbolId: 41, side: 'buy', kind: 'market', volume: 100 }),
    ).rejects.toMatchObject({ code: 'NO_QUOTE' });
    await expect(api.cancelOrder('tok', account, 3)).rejects.toMatchObject({
      code: 'ORDER_NOT_FOUND',
    });
  });
});

describe('conversionPair', () => {
  // USD 1, JPY 2, EUR 3, GBP 4.
  const list = [
    { id: 10, baseAssetId: 1, quoteAssetId: 2 },
    { id: 11, baseAssetId: 3, quoteAssetId: 1 },
  ];
  it('finds the pair either way round', () => {
    expect(conversionPair(list, 3, 1)).toEqual({ symbolId: 11, invert: false });
    expect(conversionPair(list, 2, 1)).toEqual({ symbolId: 10, invert: true });
    expect(conversionPair(list, 4, 1)).toBeNull();
  });

  it('rounds dragged SL/TP to the symbol digits before amending a position', async () => {
    FakeServer.sockets = [];
    const api = new LiveTradingApi(
      () => ({ clientId: 'c', clientSecret: 's' }),
      () => new FakeServer(),
      () => 1000,
    );
    // cTrader answers TRADING_BAD_STOPS for a price with more decimals than the symbol.
    await api.amendPosition('tok', account, 55, 2640.123456, 2670.987654);
    const amend = FakeServer.sockets[0].sent.find(
      (m) => m.payloadType === PayloadType.AmendPositionSltpReq,
    )!.payload!;
    expect(amend).toMatchObject({ positionId: 55, stopLoss: 2640.12, takeProfit: 2670.99 });
    await expect(api.amendPosition('tok', account, 99, 2640, null)).rejects.toMatchObject({
      code: 'POSITION_NOT_FOUND',
    });
  });
});
