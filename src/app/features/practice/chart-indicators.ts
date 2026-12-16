import {
  BaselineSeries,
  HistogramSeries,
  IChartApi,
  ISeriesApi,
  LineData,
  LineSeries,
  LineStyle,
  LineWidth,
  SeriesType,
  Time,
  WhitespaceData,
  createSeriesMarkers,
} from 'lightweight-charts';
import { Candle } from '../../core/models/practice';
import {
  Divergence,
  Indicator,
  IndicatorConfig,
  IndicatorPoint,
  OVERLAY_KINDS,
  PlotPoint,
  RSI_COLORS,
  RSI_LEVELS,
  RSI_OVERBOUGHT,
  RSI_OVERSOLD,
  STOCHASTIC_LEVELS,
  ADX_TREND,
  computeIndicator,
  fade,
  indicatorLabel,
  rsiDivergences,
} from './indicators';
import { IndicatorTag, IndicatorTags } from './indicator-tags';
import { roundPrice } from './practice-format';
import { ChartOverlay } from './chart-overlay';
import { OverlayTexts, overlayShapes } from './overlay-shapes';
import { prism, prismOptions } from './prism';
import { PrismPrimitive, prismPicture } from './prism-primitive';

/** Where the boxes and levels of sessions, pivots, gaps and structure are drawn. */
export interface OverlayHost {
  /** The candles' series, which carries them. */
  series: () => ISeriesApi<SeriesType> | undefined;
  texts: () => OverlayTexts;
  font?: () => string;
}

/** Height (px) of an indicator's pane under the candles when it is the only one (Cris: a bit
 * shorter than the first 110 px; the separator still drags it taller). */
export const INDICATOR_PANE_HEIGHT = 85;
/** With several panes under the candles: how much taller the candles' pane is than each. */
export const CANDLES_STRETCH = 2.5;
/** Share of the chart an indicator pane without a saved height gets next to ones with it. */
export const DEFAULT_PANE_SHARE = 0.15;
/** Bounds of a saved pane share, so a pane never vanishes nor hides the candles. */
export const MIN_PANE_SHARE = 0.05;
export const MAX_PANE_SHARE = 0.8;

/**
 * How tall the user left each indicator pane (Cris, 2026-12-11: the RSI's height must stay),
 * by indicator id, as a share (0-1) of the panes' total height, so it fits any screen.
 */
export type PaneSizes = Readonly<Record<string, number>>;

/** Keeps only pane shares that are numbers within bounds. */
export function readPaneSizes(value: unknown): Record<string, number> {
  const sizes: Record<string, number> = {};
  if (value && typeof value === 'object') {
    for (const [id, share] of Object.entries(value as Record<string, unknown>)) {
      if (typeof share === 'number' && share >= MIN_PANE_SHARE && share <= MAX_PANE_SHARE) {
        sizes[id] = share;
      }
    }
  }
  return sizes;
}

/**
 * Stretch factors for the candles' pane and each indicator pane below it (in order) from the
 * saved shares; null when none of these panes has one (the defaults apply).
 */
export function paneStretch(ids: readonly string[], sizes: PaneSizes): number[] | null {
  if (!ids.some((id) => sizes[id] !== undefined)) {
    return null;
  }
  const shares = ids.map((id) => sizes[id] ?? DEFAULT_PANE_SHARE);
  const sum = shares.reduce((a, b) => a + b, 0);
  // The candles always keep at least a fifth of the chart.
  const scale = sum > 0.8 ? 0.8 / sum : 1;
  const own = shares.map((share) => share * scale);
  return [1 - own.reduce((a, b) => a + b, 0), ...own];
}

/** Each indicator pane's share of the panes' total height, by id, rounded to 0.001. */
export function measurePaneSizes(
  ids: readonly string[],
  heights: readonly number[],
): Record<string, number> {
  const total = heights.reduce((a, b) => a + b, 0);
  const sizes: Record<string, number> = {};
  if (total <= 0) {
    return sizes;
  }
  ids.forEach((id, i) => {
    const height = heights[i + 1];
    if (height !== undefined) {
      const share = Math.round((height / total) * 1000) / 1000;
      sizes[id] = Math.min(MAX_PANE_SHARE, Math.max(MIN_PANE_SHARE, share));
    }
  });
  return sizes;
}

/** Colors of the page the indicators use: their guides and the volume bars. */
export interface IndicatorColors {
  muted: string;
  candleUp: string;
  candleDown: string;
}

/** An indicator to draw with the user's setup. */
export interface ShownIndicator {
  indicator: Indicator;
  config: IndicatorConfig;
}

/** An indicator pane under the candles: its indicator's id and a series on its price scale. */
export interface IndicatorPane {
  id: string;
  series: ISeriesApi<SeriesType>;
}

/** An indicator on the chart: its series, and how to feed them the candles shown. */
interface Drawn {
  series: ISeriesApi<SeriesType>[];
  update: (candles: Candle[]) => void;
  /** Takes off what is not a series (an overlay). */
  dispose?: () => void;
}

const QUIET = {
  priceLineVisible: false,
  lastValueVisible: false,
  crosshairMarkerVisible: false,
};

const data = (points: PlotPoint[], price: boolean): (LineData<Time> | WhitespaceData<Time>)[] =>
  points.map((p) =>
    p.value === undefined
      ? { time: p.time as Time }
      : {
          time: p.time as Time,
          // Prices at price precision: float noise on flat prices would stretch the scale.
          value: price ? roundPrice(p.value) : p.value,
          ...(p.color ? { color: p.color } : {}),
        },
  );

/**
 * Draws the indicators switched on, each with its user's setup: those on the candles in the
 * candles' pane, the others (RSI, MACD, Stochastic, ATR) each in a pane of its own, in menu
 * order. A change of indicators or of any setup draws them all again (panes are numbered in
 * order, and lightweight-charts drops a pane once its last series goes); new candles only feed
 * them.
 */
export class ChartIndicators {
  private drawn: Drawn[] = [];
  private layout = '';
  private own: IndicatorPane[] = [];
  /** The pane shares last applied, so the same ones are not laid out again. */
  private sized = '';
  /** The names written on the chart, and the series each set is attached to. */
  private tags: { primitive: IndicatorTags; series: ISeriesApi<SeriesType> }[] = [];

  constructor(
    private readonly chart: IChartApi,
    private readonly colors: () => IndicatorColors,
    private readonly overlay?: OverlayHost,
  ) {}

  /** Draws the indicators; true when their panes were laid out (or sized) again. */
  draw(candles: Candle[], shown: ShownIndicator[], sizes: PaneSizes = {}): boolean {
    const layout = JSON.stringify(shown.map(({ indicator, config }) => [indicator.id, config]));
    const changed = layout !== this.layout;
    let resized = false;
    if (changed) {
      this.clear();
      this.layout = layout;
      let pane = 0;
      this.drawn = shown.map(({ indicator, config }) => {
        const own = indicator.pane === 'own';
        const drawn = this.build(indicator, config, own ? ++pane : 0);
        if (own) {
          this.own.push({ id: indicator.id, series: drawn.series[0] });
        }
        return drawn;
      });
      this.placeTags(shown);
      this.sized = '';
    }
    const ids = this.own.map((p) => p.id);
    const sized = JSON.stringify(ids.map((id) => sizes[id] ?? null));
    if (sized !== this.sized) {
      this.sized = sized;
      const panes = this.chart.panes();
      const stretch = paneStretch(ids, sizes);
      if (stretch) {
        // As tall as the user left them (Cris, 2026-12-11).
        panes.forEach((p, i) => stretch[i] !== undefined && p.setStretchFactor(stretch[i]));
      } else if (changed && ids.length === 1) {
        // The candles keep most of the chart: one pane under them is as tall as the RSI's
        // always was; several share the rest, each a part of what the candles get.
        panes[1]?.setHeight(INDICATOR_PANE_HEIGHT);
      } else if (changed && ids.length > 1) {
        panes.forEach((p, i) => p.setStretchFactor(i === 0 ? CANDLES_STRETCH : 1));
      }
      resized = true;
    }
    this.drawn.forEach((d) => d.update(candles));
    return changed || resized;
  }

  /** The panes under the candles, from the top: pane 1 is the first one. */
  panes(): readonly IndicatorPane[] {
    return this.own;
  }

  /** Takes every indicator off the chart. */
  clear(): void {
    this.tags.forEach(({ primitive, series }) => series.detachPrimitive(primitive));
    this.tags = [];
    this.drawn.flatMap((d) => d.series).forEach((s) => this.chart.removeSeries(s));
    this.drawn.forEach((d) => d.dispose?.());
    this.drawn = [];
    this.own = [];
    this.layout = '';
    this.sized = '';
  }

  /**
   * Writes what each indicator is (unless switched off in its settings): lines on the candles
   * at their end, panes of their own at their top left. Overlays carry their own words.
   */
  private placeTags(shown: ShownIndicator[]): void {
    const onCandles: IndicatorTag[] = [];
    shown.forEach(({ indicator, config }, i) => {
      const text = indicatorLabel(indicator, config);
      const series = this.drawn[i]?.series[0];
      if (!config.label || !text || !series || OVERLAY_KINDS.includes(indicator.kind)) {
        return;
      }
      const color = config.colors[indicator.plots[0]?.key] ?? indicator.color;
      if (indicator.pane === 'own') {
        this.attachTags(series, [{ text, color }]);
      } else {
        onCandles.push({ text, color, line: series });
      }
    });
    const candles = this.overlay?.series();
    if (onCandles.length && candles) {
      this.attachTags(candles, onCandles);
    }
  }

  private attachTags(series: ISeriesApi<SeriesType>, tags: IndicatorTag[]): void {
    const primitive = new IndicatorTags(this.overlay?.font);
    series.attachPrimitive(primitive);
    primitive.setTags(tags);
    this.tags.push({ primitive, series });
  }

  private build(indicator: Indicator, config: IndicatorConfig, pane: number): Drawn {
    if (OVERLAY_KINDS.includes(indicator.kind)) {
      return this.buildOverlay(indicator, config);
    }
    const chart = this.chart;
    const price = pane === 0;
    const series: ISeriesApi<SeriesType>[] = [];
    const line = (key: string, extra: object = {}) => {
      const s = chart.addSeries(
        LineSeries,
        {
          ...QUIET,
          color: config.colors[key],
          lineWidth: (config.widths[key] ?? 1) as LineWidth,
          ...extra,
        },
        pane,
      );
      series.push(s);
      return s;
    };
    const guides = (s: ISeriesApi<'Line'>, levels: number[], color: (level: number) => string) =>
      levels.forEach((level) =>
        s.createPriceLine({
          price: level,
          color: color(level),
          lineStyle: LineStyle.Dotted,
          lineWidth: 1,
          axisLabelVisible: false,
          title: '',
        }),
      );
    // The main line shows its last value on the scale unless switched off in its settings
    // (on by default in a pane of its own, off on the candles).
    const main = config.values ? { lastValueVisible: true } : {};
    const compute = (candles: Candle[]) => computeIndicator(indicator, candles, config);
    const feed =
      (lines: Record<string, ISeriesApi<'Line'>>) =>
      (candles: Candle[]): void => {
        const { plots } = compute(candles);
        Object.entries(lines).forEach(([key, s]) => s.setData(data(plots[key], price)));
      };
    const muted = () => this.colors().muted;
    const result = (update: (candles: Candle[]) => void): Drawn => ({ series, update });

    switch (indicator.kind) {
      case 'volume': {
        // Bars along the foot of the candles, on a scale of their own, as in TradingView.
        const bars = chart.addSeries(
          HistogramSeries,
          {
            priceScaleId: 'volume',
            priceFormat: { type: 'volume' },
            priceLineVisible: false,
            lastValueVisible: false,
          },
          0,
        );
        bars.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        series.push(bars);
        return result((candles) => {
          // Each bar in its candle's color, faded so the candles stay in front.
          const { candleUp, candleDown } = this.colors();
          bars.setData(
            compute(candles).plots['volume'].map((p, i) => ({
              time: p.time as Time,
              value: p.value!,
              color: fade(candles[i].close >= candles[i].open ? candleUp : candleDown),
            })),
          );
        });
      }
      case 'rsi':
        return result(this.rsi(indicator, config, pane, series, line, guides));
      case 'macd': {
        const histogram = chart.addSeries(HistogramSeries, { ...QUIET }, pane);
        series.push(histogram);
        const lines = { macd: line('macd', main), signal: line('signal') };
        guides(lines.macd, [0], muted);
        return result((candles) => {
          feed(lines)(candles);
          histogram.setData(data(compute(candles).plots['histogram'], false));
        });
      }
      case 'stochastic': {
        const lines = { k: line('k', main), d: line('d') };
        guides(lines.k, STOCHASTIC_LEVELS, muted);
        return result(feed(lines));
      }
      case 'adx': {
        // The ADX in front, its DIs behind, and the dotted 25 that splits trend from range.
        const lines = { adx: line('adx', main), plus: line('plus'), minus: line('minus') };
        guides(lines.adx, [ADX_TREND], muted);
        return result(feed(lines));
      }
      case 'supertrend': {
        // One line, green under the price going up and red above it going down. Each bar's
        // color paints the segment to the next, so the bar before a flip is transparent: the
        // line breaks there instead of jumping across the candles, as in TradingView.
        const trend = line('up', main);
        const marks = createSeriesMarkers(trend, []);
        return result((candles) => {
          const { plots, signals } = compute(candles);
          const { up, down } = plots;
          trend.setData(
            data(
              up.map((p, i) => {
                const rising = p.value !== undefined;
                const flips = i + 1 < up.length && (up[i + 1].value !== undefined) !== rising;
                return {
                  time: p.time,
                  value: rising ? p.value : down[i].value,
                  color: flips ? 'transparent' : config.colors[rising ? 'up' : 'down'],
                };
              }),
              true,
            ),
          );
          // Buy and sell labels where the trend flips, as TradingView's "Supertrend" signals.
          marks.setMarkers(
            signals.map((s) => ({
              time: s.time as Time,
              position: s.kind === 'buy' ? 'belowBar' : 'aboveBar',
              shape: s.kind === 'buy' ? 'arrowUp' : 'arrowDown',
              color: s.kind === 'buy' ? config.colors['up'] : config.colors['down'],
              text: s.kind === 'buy' ? 'BUY' : 'SELL',
            })),
          );
        });
      }
      case 'prism': {
        // The trail as one line in the trend's colors, broken at each flip as SuperTrend's;
        // the glow, signals, levels and dashboard are drawn by its primitive.
        const trail = line('bull', main);
        const extras = new PrismPrimitive(this.overlay?.font);
        trail.attachPrimitive(extras);
        const hidden = config.inputs['trail'] === false;
        return result((candles) => {
          const found = prism(candles, prismOptions(config));
          const bars = found.bars;
          trail.setData(
            data(
              bars.map((b, i) => {
                const flips = i + 1 < bars.length && bars[i + 1].direction !== b.direction;
                return {
                  time: b.time,
                  value: b.trail,
                  color:
                    hidden || flips
                      ? 'transparent'
                      : config.colors[b.direction === 1 ? 'bull' : 'bear'],
                };
              }),
              true,
            ),
          );
          extras.setPicture(prismPicture(candles, found, config, this.overlay?.texts().prism));
        });
      }
      case 'vwap': {
        // A new average each day: the last bar of a day doesn't join the next day's first.
        const vwap = line('vwap', main);
        return result((candles) => {
          const points = compute(candles).plots['vwap'];
          const day = (t: number) => Math.floor(t / 86_400);
          vwap.setData(
            data(
              points.map((p, i) =>
                i + 1 < points.length && day(points[i + 1].time) !== day(p.time)
                  ? { ...p, color: 'transparent' }
                  : p,
              ),
              true,
            ),
          );
        });
      }
      default: {
        // Lines only: EMA, Bollinger Bands, ATR.
        const lines = Object.fromEntries(
          indicator.plots.map((plot, i) => [plot.key, line(plot.key, i === 0 ? main : {})]),
        );
        return result(feed(lines));
      }
    }
  }

  /** Sessions, pivots, gaps or structure: shapes on the candles' canvas, no series. */
  private buildOverlay(indicator: Indicator, config: IndicatorConfig): Drawn {
    const host = this.overlay;
    const series = host?.series();
    if (!host || !series) {
      return { series: [], update: () => undefined };
    }
    const overlay = new ChartOverlay(host.font);
    series.attachPrimitive(overlay);
    return {
      series: [],
      update: (candles) => {
        const shapes = overlayShapes(indicator, candles, config, host.texts());
        // Labels off: the boxes and levels without their words (a swing's HH is the drawing).
        overlay.setShapes(
          config.label
            ? shapes
            : shapes.map((shape) =>
                shape.kind === 'text' ? shape : { ...shape, label: undefined },
              ),
        );
      },
      dispose: () => series.detachPrimitive(overlay),
    };
  }

  /**
   * The RSI with its dotted guides, its smoothing average, its overbought and oversold zones
   * shaded red and green and, unless switched off, its divergences as TradingView draws them:
   * green "Bull" and red "Bear" lines between the RSI pivots that diverge from the price.
   */
  private rsi(
    indicator: Indicator,
    config: IndicatorConfig,
    pane: number,
    series: ISeriesApi<SeriesType>[],
    line: (key: string, extra?: object) => ISeriesApi<'Line'>,
    guides: (s: ISeriesApi<'Line'>, levels: number[], color: (level: number) => string) => void,
  ): (candles: Candle[]) => void {
    const chart = this.chart;
    const rsi = line('rsi', config.values ? { lastValueVisible: true } : {});
    // The overbought and oversold limits in the colors of their zones.
    guides(rsi, RSI_LEVELS, (level) =>
      level === RSI_OVERBOUGHT
        ? RSI_COLORS.bear
        : level === RSI_OVERSOLD
          ? RSI_COLORS.bull
          : this.colors().muted,
    );
    // The RSI alone sets its pane's scale, not these lines, shades or labels.
    const quiet = { ...QUIET, autoscaleInfoProvider: () => null };
    const smoothing = line('smoothing', quiet);
    const zone = (level: number, color: string, above: boolean) => {
      const s = chart.addSeries(
        BaselineSeries,
        {
          ...quiet,
          baseValue: { type: 'price', price: level },
          lineVisible: false,
          topFillColor1: above ? color : 'transparent',
          topFillColor2: above ? color : 'transparent',
          bottomFillColor1: above ? 'transparent' : color,
          bottomFillColor2: above ? 'transparent' : color,
        },
        pane,
      );
      series.push(s);
      return s;
    };
    const zones = [
      zone(RSI_OVERBOUGHT, fade(RSI_COLORS.bear, 0.25), true),
      zone(RSI_OVERSOLD, fade(RSI_COLORS.bull, 0.25), false),
    ];
    const divergences = config.inputs['divergences']
      ? (['bull', 'bear'] as const).map((kind) => {
          const s = chart.addSeries(
            LineSeries,
            { ...quiet, color: RSI_COLORS[kind], lineWidth: 2 },
            pane,
          );
          series.push(s);
          return { kind, line: s, marks: createSeriesMarkers(s, []) };
        })
      : [];
    return (candles) => {
      const { plots } = computeIndicator(indicator, candles, config);
      const points = plots['rsi'] as IndicatorPoint[];
      const rsiData = data(points, false);
      rsi.setData(rsiData);
      smoothing.setData(data(plots['smoothing'], false));
      zones.forEach((z) => z.setData(rsiData));
      if (!divergences.length) {
        return;
      }
      const found = rsiDivergences(candles, points);
      for (const { kind, line: s, marks } of divergences) {
        const list = found.filter((d) => d.kind === kind);
        s.setData(divergenceSegments(list, RSI_COLORS[kind]));
        marks.setMarkers(
          list.map((d) => ({
            time: d.to.time as Time,
            position: kind === 'bull' ? 'belowBar' : 'aboveBar',
            shape: 'square',
            size: 0,
            color: RSI_COLORS[kind],
            text: kind === 'bull' ? 'Bull' : 'Bear',
          })),
        );
      }
    };
  }
}

/**
 * The divergences as one line series, drawn as TradingView's RSI draws them: a line through its
 * pivots, seen only from pivot to pivot where they diverge. Lightweight Charts does not break a
 * line at a bar without value, and colors each piece of line as the point it starts from, so a
 * pivot that starts a divergence takes its color and the others are transparent; consecutive
 * divergences share their pivot. One that starts before the previous ends is left out, as a
 * series' times must go forward.
 */
export function divergenceSegments(list: Divergence[], color: string): LineData<Time>[] {
  const data: LineData<Time>[] = [];
  const hidden = 'transparent';
  for (const { from, to } of list) {
    const last = data.at(-1);
    if (last && from.time < (last.time as number)) {
      continue;
    }
    if (last && from.time === last.time) {
      last.color = color;
    } else {
      data.push({ time: from.time as Time, value: from.value, color });
    }
    data.push({ time: to.time as Time, value: to.value, color: hidden });
  }
  return data;
}
