import {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';

/**
 * What an indicator is, written on the chart (Cris, 2026-12-15, as drawings carry their label):
 * at the end of its line on the candles ("EMA 20"), or at the top left of its own pane ("RSI 14").
 */
export interface IndicatorTag {
  text: string;
  color: string;
  /** The line it follows; none puts it in its pane's top left corner. */
  line?: ISeriesApi<SeriesType>;
}

/** Height (px) kept for a tag, so two never cover each other. */
export const TAG_HEIGHT = 13;
/** Room (px) between the end of a line and its tag. */
const TAG_OFFSET = 6;

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0];

/** A point of a line series: with a value, or a whitespace one. */
interface Point {
  time: Time;
  value?: number;
  color?: string;
}

/**
 * Moves tags down, from the top, until none is closer than `height` to the one above; the
 * results keep the order of `ys`.
 */
export function spreadTags(ys: readonly number[], height = TAG_HEIGHT): number[] {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const out = [...ys];
  let bottom = -Infinity;
  for (const { y, i } of order) {
    const at = Math.max(y, bottom + height);
    out[i] = at;
    bottom = at;
  }
  return out;
}

/**
 * Index of the last point whose bar is at or left of `limit` (px), searched by halves (the
 * times go forward); -1 when none is.
 */
export function lastIndexBefore(
  count: number,
  x: (index: number) => number | null,
  limit: number,
): number {
  let lo = 0;
  let hi = count - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const at = x(mid);
    if (at !== null && at <= limit) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * Indicator tags drawn on a pane's canvas, as a series primitive: they follow their lines when
 * the chart scrolls, zooms or the price scale stretches, at no cost.
 */
export class IndicatorTags implements ISeriesPrimitive<Time> {
  private tags: IndicatorTag[] = [];
  private chart: IChartApiBase<Time> | null = null;
  private requestUpdate: (() => void) | null = null;
  private readonly views: IPrimitivePaneView[] = [
    { zOrder: () => 'top', renderer: () => ({ draw: (target) => this.render(target) }) },
  ];

  constructor(private readonly font: () => string = () => 'sans-serif') {}

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  setTags(tags: IndicatorTag[]): void {
    this.tags = tags;
    this.requestUpdate?.();
  }

  private render(target: Target): void {
    const chart = this.chart;
    if (!chart || !this.tags.length) return;
    const background = chart.options().layout.background;
    const halo = background.type === 'solid' ? background.color : null;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.font = `11px ${this.font()}`;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      const write = (text: string, color: string, x: number, y: number, align: CanvasTextAlign) => {
        ctx.textAlign = align;
        if (halo) {
          // A rim in the chart's background keeps the name readable over candles and lines.
          ctx.strokeStyle = halo;
          ctx.lineWidth = 3;
          ctx.strokeText(text, x, y);
        }
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
      };
      // Panes of their own: the names one under another at the top left.
      this.tags
        .filter((tag) => !tag.line)
        .forEach((tag, i) => write(tag.text, tag.color, 6, 10 + i * TAG_HEIGHT, 'left'));
      // Lines: each name just after the last bar of its line on screen.
      const placed: { tag: IndicatorTag; x: number; y: number; color: string }[] = [];
      for (const tag of this.tags) {
        if (!tag.line) continue;
        const spot = this.lineEnd(tag.line, tag.color, mediaSize.width - 2);
        if (spot) placed.push({ tag, ...spot });
      }
      const ys = spreadTags(placed.map((p) => p.y));
      placed.forEach((p, i) => {
        const width = ctx.measureText(p.tag.text).width;
        // No room after the line's end: the name goes before it.
        const after = p.x + TAG_OFFSET + width <= mediaSize.width - 2;
        write(
          p.tag.text,
          p.color,
          after ? p.x + TAG_OFFSET : p.x - TAG_OFFSET,
          ys[i],
          after ? 'left' : 'right',
        );
      });
    });
  }

  /** Where a line ends on screen and its color there; null when it has no point in view. */
  private lineEnd(
    line: ISeriesApi<SeriesType>,
    fallback: string,
    limit: number,
  ): { x: number; y: number; color: string } | null {
    const scale = this.chart?.timeScale();
    if (!scale) return null;
    const points = line.data() as readonly Point[];
    let i = lastIndexBefore(points.length, (k) => scale.timeToCoordinate(points[k].time), limit);
    // Step back over the bars without value (a line still warming up, a gap), not forever.
    for (let steps = 0; i >= 0 && points[i].value === undefined && steps < 500; steps++) i--;
    if (i < 0 || points[i].value === undefined) return null;
    const x = scale.timeToCoordinate(points[i].time);
    const y = line.priceToCoordinate(points[i].value!);
    if (x === null || y === null || x < 0) return null;
    // A line in two colors (SuperTrend) is named in the color it ends in.
    const own = points[i].color;
    return { x, y, color: own && own !== 'transparent' ? own : fallback };
  }
}
