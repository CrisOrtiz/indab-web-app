import { describe, expect, it, vi } from 'vitest';
import { CTraderError, PayloadType } from '../ctrader/protocol.js';
import type { HubAccount, HubQuote } from '../stream/hub.js';
import { type CopierHub, HubCopier, relativeDistance } from './ctrader.js';
import { BrokerRefusal } from './engine.js';

type Answer = (payload: Record<string, unknown>) => unknown;

/** Answers requests from a table by payload type; records what was asked. */
class FakeHub implements CopierHub {
  kept: [HubAccount, string][] = [];
  asked: { live: boolean; type: number; payload: Record<string, unknown> }[] = [];
  answers = new Map<number, Answer>();
  executions = new Set<(a: number, p: Record<string, unknown>) => void>();
  restored = new Set<(live: boolean) => void>();
  signedOut = new Set<(a: number) => void>();
  spots = new Set<(a: number, s: number, q: HubQuote) => void>();
  subscribed: number[] = [];

  async keep(account: HubAccount, token: string) {
    this.kept.push([account, token]);
  }
  async request<T>(live: boolean, type: number, payload: Record<string, unknown>) {
    this.asked.push({ live, type, payload });
    const answer = this.answers.get(type);
    if (!answer) throw new Error(`no answer for ${type}`);
    return (await answer(payload)) as T;
  }
  onExecution(l: (a: number, p: Record<string, unknown>) => void) {
    this.executions.add(l);
    return () => this.executions.delete(l);
  }
  onRestored(l: (live: boolean) => void) {
    this.restored.add(l);
    return () => this.restored.delete(l);
  }
  onSignedOut(l: (a: number) => void) {
    this.signedOut.add(l);
    return () => this.signedOut.delete(l);
  }
  async subscribe(_account: HubAccount, symbolId: number) {
    this.subscribed.push(symbolId);
    return { stop: () => undefined, last: null };
  }
  onSpot(l: (a: number, s: number, q: HubQuote) => void) {
    this.spots.add(l);
    return () => this.spots.delete(l);
  }
  of(type: number) {
    return this.asked.filter((a) => a.type === type);
  }
}

const SYMBOLS = {
  symbol: [
    { symbolId: 41, symbolName: 'XAUUSD', baseAssetId: 9, quoteAssetId: 1 },
    { symbolId: 5, symbolName: 'USDJPY', baseAssetId: 1, quoteAssetId: 3 },
    { symbolId: 6, symbolName: 'OFF', enabled: false },
  ],
};

function setup(now = Date.UTC(2026, 11, 29, 15)) {
  const hub = new FakeHub();
  hub.answers.set(PayloadType.SymbolsListReq, () => SYMBOLS);
  hub.answers.set(PayloadType.SymbolByIdReq, () => ({
    symbol: [{ digits: 2, lotSize: 10_000, minVolume: 100, maxVolume: 1_000_000, stepVolume: 100 }],
  }));
  hub.answers.set(PayloadType.TraderReq, () => ({
    trader: { balance: 1_000_000, moneyDigits: 2, depositAssetId: 1 },
  }));
  hub.answers.set(PayloadType.GetPositionUnrealizedPnlReq, () => ({
    positionUnrealizedPnL: [{ netUnrealizedPnL: -2500 }],
    moneyDigits: 2,
  }));
  hub.answers.set(PayloadType.DealListReq, () => ({
    deal: [
      {
        closePositionDetail: { grossProfit: -30000, swap: -100, commission: -400, moneyDigits: 2 },
      },
      { executionPrice: 2000 },
    ],
  }));
  const forgetToken = vi.fn();
  const copier = new HubCopier({
    hub,
    token: async () => 'tok',
    forgetToken,
    isLive: async (id) => (id === 1001 ? false : id === 1002 ? true : null),
    now: () => now,
  });
  return { hub, copier, forgetToken };
}

describe('HubCopier', () => {
  it('signs accounts in on their own host with the owner token', async () => {
    const { hub, copier } = setup();
    await copier.money(1002);
    expect(hub.kept[0]).toEqual([{ ctidTraderAccountId: 1002, isLive: true }, 'tok']);
    expect(hub.of(PayloadType.TraderReq)[0].live).toBe(true);
    await expect(copier.money(5555)).rejects.toMatchObject({ code: 'ACCOUNT_NOT_LINKED' });
  });

  it('reads balance, equity and the balance at the start of the La Paz day', async () => {
    const { hub, copier } = setup();
    expect(await copier.money(1001)).toEqual({
      balance: 10_000,
      equity: 9_975,
      dayStartBalance: 10_305,
    });
    // 15:00 UTC is 11:00 in La Paz: the day started at 04:00 UTC.
    expect(hub.of(PayloadType.DealListReq)[0].payload['fromTimestamp']).toBe(
      Date.UTC(2026, 11, 29, 4),
    );
  });

  it('finds symbols by name with their volumes, and names them by id', async () => {
    const { copier } = setup();
    expect(await copier.symbol(1001, 'xauusd')).toEqual({
      name: 'XAUUSD',
      symbolId: 41,
      digits: 2,
      lotSize: 10_000,
      minVolume: 100,
      maxVolume: 1_000_000,
      stepVolume: 100,
    });
    expect(await copier.symbol(1001, 'OFF')).toBeNull();
    expect(copier.symbolName(1001, 5)).toBe('USDJPY');
  });

  it('values one unit in the account currency', async () => {
    const { hub, copier } = setup();
    const gold = (await copier.symbol(1001, 'XAUUSD'))!;
    expect(await copier.unitValue(1001, gold)).toBe(1);
    // USDJPY quotes in JPY: 1 JPY in USD is one over USDJPY's mid price.
    const yen = { ...gold, name: 'USDJPY', symbolId: 5 };
    const value = copier.unitValue(1001, yen);
    await vi.waitFor(() => expect(hub.subscribed).toEqual([5]));
    for (const l of hub.spots) l(1001, 5, { bid: 199.9, ask: 200.1, at: 0 });
    expect(await value).toBeCloseTo(1 / 200);
  });

  it('opens a market copy with label, client id and distances rounded to the symbol', async () => {
    const { hub, copier } = setup();
    hub.answers.set(PayloadType.NewOrderReq, () => ({
      executionType: 3,
      position: { positionId: 77, price: 2001.5 },
      deal: { executionPrice: 2001.4, executionTimestamp: 123 },
    }));
    const symbol = (await copier.symbol(1002, 'XAUUSD'))!;
    const filled = await copier.open(1002, {
      symbol,
      side: 'sell',
      volume: 300,
      label: 'INDAB:9',
      clientOrderId: 'INDAB:9:1002',
      stopLossDistance: 5.123,
      takeProfitDistance: null,
    });
    expect(filled).toEqual({ positionId: 77, price: 2001.4, at: 123 });
    expect(hub.of(PayloadType.NewOrderReq)[0]).toMatchObject({
      live: true,
      payload: {
        ctidTraderAccountId: 1002,
        symbolId: 41,
        orderType: 1,
        tradeSide: 2,
        volume: 300,
        label: 'INDAB:9',
        clientOrderId: 'INDAB:9:1002',
        relativeStopLoss: 512_000,
      },
    });
    expect(hub.of(PayloadType.NewOrderReq)[0].payload).not.toHaveProperty('relativeTakeProfit');
  });

  it('turns rejections into refusals and keeps timeouts as errors', async () => {
    const { hub, copier } = setup();
    const symbol = (await copier.symbol(1001, 'XAUUSD'))!;
    const order = {
      symbol,
      side: 'buy' as const,
      volume: 100,
      label: 'INDAB:1',
      clientOrderId: 'c',
      stopLossDistance: null,
      takeProfitDistance: null,
    };
    hub.answers.set(PayloadType.NewOrderReq, () => ({
      executionType: 7,
      errorCode: 'NOT_ENOUGH_MONEY',
    }));
    await expect(copier.open(1001, order)).rejects.toBeInstanceOf(BrokerRefusal);
    hub.answers.set(PayloadType.NewOrderReq, () => {
      throw new CTraderError('TIMEOUT', 'slow');
    });
    const error = await copier.open(1001, order).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CTraderError);
    expect(error).not.toBeInstanceOf(BrokerRefusal);
  });

  it('lists only the bot copies, with their master position', async () => {
    const { hub, copier } = setup();
    hub.answers.set(PayloadType.ReconcileReq, () => ({
      position: [
        {
          positionId: 1,
          tradeData: { symbolId: 41, volume: 200, tradeSide: 1, label: 'INDAB:55' },
          price: 2000,
          stopLoss: 1990,
        },
        { positionId: 2, tradeData: { symbolId: 41, volume: 100, tradeSide: 2, label: 'INDAB' } },
      ],
    }));
    expect(await copier.positions(1001)).toEqual([
      {
        accountId: 1001,
        positionId: 1,
        masterPositionId: 55,
        symbol: 'XAUUSD',
        side: 'buy',
        volume: 200,
        entryPrice: 2000,
        stopLoss: 1990,
        takeProfit: null,
      },
    ]);
    const master = await copier.masterPositions(1001);
    expect(master.map((p) => [p.positionId, p.side, p.symbol])).toEqual([
      [1, 'buy', 'XAUUSD'],
      [2, 'sell', 'XAUUSD'],
    ]);
  });

  it('hands on only the master executions, in order, after its symbols load', async () => {
    const { hub, copier } = setup();
    const heard: unknown[] = [];
    copier.onExecution(1001, (raw) => heard.push([raw.executionType, copier.symbolName(1001, 41)]));
    for (const l of hub.executions) {
      l(1002, { executionType: 3 });
      l(1001, { executionType: 3 });
      l(1001, { executionType: 4 });
    }
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    expect(heard).toEqual([
      [3, 'XAUUSD'],
      [4, 'XAUUSD'],
    ]);
  });

  it('signs an account in again with a fresh token after cTrader signed it out', async () => {
    const { hub, copier, forgetToken } = setup();
    await copier.money(1001);
    for (const l of hub.signedOut) l(1001);
    expect(forgetToken).toHaveBeenCalled();
    await vi.waitFor(() => expect(hub.kept).toHaveLength(2));
    const restored = vi.fn();
    copier.onReconnect(restored);
    for (const l of hub.restored) l(false);
    expect(restored).toHaveBeenCalled();
  });
});

describe('relativeDistance', () => {
  it('rounds to the symbol digits in cTrader units', () => {
    expect(relativeDistance(5.123, 2)).toBe(512_000);
    expect(relativeDistance(0.000123, 5)).toBe(12);
    expect(relativeDistance(12.7, 1)).toBe(1_270_000);
    expect(relativeDistance(0.001, 2)).toBeNull();
    expect(relativeDistance(null, 2)).toBeNull();
  });
});
