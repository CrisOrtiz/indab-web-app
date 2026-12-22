import {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { Candle } from '../../core/models/practice';
import { IndicatorConfig, fade } from './indicators';
import {
  PrismFlip,
  PrismRegime,
  PrismResult,
  PrismState,
  PrismTrade,
  prismOptions,
  prismState,
} from './prism';

/** The dashboard's words, translated (`chart.prism` in the messages). */
export interface PrismTexts {
  trend: string;
  up: string;
  down: string;
  bars: (count: number) => string;
  checks: string;
  momentum: string;
  volume: string;
  candle: string;
  need: (count: number) => string;
  regime: string;
  regimes: Record<PrismRegime, string>;
  multiplier: string;
  trailLevel: string;
  support: string;
  resistance: string;
  distance: string;
  lastSignal: string;
  ago: (count: number) => string;
  none: string;
  position: string;
  positions: Record<PrismState['position'], string>;
  footer: (atrLength: number, window: number, grading: boolean) => string;
}

/** A bar of the trail with its close, for the glow between them. */
export interface PrismGlowPoint {
  time: number;
  trail: number;
  close: number;
  direction: 1 | -1;
}

/** Everything the PRISM draws besides its line, with the user's setup applied. */
export interface PrismPicture {
  colors: { bull: string; bear: string; tp: string; sl: string };
  glow: PrismGlowPoint[];
  /** Signals to mark, with the bar's high and low to sit by. */
  signals: { flip: PrismFlip; high: number; low: number }[];
  triangles: boolean;
  labels: boolean;
  gradeLine: boolean;
  /** The last signal's levels, drawn up to `to` (its end, or the last bar). */
  trade: { trade: PrismTrade; to: number; show: { sl: boolean; tp: boolean[] } } | null;
  dashboard: { state: PrismState; texts: PrismTexts; footer: string } | null;
}

/** What the PRISM draws over `candles` (computed as `result`) with the user's setup. */
export function prismPicture(
  candles: Candle[],
  result: PrismResult,
  config: IndicatorConfig,
  texts: PrismTexts | undefined,
): PrismPicture {
  const input = config.inputs;
  const on = (key: string) => input[key] !== false;
  const options = prismOptions(config);
  const byTime = new Map(candles.map((c) => [c.time, c]));
  const last = candles.at(-1);
  const trade = result.trades.at(-1);
  const state = texts ? prismState(candles, result, options.checksRequired) : null;
  return {
    colors: {
      bull: config.colors['bull'],
      bear: config.colors['bear'],
      tp: config.colors['tp'],
      sl: config.colors['sl'],
    },
    glow: on('glow')
      ? result.bars.map((b) => ({
          time: b.time,
          trail: b.trail,
          close: byTime.get(b.time)!.close,
          direction: b.direction,
        }))
      : [],
    signals: result.flips
      .filter((f) => f.signal)
      .map((flip) => ({
        flip,
        high: byTime.get(flip.time)!.high,
        low: byTime.get(flip.time)!.low,
      })),
    triangles: on('triangles'),
    labels: on('signals'),
    gradeLine: on('gradeLine'),
    trade:
      on('levels') && trade && last
        ? {
            trade,
            to: trade.end ?? last.time,
            show: { sl: on('showSl'), tp: [on('showTp1'), on('showTp2'), on('showTp3')] },
          }
        : null,
    dashboard:
      on('dashboard') && texts && state
        ? {
            state,
            texts,
            footer: texts.footer(options.atrLength, options.rankWindow, options.grading),
          }
        : null,
  };
}

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0];
type Ctx = CanvasRenderingContext2D;

const TRIANGLE = 5;

/**
 * The PRISM's extras on the candles' pane (Cris, 2026-12-16, as TradingView's PRISM [JOAT]): a
 * glow between the trail and the closes, triangles and BUY/SELL labels with their grade, the
 * last signal's stop loss and targets, and a dashboard at the top right. A series primitive of
 * the trail's own line, so it follows the chart at no cost.
 */
export class PrismPrimitive implements ISeriesPrimitive<Time> {
  private picture: PrismPicture | null = null;
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[] = [
    this.view('bottom', (target) => this.render(target, 'back')),
    this.view('top', (target) => this.render(target, 'front')),
  ];

  constructor(private readonly font: () => string = () => 'sans-serif') {}

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.series = param.series;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  setPicture(picture: PrismPicture | null): void {
    this.picture = picture;
    this.requestUpdate?.();
  }

  private view(order: PrimitivePaneViewZOrder, draw: (target: Target) => void): IPrimitivePaneView {
    return { zOrder: () => order, renderer: () => ({ draw }) };
  }

  private render(target: Target, layer: 'back' | 'front'): void {
    const chart = this.chart;
    const series = this.series;
    const picture = this.picture;
    if (!chart || !series || !picture) return;
    const scale = chart.timeScale();
    const x = (time: number) => scale.timeToCoordinate(time as Time);
    const y = (price: number) => series.priceToCoordinate(price);
    const format = (value: number) => series.priceFormatter().format(value);
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.font = `11px ${this.font()}`;
      if (layer === 'back') {
        this.glow(ctx, picture, x, y);
        this.zones(ctx, picture, x, y, mediaSize.width);
        return;
      }
      this.levels(ctx, picture, x, y, format, mediaSize.width);
      this.marks(ctx, picture, x, y);
      if (picture.dashboard) {
        this.dashboard(ctx, picture.dashboard, format, mediaSize.width);
      }
    });
  }

  /** The trail's glow: the space between it and the closes, in the trend's color. */
  private glow(
    ctx: Ctx,
    picture: PrismPicture,
    x: (t: number) => number | null,
    y: (p: number) => number | null,
  ): void {
    if (!picture.glow.length) return;
    let run: { x: number; trail: number; close: number }[] = [];
    let direction = picture.glow[0].direction;
    const flush = () => {
      if (run.length > 1) {
        const color = direction === 1 ? picture.colors.bull : picture.colors.bear;
        ctx.fillStyle = fade(color, 0.14);
        ctx.beginPath();
        run.forEach((p, i) => (i ? ctx.lineTo(p.x, p.trail) : ctx.moveTo(p.x, p.trail)));
        [...run].reverse().forEach((p) => ctx.lineTo(p.x, p.close));
        ctx.closePath();
        ctx.fill();
      }
      run = [];
    };
    for (const point of picture.glow) {
      if (point.direction !== direction) {
        flush();
        direction = point.direction;
      }
      const left = x(point.time);
      const trail = y(point.trail);
      const close = y(point.close);
      if (left === null || trail === null || close === null) {
        flush();
        continue;
      }
      run.push({ x: left, trail, close });
    }
    flush();
  }

  /** The last signal's risk (entry to stop) and reward (entry to the last target shown). */
  private zones(
    ctx: Ctx,
    picture: PrismPicture,
    x: (t: number) => number | null,
    y: (p: number) => number | null,
    width: number,
  ): void {
    const shown = picture.trade;
    if (!shown) return;
    const { trade, to, show } = shown;
    const left = x(trade.flip.time);
    const right = x(to);
    if (left === null || right === null || right < 0 || left > width) return;
    const entry = y(trade.entry);
    const box = (price: number, color: string) => {
      const edge = y(price);
      if (entry === null || edge === null) return;
      ctx.fillStyle = fade(color, 0.12);
      ctx.fillRect(left, Math.min(entry, edge), right - left, Math.abs(edge - entry));
    };
    if (show.sl) box(trade.sl, picture.colors.sl);
    const last = [2, 1, 0].find((k) => show.tp[k]);
    if (last !== undefined) box(trade.tp[last], picture.colors.tp);
  }

  /** The entry, stop and targets of the last signal, each with its tag at the right end. */
  private levels(
    ctx: Ctx,
    picture: PrismPicture,
    x: (t: number) => number | null,
    y: (p: number) => number | null,
    format: (v: number) => string,
    width: number,
  ): void {
    const shown = picture.trade;
    if (!shown) return;
    const { trade, to, show } = shown;
    const left = x(trade.flip.time);
    const right = x(to);
    if (left === null || right === null || right < 0 || left > width) return;
    const signal = trade.flip.kind === 'buy' ? picture.colors.bull : picture.colors.bear;
    const lines: { price: number; text: string; color: string }[] = [
      { price: trade.entry, text: trade.flip.kind.toUpperCase(), color: signal },
    ];
    if (show.sl) lines.push({ price: trade.sl, text: 'SL', color: picture.colors.sl });
    trade.tp.forEach((price, k) => {
      if (show.tp[k]) lines.push({ price, text: `TP${k + 1}`, color: picture.colors.tp });
    });
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const line of lines) {
      const at = y(line.price);
      if (at === null) continue;
      const level = Math.round(at) + 0.5;
      ctx.strokeStyle = line.color;
      ctx.lineWidth = 1;
      ctx.setLineDash(line.text.startsWith('TP') ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(left, level);
      ctx.lineTo(right, level);
      ctx.stroke();
      ctx.setLineDash([]);
      const text = `${line.text} ${format(line.price)}`;
      const w = ctx.measureText(text).width + 10;
      const tag = Math.min(right + 4, width - w - 2);
      ctx.fillStyle = line.color;
      roundRect(ctx, tag, level - 8, w, 16, 3);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, tag + 5, level + 0.5);
    }
  }

  /** Triangles and BUY/SELL labels (with their grade) by the signals' bars. */
  private marks(
    ctx: Ctx,
    picture: PrismPicture,
    x: (t: number) => number | null,
    y: (p: number) => number | null,
  ): void {
    if (!picture.triangles && !picture.labels) return;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const { flip, high, low } of picture.signals) {
      const center = x(flip.time);
      const buy = flip.kind === 'buy';
      const edge = y(buy ? low : high);
      if (center === null || edge === null) continue;
      const color = buy ? picture.colors.bull : picture.colors.bear;
      const away = buy ? 1 : -1;
      let at = edge + away * 4;
      if (picture.triangles) {
        const tip = at;
        const base = at + away * TRIANGLE * 1.6;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(center, tip);
        ctx.lineTo(center - TRIANGLE, base);
        ctx.lineTo(center + TRIANGLE, base);
        ctx.closePath();
        ctx.fill();
        at = base + away * 3;
      }
      if (picture.labels) {
        const lines = [flip.kind === 'buy' ? 'BUY' : 'SELL'];
        if (picture.gradeLine) lines.push(`G${flip.grade}/3`);
        const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 10;
        const h = lines.length * 13 + 4;
        const top = buy ? at : at - h;
        ctx.fillStyle = color;
        roundRect(ctx, center - w / 2, top, w, h, 3);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        lines.forEach((l, i) => ctx.fillText(l, center, top + 2 + 6.5 + i * 13));
      }
    }
  }

  /**
   * The summary, always at the top right of the pane. On a narrow pane (a phone) it is the
   * compact one: smaller type, six rows of short values and no footer, so it stays clear of
   * the page's buttons at the top left (Cris, 2026-12-16).
   */
  private dashboard(
    ctx: Ctx,
    dashboard: NonNullable<PrismPicture['dashboard']>,
    format: (v: number) => string,
    width: number,
  ): void {
    const { state, texts } = dashboard;
    const compact = width < PRISM_COMPACT_WIDTH;
    const footer = compact ? null : dashboard.footer;
    const colors = this.picture!.colors;
    const trendColor = state.direction === 1 ? colors.bull : colors.bear;
    const rows = prismDashboardRows(state, texts, format, compact);
    const size = compact ? 9 : 11;
    ctx.font = `${size}px ${this.font()}`;
    const pad = compact ? 4 : 6;
    const rowH = compact ? 12 : 16;
    const gap = compact ? 6 : 10;
    const measure = (s: string) => ctx.measureText(s).width;
    const labelW = Math.max(...rows.map((r) => measure(r.label)));
    const valueW = Math.max(
      ...rows.map((r) => measure(r.extra ? `${r.value}  ${r.extra}` : r.value)),
    );
    const w = Math.min(
      width - 16,
      pad * 2 + Math.max(labelW + gap + valueW, footer ? measure(footer) : 0),
    );
    const h = pad * 2 + rowH * rows.length + (footer ? rowH + 4 : 0);
    const left = width - w - 8;
    const top = 8;
    const layout = this.chart?.options().layout;
    const background = layout?.background.type === 'solid' ? layout.background.color : '';
    const own = layout?.textColor ?? '';
    const text = /^#[0-9a-f]{6}$/i.test(own) ? own : '#d1d4dc';
    const soft = fade(text, 0.7);
    ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(background)
      ? fade(background, 0.88)
      : 'rgba(0, 0, 0, 0.7)';
    ctx.strokeStyle = fade(trendColor, 0.6);
    ctx.lineWidth = 1;
    roundRect(ctx, left + 0.5, top + 0.5, w - 1, h - 1, 4);
    ctx.fill();
    ctx.stroke();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    rows.forEach(({ label, value, extra, tone }, i) => {
      const middle = top + pad + rowH * i + rowH / 2;
      ctx.fillStyle = soft;
      ctx.fillText(label, left + pad, middle);
      ctx.fillStyle = tone === 'trend' ? trendColor : text;
      ctx.fillText(value, left + pad + labelW + gap, middle);
      if (extra) {
        ctx.fillStyle = soft;
        ctx.fillText(extra, left + pad + labelW + gap + measure(value) + 8, middle);
      }
    });
    if (footer) {
      const foot = top + pad + rowH * rows.length + 4;
      ctx.strokeStyle = fade(text, 0.2);
      ctx.beginPath();
      ctx.moveTo(left + pad, foot + 0.5);
      ctx.lineTo(left + w - pad, foot + 0.5);
      ctx.stroke();
      ctx.fillStyle = soft;
      ctx.fillText(footer, left + pad, foot + rowH / 2 + 1);
    }
    ctx.font = `11px ${this.font()}`;
  }
}

/** Panes narrower than this (in CSS pixels) get the compact summary. */
export const PRISM_COMPACT_WIDTH = 640;

/** A row of the summary: its label, value, a softer note after it, and its color. */
export interface PrismDashboardRow {
  label: string;
  value: string;
  extra?: string;
  tone?: 'trend';
}

/**
 * The summary's rows: TradingView's eight with their notes, or, `compact`, six short ones
 * (trend, checks, volatility, trail, last signal, position) without notes.
 */
export function prismDashboardRows(
  state: PrismState,
  texts: PrismTexts,
  format: (v: number) => string,
  compact: boolean,
): PrismDashboardRow[] {
  const arrow = state.direction === 1 ? '▲' : '▼';
  const trend = state.direction === 1 ? texts.up : texts.down;
  const grade = state.grade === null ? null : `G${state.grade}/3`;
  const regime = `${texts.regimes[state.regime]} (${Math.round(state.rank * 100)}%)`;
  const position: PrismDashboardRow = {
    label: texts.position,
    value: texts.positions[state.position],
    tone: state.position === 'flat' ? undefined : 'trend',
  };
  if (compact) {
    return [
      { label: texts.trend, value: `${arrow} ${trend} · ${state.age}`, tone: 'trend' },
      { label: texts.checks, value: grade ? `${grade} · ${texts.need(state.needed)}` : texts.none },
      { label: texts.regime, value: regime },
      { label: texts.trailLevel, value: format(state.trail) },
      {
        label: texts.lastSignal,
        value: state.lastSignal
          ? `${state.lastSignal.kind.toUpperCase()} · ${state.lastSignal.barsAgo}`
          : texts.none,
      },
      position,
    ];
  }
  const mark = (ok: boolean, word: string) => `${ok ? '✓' : '✗'} ${word}`;
  return [
    { label: texts.trend, value: `${arrow} ${trend}`, extra: texts.bars(state.age), tone: 'trend' },
    {
      label: texts.checks,
      value: state.checks
        ? [
            mark(state.checks.momentum, texts.momentum),
            mark(state.checks.volume, texts.volume),
            mark(state.checks.candle, texts.candle),
          ].join(' ')
        : texts.none,
      extra: grade ? `${grade} · ${texts.need(state.needed)}` : undefined,
    },
    { label: texts.regime, value: regime },
    { label: texts.multiplier, value: `${state.mult.toFixed(2)}× ATR` },
    {
      label: texts.trailLevel,
      value: format(state.trail),
      extra: state.direction === 1 ? texts.support : texts.resistance,
    },
    { label: texts.distance, value: `${state.distance.toFixed(2)}× ATR` },
    {
      label: texts.lastSignal,
      value: state.lastSignal
        ? `${state.lastSignal.kind.toUpperCase()} · ${texts.ago(state.lastSignal.barsAgo)}`
        : texts.none,
    },
    position,
  ];
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
