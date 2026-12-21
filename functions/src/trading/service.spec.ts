import { describe, expect, it } from 'vitest';
import { HttpsError } from 'firebase-functions/v2/https';
import { decrypt } from '../crypto.js';
import { FakeCTraderApi, fakeFetch } from '../ctrader/fake.js';
import { MemoryStore } from '../broker/store.js';
import { CTraderError } from '../ctrader/protocol.js';
import { FakeTradingApi } from './fake.js';
import {
  CONSENT_VERSION,
  RATE_LIMITS,
  TRADE_LOG,
  TRADE_REDIRECT_URIS,
  TradingService,
  parseOrder,
  tradeLinkPath,
} from './service.js';

const NOW = Date.parse('2026-12-09T16:00:00Z');

function setup() {
  const store = new MemoryStore();
  let now = NOW;
  const accounts = new FakeCTraderApi(() => now);
  const service = new TradingService({
    store,
    api: new FakeTradingApi(() => now),
    accounts: (token) => accounts.accounts(),
    app: () => ({ clientId: 'cid', clientSecret: 'csecret' }),
    keys: () => ({ current: 'token-key' }),
    fetcher: fakeFetch,
    now: () => now,
  });
  store.docs.set('users/u1', { role: 'student' });
  store.docs.set('enrollments/u1', { academy: true, trading: true });
  return { store, service, advance: (ms: number) => (now += ms) };
}

async function link(service: TradingService, admin = false) {
  const url = new URL(await service.start('u1', TRADE_REDIRECT_URIS[0], CONSENT_VERSION));
  return {
    url,
    accounts: await service.complete('u1', 'code', url.searchParams.get('state'), admin),
  };
}

const DEMO = 1001;
const LIVE = 1002;

describe('TradingService', () => {
  it('lets in admins and users an admin enabled, with a verified email', async () => {
    const { store, service, advance } = setup();
    await expect(service.assertTrading('u1', true)).resolves.toMatchObject({ admin: false });
    await expect(service.assertTrading('u2', true)).rejects.toThrow(HttpsError);
    store.docs.set('enrollments/u1', { trading: false });
    advance(61_000);
    await expect(service.assertTrading('u1', true)).rejects.toThrow(HttpsError);
    await expect(service.assertTrading('u1', false)).rejects.toThrow(HttpsError);
    store.docs.set('users/u1', { role: 'admin' });
    await expect(service.assertTrading('u1', false)).resolves.toMatchObject({ admin: true });
    // The superadmin is an admin too.
    store.docs.set('users/u3', { role: 'superadmin' });
    await expect(service.assertTrading('u3', false)).resolves.toMatchObject({ admin: true });
  });

  it('asks cTrader for the trading scope only after consent, and seals the tokens', async () => {
    const { store, service } = setup();
    await expect(service.start('u1', TRADE_REDIRECT_URIS[0], undefined)).rejects.toThrow(
      'Accept the terms first.',
    );
    await expect(service.start('u1', 'https://evil.example', CONSENT_VERSION)).rejects.toThrow(
      HttpsError,
    );
    const { url, accounts } = await link(service);
    expect(url.searchParams.get('scope')).toBe('trading');
    expect(url.searchParams.get('redirect_uri')).toBe(TRADE_REDIRECT_URIS[0]);
    const doc = store.docs.get('tradingTokens/u1')!;
    expect(doc['consentVersion']).toBe(CONSENT_VERSION);
    expect(doc['access']).not.toContain('fake-access');
    expect(decrypt(doc['access'] as string, 'token-key')).toBe('fake-access');
    expect(store.docs.get(tradeLinkPath('u1'))!['accounts']).toHaveLength(2);
    // The Fondeos link is a different document.
    expect(store.docs.has('brokerTokens/u1')).toBe(false);
    // Demo and live for everyone with the tool (Cris, 2026-12-15).
    expect(accounts.map((a) => [a.ctidTraderAccountId, a.tradable])).toEqual([
      [DEMO, true],
      [LIVE, true],
    ]);
    await expect(service.complete('u1', 'code', 'used', false)).rejects.toThrow(HttpsError);
  });

  it('trades a demo account: market order, SL/TP change, partial and full close', async () => {
    const { service } = setup();
    await link(service);
    const symbols = await service.symbols('u1', false, DEMO);
    expect(symbols.map((s) => s.name)).toContain('XAUUSD');
    const bars = await service.bars('u1', false, DEMO, 41, 'M5', 50);
    expect(bars).toHaveLength(50);
    // Scrolling back: the 50 bars before the first one, ending right before it.
    const older = await service.bars('u1', false, DEMO, 41, 'M5', 50, bars[0].time * 1000);
    expect(older).toHaveLength(50);
    expect(older.at(-1)!.time).toBe(bars[0].time - 300);
    const before = await service.state('u1', false, DEMO, 41);
    expect(before.quote!.ask).toBeGreaterThan(before.quote!.bid);
    const ask = before.quote!.ask;
    const result = await service.order('u1', false, DEMO, {
      symbolId: 41,
      side: 'buy',
      kind: 'market',
      volume: 200,
      stopLoss: ask - 10,
    });
    expect(result.status).toBe('filled');
    const id = result.positionId!;
    await service.amend('u1', false, DEMO, id, ask - 5, ask + 20);
    let state = await service.state('u1', false, DEMO, null);
    expect(state.positions[0]).toMatchObject({
      id,
      volume: 200,
      stopLoss: ask - 5,
      takeProfit: ask + 20,
    });
    await service.close('u1', false, DEMO, id, 100);
    state = await service.state('u1', false, DEMO, null);
    expect(state.positions[0].volume).toBe(100);
    await service.close('u1', false, DEMO, id, 100);
    expect((await service.state('u1', false, DEMO, null)).positions).toEqual([]);
    // Both closes are in the history tab, newest first, as the position's side.
    const history = await service.history('u1', false, DEMO, 7);
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({ positionId: id, side: 'buy', volume: 100, entry: ask });
  });

  it("changes a pending order's size within the symbol's steps (Cris, 2026-12-20)", async () => {
    const { service } = setup();
    await link(service);
    const { orderId } = await service.order('u1', false, DEMO, {
      symbolId: 41,
      side: 'buy',
      kind: 'limit',
      volume: 100,
      price: 2000,
    });
    await service.amendOrder('u1', false, DEMO, orderId, 2100, 2050, null, 300);
    expect((await service.state('u1', false, DEMO, null)).orders[0]).toMatchObject({
      volume: 300,
      price: 2100,
    });
    // Left out, the size stays.
    await service.amendOrder('u1', false, DEMO, orderId, 2090, 2050, null);
    expect((await service.state('u1', false, DEMO, null)).orders[0]).toMatchObject({
      volume: 300,
      price: 2090,
    });
    await expect(
      service.amendOrder('u1', false, DEMO, orderId, 2100, 2050, null, 150),
    ).rejects.toMatchObject({ details: { code: 'BAD_VOLUME' } });
    await expect(
      service.amendOrder('u1', false, DEMO, orderId, 2100, 2050, null, 0),
    ).rejects.toMatchObject({ details: { code: 'BAD_VOLUME' } });
    expect((await service.state('u1', false, DEMO, null)).orders[0].volume).toBe(300);
  });

  it('keeps pending orders until cancelled and refuses bad orders before cTrader', async () => {
    const { service } = setup();
    await link(service);
    const { orderId } = await service.order('u1', false, DEMO, {
      symbolId: 41,
      side: 'buy',
      kind: 'limit',
      volume: 100,
      price: 2000,
    });
    expect((await service.state('u1', false, DEMO, null)).orders).toHaveLength(1);
    await service.amendOrder('u1', false, DEMO, orderId, 2100, 2050, null);
    expect((await service.state('u1', false, DEMO, null)).orders[0]).toMatchObject({
      price: 2100,
      stopLoss: 2050,
      takeProfit: null,
    });
    await expect(
      service.amendOrder('u1', false, DEMO, orderId, 2100, 2150, null),
    ).rejects.toMatchObject({ details: { code: 'BAD_STOP_LOSS' } });
    await service.cancel('u1', false, DEMO, orderId);
    expect((await service.state('u1', false, DEMO, null)).orders).toHaveLength(0);
    await expect(
      service.order('u1', false, DEMO, { symbolId: 41, side: 'buy', kind: 'market', volume: 150 }),
    ).rejects.toMatchObject({ details: { code: 'BAD_VOLUME' } });
    await expect(
      service.order('u1', false, 9999, { symbolId: 41, side: 'buy', kind: 'market', volume: 100 }),
    ).rejects.toThrow('not linked');
  });

  it('lets every user with the tool trade live accounts, not only admins', async () => {
    const { service } = setup();
    await link(service);
    const order = { symbolId: 41, side: 'buy', kind: 'market', volume: 100 };
    await expect(service.state('u1', false, LIVE, 41)).resolves.toBeTruthy();
    const { positionId } = await service.order('u1', false, LIVE, order);
    await expect(service.close('u1', false, LIVE, positionId, 100)).resolves.toBeUndefined();
    await expect(service.order('u1', true, LIVE, order)).resolves.toMatchObject({
      status: 'filled',
    });
  });

  it('logs every trading action for admins, refused ones included', async () => {
    const { store, service } = setup();
    await link(service);
    const logs = () =>
      [...store.docs.entries()]
        .filter(([path]) => path.startsWith(`${TRADE_LOG}/`))
        .map(([, doc]) => doc)
        .sort((a, b) => Number(a['at']) - Number(b['at']));
    const { positionId } = await service.order('u1', false, DEMO, {
      symbolId: 41,
      side: 'sell',
      kind: 'market',
      volume: 100,
    });
    await service.close('u1', false, DEMO, positionId, 100);
    await expect(
      service.order('u1', false, 9999, { symbolId: 41, side: 'buy', kind: 'market', volume: 100 }),
    ).rejects.toThrow(HttpsError);
    const [order, close, refused] = logs();
    expect(order).toMatchObject({
      uid: 'u1',
      action: 'order',
      ctid: DEMO,
      live: false,
      ok: true,
      symbolId: 41,
      symbolName: 'XAUUSD',
      lotSize: 10_000,
      side: 'sell',
      kind: 'market',
      volume: 100,
      status: 'filled',
      positionId,
    });
    expect(close).toMatchObject({ action: 'close', ok: true, positionId, volume: 100 });
    expect(refused).toMatchObject({
      action: 'order',
      ctid: 9999,
      live: null,
      ok: false,
      error: 'failed-precondition',
    });
    expect(Object.values(refused)).not.toContain(undefined);
  });

  it("keeps cTrader's own words of a refusal for the log only", async () => {
    const { store, service } = setup();
    await link(service);
    const { positionId } = await service.order('u1', false, DEMO, {
      symbolId: 41,
      side: 'buy',
      kind: 'market',
      volume: 100,
    });
    const words = 'Take profit has more digits than symbol allows. Allowed 1 digits';
    const api = (service as unknown as { deps: { api: { amendPosition: () => Promise<void> } } })
      .deps.api;
    api.amendPosition = async () => {
      throw new CTraderError('TRADING_BAD_STOPS', words);
    };
    const failure = await service
      .amend('u1', false, DEMO, positionId, null, 2700.123)
      .catch((e: HttpsError) => e);
    // The app gets the code, which it turns into a plain message.
    expect((failure as HttpsError).details).toEqual({ code: 'TRADING_BAD_STOPS' });
    const amend = [...store.docs.entries()]
      .filter(([path]) => path.startsWith(`${TRADE_LOG}/`))
      .map(([, doc]) => doc)
      .find((doc) => doc['action'] === 'amend')!;
    expect(amend).toMatchObject({ ok: false, error: 'TRADING_BAD_STOPS', detail: words });
  });

  it('reports cTrader or the broker under maintenance as unavailable, with its code', async () => {
    const { service } = setup();
    await link(service);
    const api = (service as unknown as { deps: { api: { state: () => Promise<unknown> } } }).deps
      .api;
    for (const code of [
      'SERVER_IS_UNDER_MAINTENANCE',
      'CH_SERVER_NOT_REACHABLE',
      'CANT_ROUTE_REQUEST',
    ]) {
      api.state = async () => {
        throw new CTraderError(code, 'Server is under maintenance.');
      };
      const failure = (await service.state('u1', false, DEMO, null).catch((e) => e)) as HttpsError;
      expect(failure.code).toBe('unavailable');
      expect(failure.details).toEqual({ code });
    }
  });

  it('still trades when the log cannot be written', async () => {
    const { store, service } = setup();
    await link(service);
    const set = store.set.bind(store);
    store.set = async (path, data) => {
      if (path.startsWith(`${TRADE_LOG}/`)) throw new Error('down');
      return set(path, data);
    };
    await expect(
      service.order('u1', false, DEMO, { symbolId: 41, side: 'buy', kind: 'market', volume: 100 }),
    ).resolves.toMatchObject({ status: 'filled' });
  });

  it('serves the streamed price alone, with its own allowance', async () => {
    const { service } = setup();
    await link(service);
    const quote = await service.quote('u1', false, DEMO, 41);
    expect(quote!.ask).toBeGreaterThan(quote!.bid);
    expect(quote!.bar).toBeUndefined();
    // With the chart's period, the forming bar of it comes along, closing at the bid.
    const withBar = await service.quote('u1', false, DEMO, 41, 'M15');
    expect(withBar!.bar!.close).toBe(withBar!.bid);
    expect(withBar!.bar!.time % 900).toBe(0);
    expect((await service.quote('u1', false, DEMO, 41, 'W9'))!.bar).toBeUndefined();
    for (let i = 3; i < RATE_LIMITS.quote; i++) await service.quote('u1', false, DEMO, 41);
    await expect(service.quote('u1', false, DEMO, 41)).rejects.toMatchObject({
      details: { code: 'TOO_FAST' },
    });
    await expect(service.state('u1', false, DEMO, 41)).resolves.toBeTruthy();
  });

  it('slows down a user who calls too fast, per kind, then lets them go on', async () => {
    const { service, advance } = setup();
    await link(service);
    const order = { symbolId: 41, side: 'buy', kind: 'limit', volume: 100, price: 2000 };
    for (let i = 0; i < RATE_LIMITS.trade; i++) await service.order('u1', false, DEMO, order);
    await expect(service.order('u1', false, DEMO, order)).rejects.toMatchObject({
      code: 'resource-exhausted',
      details: { code: 'TOO_FAST' },
    });
    // Reading is a separate allowance, and the limit is per user.
    await expect(service.state('u1', false, DEMO, 41)).resolves.toBeTruthy();
    advance(10_000);
    await expect(service.order('u1', false, DEMO, order)).resolves.toMatchObject({
      status: 'accepted',
    });
  });

  it('forgets the trading link on unlink', async () => {
    const { store, service } = setup();
    await link(service);
    await service.unlink('u1');
    expect(store.docs.has('tradingTokens/u1')).toBe(false);
    expect(store.docs.has(tradeLinkPath('u1'))).toBe(false);
    await expect(service.state('u1', false, DEMO, 41)).rejects.toThrow('not linked');
  });

  it('places an order with partial take profits as one tied part per TP (Cris, 2026-12-21)', async () => {
    const { service, store } = setup();
    await link(service);
    const ask = (await service.state('u1', false, DEMO, 41)).quote!.ask;
    const result = await service.order('u1', false, DEMO, {
      symbolId: 41,
      side: 'buy',
      kind: 'market',
      volume: 400,
      stopLoss: ask - 10,
      // A TP for the whole order is ignored: the parts carry them.
      takeProfit: ask + 99,
      parts: [
        { volume: 200, takeProfit: ask + 10 },
        { volume: 100, takeProfit: ask + 20 },
        { volume: 100, takeProfit: ask + 30 },
      ],
    });
    expect(result.status).toBe('filled');
    expect(result.parts).toHaveLength(3);
    expect(result.failed).toBeUndefined();
    const { positions } = await service.state('u1', false, DEMO, null);
    expect(positions.map((p) => [p.volume, p.takeProfit, p.stopLoss])).toEqual([
      [200, ask + 10, ask - 10],
      [100, ask + 20, ask - 10],
      [100, ask + 30, ask - 10],
    ]);
    const id = positions[0].group!.id;
    expect(id).toMatch(/^[a-z0-9]{12}$/);
    expect(positions.map((p) => p.group)).toEqual([
      { id, part: 1, count: 3 },
      { id, part: 2, count: 3 },
      { id, part: 3, count: 3 },
    ]);
    // Each part is its own line in the order log.
    const logs = [...store.docs.entries()].filter(([k]) => k.startsWith(`${TRADE_LOG}/`));
    expect(logs.map(([, v]) => [v['volume'], v['takeProfit']])).toEqual([
      [200, ask + 10],
      [100, ask + 20],
      [100, ask + 30],
    ]);
  });

  it('places pending orders in parts that keep their group', async () => {
    const { service } = setup();
    await link(service);
    await service.order('u1', false, DEMO, {
      symbolId: 41,
      side: 'sell',
      kind: 'limit',
      volume: 200,
      price: 2800,
      stopLoss: 2810,
      parts: [
        { volume: 100, takeProfit: 2790 },
        { volume: 100, takeProfit: 2780 },
      ],
    });
    const { orders } = await service.state('u1', false, DEMO, null);
    expect(orders.map((o) => [o.price, o.takeProfit, o.group?.part, o.group?.count])).toEqual([
      [2800, 2790, 1, 2],
      [2800, 2780, 2, 2],
    ]);
  });

  it('refuses the whole order when any part is wrong, before cTrader gets one', async () => {
    const { service } = setup();
    await link(service);
    const base = { symbolId: 41, side: 'buy', kind: 'limit', price: 2000, stopLoss: 1990 };
    // The second TP is below the entry of a buy.
    await expect(
      service.order('u1', false, DEMO, {
        ...base,
        volume: 200,
        parts: [
          { volume: 100, takeProfit: 2010 },
          { volume: 100, takeProfit: 1995 },
        ],
      }),
    ).rejects.toMatchObject({ details: { code: 'BAD_TAKE_PROFIT' } });
    // A part off the symbol's steps (0.015 lots).
    await expect(
      service.order('u1', false, DEMO, {
        ...base,
        volume: 300,
        parts: [
          { volume: 150, takeProfit: 2010 },
          { volume: 150, takeProfit: 2020 },
        ],
      }),
    ).rejects.toMatchObject({ details: { code: 'BAD_VOLUME' } });
    expect((await service.state('u1', false, DEMO, null)).orders).toEqual([]);
  });

  it('keeps the parts placed when cTrader refuses a later one, and says which', async () => {
    const { service } = setup();
    await link(service);
    const api = (service as unknown as { deps: { api: FakeTradingApi } }).deps.api;
    const place = api.placeOrder.bind(api);
    let calls = 0;
    api.placeOrder = async (...args) => {
      if (++calls === 2) throw new CTraderError('NOT_ENOUGH_MONEY', 'No money.');
      return place(...args);
    };
    const result = await service.order('u1', false, DEMO, {
      symbolId: 41,
      side: 'buy',
      kind: 'limit',
      volume: 300,
      price: 2000,
      parts: [
        { volume: 100, takeProfit: 2010 },
        { volume: 100, takeProfit: 2020 },
        { volume: 100, takeProfit: 2030 },
      ],
    });
    expect(result.parts).toHaveLength(1);
    expect(result.failed).toEqual({ part: 2, code: 'NOT_ENOUGH_MONEY' });
    expect((await service.state('u1', false, DEMO, null)).orders).toHaveLength(1);
  });

  it('parses only well-formed orders', () => {
    expect(parseOrder({ symbolId: 1, side: 'sell', kind: 'stop', volume: 5, price: 1.2 })).toEqual({
      symbolId: 1,
      side: 'sell',
      kind: 'stop',
      volume: 5,
      price: 1.2,
    });
    for (const bad of [
      null,
      { symbolId: 1, side: 'up', kind: 'market', volume: 5 },
      { symbolId: 1, side: 'buy', kind: 'market', volume: 1.5 },
      { symbolId: 1, side: 'buy', kind: 'iceberg', volume: 5 },
      { symbolId: 1, side: 'buy', kind: 'market', volume: 5, stopLoss: -1 },
      { symbolId: 1, side: 'buy', kind: 'market', volume: 5, takeProfit: 'x' },
      // Partial take profits: 2 to 4 parts with a size and a TP, adding up to the volume.
      {
        symbolId: 1,
        side: 'buy',
        kind: 'market',
        volume: 5,
        parts: [{ volume: 5, takeProfit: 2 }],
      },
      {
        symbolId: 1,
        side: 'buy',
        kind: 'market',
        volume: 5,
        parts: [
          { volume: 2, takeProfit: 2 },
          { volume: 2, takeProfit: 3 },
        ],
      },
      {
        symbolId: 1,
        side: 'buy',
        kind: 'market',
        volume: 4,
        parts: [
          { volume: 2, takeProfit: 2 },
          { volume: 2, takeProfit: null },
        ],
      },
      {
        symbolId: 1,
        side: 'buy',
        kind: 'market',
        volume: 5,
        parts: Array.from({ length: 5 }, (_, i) => ({ volume: 1, takeProfit: 2 + i })),
      },
    ]) {
      expect(() => parseOrder(bad)).toThrow(HttpsError);
    }
  });

  it('keeps the parts of a partial take profit and never takes a comment from the browser', () => {
    expect(
      parseOrder({
        symbolId: 1,
        side: 'buy',
        kind: 'market',
        volume: 4,
        comment: 'INDAB TP 1/2 #abcdef',
        parts: [
          { volume: 3, takeProfit: 1.1 },
          { volume: 1, takeProfit: 1.2 },
        ],
      }),
    ).toEqual({
      symbolId: 1,
      side: 'buy',
      kind: 'market',
      volume: 4,
      parts: [
        { volume: 3, takeProfit: 1.1 },
        { volume: 1, takeProfit: 1.2 },
      ],
    });
  });
});
