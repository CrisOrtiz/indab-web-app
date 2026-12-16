import { Candle } from '../../core/models/practice';
import { defaultConfig, findIndicator } from './indicators';
import { prism } from './prism';
import { PrismTexts, prismPicture } from './prism-primitive';

const bar = (time: number, close: number, body: number, volume: number): Candle => ({
  time,
  open: close - body,
  high: Math.max(close, close - body) + 0.1,
  low: Math.min(close, close - body) - 0.1,
  close,
  volume,
});

function candles(): Candle[] {
  const out: Candle[] = [];
  let close = 100;
  for (let i = 0; i < 40; i++) out.push(bar(i + 1, (close += 1), 0.8, 100));
  for (let i = 0; i < 15; i++) out.push(bar(41 + i, (close -= 3), -2.5, 400));
  return out;
}

const texts = {
  footer: (atr: number, window: number, grading: boolean) => `${atr}/${window}/${grading}`,
} as unknown as PrismTexts;

describe('prismPicture', () => {
  const indicator = findIndicator('prism')!;

  it('draws the glow, the signals, the last trade and the dashboard by default', () => {
    const data = candles();
    const config = defaultConfig(indicator);
    config.inputs['atrLength'] = 5;
    const result = prism(data, { atrLength: 5 });
    const picture = prismPicture(data, result, config, texts);
    expect(picture.colors).toEqual({
      bull: '#10b981',
      bear: '#673ab7',
      tp: '#10b981',
      sl: '#673ab7',
    });
    expect(picture.glow).toHaveLength(result.bars.length);
    expect(picture.signals.map((s) => s.flip.kind)).toEqual(['sell']);
    expect(picture.signals[0].high).toBe(data.find((c) => c.time === result.flips[0].time)!.high);
    expect([picture.triangles, picture.labels, picture.gradeLine]).toEqual([true, true, true]);
    expect(picture.trade?.trade).toBe(result.trades[0]);
    expect(picture.trade?.show).toEqual({ sl: true, tp: [true, true, true] });
    expect(picture.dashboard?.footer).toBe('5/200/true');
    expect(picture.dashboard?.state.direction).toBe(-1);
  });

  it('leaves out what is switched off, and the dashboard without its texts', () => {
    const data = candles();
    const config = defaultConfig(indicator);
    for (const key of ['glow', 'levels', 'dashboard', 'triangles', 'showTp2']) {
      config.inputs[key] = false;
    }
    const picture = prismPicture(data, prism(data, { atrLength: 5 }), config, texts);
    expect(picture.glow).toEqual([]);
    expect(picture.trade).toBeNull();
    expect(picture.dashboard).toBeNull();
    expect(picture.triangles).toBe(false);
    const shown = prismPicture(
      data,
      prism(data, { atrLength: 5 }),
      defaultConfig(indicator),
      undefined,
    );
    expect(shown.dashboard).toBeNull();
  });
});
