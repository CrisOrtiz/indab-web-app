import { Candle } from '../../core/models/practice';
import { OverlayBox, OverlaySegment, OverlayText } from './chart-overlay';
import { defaultConfig, findIndicator, readConfig } from './indicators';
import { overlayShapes } from './overlay-shapes';

const texts = { sessions: { asia: 'Asia', london: 'Londres', newYork: 'Nueva York' } };
const at = (iso: string) => Date.parse(iso) / 1000;
const bars = (start: string, count: number, seconds: number): Candle[] =>
  Array.from({ length: count }, (_, i) => ({
    time: at(start) + i * seconds,
    open: 100,
    high: 101 + (i % 7),
    low: 99 - (i % 5),
    close: 100 + (i % 3),
  }));

describe('overlayShapes', () => {
  it('draws the killzones switched on as named boxes in their colors', () => {
    const sessions = findIndicator('sessions')!;
    const candles = bars('2026-01-15T00:00:00Z', 96, 900);
    const all = overlayShapes(sessions, candles, defaultConfig(sessions), texts) as OverlayBox[];
    expect(all.map((b) => b.label)).toEqual(['Asia', 'Londres', 'Nueva York']);
    expect(all.every((b) => b.kind === 'box' && b.dashed)).toBe(true);
    expect(all[2].labelColor).toBe('#ff6d00');

    const config = readConfig(sessions, {
      inputs: { asia: false, london: false, newYorkStart: 8 * 60 },
    });
    const ny = overlayShapes(sessions, candles, config, texts) as OverlayBox[];
    expect(ny.map((b) => b.label)).toEqual(['Nueva York']);
    expect(ny[0].from).toBe(at('2026-01-15T13:00:00Z'));
  });

  it('draws seven labelled pivot levels per day', () => {
    const pivots = findIndicator('pivots')!;
    const candles = bars('2026-01-12T23:00:00Z', 24 * 3, 3600);
    const shapes = overlayShapes(pivots, candles, defaultConfig(pivots), texts) as OverlaySegment[];
    expect(shapes.length % 7).toBe(0);
    expect(shapes.slice(0, 7).map((s) => s.label)).toEqual([
      'R3',
      'R2',
      'R1',
      'P',
      'S1',
      'S2',
      'S3',
    ]);
    expect(shapes[0].color).toBe('#f23645');
    expect(shapes[3].withPrice).toBe(true);
  });

  it('draws structure breaks and swing labels unless switched off', () => {
    const structure = findIndicator('structure')!;
    const mids = [10, 12, 14, 12, 10, 12, 16, 18, 14, 12, 8, 6, 8, 10];
    const candles = mids.map((m, i) => ({
      time: i * 60,
      open: m,
      high: m + 1,
      low: m - 1,
      close: m,
    }));
    const config = readConfig(structure, { inputs: { swingLength: 2 } });
    const shapes = overlayShapes(structure, candles, config, texts);
    const segments = shapes.filter((s): s is OverlaySegment => s.kind === 'segment');
    const words = shapes.filter((s): s is OverlayText => s.kind === 'text');
    expect(segments.map((s) => [s.label, s.dashed, s.below])).toEqual([
      ['BOS', true, false],
      ['CHoCH', false, true],
    ]);
    expect(words.map((w) => [w.text, w.below])).toEqual([
      ['HH', false],
      ['LL', true],
    ]);
    const quiet = readConfig(structure, { inputs: { swingLength: 2, swings: false } });
    expect(overlayShapes(structure, candles, quiet, texts).every((s) => s.kind === 'segment')).toBe(
      true,
    );
  });

  it("draws the previous day's high and low, labelled, below for the low", () => {
    const levels = findIndicator('prevLevels')!;
    const candles = bars('2026-01-14T23:00:00Z', 30, 3600);
    const shapes = overlayShapes(levels, candles, defaultConfig(levels), texts) as OverlaySegment[];
    expect(shapes.map((s) => [s.label, s.below, s.dashed])).toEqual([
      ['PDH', false, false],
      ['PDL', true, false],
    ]);
    expect(shapes[0].color).toBe('#2962ff');
  });

  it('draws order blocks as labelled boxes and liquidity as levels and sweeps', () => {
    const mids = [10, 12, 14, 12, 10, 12, 16, 18, 14, 12, 8, 6, 8, 10];
    const candles = mids.map((m, i) => ({
      time: i * 60,
      open: mids[i - 1] ?? m,
      high: m + 1,
      low: m - 1,
      close: m,
    }));
    const ob = findIndicator('orderBlocks')!;
    const blocks = overlayShapes(
      ob,
      candles,
      readConfig(ob, { inputs: { swingLength: 2 } }),
      texts,
    ) as OverlayBox[];
    expect(blocks.map((b) => [b.label, b.labelColor, b.top, b.bottom])).toEqual([
      ['OB', '#f23645', 19, 17],
    ]);

    const bar = (i: number, high: number, low: number, close: number): Candle => ({
      time: i * 60,
      open: close,
      high,
      low,
      close,
    });
    const pools = [
      ...Array.from({ length: 14 }, (_, i) => bar(i, 10, 8, 9)),
      bar(14, 12, 9, 11),
      bar(15, 10, 8, 9),
      bar(16, 11.9, 9, 11),
      bar(17, 10, 8, 9),
      bar(18, 12.5, 9, 11.5),
      bar(19, 10, 7.5, 8.5),
      bar(20, 13, 9, 12),
    ];
    const liquidity = findIndicator('liquidity')!;
    const config = readConfig(liquidity, { inputs: { swingLength: 1 } });
    const lines = overlayShapes(liquidity, pools, config, texts) as OverlaySegment[];
    expect(lines.map((l) => [l.label, l.color, !!l.dotted])).toEqual([
      ['EQH', '#f23645', false],
      ['EQL', '#089981', false],
      ['Sweep', '#f23645', true],
    ]);
    const quiet = readConfig(liquidity, { inputs: { swingLength: 1, sweeps: false } });
    expect(overlayShapes(liquidity, pools, quiet, texts)).toHaveLength(2);
  });

  it('draws open fair value gaps stronger than filled ones', () => {
    const fvg = findIndicator('fvg')!;
    const candles: Candle[] = [
      { time: 0, open: 9, high: 10, low: 9, close: 10 },
      { time: 60, open: 10, high: 13, low: 10, close: 13 },
      { time: 120, open: 12, high: 12, low: 11, close: 12 },
    ];
    const [gap] = overlayShapes(fvg, candles, defaultConfig(fvg), texts) as OverlayBox[];
    expect(gap).toEqual(
      expect.objectContaining({ kind: 'box', from: 0, to: 120, top: 11, bottom: 10 }),
    );
    expect(gap.border).toBeDefined();
    // Named, as order blocks are (Cris, 2026-12-15).
    expect(gap.label).toBe('FVG');
    expect(gap.labelColor).toBe(defaultConfig(fvg).colors['bull']);
  });

  it('splits the last leg into premium and discount, with its OTE and 50%', () => {
    const premium = findIndicator('premiumDiscount')!;
    const mids = [10, 12, 14, 12, 10, 12, 16, 18, 14, 12, 8, 6, 8, 10];
    const candles: Candle[] = mids.map((m, i) => ({
      time: i * 60,
      open: m,
      high: m + 1,
      low: m - 1,
      close: m,
    }));
    const config = readConfig(premium, { inputs: { swingLength: 2 } });
    const shapes = overlayShapes(premium, candles, config, texts);
    expect(shapes.map((s) => [s.kind, 'label' in s ? s.label : null])).toEqual([
      ['box', 'Premium'],
      ['box', null],
      ['segment', 'EQ'],
      ['segment', 'Discount'],
      ['box', 'OTE'],
    ]);
    const [top, bottom, eq, , ote] = shapes as [
      OverlayBox,
      OverlayBox,
      OverlaySegment,
      OverlaySegment,
      OverlayBox,
    ];
    // From the swing high (bar 7) to the last bar: high 19, low 5, 50% at 12.
    expect([top.from, top.to, top.top, top.bottom]).toEqual([420, 780, 19, 12]);
    expect([bottom.top, bottom.bottom]).toEqual([12, 5]);
    expect(eq.price).toBe(12);
    expect(eq.withPrice).toBe(true);
    // A leg down retraces up: the OTE sits in the premium.
    expect(ote.bottom).toBeGreaterThan(12);
    const quiet = readConfig(premium, { inputs: { swingLength: 2, ote: false } });
    expect(overlayShapes(premium, candles, quiet, texts)).toHaveLength(4);
  });
  it('draws the SMC structures tool with its breaks, current structure and Fibonacci levels', () => {
    const smc = findIndicator('smcStructures')!;
    const mids = [10, 12, 14, 12, 10, 12, 16, 18, 15, 13, 15, 20, 22, 19, 17, 14, 9, 7, 9, 11];
    const candles: Candle[] = mids.map((m, i) => ({
      time: i * 60,
      open: m,
      high: m + 1,
      low: m - 1,
      close: m,
    }));
    const config = readConfig(smc, {
      inputs: { swingLength: 2, gaps: false },
      styles: { chochBear: 'dotted' },
    });
    const shapes = overlayShapes(smc, candles, config, texts) as OverlaySegment[];
    expect(shapes.map((s) => s.label ?? null)).toEqual([
      'BOS',
      'BOS',
      'CHoCH',
      null,
      null,
      '0.786',
      '0.705',
      '0.618',
      '0.5',
      '0.382',
    ]);
    // TradingView's colors: grey BOS, yellow CHoCH; the style picked in the settings.
    expect(shapes[0].color).toBe('#b2b5be');
    expect(shapes[2].color).toBe('#ffeb3b');
    expect(shapes[2].dotted).toBe(true);
    expect(shapes[2].below).toBe(true);
    // The current (bearish) structure, 23 to 6, and its retracements measured up from the low.
    expect([shapes[3].price, shapes[4].price]).toEqual([23, 6]);
    expect(shapes[8].price).toBe(14.5);
    expect(shapes[8].from).toBe(720);
    // Fewer breaks, no structure and no levels when switched off.
    const fewer = readConfig(smc, {
      inputs: {
        swingLength: 2,
        gaps: false,
        maxBreaks: 1,
        structureRange: false,
        fib1: false,
        fib2: false,
        fib3: false,
        fib4: false,
        fib5: false,
      },
    });
    expect(overlayShapes(smc, candles, fewer, texts).map((s) => 'label' in s && s.label)).toEqual([
      'CHoCH',
    ]);
  });

  it('greys mitigated gaps, or keeps the part still open', () => {
    const smc = findIndicator('smcStructures')!;
    const candles: Candle[] = [
      { time: 0, open: 10, high: 11, low: 9, close: 10.5 },
      { time: 60, open: 10.5, high: 14, low: 10.5, close: 13.5 },
      { time: 120, open: 13.5, high: 15, low: 12, close: 14.5 },
      { time: 180, open: 14.5, high: 14.6, low: 13, close: 14 },
      { time: 240, open: 14, high: 14.2, low: 11.5, close: 12 },
    ];
    const off = { breaks: false, structureRange: false };
    const grey = overlayShapes(smc, candles, readConfig(smc, { inputs: off }), texts);
    const gap = grey.find((s) => s.kind === 'box') as OverlayBox;
    expect([gap.top, gap.bottom, gap.labelColor]).toEqual([12, 11, '#787b86']);
    const reduced = readConfig(smc, { inputs: { ...off, reduceMitigated: true } });
    const part = overlayShapes(smc, candles, reduced, texts).find(
      (s) => s.kind === 'box',
    ) as OverlayBox;
    expect([part.top, part.bottom, part.labelColor]).toEqual([11.5, 11, '#089981']);
  });
});
