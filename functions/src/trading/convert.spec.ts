import { describe, expect, it } from 'vitest';
import {
  OrderInputError,
  checkOrder,
  groupComment,
  parseGroup,
  relativeDistance,
  roundPrice,
  sideOf,
  toBars,
  liveBar,
  periodNumberOf,
  openingTimes,
  closingLevels,
  toClosedTrade,
  toPendingOrder,
  toPosition,
  toQuote,
} from './convert.js';
import { FAKE_SYMBOLS } from './fake.js';

const gold = FAKE_SYMBOLS[0];
const quote = { bid: 2650, ask: 2650.2, at: 1 };

describe('trading conversions', () => {
  it("turns cTrader's live bar into the forming bar, closing at the bid", () => {
    const raw = { low: 370440000, deltaOpen: 50000, deltaHigh: 315000, volume: 9 };
    // The bar starts with its period (01:45 UTC), even if its first tick came a minute later.
    const at = (minutes: number) => ({ ...raw, utcTimestampInMinutes: minutes });
    expect(liveBar(at(29_000_026), 3706.2, 900)).toEqual({
      time: 29_000_025 * 60 - ((29_000_025 * 60) % 900),
      open: 3704.9,
      high: 3707.55,
      low: 3704.4,
      close: 3706.2,
      volume: 9,
    });
    // A bid past the bar's range stretches it.
    expect(liveBar(at(60), 3710, 60)).toMatchObject({ high: 3710, low: 3704.4, close: 3710 });
    expect(liveBar(at(60), 3700, 60)).toMatchObject({ high: 3707.55, low: 3700, close: 3700 });
    expect(liveBar({ ...raw }, 3700, 60)).toBeNull();
    expect(periodNumberOf(7)).toBe(7);
    expect(periodNumberOf('M15')).toBe(7);
    expect(periodNumberOf(undefined)).toBe(1);
    expect(periodNumberOf('nope')).toBeNull();
  });

  it('turns cTrader bars (low plus deltas, 1/100000) into chart bars, oldest first', () => {
    const bars = toBars([
      {
        low: 265000000,
        deltaOpen: 10000,
        deltaClose: 20000,
        deltaHigh: 30000,
        utcTimestampInMinutes: 20,
        volume: 120,
      },
      {
        low: 264000000,
        deltaOpen: 0,
        deltaClose: 5000,
        deltaHigh: 9000,
        utcTimestampInMinutes: 10,
      },
    ]);
    expect(bars).toEqual([
      { time: 600, open: 2640, high: 2640.09, low: 2640, close: 2640.05 },
      { time: 1200, open: 2650.1, high: 2650.3, low: 2650, close: 2650.2, volume: 120 },
    ]);
  });

  it('reads sides, positions, pending orders and prices', () => {
    expect(sideOf(2)).toBe('sell');
    expect(sideOf('SELL')).toBe('sell');
    expect(sideOf(1)).toBe('buy');
    const trade = { symbolId: 41, volume: 100, tradeSide: 'BUY', openTimestamp: 5 };
    expect(toPosition({ positionId: 9, tradeData: trade, price: 2600, stopLoss: 0 }, 12.5)).toEqual(
      {
        id: 9,
        symbolId: 41,
        side: 'buy',
        volume: 100,
        entry: 2600,
        stopLoss: null,
        takeProfit: null,
        openedAt: 5,
        pnl: 12.5,
      },
    );
    expect(
      toPendingOrder({ orderId: 3, tradeData: trade, orderType: 2, limitPrice: 2500 }),
    ).toMatchObject({ id: 3, kind: 'limit', price: 2500 });
    // The SL/TP order of a position is not a pending order of its own.
    expect(toPendingOrder({ orderId: 4, tradeData: trade, orderType: 4 })).toBeNull();
    expect(toQuote(265000000, 265020000, 7)).toEqual({ bid: 2650, ask: 2650.2, at: 7 });
    expect(toQuote(undefined, 1, 7)).toBeNull();
  });

  it('checks volume steps, entry prices and the side of stops and targets', () => {
    const ok = { symbolId: 41, side: 'buy' as const, kind: 'market' as const, volume: 100 };
    expect(() => checkOrder(ok, gold, quote)).not.toThrow();
    const code = (fn: () => void) => {
      try {
        fn();
      } catch (e) {
        return (e as OrderInputError).code;
      }
      return null;
    };
    expect(code(() => checkOrder({ ...ok, volume: 150 }, gold, quote))).toBe('BAD_VOLUME');
    expect(code(() => checkOrder({ ...ok, volume: 50 }, gold, quote))).toBe('BAD_VOLUME');
    expect(code(() => checkOrder(ok, gold, null))).toBe('NO_QUOTE');
    expect(code(() => checkOrder({ ...ok, stopLoss: 2660 }, gold, quote))).toBe('BAD_STOP_LOSS');
    expect(code(() => checkOrder({ ...ok, takeProfit: 2640 }, gold, quote))).toBe(
      'BAD_TAKE_PROFIT',
    );
    expect(
      code(() =>
        checkOrder({ ...ok, side: 'sell', stopLoss: 2660, takeProfit: 2600 }, gold, quote),
      ),
    ).toBeNull();
    expect(code(() => checkOrder({ ...ok, kind: 'limit' }, gold, quote))).toBe('BAD_PRICE');
    expect(
      code(() => checkOrder({ ...ok, kind: 'limit', price: 2600, stopLoss: 2590 }, gold, null)),
    ).toBeNull();
  });

  it('measures market SL/TP distances in 1/100000 and rounds prices to the digits', () => {
    expect(relativeDistance(2650.2, 2640.2)).toBe(1_000_000);
    expect(roundPrice(1.0812345, 5)).toBe(1.08123);
  });

  it('turns a closing deal into a closed trade and leaves opening deals out', () => {
    const closing = {
      dealId: 9,
      positionId: 5,
      symbolId: 41,
      tradeSide: 'SELL',
      executionTimestamp: 1_700_000_000_000,
      executionPrice: 2655.5,
      dealStatus: 'FILLED',
      closePositionDetail: {
        entryPrice: 2650.25,
        grossProfit: 1050,
        swap: -20,
        commission: -30,
        closedVolume: 200,
        moneyDigits: 2,
      },
    };
    expect(toClosedTrade(closing)).toEqual({
      id: 9,
      positionId: 5,
      symbolId: 41,
      side: 'buy',
      volume: 200,
      entry: 2650.25,
      exit: 2655.5,
      openedAt: null,
      closedAt: 1_700_000_000_000,
      pnl: 10,
      gross: 10.5,
      commission: -0.3,
      swap: -0.2,
    });
    expect(toClosedTrade({ ...closing, closePositionDetail: undefined })).toBeNull();
    expect(toClosedTrade({ ...closing, dealStatus: 'REJECTED' })).toBeNull();
    // The opening deal of each position gives its open time.
    const opening = { ...closing, dealId: 8, executionTimestamp: 1_699_990_000_000 };
    delete (opening as Partial<typeof closing>).closePositionDetail;
    expect(openingTimes([closing, opening])).toEqual(new Map([[5, 1_699_990_000_000]]));
  });

  it('reads the SL and TP a position closed with from its orders (Cris, 2026-12-28)', () => {
    // The opening order set an SL, later moved on the protection order, which also got a TP.
    expect(
      closingLevels([
        { orderType: 1, stopLoss: 2600, utcLastUpdateTimestamp: 1 },
        { orderType: 4, stopLoss: 2610, takeProfit: 2700, utcLastUpdateTimestamp: 5 },
        { orderType: 'STOP_LOSS_TAKE_PROFIT', stopLoss: 2605, utcLastUpdateTimestamp: 3 },
        { orderType: 1, utcLastUpdateTimestamp: 9 },
      ]),
    ).toEqual({ stopLoss: 2610, takeProfit: 2700 });
    // Without a protection order, the order that set them.
    expect(closingLevels([{ orderType: 'MARKET', takeProfit: 2700 }])).toEqual({
      stopLoss: null,
      takeProfit: 2700,
    });
    expect(closingLevels([{ orderType: 1 }])).toEqual({ stopLoss: null, takeProfit: null });
  });

  it('ties the parts of a partial take profit by their cTrader comment (Cris, 2026-12-21)', () => {
    const group = { id: 'a1b2c3d4e5f6', part: 2, count: 4 };
    expect(groupComment(group)).toBe('INDAB TP 2/4 #a1b2c3d4e5f6');
    expect(parseGroup(groupComment(group))).toEqual(group);
    for (const other of [
      undefined,
      '',
      'INDAB',
      'my note',
      'INDAB TP 5/4 #a1b2c3d4e5f6',
      'INDAB TP 1/1 #a1b2c3d4e5f6',
      'INDAB TP 1/5 #a1b2c3d4e5f6',
      'INDAB TP 1/2 #AB',
    ]) {
      expect(parseGroup(other)).toBeUndefined();
    }
    const raw = {
      positionId: 7,
      price: 2650,
      tradeData: { symbolId: 41, volume: 100, tradeSide: 1, comment: groupComment(group) },
    };
    expect(toPosition(raw, 0).group).toEqual(group);
    expect(
      toPosition({ ...raw, tradeData: { ...raw.tradeData, comment: 'hi' } }, 0),
    ).not.toHaveProperty('group');
    expect(
      toPendingOrder({
        orderId: 8,
        orderType: 2,
        limitPrice: 2600,
        tradeData: { symbolId: 41, volume: 100, tradeSide: 1, comment: groupComment(group) },
      })!.group,
    ).toEqual(group);
  });
});
