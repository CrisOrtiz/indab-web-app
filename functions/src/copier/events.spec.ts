import { describe, expect, it } from 'vitest';
import { masterEvent } from './events.js';
import type { MasterPosition } from './types.js';

const names = (id: number) => (id === 41 ? 'XAUUSD' : null);
const open: MasterPosition = {
  positionId: 7,
  symbol: 'XAUUSD',
  side: 'buy',
  volume: 10_000,
  entryPrice: 2600,
  stopLoss: 2590,
  takeProfit: null,
  openedAt: 1_000,
};

describe('master execution events', () => {
  it('reads a fill of a new position as an entry', () => {
    const event = masterEvent(
      {
        executionType: 'ORDER_FILLED',
        position: {
          positionId: 7,
          tradeData: { symbolId: 41, volume: 10_000, tradeSide: 2, openTimestamp: 900 },
          stopLoss: 2610,
        },
        deal: { executionPrice: 2600.5, executionTimestamp: 1_000 },
      },
      new Map(),
      names,
      5_000,
    );
    expect(event).toEqual({
      kind: 'opened',
      position: {
        positionId: 7,
        symbol: 'XAUUSD',
        side: 'sell',
        volume: 10_000,
        entryPrice: 2600.5,
        stopLoss: 2610,
        takeProfit: null,
        openedAt: 1_000,
      },
    });
  });

  it('ignores accepted pending orders and symbols it does not know', () => {
    const known = new Map();
    expect(
      masterEvent({ executionType: 2, position: { positionId: 7 } }, known, names, 0),
    ).toBeNull();
    expect(
      masterEvent(
        {
          executionType: 3,
          position: { positionId: 8, tradeData: { symbolId: 99, volume: 100 }, price: 1 },
        },
        known,
        names,
        0,
      ),
    ).toBeNull();
  });

  it('reads a closing fill as a full or partial close', () => {
    const known = new Map([[7, open]]);
    expect(
      masterEvent(
        {
          executionType: 3,
          order: { closingOrder: true },
          position: { positionId: 7 },
          deal: { closePositionDetail: { closedVolume: 4_000 } },
        },
        known,
        names,
        0,
      ),
    ).toEqual({ kind: 'closed', positionId: 7, closedVolume: 4_000, volumeBefore: 10_000 });
  });

  it('reads a replaced position as an SL/TP change only when a level moved', () => {
    const known = new Map([[7, open]]);
    const moved = masterEvent(
      { executionType: 'ORDER_REPLACED', position: { positionId: 7, stopLoss: 2595 } },
      known,
      names,
      0,
    );
    expect(moved).toEqual({ kind: 'amended', positionId: 7, stopLoss: 2595, takeProfit: null });
    expect(
      masterEvent(
        { executionType: 4, position: { positionId: 7, stopLoss: 2590 } },
        known,
        names,
        0,
      ),
    ).toBeNull();
  });
});
