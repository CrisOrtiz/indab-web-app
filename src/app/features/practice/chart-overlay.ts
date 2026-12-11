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

/** A box between two bars and two prices (a session, a fair value gap). */
export interface OverlayBox {
  kind: 'box';
  from: number;
  to: number;
  top: number;
  bottom: number;
  fill: string;
  border?: string;
  dashed?: boolean;
  /** Written inside its top left corner. */
  label?: string;
  labelColor?: string;
}

/** A level from one bar to another (a pivot, a broken swing). */
export interface OverlaySegment {
  kind: 'segment';
  from: number;
  to: number;
  price: number;
  color: string;
  width: number;
  dashed?: boolean;
  /** Finer than dashed (a sweep). */
  dotted?: boolean;
  label?: string;
  /** Where the label sits: over the start of the line ("R1"), or over its middle ("BOS"). */
  labelAt?: 'start' | 'middle';
  /** Adds the level's price to the label, as the price scale formats it. */
  withPrice?: boolean;
  /** The label goes under the line (a break of a low). */
  below?: boolean;
}

/** A word over a bar's high or under its low (a swing's HH, LL...). */
export interface OverlayText {
  kind: 'text';
  time: number;
  price: number;
  text: string;
  color: string;
  below: boolean;
}

export type OverlayShape = OverlayBox | OverlaySegment | OverlayText;

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0];

/**
 * Boxes, levels and words of the indicators that are not lines (sessions, pivots, fair value
 * gaps, market structure), drawn on the candles' canvas as a series primitive so they move and
 * scale with the chart at no cost. Boxes go behind the candles, the rest in front.
 */
export class ChartOverlay implements ISeriesPrimitive<Time> {
  private shapes: OverlayShape[] = [];
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[] = [
    this.view('bottom', (target) => this.render(target, true)),
    this.view('normal', (target) => this.render(target, false)),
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

  setShapes(shapes: OverlayShape[]): void {
    this.shapes = shapes;
    this.requestUpdate?.();
  }

  private view(order: PrimitivePaneViewZOrder, draw: (target: Target) => void): IPrimitivePaneView {
    return { zOrder: () => order, renderer: () => ({ draw }) };
  }

  private render(target: Target, boxes: boolean): void {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    const scale = chart.timeScale();
    const half = scale.options().barSpacing / 2;
    const x = (time: number) => scale.timeToCoordinate(time as Time);
    const y = (price: number) => series.priceToCoordinate(price);
    const price = (value: number) => series.priceFormatter().format(value);
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.font = `11px ${this.font()}`;
      for (const shape of this.shapes) {
        if ((shape.kind === 'box') !== boxes) continue;
        if (shape.kind === 'text') {
          const left = x(shape.time);
          const top = y(shape.price);
          if (left === null || top === null) continue;
          ctx.fillStyle = shape.color;
          ctx.textAlign = 'center';
          ctx.textBaseline = shape.below ? 'top' : 'bottom';
          ctx.fillText(shape.text, left, top + (shape.below ? 4 : -4));
          continue;
        }
        const from = x(shape.from);
        const to = x(shape.to);
        if (from === null || to === null) continue;
        const left = from - half;
        const right = to + half;
        if (right < 0 || left > mediaSize.width) continue;
        if (shape.kind === 'box') {
          const top = y(shape.top);
          const bottom = y(shape.bottom);
          if (top === null || bottom === null) continue;
          const height = Math.max(1, bottom - top);
          ctx.fillStyle = shape.fill;
          ctx.fillRect(left, top, right - left, height);
          if (shape.border) {
            ctx.strokeStyle = shape.border;
            ctx.lineWidth = 1;
            ctx.setLineDash(shape.dashed ? [4, 3] : []);
            ctx.strokeRect(left + 0.5, top + 0.5, right - left - 1, height - 1);
            ctx.setLineDash([]);
          }
          if (shape.label) {
            ctx.fillStyle = shape.labelColor ?? shape.border ?? shape.fill;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(shape.label, left + 3, top - 2);
          }
          continue;
        }
        const level = y(shape.price);
        if (level === null) continue;
        ctx.strokeStyle = shape.color;
        ctx.lineWidth = shape.width;
        ctx.setLineDash(shape.dotted ? [1, 3] : shape.dashed ? [5, 4] : []);
        ctx.beginPath();
        const at = Math.round(level) + (shape.width % 2 ? 0.5 : 0);
        ctx.moveTo(shape.labelAt === 'middle' ? from : left, at);
        ctx.lineTo(shape.labelAt === 'middle' ? to : right, at);
        ctx.stroke();
        ctx.setLineDash([]);
        const label = [shape.label, shape.withPrice ? price(shape.price) : '']
          .filter(Boolean)
          .join(' ');
        if (label) {
          ctx.fillStyle = shape.color;
          ctx.textBaseline = shape.below ? 'top' : 'bottom';
          const dy = shape.below ? 3 : -3;
          if (shape.labelAt === 'middle') {
            // A short line has its label after its end, clear of the swing's own label.
            // Centred on the part of the line on screen.
            const start = Math.max(from, 0);
            const end = Math.min(to, mediaSize.width);
            const room = end - start >= ctx.measureText(label).width + 24;
            ctx.textAlign = room ? 'center' : 'left';
            ctx.fillText(label, room ? (start + end) / 2 : to + half + 3, level + dy);
          } else {
            // Kept on screen while the level starts off to the left.
            ctx.textAlign = 'left';
            ctx.fillText(label, Math.max(left, 0) + 2, level + dy);
          }
        }
      }
    });
  }
}
