import { Candle } from '../../core/models/practice';
import {
  KILLZONES,
  barSecondsOf,
  dealingRange,
  fairValueGaps,
  inWindow,
  liquidity,
  marketStructure,
  orderBlocks,
  previousLevels,
  newYorkMinute,
  newYorkOffset,
  oteZone,
  pivotPoints,
  sessionBoxes,
  smcGaps,
  smcStructure,
  tradingDay,
} from './smart-money';

const at = (iso: string) => Date.parse(iso) / 1000;

/** Bars of `seconds` from `start`, each rising by one. */
function bars(start: string, count: number, seconds: number): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    time: at(start) + i * seconds,
    open: 100 + i,
    high: 100 + i + 1,
    low: 100 + i - 1,
    close: 100 + i,
  }));
}

/** Bars from middle prices: high one above, low one below, closing on it. */
function fromMids(mids: number[]): Candle[] {
  return mids.map((m, i) => ({ time: 1000 + i * 60, open: m, high: m + 1, low: m - 1, close: m }));
}

describe('New York time', () => {
  it('follows its daylight saving time', () => {
    expect(newYorkOffset(at('2026-01-15T12:00:00Z'))).toBe(-300);
    expect(newYorkOffset(at('2026-07-15T12:00:00Z'))).toBe(-240);
    expect(newYorkMinute(at('2026-01-15T12:30:00Z'))).toBe(7 * 60 + 30);
    expect(newYorkMinute(at('2026-07-15T12:30:00Z'))).toBe(8 * 60 + 30);
  });

  it('starts the trading day at 17:00 New York', () => {
    expect(tradingDay(at('2026-01-15T21:59:00Z'))).toBe(tradingDay(at('2026-01-15T01:00:00Z')));
    expect(tradingDay(at('2026-01-15T22:00:00Z'))).toBe(tradingDay(at('2026-01-15T01:00:00Z')) + 1);
  });

  it('reads windows that wrap past midnight', () => {
    expect(inWindow(21 * 60, 20 * 60, 0)).toBe(true);
    expect(inWindow(0, 20 * 60, 0)).toBe(false);
    expect(inWindow(3 * 60, 2 * 60, 5 * 60)).toBe(true);
    expect(inWindow(5 * 60, 2 * 60, 5 * 60)).toBe(false);
    expect(inWindow(60, 60, 60)).toBe(false);
  });
});

describe('sessionBoxes', () => {
  it('boxes the killzones of a winter day in UTC bars', () => {
    const candles = bars('2026-01-15T00:00:00Z', 96, 900);
    expect(barSecondsOf(candles)).toBe(900);
    const boxes = sessionBoxes(candles, KILLZONES);
    const of = (key: string) => boxes.find((b) => b.key === key)!;
    // Asia 20:00-00:00 New York = 01:00-05:00 UTC in winter.
    expect(of('asia').from).toBe(at('2026-01-15T01:00:00Z'));
    expect(of('asia').to).toBe(at('2026-01-15T04:45:00Z'));
    // London 02:00-05:00 = 07:00-10:00 UTC; New York 07:00-10:00 = 12:00-15:00 UTC.
    expect(of('london').from).toBe(at('2026-01-15T07:00:00Z'));
    expect(of('london').to).toBe(at('2026-01-15T09:45:00Z'));
    expect(of('newYork').from).toBe(at('2026-01-15T12:00:00Z'));
    // The range of its bars.
    const first = candles.findIndex((c) => c.time === of('london').from);
    expect(of('london').low).toBe(candles[first].low);
    expect(of('london').high).toBe(candles[first + 11].high);
    expect(boxes.map((b) => b.key)).toEqual(['asia', 'london', 'newYork']);
  });

  it('keeps a session in a 4 hour bar that it opens in', () => {
    const candles = bars('2026-01-15T00:00:00Z', 6, 14400);
    const asia = sessionBoxes(candles, KILLZONES).filter((b) => b.key === 'asia');
    // The 00:00 UTC bar runs 19:00-23:00 in New York: Asia opens in it.
    expect(asia[0].from).toBe(at('2026-01-15T00:00:00Z'));
  });

  it('starts a new box each day', () => {
    const candles = bars('2026-01-15T00:00:00Z', 96 * 2, 900);
    expect(sessionBoxes(candles, KILLZONES).filter((b) => b.key === 'london')).toHaveLength(2);
  });
});

describe('pivotPoints', () => {
  it('takes the classic levels from the day before', () => {
    // Gold opens at 18:00 New York (23:00 UTC in winter): the first day counts.
    const day1 = bars('2026-01-14T23:00:00Z', 23, 3600).map((c, i) => ({
      ...c,
      high: i === 5 ? 110 : 101,
      low: i === 9 ? 90 : 99,
      close: 100,
    }));
    const day2 = bars('2026-01-15T23:00:00Z', 5, 3600);
    const days = pivotPoints([...day1, ...day2], 3);
    expect(days).toHaveLength(1);
    expect(days[0].from).toBe(day2[0].time);
    expect(days[0].to).toBe(day2[4].time);
    expect(days[0].levels).toEqual({
      r3: 130,
      r2: 120,
      r1: 110,
      p: 100,
      s1: 90,
      s2: 80,
      s3: 70,
    });
  });

  it('does not take a day it only has the end of', () => {
    const candles = bars('2026-01-15T10:00:00Z', 20, 3600);
    expect(pivotPoints(candles, 3)).toEqual([]);
  });

  it('keeps only the last days asked for', () => {
    const candles = bars('2026-01-12T23:00:00Z', 24 * 5, 3600);
    expect(pivotPoints(candles, 2)).toHaveLength(2);
  });
});

describe('fairValueGaps', () => {
  const gap = (lows: number[], highs: number[]): Candle[] =>
    lows.map((low, i) => ({ time: i * 60, open: low, high: highs[i], low, close: highs[i] }));

  it('finds a bullish gap that shrinks and fills as price comes back', () => {
    const candles = gap([9, 10, 11, 10.5, 9.9], [10, 13, 12, 12, 11]);
    const open = fairValueGaps(candles.slice(0, 4), 0, false, 10);
    expect(open).toEqual([
      { kind: 'bull', from: 0, to: 180, top: 10.5, bottom: 10, filled: false },
    ]);
    expect(fairValueGaps(candles, 0, false, 10)).toEqual([]);
    expect(fairValueGaps(candles, 0, true, 10)).toEqual([
      { kind: 'bull', from: 0, to: 240, top: 10, bottom: 10, filled: true },
    ]);
  });

  it('finds bearish gaps and keeps only the latest open ones', () => {
    const candles = gap([20, 17, 15, 12, 10], [21, 19.5, 16, 14, 11]);
    const gaps = fairValueGaps(candles, 0, false, 2);
    expect(gaps.map((g) => [g.kind, g.top, g.bottom])).toEqual([
      ['bear', 17, 14],
      ['bear', 15, 11],
    ]);
  });

  it('leaves out gaps smaller than the minimum size', () => {
    const candles = gap([9, 10, 10.01, 10.5], [10, 13, 12, 12]);
    expect(fairValueGaps(candles, 0, false, 10)).toHaveLength(1);
    // Under 14 bars there is no ATR yet: any minimum leaves them out.
    expect(fairValueGaps(candles, 0.5, false, 10)).toHaveLength(0);
  });
});

describe('marketStructure', () => {
  const candles = fromMids([10, 12, 14, 12, 10, 12, 16, 18, 14, 12, 8, 6, 8, 10]);

  it('labels swings against the previous one of their kind', () => {
    const { swings } = marketStructure(candles, 2);
    expect(swings.map((s) => [s.kind, s.price, s.label])).toEqual([
      ['high', 15, null],
      ['low', 9, null],
      ['high', 19, 'HH'],
      ['low', 5, 'LL'],
    ]);
  });

  it('marks a break with the trend as BOS and against it as CHoCH', () => {
    const { breaks } = marketStructure(candles, 2);
    expect(breaks).toEqual([
      { kind: 'bos', direction: 'bull', from: candles[2].time, to: candles[6].time, price: 15 },
      { kind: 'choch', direction: 'bear', from: candles[4].time, to: candles[10].time, price: 9 },
    ]);
  });

  it('knows a swing only once its right side is there', () => {
    const { swings } = marketStructure(candles.slice(0, 4), 2);
    expect(swings).toEqual([]);
  });
});

describe('previousLevels', () => {
  it("takes the previous day's high and low over the current day", () => {
    const day1 = bars('2026-01-14T23:00:00Z', 23, 3600).map((c, i) => ({
      ...c,
      high: i === 5 ? 110 : 101,
      low: i === 9 ? 90 : 99,
    }));
    const day2 = bars('2026-01-15T23:00:00Z', 5, 3600);
    expect(previousLevels([...day1, ...day2], ['day', 'week', 'month'])).toEqual([
      { kind: 'day', from: day2[0].time, to: day2[4].time, high: 110, low: 90 },
    ]);
  });

  it("takes the previous week's from its Sunday evening open", () => {
    // Sunday 18:00 New York opens Monday's trading day; the next week starts a week later.
    const candles = bars('2026-01-11T23:00:00Z', 24 * 7 + 5, 3600);
    const [week] = previousLevels(candles, ['week']);
    expect(week).toEqual({
      kind: 'week',
      from: at('2026-01-18T22:00:00Z'),
      to: candles.at(-1)!.time,
      high: 267,
      low: 99,
    });
    // Without the week's start it is left out.
    expect(previousLevels(candles.slice(30), ['week'])).toEqual([]);
  });
});

describe('orderBlocks', () => {
  // Each bar opens at the previous one's close.
  const mids = [10, 12, 14, 12, 10, 12, 16, 18, 14, 12, 8, 6, 8, 10];
  const candles = fromMids(mids).map((c, i) => ({ ...c, open: mids[i - 1] ?? c.open }));

  it('takes the last opposite candle before the move that broke structure', () => {
    expect(orderBlocks(candles, 2, true, 5)).toEqual([
      // The BOS up started at bar 4's low, a down candle: broken by bar 10's close below it.
      {
        kind: 'bull',
        from: candles[4].time,
        to: candles[10].time,
        top: 11,
        bottom: 9,
        broken: true,
      },
      // The CHoCH down started at bar 7, an up candle: still holding.
      {
        kind: 'bear',
        from: candles[7].time,
        to: candles[13].time,
        top: 19,
        bottom: 17,
        broken: false,
      },
    ]);
    expect(orderBlocks(candles, 2, false, 5).map((b) => b.kind)).toEqual(['bear']);
    expect(orderBlocks(candles, 2, false, 0)).toEqual([]);
  });
});

describe('liquidity', () => {
  const bar = (i: number, high: number, low: number, close: number): Candle => ({
    time: i * 60,
    open: close,
    high,
    low,
    close,
  });
  // 14 quiet bars for the ATR, then two equal highs and two equal lows, both swept.
  const candles = [
    ...Array.from({ length: 14 }, (_, i) => bar(i, 10, 8, 9)),
    bar(14, 12, 9, 11),
    bar(15, 10, 8, 9),
    bar(16, 11.9, 9, 11),
    bar(17, 10, 8, 9),
    bar(18, 12.5, 9, 11.5),
    bar(19, 10, 7.5, 8.5),
    bar(20, 13, 9, 12),
  ];

  it('finds equal highs and lows and who swept them', () => {
    const { equals, sweeps } = liquidity(candles, 1, 0.1);
    expect(equals).toEqual([
      { kind: 'high', from: 14 * 60, to: 18 * 60, price: 12, swept: true },
      { kind: 'low', from: 15 * 60, to: 19 * 60, price: 8, swept: true },
    ]);
    // Bar 18's swing high, wicked through by bar 20 that closed back under it.
    expect(sweeps).toEqual([{ kind: 'high', from: 18 * 60, to: 20 * 60, price: 12.5 }]);
  });

  it('needs the swings within the tolerance to call them equal', () => {
    expect(liquidity(candles, 1, 0).equals.map((e) => e.kind)).toEqual(['low']);
  });
});

describe('dealingRange', () => {
  const candles = fromMids([10, 12, 14, 12, 10, 12, 16, 18, 14, 12, 8, 6, 8, 10]);

  it('takes the last leg, from the swing before the last one to the last', () => {
    // High 19 then low 5: a leg down, its OTE back up in the premium.
    const range = dealingRange(candles, 2)!;
    expect(range).toEqual({ direction: 'down', from: candles[7].time, high: 19, low: 5 });
    const ote = oteZone(range);
    expect(ote.bottom).toBeCloseTo(5 + 14 * 0.62, 6);
    expect(ote.top).toBeCloseTo(5 + 14 * 0.79, 6);
    expect(ote.sweet).toBeCloseTo(5 + 14 * 0.705, 6);
  });

  it('stretches a leg up to the highest high since its swing', () => {
    // Low 9 then high 19, and the price went on to 21: the OTE waits in the discount.
    const up = fromMids([10, 12, 14, 12, 10, 12, 16, 18, 14, 12, 20]);
    const range = dealingRange(up, 2)!;
    expect(range).toEqual({ direction: 'up', from: up[4].time, high: 21, low: 9 });
    const ote = oteZone(range);
    expect(ote.top).toBeCloseTo(21 - 12 * 0.62, 6);
    expect(ote.bottom).toBeCloseTo(21 - 12 * 0.79, 6);
  });

  it('needs a swing of each kind', () => {
    expect(dealingRange(candles.slice(0, 6), 2)).toBeNull();
  });
});

describe('SMC structures', () => {
  // Up, a pullback, a higher high, then down through the protected low.
  const mids = [10, 12, 14, 12, 10, 12, 16, 18, 15, 13, 15, 20, 22, 19, 17, 14, 9, 7, 9, 11];
  const t = (i: number) => 1000 + i * 60;

  it('breaks structure with the trend and changes character at the protected level', () => {
    const { breaks, range } = smcStructure(fromMids(mids), 2);
    expect(breaks).toEqual([
      // The first swing high taken sets the trend.
      { kind: 'bos', direction: 'bull', from: t(2), to: t(6), price: 15 },
      // After the pullback from bar 7, its high is taken: another BOS.
      { kind: 'bos', direction: 'bull', from: t(7), to: t(11), price: 19 },
      // The low that started that move (bar 9) is protected: closing under it is a CHoCH.
      { kind: 'choch', direction: 'bear', from: t(9), to: t(16), price: 12 },
    ]);
    // Now down: from the high it protects (bar 12) to the lowest low since.
    expect(range).toEqual({ direction: 'down', from: t(12), high: 23, low: 6 });
  });

  it("breaks with the candle's body, or with its wick", () => {
    const candles = fromMids(mids);
    candles[6] = { ...candles[6], close: 14.5, high: 17 };
    expect(smcStructure(candles, 2).breaks[0].to).toBe(t(7));
    expect(smcStructure(candles, 2, false).breaks[0].to).toBe(t(6));
  });

  it('has no structure before a swing is broken', () => {
    expect(smcStructure(fromMids([10, 11, 12, 13]), 2)).toEqual({ breaks: [], range: null });
  });

  it('keeps open gaps, mitigated once price trades into them, gone once filled', () => {
    const candles: Candle[] = [
      { time: 0, open: 10, high: 11, low: 9, close: 10.5 },
      { time: 60, open: 10.5, high: 14, low: 10.5, close: 13.5 },
      { time: 120, open: 13.5, high: 15, low: 12, close: 14.5 },
      { time: 180, open: 14.5, high: 15, low: 13, close: 14 },
      { time: 240, open: 14, high: 14.2, low: 11.5, close: 12 },
      { time: 300, open: 12, high: 12.5, low: 11.8, close: 12.2 },
    ];
    expect(smcGaps(candles, 5)).toEqual([
      {
        kind: 'bull',
        from: 0,
        to: 300,
        top: 12,
        bottom: 11,
        openTop: 11.5,
        openBottom: 11,
        mitigated: true,
      },
      {
        kind: 'bear',
        from: 180,
        to: 300,
        top: 13,
        bottom: 12.5,
        openTop: 13,
        openBottom: 12.5,
        mitigated: false,
      },
    ]);
    expect(smcGaps(candles, 1).map((g) => g.kind)).toEqual(['bear']);
    const filled = [...candles, { time: 360, open: 12, high: 12.2, low: 10.5, close: 10.8 }];
    expect(smcGaps(filled, 5).map((g) => g.kind)).toEqual(['bear']);
  });
});
