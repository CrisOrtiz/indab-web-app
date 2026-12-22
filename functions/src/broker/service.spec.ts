import { describe, expect, it, vi } from 'vitest';
import { HttpsError } from 'firebase-functions/v2/https';
import { decrypt, encrypt } from '../crypto.js';
import { FakeCTraderApi, fakeFetch } from '../ctrader/fake.js';
import { CTraderError } from '../ctrader/protocol.js';
import { brokerErrorKind } from './service.js';
import { BrokerService, EQUITY_GAP_MS, MANUAL_SYNC_GAP_MS, REDIRECT_URIS } from './service.js';
import { MemoryStore } from './store.js';

const NOW = Date.parse('2026-12-07T16:00:00Z');
const REDIRECT = REDIRECT_URIS[0];
const DAY = 24 * 60 * 60 * 1000;

function setup(options: { now?: () => number; fetcher?: typeof fetch } = {}) {
  const store = new MemoryStore();
  const now = options.now ?? (() => NOW);
  const api = new FakeCTraderApi(now);
  const service = new BrokerService({
    store,
    api,
    app: () => ({ clientId: 'cid', clientSecret: 'csecret' }),
    keys: () => ({ current: 'token-key', previous: ['csecret'] }),
    fetcher: options.fetcher ?? fakeFetch,
    now,
  });
  store.docs.set('users/u1', { role: 'student' });
  store.docs.set('enrollments/u1', { funding: true });
  store.docs.set('users/u1/fundingAccounts/acc1', {
    ownerId: 'u1',
    startDate: '2026-11-01',
    days: {
      '2026-12-05': {
        balance: 1,
        moves: [{ type: 'contribution', amount: 10000, sourceId: 's1' }],
      },
      '2026-12-06': { balance: 1, note: 'mine' },
    },
  });
  return { store, api, service };
}

async function link(service: BrokerService, store: MemoryStore) {
  const url = new URL(await service.start('u1', REDIRECT));
  const state = url.searchParams.get('state')!;
  const accounts = await service.complete('u1', 'code', state);
  return { url, accounts, tokens: store.docs.get('brokerTokens/u1')! };
}

describe('BrokerService', () => {
  it('only lets users with funding access (or admins) in', async () => {
    const { store, service } = setup();
    await expect(service.assertFunding('u1', true)).resolves.toBeUndefined();
    await expect(service.assertFunding('u1', false)).rejects.toThrow(HttpsError);
    store.docs.set('enrollments/u1', { funding: false });
    await expect(service.assertFunding('u1', true)).rejects.toThrow(HttpsError);
    store.docs.set('users/u1', { role: 'admin' });
    await expect(service.assertFunding('u1', false)).resolves.toBeUndefined();
  });

  it('links with a one-time state and keeps tokens encrypted, server-side only', async () => {
    const { store, service } = setup();
    await expect(service.start('u1', 'https://evil.example/cb')).rejects.toThrow(HttpsError);
    const { url, accounts, tokens } = await link(service, store);
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
    expect(accounts.map((a) => a.ctidTraderAccountId)).toEqual([1001, 1002]);
    expect(tokens['pending']).toBeNull();
    expect(String(tokens['access'])).not.toContain('fake-access');
    expect(decrypt(String(tokens['access']), 'token-key')).toBe('fake-access');
    expect(store.docs.get('users/u1/brokerLinks/ctrader')).toMatchObject({
      accounts: [
        {
          ctidTraderAccountId: 1001,
          isLive: false,
          traderLogin: 5550001,
          brokerName: 'Pepperstone',
        },
        expect.anything(),
      ],
    });
    // The state works once.
    await expect(service.complete('u1', 'code', url.searchParams.get('state'))).rejects.toThrow(
      HttpsError,
    );
  });

  it('refuses an expired or wrong state', async () => {
    let now = NOW;
    const { service } = setup({ now: () => now });
    const state = new URL(await service.start('u1', REDIRECT)).searchParams.get('state');
    await expect(service.complete('u1', 'code', 'other')).rejects.toThrow(HttpsError);
    now += 11 * 60 * 1000;
    await expect(service.complete('u1', 'code', state)).rejects.toThrow(HttpsError);
  });

  it('attaches an account, syncs each day close and keeps the student notes and money types', async () => {
    const { store, service } = setup();
    await link(service, store);
    await expect(service.attach('u1', 'acc1', 9999, 'America/La_Paz')).rejects.toThrow(HttpsError);
    const broker = await service.attach('u1', 'acc1', 1002, 'America/La_Paz');
    expect(broker).toMatchObject({
      ctidTraderAccountId: 1002,
      isLive: true,
      syncedAt: NOW,
      error: null,
    });
    // Later syncs only add cTrader's days; the user's notes and what they said cTrader's money
    // was for stay, but a move for money cTrader never saw goes.
    store.docs.get('users/u1/fundingAccounts/acc1')!['days'] = {
      '2026-12-05': {
        balance: 1,
        moves: [{ type: 'contribution', amount: 10000, sourceId: 's1', opening: true }],
      },
      '2026-12-06': { balance: 1, note: 'mine', moves: [{ type: 'profit', amount: 5 }] },
    };
    await service.syncAll();
    const account = store.docs.get('users/u1/fundingAccounts/acc1') as {
      days: Record<string, unknown>;
    };
    expect(account.days).toEqual({
      // The opening deposit is the size, also when a later sync reads that day again; its flow
      // stays so the owner can say whose capital it was.
      '2026-12-05': {
        balance: 10000,
        flows: [{ kind: 'deposit', amount: 10000, time: NOW - 2 * DAY, opening: true }],
        moves: [{ type: 'contribution', amount: 10000, sourceId: 's1', opening: true }],
      },
      '2026-12-06': {
        balance: 10100,
        note: 'mine',
        // The day's closed trades, for its summary in the calendar.
        trades: {
          count: 1,
          wins: 1,
          losses: 0,
          net: 100,
          gross: 100,
          swap: 0,
          costs: 0,
          best: { symbol: 'XAUUSD', side: 'buy', net: 100, time: NOW - DAY },
          worst: null,
          symbols: [{ symbol: 'XAUUSD', trades: 1, net: 100 }],
          moreSymbols: 0,
          first: NOW - DAY,
          last: NOW - DAY,
        },
      },
      '2026-12-07': { balance: 10250 },
    });
    expect(store.docs.get('brokerTokens/u1')!['attached']).toEqual({ acc1: 1002 });
  });

  it('replaces what was typed by hand when an account is first connected (Cris, 2026-12-08)', async () => {
    const { store, service } = setup();
    store.docs.set('users/u1/fundingAccounts/acc1', {
      ownerId: 'u1',
      startDate: '2026-11-01',
      size: 5000,
      days: {
        '2026-11-10': { balance: 5100 },
        '2026-11-20': { balance: 5200, note: 'before it opened' },
        '2026-12-05': {
          balance: 1,
          deposit: 10000,
          moves: [{ type: 'contribution', amount: 10000, sourceId: 's1' }],
        },
        '2026-12-06': { balance: 1, note: 'mine' },
      },
    });
    await link(service, store);
    await service.attach('u1', 'acc1', 1002, 'America/La_Paz');
    // cTrader's account opened on the 5th with 10,000: that is the size and the start; the typed
    // days before it go, and the opening deposit (and its typed move) is no deposit.
    expect(store.docs.get('users/u1/fundingAccounts/acc1')).toMatchObject({
      size: 10000,
      startDate: '2026-12-05',
      days: {
        '2026-12-05': { balance: 10000 },
        '2026-12-06': { balance: 10100, note: 'mine' },
        '2026-12-07': { balance: 10250 },
      },
    });
    const days = store.docs.get('users/u1/fundingAccounts/acc1')!['days'] as object;
    expect(Object.keys(days)).toEqual(['2026-12-05', '2026-12-06', '2026-12-07']);
  });

  it('keeps a noted day without trades, at the balance cTrader had then', async () => {
    const { store, service, api } = setup();
    store.docs.set('users/u1/fundingAccounts/acc1', {
      ownerId: 'u1',
      startDate: '2026-12-01',
      size: 1,
      days: {
        '2026-12-02': { balance: 7, note: 'no trades today' },
        '2026-12-03': { balance: 8 },
      },
    });
    const day = 24 * 60 * 60 * 1000;
    vi.spyOn(api, 'history').mockResolvedValue({
      trader: { ctidTraderAccountId: 1002, balance: 1050000, moneyDigits: 2 },
      deals: [
        {
          dealId: 1,
          executionTimestamp: NOW - day,
          closePositionDetail: { balance: 1050000, grossProfit: 50000, moneyDigits: 2 },
        },
      ],
      cashFlows: [],
    });
    await link(service, store);
    await service.attach('u1', 'acc1', 1002, 'UTC');
    expect(store.docs.get('users/u1/fundingAccounts/acc1')).toMatchObject({
      size: 10000,
      startDate: '2026-12-01',
      days: {
        '2026-12-02': { balance: 10000, note: 'no trades today' },
        '2026-12-06': { balance: 10500 },
        '2026-12-07': { balance: 10500 },
      },
    });
    const days = store.docs.get('users/u1/fundingAccounts/acc1')!['days'] as object;
    expect(Object.keys(days)).toEqual(['2026-12-02', '2026-12-06', '2026-12-07']);
  });

  it('adds the trade summaries once to an account synced before them, balances kept', async () => {
    const { store, service, api } = setup();
    await link(service, store);
    await service.attach('u1', 'acc1', 1002, 'UTC');
    const path = 'users/u1/fundingAccounts/acc1';
    const doc = store.docs.get(path)!;
    expect(doc['broker']).toMatchObject({ tradesSince: '2026-12-05' });
    // As synced before this change: no summaries, no tradesSince, a day typed long ago.
    delete (doc['broker'] as Record<string, unknown>)['tradesSince'];
    doc['startDate'] = '2026-11-01';
    doc['days'] = { '2026-11-20': { balance: 9000, note: 'typed' } };
    const history = vi.spyOn(api, 'history').mockResolvedValue({
      trader: { ctidTraderAccountId: 1002, balance: 1025000, moneyDigits: 2 },
      deals: [
        {
          dealId: 7,
          executionTimestamp: Date.parse('2026-11-20T15:00:00Z'),
          symbolId: 1,
          tradeSide: 1,
          closePositionDetail: {
            balance: 905000,
            grossProfit: -2000,
            commission: -300,
            moneyDigits: 2,
          },
        },
      ],
      cashFlows: [],
      symbols: { 1: 'EURUSD' },
    });
    await service.syncAll();
    // It read back to the account's start (up to a year), not just the last days.
    expect(history.mock.calls[0][2]).toBe(Date.parse('2026-10-31T00:00:00Z'));
    const days = store.docs.get(path)!['days'] as Record<string, Record<string, unknown>>;
    expect(days['2026-11-20']).toMatchObject({
      balance: 9000,
      note: 'typed',
      trades: {
        count: 1,
        losses: 1,
        net: -23,
        costs: -3,
        worst: { symbol: 'EURUSD', side: 'sell', net: -23 },
      },
    });
    expect(store.docs.get(path)!['broker']).toMatchObject({ tradesSince: '2026-11-01' });
    // The next sync reads only the last days again.
    await service.syncAll();
    expect(history.mock.calls[1][2]).toBeGreaterThan(NOW - 5 * DAY);
  });

  it('adds each deposit and withdrawal once to the days of an account synced before them', async () => {
    const { store, service, api } = setup();
    await link(service, store);
    await service.attach('u1', 'acc1', 1002, 'UTC');
    const path = 'users/u1/fundingAccounts/acc1';
    const doc = store.docs.get(path)!;
    expect(doc['broker']).toMatchObject({ flowsSince: '2026-12-05' });
    // As synced before this change: totals only, and moves typed by hand.
    delete (doc['broker'] as Record<string, unknown>)['flowsSince'];
    doc['startDate'] = '2026-11-01';
    doc['days'] = {
      '2026-11-01': {
        balance: 10000,
        moves: [{ type: 'contribution', amount: 10000, sourceId: 's1' }],
      },
      '2026-11-20': {
        balance: 9500,
        withdrawal: 500,
        moves: [
          { type: 'payout', amount: 500, sourceId: 's1' },
          { type: 'own', amount: 300 },
        ],
      },
    };
    vi.spyOn(api, 'history').mockResolvedValue({
      trader: { ctidTraderAccountId: 1002, balance: 950000, moneyDigits: 2 },
      deals: [],
      cashFlows: [
        {
          operationType: 0,
          balance: 1000000,
          delta: 1000000,
          changeBalanceTimestamp: Date.parse('2026-11-01T12:00:00Z'),
          moneyDigits: 2,
        },
        {
          operationType: 1,
          balance: 950000,
          delta: -50000,
          changeBalanceTimestamp: Date.parse('2026-11-20T15:00:00Z'),
          moneyDigits: 2,
        },
      ],
      symbols: {},
    });
    await service.syncAll();
    const days = store.docs.get(path)!['days'] as Record<string, Record<string, unknown>>;
    // The opening deposit is marked, and the hand-typed contribution now categorizes it.
    expect(days['2026-11-01']).toEqual({
      balance: 10000,
      flows: [
        {
          kind: 'deposit',
          amount: 10000,
          time: Date.parse('2026-11-01T12:00:00Z'),
          opening: true,
        },
      ],
      moves: [{ type: 'contribution', amount: 10000, sourceId: 's1', opening: true }],
    });
    // A deposit cTrader never saw goes; totals stay as they were.
    expect(days['2026-11-20']).toEqual({
      balance: 9500,
      withdrawal: 500,
      flows: [{ kind: 'withdrawal', amount: 500, time: Date.parse('2026-11-20T15:00:00Z') }],
      moves: [{ type: 'payout', amount: 500, sourceId: 's1' }],
    });
    expect(store.docs.get(path)!['broker']).toMatchObject({ flowsSince: '2026-11-01' });
  });

  it('previews a linked account for the new-account form', async () => {
    const { store, service } = setup();
    await expect(service.preview('u1', 1002, 'UTC')).rejects.toThrow(HttpsError);
    await link(service, store);
    await expect(service.preview('u1', 1002, 'America/La_Paz')).resolves.toEqual({
      balance: 10250,
      openedOn: '2026-12-05',
    });
    await expect(service.preview('u1', 1001, 'UTC')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('takes size and start from cTrader for an account created from it', async () => {
    const { store, service } = setup();
    store.docs.set('users/u1/fundingAccounts/new1', {
      ownerId: 'u1',
      startDate: '2025-01-01',
      size: 10250,
      days: {},
    });
    await link(service, store);
    await service.attach('u1', 'new1', 1002, 'America/La_Paz', true);
    // Opened on the 5th with a 10,000 deposit: that is the size, not a deposit.
    expect(store.docs.get('users/u1/fundingAccounts/new1')).toMatchObject({
      size: 10000,
      startDate: '2026-12-05',
      days: {
        '2026-12-05': { balance: 10000 },
        '2026-12-06': { balance: 10100 },
        '2026-12-07': { balance: 10250 },
      },
    });
  });

  it('lets only admins connect demo accounts (Cris, 2026-12-07)', async () => {
    const { store, service } = setup();
    await link(service, store);
    await expect(service.attach('u1', 'acc1', 1001, 'UTC')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(store.docs.get('users/u1/fundingAccounts/acc1')!['broker']).toBeUndefined();
    store.docs.set('users/u1', { role: 'admin' });
    await expect(service.attach('u1', 'acc1', 1001, 'UTC')).resolves.toMatchObject({
      isLive: false,
    });
  });

  it('spaces out manual syncs but not the daily job', async () => {
    let now = NOW;
    const { store, service } = setup({ now: () => now });
    await link(service, store);
    await service.attach('u1', 'acc1', 1002, 'UTC');
    await expect(service.sync('u1', 'acc1', { manual: true })).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    await expect(service.syncAll()).resolves.toEqual({ synced: 1, failed: 0 });
    now += MANUAL_SYNC_GAP_MS + 1;
    await expect(service.sync('u1', 'acc1', { manual: true })).resolves.toMatchObject({
      syncedAt: now,
    });
  });

  it('tells the daily job which accounts synced, and a failing notice changes nothing', async () => {
    const { store, service } = setup();
    await link(service, store);
    await service.attach('u1', 'acc1', 1002, 'UTC');
    const seen: string[] = [];
    await expect(
      service.syncAll(async (uid, accountId) => {
        seen.push(`${uid}/${accountId}`);
        throw new Error('push down');
      }),
    ).resolves.toEqual({ synced: 1, failed: 0 });
    expect(seen).toEqual(['u1/acc1']);
  });

  it('reads open positions live, at most twice a minute, writing nothing', async () => {
    let now = NOW;
    const { store, service, api } = setup({ now: () => now });
    await link(service, store);
    await expect(service.equity('u1', 'acc1')).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    await expect(service.equity('u1', '../x')).rejects.toMatchObject({ code: 'invalid-argument' });
    await service.attach('u1', 'acc1', 1002, 'UTC');
    const before = JSON.stringify(store.docs.get('users/u1/fundingAccounts/acc1'));
    const read = vi.spyOn(api, 'equity');
    const live = { balance: 10250, floating: -120.5, positions: 1, time: NOW };
    await expect(service.equity('u1', 'acc1')).resolves.toEqual(live);
    now += EQUITY_GAP_MS - 1;
    await expect(service.equity('u1', 'acc1')).resolves.toEqual(live);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][1]).toEqual({ ctidTraderAccountId: 1002, isLive: true });
    now += 2;
    read.mockRejectedValueOnce(new Error('boom'));
    await expect(service.equity('u1', 'acc1')).rejects.toMatchObject({
      code: 'unavailable',
      message: 'failed',
    });
    expect(JSON.stringify(store.docs.get('users/u1/fundingAccounts/acc1'))).toBe(before);
  });

  it('records a cTrader failure on the account for the student to see', async () => {
    const { store, service, api } = setup();
    await link(service, store);
    vi.spyOn(api, 'history').mockRejectedValue(new Error('boom'));
    await expect(service.attach('u1', 'acc1', 1002, 'UTC')).rejects.toMatchObject({
      code: 'unavailable',
    });
    const account = store.docs.get('users/u1/fundingAccounts/acc1') as {
      broker: { error: string };
    };
    expect(account.broker.error).toBe('failed');
  });

  it('stores a plain kind, never cTrader codes, when cTrader cannot reach the broker', async () => {
    const { store, service, api } = setup();
    await link(service, store);
    vi.spyOn(api, 'history').mockRejectedValue(
      new CTraderError('CANT_ROUTE_REQUEST', 'Cannot route request'),
    );
    await expect(service.attach('u1', 'acc1', 1002, 'UTC')).rejects.toMatchObject({
      code: 'unavailable',
      message: 'unreachable',
    });
    const account = store.docs.get('users/u1/fundingAccounts/acc1') as {
      broker: { error: string };
    };
    expect(account.broker.error).toBe('unreachable');
  });

  it('re-seals tokens from the old key (cTrader secret) with BROKER_TOKEN_KEY on use', async () => {
    const { store, service } = setup();
    await link(service, store);
    const doc = store.docs.get('brokerTokens/u1')!;
    // As saved before BROKER_TOKEN_KEY existed.
    doc['access'] = encrypt('fake-access', 'csecret');
    doc['refresh'] = encrypt('fake-refresh', 'csecret');
    await service.preview('u1', 1002, 'UTC');
    const after = store.docs.get('brokerTokens/u1')!;
    expect(decrypt(String(after['access']), 'token-key')).toBe('fake-access');
    expect(decrypt(String(after['refresh']), 'token-key')).toBe('fake-refresh');
    expect(after['expiresAt']).toBe(doc['expiresAt']);
  });

  it('re-seals every link in the daily job, even one with no funded account', async () => {
    const { store, service } = setup();
    await link(service, store);
    const doc = store.docs.get('brokerTokens/u1')!;
    doc['access'] = encrypt('fake-access', 'csecret');
    doc['refresh'] = encrypt('fake-refresh', 'csecret');
    await service.syncAll();
    const after = store.docs.get('brokerTokens/u1')!;
    expect(decrypt(String(after['access']), 'token-key')).toBe('fake-access');
    expect(decrypt(String(after['refresh']), 'token-key')).toBe('fake-refresh');
  });

  it('refreshes the access token when it is about to expire', async () => {
    let now = NOW;
    const fetcher = vi.fn(fakeFetch);
    const { store, service } = setup({ now: () => now, fetcher });
    await link(service, store);
    await service.attach('u1', 'acc1', 1002, 'UTC');
    expect(fetcher).toHaveBeenCalledTimes(1);
    now += 30 * 24 * 60 * 60 * 1000; // a month later the token is close to expiring
    await service.sync('u1', 'acc1', { manual: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(new URL(String(fetcher.mock.calls[1][0])).searchParams.get('grant_type')).toBe(
      'refresh_token',
    );
  });

  it('detaches one account or unlinks everything, keeping the days', async () => {
    const { store, service } = setup();
    store.docs.set('users/u1/fundingAccounts/acc2', {
      ownerId: 'u1',
      startDate: '2026-11-01',
      days: {},
    });
    // An admin, so the demo account can be connected too.
    store.docs.set('users/u1', { role: 'admin' });
    await link(service, store);
    await service.attach('u1', 'acc1', 1001, 'UTC');
    await service.attach('u1', 'acc2', 1002, 'UTC');
    await service.detach('u1', 'acc2');
    expect(store.docs.get('users/u1/fundingAccounts/acc2')!['broker']).toBeUndefined();
    expect(store.docs.get('brokerTokens/u1')!['attached']).toEqual({ acc1: 1001 });

    await service.unlink('u1');
    const acc1 = store.docs.get('users/u1/fundingAccounts/acc1')!;
    expect(acc1['broker']).toBeUndefined();
    expect(Object.keys(acc1['days'] as object).length).toBeGreaterThan(0);
    expect(store.docs.has('brokerTokens/u1')).toBe(false);
    expect(store.docs.has('users/u1/brokerLinks/ctrader')).toBe(false);
  });

  it('sorts cTrader failures into kinds the page can word', () => {
    expect(brokerErrorKind(new CTraderError('CANT_ROUTE_REQUEST', 'x'))).toBe('unreachable');
    expect(brokerErrorKind(new CTraderError('TIMEOUT', 'x'))).toBe('unreachable');
    expect(brokerErrorKind(new CTraderError('CH_ACCESS_TOKEN_INVALID', 'x'))).toBe('access');
    expect(brokerErrorKind(new CTraderError('NOT_LINKED', 'x'))).toBe('access');
    expect(brokerErrorKind(new CTraderError('INVALID_REQUEST', 'x'))).toBe('failed');
    expect(brokerErrorKind(new Error('boom'))).toBe('failed');
  });
});
