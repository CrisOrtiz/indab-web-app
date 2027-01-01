import { describe, expect, it } from 'vitest';
import type { SocketLike } from '../ctrader/connection.js';
import { PayloadType } from '../ctrader/protocol.js';
import { LiveTradingApi, conversionPair } from './live.js';

type Sent = { clientMsgId?: string; payloadType: number; payload?: Record<string, unknown> };

/** A cTrader server that answers what the tool asks, over a fake socket. */
class FakeServer implements SocketLike {
  static sockets: FakeServer[] = [];
  /** Start times (s) of the bars cTrader has, oldest first, for any period asked. */
  static history: number[] = [];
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
  /** A message cTrader sends unasked (a price, a bar). */
  push(m: object) {
    this.reply(m);
  }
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
      case PayloadType.SubscribeLiveTrendbarReq:
        return answer(PayloadType.SubscribeLiveTrendbarRes);
      case PayloadType.GetTrendbarsReq: {
        const p = m.payload as { fromTimestamp: number; toTimestamp: number; count: number };
        const inRange = FakeServer.history.filter(
          (t) => t * 1000 >= p.fromTimestamp && t * 1000 <= p.toTimestamp,
        );
        return answer(PayloadType.GetTrendbarsRes, {
          trendbar: inRange.slice(-p.count).map((t) => ({
            low: 200_000_000,
            deltaOpen: 1_000,
            deltaHigh: 2_000,
            deltaClose: 1_500,
            utcTimestampInMinutes: t / 60,
            volume: 10,
          })),
        });
      }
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
          order: [
            {
              orderId: 77,
              orderType: 2,
              tradeData: { symbolId: 41, volume: 100, tradeSide: 1 },
              limitPrice: 2600,
            },
          ],
        });
      case PayloadType.GetPositionUnrealizedPnlReq:
        return answer(PayloadType.GetPositionUnrealizedPnlRes, {
          positionUnrealizedPnL: [{ positionId: 55, netUnrealizedPnL: -150 }],
          moneyDigits: 2,
        });
      case PayloadType.AmendPositionSltpReq:
        return answer(PayloadType.ExecutionEvent, { executionType: 4 });
      case PayloadType.AmendOrderReq:
        return answer(PayloadType.ExecutionEvent, { executionType: 5 });
      case PayloadType.CancelOrderReq:
        return answer(PayloadType.ExecutionEvent, {
          executionType: 8,
          errorCode: 'ORDER_NOT_FOUND',
        });
      case PayloadType.DealListReq: {
        const p = m.payload as { fromTimestamp: number };
        // One closing deal, in the first week asked.
        if (p.fromTimestamp !== 0) return answer(PayloadType.DealListRes, { deal: [] });
        return answer(PayloadType.DealListRes, {
          deal: [
            {
              dealId: 9,
              positionId: 66,
              symbolId: 41,
              tradeSide: 2,
              executionTimestamp: 5000,
              executionPrice: 2660,
              dealStatus: 2,
              closePositionDetail: {
                entryPrice: 2650,
                grossProfit: 1000,
                swap: 0,
                commission: 0,
                closedVolume: 100,
                moneyDigits: 2,
              },
            },
          ],
        });
      }
      case PayloadType.OrderListByPositionIdReq:
        return answer(PayloadType.OrderListByPositionIdRes, {
          order: [{ orderType: 4, stopLoss: 2640, takeProfit: 2660, utcLastUpdateTimestamp: 4000 }],
          hasMore: false,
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

describe('LiveTradingApi forming bar', () => {
  // Dec 14 2026, 01:45:20 in La Paz (05:45:20 UTC): the 15-minute bar of 01:45 is forming.
  const start = Date.UTC(2026, 11, 14, 5, 45, 20);
  const barTime = Date.UTC(2026, 11, 14, 5, 45) / 1000;
  const spot = (bid: number, trendbar?: object[]) => ({
    payloadType: PayloadType.SpotEvent,
    payload: { ctidTraderAccountId: 7, symbolId: 41, bid, ask: bid + 12_000, trendbar },
  });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("returns cTrader's live bar of the period with the price, closing at the bid", async () => {
    FakeServer.sockets = [];
    let clock = start;
    const api = new LiveTradingApi(
      () => ({ clientId: 'c', clientSecret: 's' }),
      () => new FakeServer(),
      () => clock,
    );
    await api.quote('tok', account, 41, 'M15');
    const server = FakeServer.sockets[0];
    // cTrader's live bar: no close (it is the bid), period as its number (7 = M15).
    server.push(
      spot(370_755_000, [
        {
          period: 7,
          low: 370_440_000,
          deltaOpen: 50_000,
          deltaHigh: 315_000,
          utcTimestampInMinutes: barTime / 60,
          volume: 120,
        },
      ]),
    );
    await tick();
    const quote = await api.quote('tok', account, 41, 'M15');
    expect(quote).toMatchObject({ bid: 3707.55 });
    expect(quote!.bar).toEqual({
      time: barTime,
      open: 3704.9,
      high: 3707.55,
      low: 3704.4,
      close: 3707.55,
      volume: 120,
    });
    // Asked once per connection, and only with the period.
    const asked = server.sent.filter((m) => m.payloadType === PayloadType.SubscribeLiveTrendbarReq);
    expect(asked).toHaveLength(1);
    expect(asked[0].payload).toEqual({ ctidTraderAccountId: 7, symbolId: 41, period: 7 });
    expect((await api.quote('tok', account, 41))!.bar).toBeUndefined();
    // A price under the bar's low moves the low with it.
    server.push(spot(370_300_000));
    await tick();
    expect((await api.quote('tok', account, 41, 'M15'))!.bar).toMatchObject({
      low: 3703,
      close: 3703,
      open: 3704.9,
    });
    // Next period, before its first bar arrives: the old bar is not passed off as forming.
    clock = Date.UTC(2026, 11, 14, 6, 0, 2);
    server.push(spot(370_400_000));
    await tick();
    expect((await api.quote('tok', account, 41, 'M15'))!.bar).toBeUndefined();
  });
});

describe('LiveTradingApi week and month bars', () => {
  it('adds the SL and TP each closed position had, asking cTrader once (Cris, 2026-12-28)', async () => {
    FakeServer.sockets = [];
    const api = new LiveTradingApi(
      () => ({ clientId: 'c', clientSecret: 's' }),
      () => new FakeServer(),
      () => 10_000,
    );
    const asked = () =>
      FakeServer.sockets
        .flatMap((s) => s.sent)
        .filter((m) => m.payloadType === PayloadType.OrderListByPositionIdReq).length;
    const trades = await api.history('tok', account, 0, 10_000);
    expect(trades).toMatchObject([{ positionId: 66, pnl: 10, stopLoss: 2640, takeProfit: 2660 }]);
    expect(asked()).toBe(1);
    // A closed position never changes: the next read keeps what was read.
    await api.history('tok', account, 0, 10_000);
    expect(asked()).toBe(1);
  });

  it('reads month bars back in windows until the history ends', async () => {
    FakeServer.sockets = [];
    // Monthly bars from Jan 2005 to Dec 2026: longer than one window.
    FakeServer.history = [];
    for (let y = 2005; y <= 2026; y++)
      for (let mo = 0; mo < 12; mo++) FakeServer.history.push(Date.UTC(y, mo, 1) / 1000);
    const now = Date.UTC(2026, 11, 15, 12);
    const api = new LiveTradingApi(
      () => ({ clientId: 'c', clientSecret: 's' }),
      () => new FakeServer(),
      () => now,
    );
    const bars = await api.bars('tok', account, 41, 'MN1', 500);
    expect(bars).toHaveLength(FakeServer.history.length);
    expect(bars.map((b) => b.time)).toEqual(FakeServer.history);
    const asked = FakeServer.sockets[0].sent.filter(
      (m) => m.payloadType === PayloadType.GetTrendbarsReq,
    );
    expect(asked.length).toBeGreaterThan(1);
    expect(asked[0].payload).toMatchObject({ period: 14 });
    // Each request stays within five years.
    for (const m of asked) {
      const p = m.payload as { fromTimestamp: number; toTimestamp: number };
      expect(p.toTimestamp - p.fromTimestamp).toBeLessThanOrEqual(5 * 365 * 86_400_000);
    }
    // Only as many as asked, the newest ones.
    const last = await api.bars('tok', account, 41, 'W1', 3);
    expect(last.map((b) => b.time)).toEqual(FakeServer.history.slice(-3));
    // Older than a time: before it only.
    const older = await api.bars('tok', account, 41, 'MN1', 2, Date.UTC(2010, 0, 1));
    expect(older.map((b) => b.time)).toEqual([
      Date.UTC(2009, 10, 1) / 1000,
      Date.UTC(2009, 11, 1) / 1000,
    ]);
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

  it("sends a pending order's new size, or keeps its own (Cris, 2026-12-20)", async () => {
    FakeServer.sockets = [];
    const api = new LiveTradingApi(
      () => ({ clientId: 'c', clientSecret: 's' }),
      () => new FakeServer(),
      () => 1000,
    );
    const amends = () =>
      FakeServer.sockets[0].sent
        .filter((m) => m.payloadType === PayloadType.AmendOrderReq)
        .map((m) => m.payload!);
    await api.amendOrder('tok', account, 77, {
      price: 2610.123,
      stopLoss: null,
      takeProfit: null,
      volume: 300,
    });
    await api.amendOrder('tok', account, 77, { price: 2610, stopLoss: null, takeProfit: null });
    expect(amends()).toMatchObject([
      { orderId: 77, volume: 300, limitPrice: 2610.12 },
      { orderId: 77, volume: 100, limitPrice: 2610 },
    ]);
    // Off the symbol's steps, refused before cTrader.
    await expect(
      api.amendOrder('tok', account, 77, {
        price: 2610,
        stopLoss: null,
        takeProfit: null,
        volume: 150,
      }),
    ).rejects.toMatchObject({ code: 'BAD_VOLUME' });
    expect(amends()).toHaveLength(2);
  });
});

describe('LiveTradingApi quiet market', () => {
  it('marks an open market quiet when the price stands still for 5 minutes (New Year 2027)', async () => {
    FakeServer.sockets = [];
    let clock = Date.UTC(2027, 0, 1, 1, 0);
    const api = new LiveTradingApi(
      () => ({ clientId: 'c', clientSecret: 's' }),
      () => new FakeServer(),
      () => clock,
    );
    // The first spot after subscribing is the last price, not a move.
    expect((await api.state('tok', account, 41)).market).toMatchObject({ state: 'open' });
    expect((await api.state('tok', account, 41)).market!.quiet).toBeUndefined();
    clock += 4 * 60_000;
    expect((await api.state('tok', account, 41)).market!.quiet).toBeUndefined();
    clock += 60_000;
    expect((await api.state('tok', account, 41)).market).toMatchObject({
      state: 'open',
      quiet: true,
    });
    // A price that moves again clears it.
    FakeServer.sockets[0].push({
      payloadType: PayloadType.SpotEvent,
      payload: { ctidTraderAccountId: 7, symbolId: 41, bid: 265010000 },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await api.state('tok', account, 41)).market!.quiet).toBeUndefined();
  });
});
