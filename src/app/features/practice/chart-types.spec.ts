import { Candle } from '../../core/models/practice';
import { es } from '../../core/i18n/messages/es';
import { en } from '../../core/i18n/messages/en';
import { pt } from '../../core/i18n/messages/pt';
import {
  CHART_TYPES,
  CHART_TYPE_GROUPS,
  CHART_TYPE_ICONS,
  ShapeSeries,
  baselineOf,
  heikinAshi,
  isChartType,
  typePoints,
  withAlpha,
} from './chart-types';

const candles: Candle[] = [
  { time: 60, open: 10, high: 12, low: 9, close: 11, volume: 100 },
  { time: 120, open: 11, high: 13, low: 10, close: 12, volume: 400 },
  { time: 180, open: 12, high: 12.5, low: 10, close: 10.5, volume: 200 },
];
const colors = { up: '#00ff00', down: '#ff0000', line: '#0000ff', text: '#111111' };

describe('chart types', () => {
  it('lists every type once in the menu, with an icon and a name in each language', () => {
    const listed = CHART_TYPE_GROUPS.flatMap((g) => g.types);
    expect([...listed].sort()).toEqual([...CHART_TYPES].sort());
    for (const type of CHART_TYPES) {
      expect(CHART_TYPE_ICONS[type].length).toBeGreaterThan(0);
      for (const m of [es, en, pt]) expect(m.chart.chartTypes.names[type]).toBeTruthy();
    }
    expect(isChartType('heikin')).toBe(true);
    expect(isChartType('renko')).toBe(false);
    expect(isChartType(3)).toBe(false);
  });

  it('averages Heikin Ashi bars from the previous one', () => {
    const ha = heikinAshi(candles);
    expect(ha[0]).toEqual({ time: 60, open: 10.5, high: 12, low: 9, close: 10.5 });
    expect(ha[1].open).toBe(10.5);
    expect(ha[1].close).toBe(11.5);
    expect(ha[1].high).toBe(13);
    expect(ha[1].low).toBe(10);
  });

  it('draws hollow candles hollow when they close above their open, coloured by the last close', () => {
    const points = typePoints('hollow', candles, colors);
    expect(points[0]).toMatchObject({ color: 'rgba(0, 0, 0, 0)', borderColor: colors.up });
    expect(points[2]).toMatchObject({ color: colors.down, borderColor: colors.down });
  });

  it('sizes volume candles by the widest volume, and leaves bars without volume full', () => {
    const points = typePoints(
      'volume',
      [...candles, { ...candles[0], time: 240, volume: undefined }],
      colors,
    );
    expect(points.map((p) => p['weight'])).toEqual([0.25, 1, 0.5, undefined]);
    expect(typePoints('volume', [{ ...candles[0], volume: undefined }], colors)[0]['weight']).toBe(
      undefined,
    );
  });

  it('gives lines the closes and columns their direction', () => {
    expect(typePoints('line', candles, colors)).toEqual([
      { time: 60, value: 11 },
      { time: 120, value: 12 },
      { time: 180, value: 10.5 },
    ]);
    expect(typePoints('columns', candles, colors).map((p) => p['rising'])).toEqual([
      true,
      true,
      false,
    ]);
    expect(baselineOf(candles)).toBe(11.25);
    expect(baselineOf([])).toBe(0);
  });

  it('adds an alpha to hex colours only', () => {
    expect(withAlpha('#ff0080', 0.5)).toBe('rgba(255, 0, 128, 0.5)');
    expect(withAlpha('red', 0.5)).toBe('red');
  });

  it('scales its own series to what it draws', () => {
    const bar = { time: 60 as never, open: 1, high: 3, low: 0.5, close: 2 };
    expect(new ShapeSeries('columns').priceValueBuilder(bar)).toEqual([2]);
    expect(new ShapeSeries('hlc').priceValueBuilder(bar)).toEqual([0.5, 3, 2]);
    expect(new ShapeSeries('volume').isWhitespace({ time: 60 as never })).toBe(true);
    expect(new ShapeSeries('volume').isWhitespace(bar)).toBe(false);
  });
});
