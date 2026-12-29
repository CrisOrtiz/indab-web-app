import { describe, expect, it, vi } from 'vitest';
import { CTraderError, PayloadType } from '../ctrader/protocol.js';
import {
  BEAT_MS,
  type FundingDeskDeps,
  type FundingEvent,
  FundingDesk,
  RETRY_MS,
  lotsOf,
} from './funding.js';

const ACCOUNT = { ctidTraderAccountId: 7, isLive: true };

/** A pretend cTrader account: positions with their profit, read through `request`. */
function broker() {
  const state = {
    balance: 31400,
    positions: [
      { id: 1, symbolId: 41, side: 1, volume: 100, pnl: 296 },
      { id: 2, symbolId: 9, side: 2, volume: 1_000, pnl: -120 },
    ],
  };
  const asked: number[] = [];
  const request = vi.fn(async (_live: boolean, type: number, payload: Record<string, unknown>) => {
    asked.push(type);
    switch (type) {
      case PayloadType.TraderReq:
        return { trader: { balance: state.balance, moneyDigits: 2 } };
      case PayloadType.ReconcileReq:
        return {
          position: state.positions.map((p) => ({
            positionId: p.id,
            tradeData: { symbolId: p.symbolId, tradeSide: p.side, volume: p.volume },
          })),
        };
      case PayloadType.GetPositionUnrealizedPnlReq:
        return {
          moneyDigits: 2,
          positionUnrealizedPnL: state.positions.map((p) => ({
            positionId: p.id,
            netUnrealizedPnL: p.pnl,
          })),
        };
      case PayloadType.SymbolsListReq:
        return {
          symbol: [
            { symbolId: 41, symbolName: 'XAUUSD' },
            { symbolId: 9, symbolName: 'NAS100' },
          ],
        };
      case PayloadType.SymbolByIdReq:
        return {
          symbol: (payload['symbolId'] as number[]).map((id) => ({
            symbolId: id,
            lotSize: id === 41 ? 10_000 : 100,
          })),
        };
    }
    throw new Error(`unexpected ${type}`);
  });
  return { state, asked, request };
}

function setup(over: Partial<FundingDeskDeps> = {}) {
  const b = broker();
  const timers: { fn: () => void; ms: number }[] = [];
  let now = 1_000;
  const deps: FundingDeskDeps = {
    link: vi.fn(async (uid: string, id: string) =>
      uid === 'u1' && id === 'acc1' ? { account: ACCOUNT, token: 'tok' } : null,
    ),
    authorize: vi.fn(async () => undefined),
    request: b.request as never,
    now: () => now,
    setTimer: (fn, ms) => {
      const t = { fn, ms };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      const i = timers.indexOf(t as never);
      if (i >= 0) timers.splice(i, 1);
    },
    ...over,
  };
  const desk = new FundingDesk(deps);
  /** Runs the next beat waiting. */
  const beat = async () => {
    const t = timers.shift();
    if (!t) throw new Error('no beat scheduled');
    now += t.ms;
    t.fn();
    await vi.waitFor(() => expect(timers.length).toBeGreaterThan(0));
    return t.ms;
  };
  return { desk, deps, b, timers, beat };
}

describe('lotsOf', () => {
  it('turns cTrader volume into lots', () => {
    expect(lotsOf(100, 10_000)).toBe(0.01);
    expect(lotsOf(1_000, 100)).toBe(10);
    expect(lotsOf(5, 0)).toBe(0);
  });
});

describe('FundingDesk', () => {
  it('sends the balance and the open positions with their profit', async () => {
    const { desk, beat, deps } = setup();
    const events: FundingEvent[] = [];
    await desk.watch('u1', 'acc1', (e) => events.push(e));
    expect(await beat()).toBe(0);
    expect(deps.authorize).toHaveBeenCalledWith(ACCOUNT, 'tok');
    expect(events).toEqual([
      {
        kind: 'live',
        live: {
          balance: 314,
          floating: 1.76,
          positions: [
            { id: 1, symbolId: 41, symbol: 'XAUUSD', side: 'buy', lots: 0.01, pnl: 2.96 },
            { id: 2, symbolId: 9, symbol: 'NAS100', side: 'sell', lots: 10, pnl: -1.2 },
          ],
          at: 1_000,
        },
      },
    ]);
  });

  it('reads only the profit each beat and sends only changes', async () => {
    const { desk, beat, b } = setup();
    const events: FundingEvent[] = [];
    await desk.watch('u1', 'acc1', (e) => events.push(e));
    await beat();
    b.asked.length = 0;
    expect(await beat()).toBe(BEAT_MS);
    expect(b.asked).toEqual([PayloadType.GetPositionUnrealizedPnlReq]);
    expect(events).toHaveLength(1);
    b.state.positions[0].pnl = 500;
    await beat();
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ kind: 'live', live: { floating: 3.8 } });
  });

  it('tells when a position closed and reads the balance again', async () => {
    const { desk, beat, b } = setup();
    const events: FundingEvent[] = [];
    await desk.watch('u1', 'acc1', (e) => events.push(e));
    await beat();
    b.state.positions = b.state.positions.slice(1);
    b.state.balance = 31696;
    await beat();
    expect(events.slice(1)).toEqual([
      { kind: 'closed' },
      {
        kind: 'live',
        live: {
          balance: 316.96,
          floating: -1.2,
          positions: [{ id: 2, symbolId: 9, symbol: 'NAS100', side: 'sell', lots: 10, pnl: -1.2 }],
          at: expect.any(Number),
        },
      },
    ]);
  });

  it('shares one tracker per account and stops it with the last watcher', async () => {
    const { desk, beat, timers } = setup();
    const a: FundingEvent[] = [];
    const c: FundingEvent[] = [];
    const stopA = await desk.watch('u1', 'acc1', (e) => a.push(e));
    const stopC = await desk.watch('u1', 'acc1', (e) => c.push(e));
    expect(desk.size).toBe(1);
    await beat();
    expect(a).toHaveLength(1);
    expect(c).toHaveLength(1);
    stopA();
    expect(desk.size).toBe(1);
    stopC();
    expect(desk.size).toBe(0);
    expect(timers).toHaveLength(0);
  });

  it('refuses accounts that are not the user’s or not connected', async () => {
    const { desk } = setup();
    await expect(desk.watch('u2', 'acc1', () => undefined)).rejects.toThrow(CTraderError);
  });

  it('says why a beat failed and tries again later', async () => {
    const { desk, beat, b } = setup();
    const events: FundingEvent[] = [];
    await desk.watch('u1', 'acc1', (e) => events.push(e));
    b.request.mockRejectedValueOnce(new CTraderError('TIMEOUT', 'slow'));
    expect(await beat()).toBe(0);
    expect(events).toEqual([{ kind: 'error', code: 'UNAVAILABLE' }]);
    expect(await beat()).toBe(RETRY_MS);
    expect(events.at(-1)?.kind).toBe('live');
  });

  it('tells the watchers when cTrader signs the account out', async () => {
    const { desk } = setup();
    const events: FundingEvent[] = [];
    await desk.watch('u1', 'acc1', (e) => events.push(e));
    desk.signedOut(7);
    expect(events).toEqual([{ kind: 'error', code: 'NOT_LINKED' }]);
    expect(desk.size).toBe(0);
  });
});
