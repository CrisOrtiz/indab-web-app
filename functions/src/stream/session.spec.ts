import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CTraderError } from '../ctrader/protocol.js';
import type { FundingListener } from './funding.js';
import { AUTH_MS, FLUSH_MS, type Outgoing, type SessionDeps, StreamSession } from './session.js';

const ACCOUNT = { ctidTraderAccountId: 7, isLive: false };

function setup(over: Partial<SessionDeps> = {}) {
  const sent: Outgoing[] = [];
  const hangUp = vi.fn();
  const stop = vi.fn();
  const deps: SessionDeps = {
    verify: vi.fn(async (id: string) => {
      if (id !== 'good') throw new Error('bad');
      return { uid: 'u1' };
    }),
    allowed: vi.fn(async (uid: string) => uid === 'u1'),
    account: vi.fn(async (_uid: string, ctid: number) => (ctid === 7 ? ACCOUNT : null)),
    token: vi.fn(async () => 'tok'),
    authorize: vi.fn(async () => undefined),
    subscribe: vi.fn(async () => ({ stop, last: { bid: 1, ask: 1.1, at: 5 } })),
    ticks: vi.fn(async () => [
      { at: 1_000, bid: 2 },
      { at: 2_000, bid: 3 },
    ]),
    heard: vi.fn(() => [{ at: 6_000, bid: 4 }]),
    now: () => 10_000,
    ...over,
  };
  const session = new StreamSession(deps, (m) => sent.push(m), hangUp);
  const say = (m: object) => session.handle(JSON.stringify(m));
  return { session, sent, hangUp, stop, deps, say };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('StreamSession', () => {
  it('signs in with valid tokens', async () => {
    const { sent, say } = setup();
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    expect(sent).toEqual([{ t: 'ready', at: 10_000 }]);
  });

  it('closes on bad tokens, on anything before auth and after AUTH_MS', async () => {
    const a = setup();
    await a.say({ t: 'auth', idToken: 'nope', appCheck: 'ac' });
    expect(a.sent).toEqual([{ t: 'error', code: 'AUTH' }]);
    expect(a.hangUp).toHaveBeenCalled();

    const b = setup();
    await b.say({ t: 'watch', account: 7, symbolId: 1 });
    expect(b.sent).toEqual([{ t: 'error', code: 'AUTH' }]);

    const c = setup();
    vi.advanceTimersByTime(AUTH_MS);
    expect(c.hangUp).toHaveBeenCalled();
  });

  it('refuses everyone but the allowed user', async () => {
    const { sent, hangUp, say } = setup({ allowed: async () => false });
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    expect(sent).toEqual([{ t: 'error', code: 'FORBIDDEN' }]);
    expect(hangUp).toHaveBeenCalled();
  });

  it('streams only the watched symbol of the own account, batched', async () => {
    const { session, sent, say, deps } = setup();
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    await say({ t: 'watch', account: 7, symbolId: 3 });
    expect(deps.authorize).toHaveBeenCalledWith(ACCOUNT, 'tok');
    expect(sent.slice(1)).toEqual([
      { t: 'watching', s: 3 },
      { t: 'q', s: 3, a: 1.1, p: [1], at: 5 },
    ]);
    session.spot(7, 3, { bid: 2, ask: 2.1, at: 20 });
    session.spot(7, 3, { bid: 2.5, ask: 2.6, at: 21 });
    session.spot(8, 3, { bid: 99, ask: 99, at: 22 }); // another account: never sent
    session.spot(7, 4, { bid: 98, ask: 98, at: 23 }); // another symbol
    vi.advanceTimersByTime(FLUSH_MS);
    expect(sent.at(-1)).toEqual({ t: 'q', s: 3, a: 2.6, p: [2, 2.5], at: 21 });
    const count = sent.length;
    vi.advanceTimersByTime(FLUSH_MS * 3);
    expect(sent.length).toBe(count);
  });

  it('refuses an account the user did not link', async () => {
    const { sent, say, deps } = setup();
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    await say({ t: 'watch', account: 9, symbolId: 3 });
    expect(sent.at(-1)).toEqual({ t: 'error', code: 'NOT_LINKED' });
    expect(deps.subscribe).not.toHaveBeenCalled();
  });

  it('stops the subscription on unwatch, a new watch and close', async () => {
    const { session, say, stop } = setup();
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    await say({ t: 'watch', account: 7, symbolId: 3 });
    await say({ t: 'watch', account: 7, symbolId: 4 });
    expect(stop).toHaveBeenCalledTimes(1);
    await say({ t: 'unwatch' });
    expect(stop).toHaveBeenCalledTimes(2);
    await say({ t: 'watch', account: 7, symbolId: 4 });
    session.close();
    expect(stop).toHaveBeenCalledTimes(3);
  });

  it('builds seconds candles from history and live ticks', async () => {
    const { sent, say, deps } = setup();
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    await say({ t: 'history', id: 1, account: 7, symbolId: 3, seconds: 5, minutes: 999 });
    expect(deps.ticks).toHaveBeenCalledWith(ACCOUNT, 3, 10_000 - 120 * 60_000, 10_000);
    expect(sent.at(-1)).toEqual({
      t: 'history',
      id: 1,
      bars: [
        { time: 0, open: 2, high: 3, low: 2, close: 3, volume: 2 },
        { time: 5, open: 4, high: 4, low: 4, close: 4, volume: 1 },
      ],
    });
    await say({ t: 'history', id: 3, account: 7, symbolId: 3, seconds: 1 });
    expect(sent.at(-1)).toMatchObject({ t: 'history', id: 3 });
    await say({ t: 'history', id: 2, account: 7, symbolId: 3, seconds: 7 });
    expect(sent.at(-1)).toEqual({ t: 'error', code: 'BAD', id: 2 });
  });

  it('answers cTrader trouble with a short code', async () => {
    const { sent, say } = setup({
      subscribe: async () => {
        throw new CTraderError('TIMEOUT', 'slow');
      },
    });
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    await say({ t: 'watch', account: 7, symbolId: 3 });
    expect(sent.at(-1)).toEqual({ t: 'error', code: 'UNAVAILABLE' });
  });

  it('limits how fast a browser may send', async () => {
    const { sent, say } = setup();
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    for (let i = 0; i < 40; i++) await say({ t: 'ping' });
    expect(sent.filter((m) => m.code === 'TOO_FAST').length).toBeGreaterThan(0);
  });

  it('tells the browser when cTrader signs the watched account out', async () => {
    const { session, sent, say, stop } = setup();
    await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
    await say({ t: 'watch', account: 7, symbolId: 3 });
    session.signedOut(7);
    expect(stop).toHaveBeenCalled();
    expect(sent.at(-1)).toEqual({ t: 'error', code: 'NOT_LINKED' });
  });

  describe('Fondeos in real time', () => {
    const live = {
      balance: 314,
      floating: 1.76,
      positions: [
        { id: 1, symbolId: 41, symbol: 'XAUUSD', side: 'buy' as const, lots: 0.01, pnl: 1.76 },
      ],
      at: 50,
    };

    function funding(over: Partial<SessionDeps> = {}) {
      const listeners = new Map<string, FundingListener>();
      const stops = new Map<string, ReturnType<typeof vi.fn>>();
      const ctx = setup({
        allowed: async () => false,
        fundingAllowed: async () => true,
        watchFunding: vi.fn(async (_uid: string, id: string, listener: FundingListener) => {
          if (id === 'other') throw new CTraderError('NOT_LINKED', 'no');
          listeners.set(id, listener);
          const stop = vi.fn();
          stops.set(id, stop);
          return stop;
        }),
        ...over,
      });
      return { ...ctx, listeners, stops };
    }

    it('opens for Fondeos alone and refuses the prices then', async () => {
      const { sent, say, hangUp } = funding();
      await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
      expect(sent).toEqual([{ t: 'ready', at: 10_000 }]);
      await say({ t: 'watch', account: 7, symbolId: 3 });
      expect(sent.at(-1)).toEqual({ t: 'error', code: 'FORBIDDEN' });
      expect(hangUp).not.toHaveBeenCalled();
    });

    it('follows the accounts asked for and sends what cTrader says', async () => {
      const { sent, say, listeners, stops } = funding();
      await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
      await say({ t: 'funding', accounts: ['a1', 'a2', 'other'] });
      expect(sent.at(-1)).toEqual({ t: 'f-error', id: 'other', code: 'NOT_LINKED' });
      listeners.get('a1')!({ kind: 'live', live });
      expect(sent.at(-1)).toEqual({
        t: 'f',
        id: 'a1',
        b: 314,
        fl: 1.76,
        ps: [{ i: 1, si: 41, s: 'XAUUSD', d: 'buy', l: 0.01, p: 1.76 }],
        at: 50,
      });
      listeners.get('a2')!({ kind: 'closed' });
      expect(sent.at(-1)).toEqual({ t: 'f-closed', id: 'a2' });

      // A new list replaces the old one.
      await say({ t: 'funding', accounts: ['a2'] });
      expect(stops.get('a1')).toHaveBeenCalled();
      expect(stops.get('a2')).not.toHaveBeenCalled();
      await say({ t: 'funding', accounts: [] });
      expect(stops.get('a2')).toHaveBeenCalled();
    });

    it('refuses bad lists and people without the feature', async () => {
      const a = funding();
      await a.say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
      await a.say({ t: 'funding', accounts: ['../x'] });
      expect(a.sent.at(-1)).toEqual({ t: 'error', code: 'BAD' });
      await a.say({ t: 'funding', accounts: Array.from({ length: 11 }, (_, i) => `a${i}`) });
      expect(a.sent.at(-1)).toEqual({ t: 'error', code: 'BAD' });

      const b = funding({ allowed: async () => true, fundingAllowed: async () => false });
      await b.say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
      await b.say({ t: 'funding', accounts: ['a1'] });
      expect(b.sent.at(-1)).toEqual({ t: 'error', code: 'FORBIDDEN' });
    });

    it('stops every account when the browser goes', async () => {
      const { session, say, stops } = funding();
      await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
      await say({ t: 'funding', accounts: ['a1', 'a2'] });
      session.close();
      expect(stops.get('a1')).toHaveBeenCalled();
      expect(stops.get('a2')).toHaveBeenCalled();
    });
  });

  describe('Operar accounts for the shortcut list', () => {
    it('follows the own Operar accounts with the prices feature only', async () => {
      const listeners = new Map<number, FundingListener>();
      const stops = new Map<number, ReturnType<typeof vi.fn>>();
      const { sent, say } = setup({
        watchTrades: vi.fn(async (_uid: string, a: number, listener: FundingListener) => {
          if (a === 9) throw new CTraderError('NOT_LINKED', 'no');
          listeners.set(a, listener);
          const stop = vi.fn();
          stops.set(a, stop);
          return stop;
        }),
      });
      await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
      await say({ t: 'trades', accounts: [7, 9] });
      expect(sent.at(-1)).toEqual({ t: 'o-error', a: 9, code: 'NOT_LINKED' });
      listeners.get(7)!({
        kind: 'live',
        live: {
          balance: 100,
          floating: -2,
          positions: [{ id: 3, symbolId: 41, symbol: 'XAUUSD', side: 'sell', lots: 1, pnl: -2 }],
          at: 9,
        },
      });
      expect(sent.at(-1)).toEqual({
        t: 'o',
        a: 7,
        b: 100,
        fl: -2,
        ps: [{ i: 3, si: 41, s: 'XAUUSD', d: 'sell', l: 1, p: -2 }],
        at: 9,
      });
      await say({ t: 'trades', accounts: [] });
      expect(stops.get(7)).toHaveBeenCalled();
      await say({ t: 'trades', accounts: ['x'] });
      expect(sent.at(-1)).toEqual({ t: 'error', code: 'BAD' });
    });

    it('refuses people without the prices feature', async () => {
      const { sent, say } = setup({
        allowed: async () => false,
        fundingAllowed: async () => true,
        watchTrades: vi.fn(),
      });
      await say({ t: 'auth', idToken: 'good', appCheck: 'ac' });
      await say({ t: 'trades', accounts: [7] });
      expect(sent.at(-1)).toEqual({ t: 'error', code: 'FORBIDDEN' });
    });
  });
});
