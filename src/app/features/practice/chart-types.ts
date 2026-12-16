import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  CustomSeriesOptions,
  CustomSeriesPricePlotValues,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  IChartApi,
  ISeriesApi,
  LineSeries,
  LineType,
  PaneRendererCustomData,
  PriceToCoordinateConverter,
  SeriesType,
  Time,
  customSeriesDefaultOptions,
} from 'lightweight-charts';
import { Candle } from '../../core/models/practice';

/**
 * How the price is drawn (Cris, 2026-12-11, Operar only): candles as they come, or one of
 * TradingView's other chart types, each with our own look (mockup in project files
 * chart-types/mockup/). Kept per user in `users/{uid}/settings/chart` as `chartType`.
 */
export const CHART_TYPES = [
  'candles',
  'hollow',
  'volume',
  'bars',
  'heikin',
  'line',
  'markers',
  'step',
  'area',
  'hlc',
  'baseline',
  'columns',
  'highlow',
] as const;
export type ChartType = (typeof CHART_TYPES)[number];

/** The menu's sections, in order. */
export const CHART_TYPE_GROUPS: readonly {
  group: 'candles' | 'lines' | 'other';
  types: readonly ChartType[];
}[] = [
  { group: 'candles', types: ['candles', 'hollow', 'volume', 'bars', 'heikin'] },
  { group: 'lines', types: ['line', 'markers', 'step', 'area', 'hlc', 'baseline'] },
  { group: 'other', types: ['columns', 'highlow'] },
];

export const isChartType = (value: unknown): value is ChartType =>
  typeof value === 'string' && (CHART_TYPES as readonly string[]).includes(value);

/** Icons on a 24 px grid: outlines, and the parts drawn `filled`. */
export const CHART_TYPE_ICONS: Record<
  ChartType,
  readonly { d: string; filled?: boolean; faint?: boolean }[]
> = {
  candles: [{ d: 'M7 3v4M7 15v6M17 5v3M17 14v4' }, { d: 'M5 7h4v8H5zM15 8h4v6h-4z', filled: true }],
  hollow: [{ d: 'M7 3v4M7 15v6M17 5v3M17 14v4M5 7h4v8H5z' }, { d: 'M15 8h4v6h-4z', filled: true }],
  volume: [
    { d: 'M6 3v4M6 16v5M17 4v3M17 15v4' },
    { d: 'M4.5 7h3v9h-3zM13 7h8v8h-8z', filled: true },
  ],
  bars: [{ d: 'M7 4v16M4 8h3M7 16h3M16 3v14M13 6h3M16 13h3' }],
  heikin: [{ d: 'M7 5v3M7 16v4M17 3v4M17 13v5M5 8h4v8H5zM15 7h4v6h-4z' }],
  line: [{ d: 'M3 17l5-6 4 3 4-7 5 4' }],
  markers: [
    { d: 'M3 17l5-6 4 3 4-7 5 4' },
    {
      d: 'M6.4 11a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M10.4 14a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0M14.4 7a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0',
      filled: true,
    },
  ],
  step: [{ d: 'M3 17h4v-6h5v3h4V7h5' }],
  area: [
    { d: 'M3 17l5-6 4 3 4-7 5 4' },
    { d: 'M3 17l5-6 4 3 4-7 5 4v9H3z', filled: true, faint: true },
  ],
  hlc: [{ d: 'M3 10l5-5 4 3 4-5 5 3M3 18l5-4 4 3 4-6 5 4M3 14l5-4 4 3 4-6 5 3' }],
  baseline: [{ d: 'M3 12h2M8 12h2M13 12h2M18 12h2M3 15l4-6 4 2 3 5 3-9 4 4' }],
  columns: [{ d: 'M5 20v-8M9 20V9M13 20v-6M17 20V6M21 20v-9' }],
  highlow: [{ d: 'M5 6v10M10 9v9M15 4v10M20 8v8' }],
};

/** Colours the chart types draw with: the candles' (user's look) and the line blue. */
export interface ChartTypeColors {
  up: string;
  down: string;
  /** The candles' body outline (Heikin Ashi); the body's colour when missing. */
  borderUp?: string;
  borderDown?: string;
  line: string;
  /** The HLC area's close line: the chart's text colour, so it shows on any background. */
  text: string;
}

const TRANSPARENT = 'rgba(0, 0, 0, 0)';

/** `#rrggbb` (or anything else, unchanged) with an alpha. */
export function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!hex) return color;
  const [r, g, b] = hex.slice(1).map((h) => parseInt(h, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Heikin Ashi bars: averaged candles that smooth the trend. */
export function heikinAshi(candles: readonly Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const prev = out[out.length - 1];
    const close = (c.open + c.high + c.low + c.close) / 4;
    const open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2;
    out.push({
      time: c.time,
      open,
      high: Math.max(c.high, open, close),
      low: Math.min(c.low, open, close),
      close,
    });
  }
  return out;
}

/** Bars of the custom chart types: a candle and, for volume candles, how wide it is (0-1). */
export interface ShapeBar {
  time: Time;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Share of the widest body on the chart (volume candles); missing = full width. */
  weight?: number;
  /** Up or down colour of columns, by the previous close. */
  rising?: boolean;
}

type CanvasTarget = Parameters<ICustomSeriesPaneRenderer['draw']>[0];

type ShapeKind = 'volume' | 'hlc' | 'highlow' | 'columns';

interface ShapeOptions extends CustomSeriesOptions {
  upColor: string;
  downColor: string;
  lineColor: string;
  textColor: string;
}

/**
 * The chart types Lightweight Charts has no series for, drawn on the canvas: candles as wide as
 * their volume, the high-low-close area, high-low bars and columns of the close.
 */
export class ShapeSeries implements ICustomSeriesPaneView<Time, ShapeBar, ShapeOptions> {
  private data: PaneRendererCustomData<Time, ShapeBar> | null = null;
  private options: ShapeOptions | null = null;

  constructor(private readonly kind: ShapeKind) {}

  renderer(): ICustomSeriesPaneRenderer {
    return { draw: (target, toY) => this.draw(target, toY) };
  }

  update(data: PaneRendererCustomData<Time, ShapeBar>, options: ShapeOptions): void {
    this.data = data;
    this.options = options;
  }

  priceValueBuilder(bar: ShapeBar): CustomSeriesPricePlotValues {
    // Columns and the HLC area scale to what they draw; the last value is the close.
    return this.kind === 'columns' ? [bar.close] : [bar.low, bar.high, bar.close];
  }

  isWhitespace(bar: ShapeBar | { time: Time }): bar is { time: Time } {
    return (bar as Partial<ShapeBar>).close === undefined;
  }

  defaultOptions(): ShapeOptions {
    return {
      ...customSeriesDefaultOptions,
      upColor: '#089981',
      downColor: '#f23645',
      lineColor: '#2962ff',
      textColor: '#131722',
    };
  }

  private draw(target: CanvasTarget, toY: PriceToCoordinateConverter): void {
    const data = this.data;
    const options = this.options;
    if (!data || !options || !data.visibleRange) return;
    const bars = data.bars.slice(data.visibleRange.from, data.visibleRange.to + 1);
    if (!bars.length) return;
    target.useBitmapCoordinateSpace(
      ({ context: c, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }) => {
        const y = (price: number) => (toY(price) ?? 0) * vr;
        const spacing = data.barSpacing * hr;
        if (this.kind === 'hlc') {
          const points = bars.map((b) => ({
            x: b.x * hr,
            high: y(b.originalData.high),
            low: y(b.originalData.low),
            close: y(b.originalData.close),
          }));
          const band = (edge: 'high' | 'low', color: string) => {
            c.beginPath();
            points.forEach((p, i) => (i ? c.lineTo(p.x, p[edge]) : c.moveTo(p.x, p[edge])));
            for (let i = points.length - 1; i >= 0; i--) c.lineTo(points[i].x, points[i].close);
            c.closePath();
            c.fillStyle = color;
            c.fill();
          };
          const line = (key: 'high' | 'low' | 'close', color: string, width: number) => {
            c.beginPath();
            points.forEach((p, i) => (i ? c.lineTo(p.x, p[key]) : c.moveTo(p.x, p[key])));
            c.strokeStyle = color;
            c.lineWidth = width * hr;
            c.stroke();
          };
          band('high', withAlpha(options.upColor, 0.22));
          band('low', withAlpha(options.downColor, 0.22));
          line('high', withAlpha(options.upColor, 0.8), 1);
          line('low', withAlpha(options.downColor, 0.8), 1);
          line('close', options.textColor, 1.5);
          return;
        }
        for (const b of bars) {
          const bar = b.originalData;
          const x = b.x * hr;
          if (this.kind === 'highlow') {
            const w = Math.max(hr, Math.round(spacing * 0.6));
            c.fillStyle = options.lineColor;
            c.fillRect(
              Math.round(x - w / 2),
              y(bar.high),
              w,
              Math.max(vr, y(bar.low) - y(bar.high)),
            );
          } else if (this.kind === 'columns') {
            const w = Math.max(hr, Math.round(spacing * 0.7));
            const top = y(bar.close);
            c.fillStyle = withAlpha(
              bar.rising === false ? options.downColor : options.upColor,
              0.75,
            );
            c.fillRect(Math.round(x - w / 2), top, w, Math.max(0, bitmapSize.height - top));
          } else {
            const up = bar.close >= bar.open;
            c.fillStyle = up ? options.upColor : options.downColor;
            const wick = Math.max(1, Math.floor(hr));
            c.fillRect(
              Math.round(x - wick / 2),
              y(bar.high),
              wick,
              Math.max(vr, y(bar.low) - y(bar.high)),
            );
            const w = Math.max(wick, Math.round(spacing * (0.2 + 0.7 * (bar.weight ?? 1))));
            const top = y(Math.max(bar.open, bar.close));
            const bottom = y(Math.min(bar.open, bar.close));
            c.fillRect(Math.round(x - w / 2), top, w, Math.max(vr, bottom - top));
          }
        }
      },
    );
  }
}

type AnySeries = ISeriesApi<SeriesType, Time>;

/** One point of the series drawn for a type (its data differs per series kind). */
export type TypePoint = Record<string, unknown> & { time: Time };

/**
 * The points a chart type draws for the candles. The hollow candles and columns colour each bar
 * by the previous close, as TradingView does; volume candles size their body by the volume.
 */
export function typePoints(
  type: ChartType,
  candles: readonly Candle[],
  colors: ChartTypeColors,
): TypePoint[] {
  const time = (c: Candle) => c.time as Time;
  switch (type) {
    case 'heikin':
      return heikinAshi(candles).map((c) => ({ ...ohlc(c), time: time(c) }));
    case 'hollow':
      return candles.map((c, i) => {
        const color = c.close >= (i ? candles[i - 1].close : c.open) ? colors.up : colors.down;
        return {
          ...ohlc(c),
          time: time(c),
          color: c.close >= c.open ? TRANSPARENT : color,
          borderColor: color,
          wickColor: color,
        };
      });
    case 'volume': {
      const top = Math.max(0, ...candles.map((c) => c.volume ?? 0));
      return candles.map((c) => ({
        ...ohlc(c),
        time: time(c),
        ...(top > 0 && c.volume !== undefined ? { weight: c.volume / top } : {}),
      }));
    }
    case 'columns':
      return candles.map((c, i) => ({
        ...ohlc(c),
        time: time(c),
        rising: c.close >= (i ? candles[i - 1].close : c.open),
      }));
    case 'bars':
    case 'hlc':
    case 'highlow':
    case 'candles':
      return candles.map((c) => ({ ...ohlc(c), time: time(c) }));
    default:
      return candles.map((c) => ({ time: time(c), value: c.close }));
  }
}

const ohlc = (c: Candle) => ({ open: c.open, high: c.high, low: c.low, close: c.close });

/**
 * Adds the series that draws `type` (none for plain candles, which the chart's own candle series
 * shows). The baseline sits at the middle of the closes given.
 */
export function addTypeSeries(
  chart: IChartApi,
  type: ChartType,
  colors: ChartTypeColors,
  candles: readonly Candle[],
): AnySeries | null {
  const candle = {
    upColor: colors.up,
    downColor: colors.down,
    borderUpColor: colors.borderUp ?? colors.up,
    borderDownColor: colors.borderDown ?? colors.down,
    wickUpColor: colors.up,
    wickDownColor: colors.down,
  };
  const line = { color: colors.line, lineWidth: 2 as const };
  const shape = (kind: ShapeKind) =>
    chart.addCustomSeries(new ShapeSeries(kind), {
      upColor: colors.up,
      downColor: colors.down,
      lineColor: colors.line,
      textColor: colors.text,
      color: kind === 'highlow' ? colors.line : colors.up,
    }) as unknown as AnySeries;
  switch (type) {
    case 'candles':
      return null;
    case 'hollow':
    case 'heikin':
      return chart.addSeries(CandlestickSeries, candle);
    case 'bars':
      return chart.addSeries(BarSeries, { upColor: colors.up, downColor: colors.down });
    case 'line':
      return chart.addSeries(LineSeries, line);
    case 'markers':
      return chart.addSeries(LineSeries, {
        ...line,
        pointMarkersVisible: true,
        pointMarkersRadius: 2.5,
      });
    case 'step':
      return chart.addSeries(LineSeries, { ...line, lineType: LineType.WithSteps });
    case 'area':
      return chart.addSeries(AreaSeries, {
        lineColor: colors.line,
        lineWidth: 2,
        topColor: withAlpha(colors.line, 0.35),
        bottomColor: withAlpha(colors.line, 0.02),
      });
    case 'baseline':
      return chart.addSeries(BaselineSeries, {
        baseValue: { type: 'price', price: baselineOf(candles) },
        lineWidth: 2,
        topLineColor: colors.up,
        topFillColor1: withAlpha(colors.up, 0.28),
        topFillColor2: withAlpha(colors.up, 0.04),
        bottomLineColor: colors.down,
        bottomFillColor1: withAlpha(colors.down, 0.04),
        bottomFillColor2: withAlpha(colors.down, 0.28),
      });
    case 'volume':
    case 'hlc':
    case 'highlow':
    case 'columns':
      return shape(type);
  }
}

/** The baseline's price: halfway between the lowest and highest close. */
export function baselineOf(candles: readonly Candle[]): number {
  if (!candles.length) return 0;
  const closes = candles.map((c) => c.close);
  return (Math.min(...closes) + Math.max(...closes)) / 2;
}
