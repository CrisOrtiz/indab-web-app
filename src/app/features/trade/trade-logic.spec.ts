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
  mergeBars,
  withQuote,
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
});
