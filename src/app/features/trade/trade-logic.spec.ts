import type { TradeSymbol } from '../../core/models/broker-trading';
import {
  chartTrades,
  lotStep,
  lotsToVolume,
  ticketProblem,
  volumeToLots,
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
