import { describe, expect, it } from 'vitest';
import { TickBuffer, decodeTicks, joinTicks, ticksToBars } from './candles.js';

describe('decodeTicks', () => {
  it('reads newest-first deltas (negative time steps) oldest first', () => {
    const rows = [
      { timestamp: 10_000, tick: 300_000 },
      { timestamp: -1_000, tick: -500 },
      { timestamp: -2_000, tick: 1_000 },
    ];
    expect(decodeTicks(rows)).toEqual([
      { at: 7_000, bid: 3.005 },
      { at: 9_000, bid: 2.995 },
      { at: 10_000, bid: 3 },
    ]);
  });

  it('reads deltas written as positive differences the same way', () => {
    const rows = [
      { timestamp: '10000', tick: '300000' },
      { timestamp: '1000', tick: '500' },
    ];
    expect(decodeTicks(rows)).toEqual([
      { at: 9_000, bid: 2.995 },
      { at: 10_000, bid: 3 },
    ]);
  });

  it('gives nothing for no rows', () => {
    expect(decodeTicks([])).toEqual([]);
  });
});

describe('ticksToBars', () => {
  it('groups ticks into candles on multiples of the length', () => {
    const bars = ticksToBars(
      [
        { at: 100_000, bid: 10 },
        { at: 101_000, bid: 12 },
        { at: 104_999, bid: 9 },
        { at: 105_000, bid: 11 },
        { at: 121_000, bid: 13 },
      ],
      5,
    );
    expect(bars).toEqual([
      { time: 100, open: 10, high: 12, low: 9, close: 9, volume: 3 },
      { time: 105, open: 11, high: 11, low: 11, close: 11, volume: 1 },
      { time: 120, open: 13, high: 13, low: 13, close: 13, volume: 1 },
    ]);
  });

  it('ignores ticks that go back in time', () => {
    expect(
      ticksToBars(
        [
          { at: 20_000, bid: 1 },
          { at: 10_000, bid: 2 },
        ],
        5,
      ),
    ).toHaveLength(1);
  });
});

describe('joinTicks', () => {
  it('keeps the newer list where both overlap', () => {
    const older = [
      { at: 1, bid: 1 },
      { at: 5, bid: 2 },
    ];
    const newer = [
      { at: 5, bid: 3 },
      { at: 6, bid: 4 },
    ];
    expect(joinTicks(older, newer)).toEqual([{ at: 1, bid: 1 }, ...newer]);
    expect(joinTicks(older, [])).toEqual(older);
  });
});

describe('TickBuffer', () => {
  it('keeps only the recent ticks, bounded', () => {
    const buffer = new TickBuffer(1000, 3);
    for (let i = 0; i < 5; i++) buffer.push({ at: i * 100, bid: i });
    expect(buffer.size).toBe(3);
    buffer.push({ at: 5000, bid: 9 });
    expect(buffer.since(0)).toEqual([{ at: 5000, bid: 9 }]);
    buffer.push({ at: 10, bid: 1 });
    expect(buffer.size).toBe(1);
  });
});
