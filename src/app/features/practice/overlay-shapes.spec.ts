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
  });
});
