import { describe, expect, it, vi } from 'vitest';
import {
  ALERT_TTL_MS,
  type AlertDeps,
  MAX_ACTIVE,
  MAX_ALERTS_PER_USER,
  type PriceAlert,
  alertRoom,
  checkPriceAlerts,
  parseAlertEdit,
  parseNewAlert,
  reached,
} from './alerts.js';
import type { Bar } from './types.js';

const MIN = 60_000;
const T0 = Date.parse('2026-12-15T20:00:00Z');
const bar = (startMs: number, low: number, high: number): Bar => ({
  time: startMs / 1000,
  open: low,
  high,
  low,
  close: high,
});

const alert = (over: Partial<PriceAlert> = {}): PriceAlert => ({
  id: 'a1',
  ownerId: 'u1',
  ctid: 7,
  symbolId: 1,
  symbolName: 'EURUSD',
  price: 1.1,
  direction: 'above',
  createdAt: T0 + 30_000,
  ...over,
});

describe('reached', () => {
  it('goes off when a bar since the alert touched the price, in its direction', () => {
    expect(reached(alert(), [bar(T0, 1.09, 1.0999)])).toBeNull();
    expect(reached(alert(), [bar(T0, 1.09, 1.0999), bar(T0 + MIN, 1.095, 1.1003)])).toBe(1.1003);
    expect(reached(alert({ direction: 'below', price: 1.09 }), [bar(T0 + MIN, 1.0899, 1.1)])).toBe(
      1.0899,
    );
  });

  it("ignores bars that ended before the alert existed", () => {
    expect(reached(alert(), [bar(T0 - MIN, 1.0, 1.2)])).toBeNull();
  });

  it('ignores bars before an alert was dragged to its price', () => {
    const moved = alert({ movedAt: T0 + 5 * MIN + 30_000 });
    expect(reached(moved, [bar(T0 + 2 * MIN, 1.09, 1.2)])).toBeNull();
    expect(reached(moved, [bar(T0 + 5 * MIN, 1.09, 1.2)])).toBe(1.2);
  });
});

describe('checkPriceAlerts', () => {
  function setup(alerts: PriceAlert[], bars: Record<number, Bar[]>) {
    const state = new Map(alerts.map((a) => [a.id, 'active']));
    const deps: AlertDeps = {
      active: async () => alerts,
      expire: vi.fn(async (a: PriceAlert) => {
        state.set(a.id, 'expired');
      }),
      bars: vi.fn(async (_uid: string, _ctid: number, symbolId: number) => {
        if (!bars[symbolId]) throw new Error('not linked');
        return bars[symbolId];
      }),
      trigger: async (a) => {
        if (state.get(a.id) !== 'active') return false;
        state.set(a.id, 'triggered');
        return true;
      },
      notify: vi.fn(async () => undefined),
    };
    return { deps, state };
  }

  it('reads each symbol once and triggers only the alerts the price reached', async () => {
    const alerts = [
      alert({ id: 'a1', price: 1.1 }),
      alert({ id: 'a2', price: 1.2 }),
      alert({ id: 'a3', symbolId: 2, symbolName: 'XAUUSD', price: 2600, direction: 'below' }),
      alert({ id: 'a4', symbolId: 3 }),
    ];
    const { deps, state } = setup(alerts, {
      1: [bar(T0 + MIN, 1.09, 1.15)],
      2: [bar(T0 + MIN, 2590, 2610)],
    });
    const result = await checkPriceAlerts(deps, T0 + 2 * MIN);
    expect(result).toEqual({ checked: 3, triggered: 2, failed: 1, expired: 0 });
    expect(deps.bars).toHaveBeenCalledTimes(3);
    expect([...state]).toEqual([
      ['a1', 'triggered'],
      ['a2', 'active'],
      ['a3', 'triggered'],
      ['a4', 'active'],
    ]);
    expect(deps.notify).toHaveBeenCalledTimes(2);
  });

  it('notifies once even if two runs see the same bar', async () => {
    const { deps } = setup([alert()], { 1: [bar(T0 + MIN, 1.09, 1.15)] });
    await checkPriceAlerts(deps, T0 + 2 * MIN);
    await checkPriceAlerts(deps, T0 + 3 * MIN);
    expect(deps.notify).toHaveBeenCalledTimes(1);
  });

  it('checks at most the cap of alerts per user', async () => {
    const many = Array.from({ length: MAX_ALERTS_PER_USER + 3 }, (_, i) =>
      alert({ id: `a${i}`, price: 9 }),
    );
    const { deps } = setup(many, { 1: [bar(T0 + MIN, 1, 2)] });
    const result = await checkPriceAlerts(deps, T0 + 2 * MIN);
    expect(result.checked).toBe(MAX_ALERTS_PER_USER);
  });
});

describe('alert limits', () => {
  it('drops alerts that waited more than the time to live, without reading their symbol', async () => {
    const old = alert({ id: 'old', createdAt: T0 - ALERT_TTL_MS - MIN });
    const state = new Map([['old', 'active']]);
    const bars = vi.fn(async () => [bar(T0, 1.0, 1.2)]);
    const result = await checkPriceAlerts(
      {
        active: async () => [old],
        expire: async (a) => {
          state.set(a.id, 'expired');
        },
        bars,
        trigger: async () => true,
        notify: async () => undefined,
      },
      T0,
    );
    expect(result).toEqual({ checked: 0, triggered: 0, failed: 0, expired: 1 });
    expect(state.get('old')).toBe('expired');
    expect(bars).not.toHaveBeenCalled();
  });

  it('refuses more alerts for one user or for the academy', () => {
    const mine = Array.from({ length: MAX_ALERTS_PER_USER }, (_, i) => alert({ id: `m${i}` }));
    expect(alertRoom(mine.slice(1), 'u1')).toBeNull();
    expect(alertRoom(mine, 'u1')).toBe('user');
    expect(alertRoom(mine, 'u2')).toBeNull();
    const all = Array.from({ length: MAX_ACTIVE }, (_, i) => alert({ id: `a${i}`, ownerId: `u${i}` }));
    expect(alertRoom(all, 'new')).toBe('total');
  });

  it('checks what the app sends for a new alert', () => {
    const ok = {
      ctid: 7,
      symbolId: 1,
      symbolName: ' EURUSD ',
      price: 1.1,
      direction: 'above',
      label: 'x'.repeat(60),
      source: 'ai',
    };
    expect(parseNewAlert(ok)).toEqual({
      ctid: 7,
      symbolId: 1,
      symbolName: 'EURUSD',
      price: 1.1,
      direction: 'above',
      label: 'x'.repeat(40),
      source: 'ai',
    });
    expect(parseNewAlert({ ...ok, price: 0 })).toBeNull();
    expect(parseNewAlert({ ...ok, ctid: 1.5 })).toBeNull();
    expect(parseNewAlert({ ...ok, direction: 'sideways' })).toBeNull();
    expect(parseNewAlert({ ...ok, symbolName: '' })).toBeNull();
  });

  it('checks what the app sends to change an alert', () => {
    const ok = { id: 'abc123', price: 2650.5, direction: 'below' };
    expect(parseAlertEdit(ok)).toEqual(ok);
    expect(parseAlertEdit({ id: 'abc123', label: ' Rompe ' })).toEqual({ id: 'abc123', label: 'Rompe' });
    expect(parseAlertEdit({ ...ok, label: 'x'.repeat(60) })!.label).toBe('x'.repeat(40));
    expect(parseAlertEdit({ id: 'abc123' })).toBeNull();
    expect(parseAlertEdit({ ...ok, id: '../x' })).toBeNull();
    expect(parseAlertEdit({ ...ok, price: -1 })).toBeNull();
    expect(parseAlertEdit({ ...ok, price: '2650' })).toBeNull();
    expect(parseAlertEdit({ ...ok, direction: 'up' })).toBeNull();
    expect(parseAlertEdit({ id: 'abc123', price: 1 })).toBeNull();
    expect(parseAlertEdit({ ...ok, label: 3 })).toBeNull();
  });
});
