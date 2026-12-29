import type { TradeSymbol } from '../../core/models/broker-trading';
import {
  riskLots,
  riskStop,
  chartTrades,
  lotStep,
  lotsToVolume,
  ticketProblem,
  positionProblem,
  chartTradeProblem,
  volumeToLots,
  barsToSync,
  syncShortfall,
  mergeBars,
  newerQuote,
  nextCalendarBar,
  withQuote,
  barCloseTime,
  bookRows,
  defaultShares,
  partsProblem,
  siblings,
  splitVolume,
  spreadTargets,
  historyFees,
} from './trade-logic';

const gold: TradeSymbol = {
  id: 41,
  name: 'XAUUSD',
  description: '',
  digits: 2,
  pipPosition: 1,
  lotSize: 10_000,
  minVolume: 100,
  maxVolume: 1_000_000,
  stepVolume: 100,
};

describe('trade logic', () => {
  it('turns lots into cTrader volume on the symbol step and limits, and back', () => {
    expect(lotsToVolume(0.01, gold)).toBe(100);
    expect(lotsToVolume(0.015, gold)).toBe(200);
    expect(lotsToVolume(0.001, gold)).toBe(100);
    expect(lotsToVolume(500, gold)).toBe(1_000_000);
    expect(lotsToVolume(0, gold)).toBe(0);
    expect(volumeToLots(2500, gold)).toBe(0.25);
    expect(lotStep(gold)).toBe(0.01);
  });

  it('moves the last bar with the price and opens a new one when its period starts', () => {
    const bars = [{ time: 600, open: 10, high: 12, low: 9, close: 11 }];
    expect(withQuote(bars, null, 60)).toBe(bars);
    expect(withQuote(bars, { bid: 13, ask: 13.1, at: 630_000 }, 60)).toEqual([
      { time: 600, open: 10, high: 13, low: 9, close: 13 },
    ]);
    expect(withQuote(bars, { bid: 8, ask: 8.1, at: 660_000 }, 60)).toEqual([
      bars[0],
      { time: 660, open: 11, high: 11, low: 8, close: 8 },
    ]);
    // An older price than the last bar changes nothing.
    expect(withQuote(bars, { bid: 1, ask: 1, at: 1000 }, 60)).toBe(bars);
  });

  it("tells when the forming bar closes, by its size or the calendar's next week or month", () => {
    const start = Date.UTC(2026, 11, 16, 13, 5) / 1000;
    expect(barCloseTime(start, 300)).toBe(start + 300);
    expect(barCloseTime(start, 86_400)).toBe(start + 86_400);
    const sunday = Date.UTC(2026, 11, 13, 22) / 1000;
    expect(barCloseTime(sunday, 604_800)).toBe(sunday + 604_800);
    expect(barCloseTime(Date.UTC(2026, 11, 1) / 1000, 2_592_000)).toBe(Date.UTC(2027, 0, 1) / 1000);
  });

  it('starts week and month bars on the calendar, keeping the broker offset', () => {
    const week = 604_800;
    const month = 2_592_000;
    // Sunday 22:00 UTC weeks.
    const sunday = Date.UTC(2026, 11, 13, 22) / 1000;
    expect(nextCalendarBar(sunday, week)).toBe(sunday + week);
    // Months from midnight UTC, and from 22:00 UTC the day before (a broker's midnight).
    expect(nextCalendarBar(Date.UTC(2026, 0, 1) / 1000, month)).toBe(Date.UTC(2026, 1, 1) / 1000);
    expect(nextCalendarBar(Date.UTC(2026, 1, 1) / 1000, month)).toBe(Date.UTC(2026, 2, 1) / 1000);
    expect(nextCalendarBar(Date.UTC(2026, 0, 31, 22) / 1000, month)).toBe(
      Date.UTC(2026, 1, 28, 22) / 1000,
    );
    expect(nextCalendarBar(Date.UTC(2026, 10, 30, 22) / 1000, month)).toBe(
      Date.UTC(2026, 11, 31, 22) / 1000,
    );
  });

  it('moves the month bar with the price and opens the next one when the month changes', () => {
    const month = 2_592_000;
    const dec = Date.UTC(2026, 11, 1) / 1000;
    const bars = [{ time: dec, open: 10, high: 12, low: 9, close: 11 }];
    // Dec 31: still December, though more than 30 days after its start.
    const late = Date.UTC(2026, 11, 31, 20) * 1;
    expect(withQuote(bars, { bid: 13, ask: 13.1, at: late }, month)).toEqual([
      { time: dec, open: 10, high: 13, low: 9, close: 13 },
    ]);
    // Jan 2: a new bar on Jan 1, opening at the last close.
    const jan = Date.UTC(2027, 0, 1) / 1000;
    expect(withQuote(bars, { bid: 8, ask: 8.1, at: Date.UTC(2027, 0, 2) }, month)).toEqual([
      bars[0],
      { time: jan, open: 11, high: 11, low: 8, close: 8 },
    ]);
    // cTrader's forming month bar (its time is its first tick, not the 1st) gives the high and low.
    const quote = {
      bid: 12,
      ask: 12.1,
      at: Date.UTC(2026, 11, 20),
      barSeconds: month,
      bar: { time: dec + 3600, open: 10, high: 15, low: 7, close: 12, volume: 500 },
    };
    expect(withQuote(bars, quote, month)).toEqual([
      { time: dec, open: 10, high: 15, low: 7, close: 12, volume: 500 },
    ]);
    // A live bar of last month is not used for this one.
    const stale = { ...quote, at: Date.UTC(2027, 0, 3) };
    expect(withQuote(bars, stale, month)).toEqual([
      bars[0],
      { time: jan, open: 11, high: 12, low: 11, close: 12 },
    ]);
  });

  it("draws the forming bar as cTrader's live bar when the price brings it", () => {
    // XAUUSD 15m, 01:45 in La Paz (Cris, 2026-12-14): the chart's 01:45 bar opened at an old
    // close; cTrader's live bar has the real open, high and low.
    const t = 1_765_691_100;
    const bars = [
      { time: t - 900, open: 3709.9, high: 3712.9, low: 3704.4, close: 3705.3 },
      { time: t, open: 3712.95, high: 3712.95, low: 3705.08, close: 3706.2 },
    ];
    const bar = { time: t, open: 3704.9, high: 3707.55, low: 3704.4, close: 3707.55, volume: 80 };
    const quote = { bid: 3707.55, ask: 3707.67, at: (t + 40) * 1000, bar, barSeconds: 900 };
    expect(withQuote(bars, quote, 900)).toEqual([bars[0], bar]);
    // A live bar of the next period starts it, with cTrader's open.
    const next = { ...bar, time: t + 900, open: 3707.6, high: 3707.6, low: 3707.5 };
    expect(withQuote(bars, { ...quote, bid: 3707.5, bar: next }, 900).at(-1)).toEqual({
      ...next,
      close: 3707.5,
    });
    // A bid outside the bar's range (heard after it) widens it.
    expect(withQuote(bars, { ...quote, bid: 3709 }, 900).at(-1)).toMatchObject({
      high: 3709,
      close: 3709,
    });
    // A bar of another size (the chart changed timeframe meanwhile) is not used.
    expect(withQuote(bars, { ...quote, barSeconds: 300 }, 900).at(-1)).toMatchObject({
      open: 3712.95,
      close: 3707.55,
    });
    // Nothing new: the same bars come back, so the chart is not redrawn.
    const drawn = withQuote(bars, quote, 900);
    expect(withQuote(drawn, quote, 900)).toBe(drawn);
  });

  it('keeps the newer of two prices of the same symbol', () => {
    const a = { bid: 1, ask: 1, at: 10, symbolId: 41 };
    const b = { bid: 2, ask: 2, at: 20, symbolId: 41 };
    const withBar = { ...a, bar: { time: 0, open: 1, high: 1, low: 1, close: 1 } };
    expect(newerQuote(a, b)).toBe(b);
    expect(newerQuote(b, a)).toBe(b);
    expect(newerQuote(withBar, a)).toBe(withBar);
    expect(newerQuote(a, withBar)).toBe(withBar);
    expect(newerQuote(b, { ...a, symbolId: 1 })).toEqual({ ...a, symbolId: 1 });
    expect(newerQuote(null, a)).toBe(a);
    expect(newerQuote(a, null)).toBeNull();
  });

  it('draws only the shown symbol, positions as open trades and orders as pending', () => {
    const trades = chartTrades(
      [
        {
          id: 1,
          symbolId: 41,
          side: 'sell',
          volume: 200,
          entry: 2650,
          stopLoss: 2660,
          takeProfit: null,
          openedAt: 630_000,
          pnl: 4,
        },
        {
          id: 2,
          symbolId: 1,
          side: 'buy',
          volume: 100,
          entry: 1.1,
          stopLoss: null,
          takeProfit: null,
          openedAt: 0,
          pnl: 0,
        },
      ],
      [
        {
          id: 3,
          symbolId: 41,
          side: 'buy',
          kind: 'limit',
          volume: 100,
          price: 2600,
          stopLoss: null,
          takeProfit: 2700,
          createdAt: 600_000,
        },
      ],
      41,
      60,
    );
    expect(trades).toMatchObject([
      {
        id: 'p1',
        side: 'short',
        status: 'open',
        entryPrice: 2650,
        quantity: 2,
        entryTime: 600,
        stopLoss: 2660,
      },
      {
        id: 'o3',
        side: 'long',
        status: 'pending',
        orderType: 'limit',
        orderPrice: 2600,
        takeProfit: 2700,
      },
    ]);

    // Closed trades with an open time come too, with their exit (for the entry-to-exit line).
    const closed = chartTrades([], [], 41, 60, [
      {
        id: 9,
        positionId: 5,
        symbolId: 41,
        side: 'buy',
        volume: 100,
        entry: 2600,
        exit: 2610,
        openedAt: 600_000,
        closedAt: 725_000,
        pnl: 10,
        stopLoss: 2590,
        takeProfit: 2620,
      },
      {
        ...{ id: 8, positionId: 4, symbolId: 41, side: 'buy' as const, volume: 100 },
        entry: 1,
        exit: 2,
        openedAt: null,
        closedAt: 1,
        pnl: 0,
      },
    ]);
    expect(closed).toMatchObject([
      {
        id: 'closed-9',
        status: 'closed',
        side: 'long',
        entryTime: 600,
        exitTime: 720,
        exitPrice: 2610,
        pnl: 10,
        stopLoss: 2590,
        takeProfit: 2620,
      },
    ]);
    expect(closed).toHaveLength(1);
  });

  it('finds what is wrong with the ticket before sending it', () => {
    const quote = { bid: 100, ask: 101, at: 0 };
    const order = {
      side: 'buy' as const,
      kind: 'market' as const,
      price: null,
      stopLoss: null,
      takeProfit: null,
    };
    expect(ticketProblem(order, null)).toBe('noQuote');
    expect(ticketProblem(order, quote)).toBeNull();
    expect(ticketProblem({ ...order, stopLoss: 102 }, quote)).toBe('stopLossSide');
    expect(ticketProblem({ ...order, takeProfit: 100 }, quote)).toBe('takeProfitSide');
    expect(ticketProblem({ ...order, kind: 'limit' }, quote)).toBe('price');
    expect(ticketProblem({ ...order, kind: 'limit', price: 105 }, quote)).toBe('pendingSide');
    expect(ticketProblem({ ...order, kind: 'limit', price: 95 }, quote)).toBeNull();
    expect(ticketProblem({ ...order, kind: 'stop', price: 95 }, quote)).toBe('pendingSide');
    expect(
      ticketProblem({ ...order, side: 'sell', kind: 'stop', price: 95, stopLoss: 97 }, quote),
    ).toBeNull();
  });
});

describe('positionProblem', () => {
  it('checks SL/TP against the price the position closes at, as cTrader does', () => {
    const quote = { bid: 100, ask: 101, at: 0 };
    const buy = { side: 'buy' as const, stopLoss: null, takeProfit: null };
    expect(positionProblem({ ...buy, stopLoss: 99 }, quote)).toBeNull();
    expect(positionProblem({ ...buy, stopLoss: 100 }, quote)).toBe('stopLossMarket');
    expect(positionProblem({ ...buy, takeProfit: 99 }, quote)).toBe('takeProfitMarket');
    const sell = { side: 'sell' as const, stopLoss: null, takeProfit: null };
    expect(positionProblem({ ...sell, stopLoss: 102, takeProfit: 90 }, quote)).toBeNull();
    expect(positionProblem({ ...sell, stopLoss: 100.5 }, quote)).toBe('stopLossMarket');
    expect(positionProblem({ ...sell, takeProfit: 101.5 }, quote)).toBe('takeProfitMarket');
    expect(positionProblem({ ...sell, takeProfit: 200 }, null)).toBeNull();
  });

  it('checks chart trades: positions at the market, pending orders like the ticket', () => {
    const quote = { bid: 100, ask: 101, at: 0 };
    const base = {
      id: 'o1',
      uid: '',
      side: 'long' as const,
      orderType: 'limit' as const,
      orderPrice: 95,
      placedTime: 0,
      quantity: 1,
      entryPrice: 95,
      entryTime: 0,
      stopLoss: null,
      takeProfit: null,
      status: 'pending' as const,
    };
    expect(chartTradeProblem(base, quote)).toBeNull();
    expect(chartTradeProblem({ ...base, orderPrice: 105 }, quote)).toBe('pendingSide');
    const open = { ...base, orderType: 'market' as const, status: 'open' as const, stopLoss: 102 };
    expect(chartTradeProblem(open, quote)).toBe('stopLossMarket');
  });
});

describe('riskLots', () => {
  const gold = {
    id: 41,
    name: 'XAUUSD',
    description: '',
    digits: 2,
    pipPosition: 1,
    lotSize: 10_000,
    minVolume: 100,
    maxVolume: 1_000_000,
    stepVolume: 100,
  };
  it('loses the share of the balance at the stop loss, rounded down to the lot step', () => {
    // 2.00 to the stop, 100 oz a lot: 200 USD a lot; 5% of 10,000 = 500 -> 2.5 lots.
    expect(riskLots(0.05, 10_000, 2652.2, 2650.2, 1, gold)).toBe(2.5);
    expect(riskLots(0.01, 10_000, 2652.2, 2649.2, 1, gold)).toBe(0.33);
    // Never under the minimum, and a currency rate counts.
    expect(riskLots(0.01, 10, 2652.2, 2650.2, 1, gold)).toBe(0.01);
    expect(riskLots(0.01, 10_000, 2652.2, 2650.2, 0.5, gold)).toBe(1);
  });
  it('needs a stop loss, a balance and a rate', () => {
    expect(riskLots(0.01, 10_000, 2652.2, null, 1, gold)).toBeNull();
    expect(riskLots(0.01, 0, 2652.2, 2650.2, 1, gold)).toBeNull();
    expect(riskLots(0.01, 10_000, 2652.2, 2650.2, null, gold)).toBeNull();
  });
});

describe('riskStop', () => {
  it('puts the stop loss where these lots lose the share of the balance', () => {
    // 0.10 lots of gold = 10 oz: 1% of 10,000 = 100 USD = 10.00 of price.
    expect(riskStop(0.01, 10_000, 2652.2, 'buy', 1000, 1, { digits: 2 })).toBe(2642.2);
    expect(riskStop(0.01, 10_000, 2652, 'sell', 1000, 1, { digits: 2 })).toBe(2662);
    expect(riskStop(0.01, 10_000, 2652.2, 'buy', 1000, 2, { digits: 2 })).toBe(2647.2);
  });
  it('needs an entry, a size, a balance and a rate', () => {
    expect(riskStop(0.01, 10_000, null, 'buy', 1000, 1, { digits: 2 })).toBeNull();
    expect(riskStop(0.01, 10_000, 2652, 'buy', 0, 1, { digits: 2 })).toBeNull();
    expect(riskStop(0.01, 10_000, 2652, 'buy', 1000, null, { digits: 2 })).toBeNull();
    // A stop that would fall below zero is no stop.
    expect(riskStop(0.2, 10_000, 1.08, 'buy', 100, 1, { digits: 5 })).toBeNull();
  });
});

describe('mergeBars', () => {
  const bar = (time: number, close: number) => ({
    time,
    open: close,
    high: close,
    low: close,
    close,
  });

  it("puts cTrader's latest bars in place of the chart's from their first time on", () => {
    expect(mergeBars([bar(1, 1), bar(2, 2), bar(3, 9)], [bar(2, 3), bar(3, 4)])).toEqual([
      bar(1, 1),
      bar(2, 3),
      bar(3, 4),
    ]);
    // A bar the chart started after cTrader's last one stays.
    expect(mergeBars([bar(1, 1), bar(2, 2), bar(3, 5)], [bar(1, 4), bar(2, 3)])).toEqual([
      bar(1, 4),
      bar(2, 3),
      bar(3, 5),
    ]);
    // Nothing from cTrader (market closed) keeps the chart's.
    expect(mergeBars([bar(1, 1)], [])).toEqual([bar(1, 1)]);
  });

  it("keeps the latest price on the forming bar when cTrader's history lags on it", () => {
    const drawn = { time: 3, open: 5, high: 7, low: 4, close: 4.5 };
    const late = { time: 3, open: 5, high: 6, low: 5, close: 6 };
    expect(mergeBars([bar(2, 2), drawn], [bar(2, 3), late], 3)).toEqual([
      bar(2, 3),
      { time: 3, open: 5, high: 7, low: 4, close: 4.5 },
    ]);
    // A bar no longer forming is cTrader's as it is.
    expect(mergeBars([bar(2, 2), drawn], [bar(2, 3), late], 4)).toEqual([bar(2, 3), late]);
  });
});

describe('barsToSync', () => {
  it('reads every bar since the last one cTrader confirmed, two at least', () => {
    expect(barsToSync(null, 1_000_000, 60)).toBe(2);
    // Last confirmed bar 900 s, now in the bar of 960 s: that one, the next and a spare.
    expect(barsToSync(900, 960_500, 60)).toBe(3);
    expect(barsToSync(960, 960_500, 60)).toBe(2);
    // An hour away on 1-minute bars (a phone tab put away): all 60 missed bars and more.
    expect(barsToSync(0, 3_600_000, 60)).toBe(62);
    expect(barsToSync(0, 1e12, 60)).toBe(500);
  });
});

// Cris, 2026-12-28, XAUUSD 5m: after the phone slept, cTrader was asked for its last two bars
// only, the ones between were never read and the chart put the bars on both sides together.
describe('syncShortfall', () => {
  const bar = (time: number) => ({ time, open: 1, high: 1, low: 1, close: 1 });

  it('asks for every bar back to the last one confirmed when the answer starts after it', () => {
    // Confirmed up to 600; the answer has only 1500 and 1800 (5-minute bars): 900 and 1200 are
    // missing. From 600 to 1800 is 4 bars plus the spare.
    expect(syncShortfall(600, [bar(1500), bar(1800)], 300, 2)).toBe(6);
  });

  it('asks for nothing when the answer reaches back far enough', () => {
    expect(syncShortfall(600, [bar(600), bar(900)], 300, 2)).toBeNull();
    expect(syncShortfall(600, [bar(300), bar(600), bar(900)], 300, 3)).toBeNull();
    expect(syncShortfall(null, [bar(1500)], 300, 2)).toBeNull();
    expect(syncShortfall(600, [], 300, 2)).toBeNull();
    // Already asked for as many as the server gives.
    expect(syncShortfall(600, [bar(1e6)], 300, 500)).toBeNull();
  });
});

describe('partial take profits (Cris, 2026-12-21)', () => {
  const group = (part: number, count = 3) => ({ id: 'g1', part, count });
  const pos = (id: number, part: number, volume: number, takeProfit: number, pnl = 1) => ({
    id,
    symbolId: 41,
    side: 'buy' as const,
    volume,
    entry: 2650 + id / 10,
    stopLoss: 2640,
    takeProfit,
    openedAt: 0,
    pnl,
    group: group(part),
  });

  it('shares the order equally, the rest on the last TP', () => {
    expect(defaultShares(1)).toEqual([100]);
    expect(defaultShares(2)).toEqual([50, 50]);
    expect(defaultShares(3)).toEqual([33, 33, 34]);
    expect(defaultShares(4)).toEqual([25, 25, 25, 25]);
    expect(defaultShares(9)).toHaveLength(4);
  });

  it("splits the volume on the symbol's steps, the rest to the last part", () => {
    expect(splitVolume(400, [25, 25, 25, 25], gold)).toEqual([100, 100, 100, 100]);
    expect(splitVolume(400, [33, 33, 34], gold)).toEqual([100, 100, 200]);
    expect(splitVolume(1000, [40, 30, 20, 10], gold)).toEqual([400, 300, 200, 100]);
    expect(splitVolume(500, [50, 50], gold)).toEqual([200, 300]);
    expect(splitVolume(300, [33, 33, 34], gold)).toEqual([100, 100, 100]);
    // Each part is an order: 0.03 lots can't make four parts of at least 0.01.
    expect(splitVolume(300, [25, 25, 25, 25], gold)).toBeNull();
    expect(splitVolume(400, [50, 40], gold)).toBeNull();
    expect(splitVolume(400, [100], gold)).toBeNull();
  });

  it('spreads TPs from the entry out to the farthest one', () => {
    expect(spreadTargets(2650, 2670, 4, 2)).toEqual([2655, 2660, 2665, 2670]);
    expect(spreadTargets(2650, 2620, 3, 2)).toEqual([2640, 2630, 2620]);
  });

  it('says what is wrong with the parts before they are sent', () => {
    const order = { side: 'buy' as const, kind: 'limit' as const, price: 2650, stopLoss: 2640 };
    const parts = (...p: [number | null, number][]) =>
      p.map(([takeProfit, share]) => ({ takeProfit, share }));
    const check = (volume: number, p: { takeProfit: number | null; share: number }[]) =>
      partsProblem({ ...order, volume }, p, gold, null);
    expect(check(300, parts([2660, 33], [2670, 33], [2680, 34]))).toBeNull();
    expect(check(300, parts([2660, 33], [null, 33], [2680, 34]))).toBe('partTargets');
    expect(check(300, parts([2660, 33], [2645, 33], [2680, 34]))).toBe('takeProfitSide');
    expect(check(300, parts([2660, 30], [2670, 30], [2680, 30]))).toBe('partShares');
    expect(check(200, parts([2660, 33], [2670, 33], [2680, 34]))).toBe('partSize');
  });

  it('draws the parts as one order: the lowest TP left leads with the whole size and P/L', () => {
    const plain = { ...pos(5, 1, 100, 2700), group: undefined };
    const trades = chartTrades(
      [pos(2, 2, 100, 2670), pos(1, 1, 200, 2660, 2), pos(3, 3, 100, 2680), plain],
      [],
      41,
      60,
    );
    expect(trades.map((t) => [t.id, t.quantity, t.pnl, t.tpPart])).toEqual([
      ['p2', 1, 1, { n: 2, of: 3, lead: false, quantity: 1 }],
      ['p1', 4, 4, { n: 1, of: 3, lead: true, quantity: 2 }],
      ['p3', 1, 1, { n: 3, of: 3, lead: false, quantity: 1 }],
      ['p5', 1, 1, undefined],
    ]);
    // TP1 filled: TP2 leads with what is left.
    const left = chartTrades([pos(2, 2, 100, 2670), pos(3, 3, 100, 2680)], [], 41, 60);
    expect(left.map((t) => [t.id, t.quantity, t.tpPart?.lead])).toEqual([
      ['p2', 2, true],
      ['p3', 1, false],
    ]);
    // The last part alone is a plain trade.
    expect(chartTrades([pos(3, 3, 100, 2680)], [], 41, 60)[0].tpPart).toBeUndefined();
  });

  it('ties every part, open or pending, to one operation for its color mark (Cris, 2026-12-21)', () => {
    const plain = { ...pos(5, 1, 100, 2700), group: undefined };
    const pending = {
      id: 8,
      symbolId: 41,
      side: 'buy' as const,
      kind: 'limit' as const,
      volume: 100,
      price: 2640,
      stopLoss: 2630,
      takeProfit: 2680,
      createdAt: 0,
      group: group(3),
    };
    const trades = chartTrades(
      [pos(1, 1, 100, 2660), pos(2, 2, 100, 2670), plain],
      [pending],
      41,
      60,
    );
    const key = `group:${group(1).id}`;
    expect(trades.map((t) => [t.id, t.operation])).toEqual([
      ['p1', key],
      ['p2', key],
      ['p5', undefined],
      ['o8', key],
    ]);
    // A part left alone keeps its operation, so its color does not change.
    expect(chartTrades([pos(3, 3, 100, 2680)], [], 41, 60)[0].operation).toBe(key);
  });

  it('lists the parts as one row with their total, and finds the other parts', () => {
    const plain = { ...pos(5, 1, 100, 2700), group: undefined };
    const parts = [pos(2, 2, 100, 2670), plain, pos(1, 1, 200, 2660, 2), pos(3, 3, 100, 2680)];
    const rows = bookRows(parts);
    expect(rows.map((r) => [r.key, r.lead.id, r.parts.map((p) => p.id), r.volume, r.pnl])).toEqual([
      ['gg1', 1, [1, 2, 3], 400, 4],
      ['i5', 5, [5], 100, 1],
    ]);
    // Entries weighed by size: (2650.1 x 200 + 2650.2 x 100 + 2650.3 x 100) / 400.
    expect(rows[0].entry).toBeCloseTo(2650.175, 6);
    expect(siblings(parts[2], parts).map((p) => p.id)).toEqual([2, 3]);
    expect(siblings(plain, parts)).toEqual([]);
  });

  it("adds up cTrader's commission and swap on closed trades (Cris, 2026-12-22)", () => {
    const closed = (commission?: number, swap?: number) => ({
      id: 1,
      positionId: 1,
      symbolId: 41,
      side: 'buy' as const,
      volume: 100,
      entry: 3594.35,
      exit: 3606.27,
      openedAt: null,
      closedAt: 1,
      pnl: 0,
      ...(commission === undefined ? {} : { commission }),
      ...(swap === undefined ? {} : { swap }),
    });
    expect(historyFees([])).toBe(0);
    // Sums in cents, so 0.1 + 0.2 style drift never shows.
    expect(historyFees([closed(-0.1, -0.2), closed(-0.5, -2.58), closed(0, 0.35)])).toBe(-3.03);
    // History kept from before the server sent the parts counts as charging nothing.
    expect(historyFees([closed(), closed(-0.07)])).toBe(-0.07);
  });
});
