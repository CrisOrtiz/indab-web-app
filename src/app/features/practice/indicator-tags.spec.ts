import { ISeriesApi, SeriesAttachedParameter, SeriesType, Time } from 'lightweight-charts';
import { IndicatorTags, TAG_HEIGHT, lastIndexBefore, spreadTags } from './indicator-tags';

/** A line whose bar i sits at x = 10 * i and whose price p at y = 500 - p. */
function line(points: { time: number; value?: number; color?: string }[]) {
  return {
    data: () => points,
    priceToCoordinate: (price: number) => 500 - price,
  } as unknown as ISeriesApi<SeriesType>;
}

function draw(tags: IndicatorTags, width = 700) {
  const written: { text: string; x: number; y: number; color: string; align: string }[] = [];
  const ctx = {
    font: '',
    textBaseline: '',
    textAlign: 'left',
    lineJoin: '',
    lineWidth: 1,
    fillStyle: '',
    strokeStyle: '',
    strokeText: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 6 }),
    fillText(text: string, x: number, y: number) {
      written.push({ text, x, y, color: this.fillStyle, align: this.textAlign });
    },
  };
  const target = {
    useMediaCoordinateSpace: (
      fn: (scope: { context: typeof ctx; mediaSize: { width: number } }) => void,
    ) => fn({ context: ctx, mediaSize: { width } }),
  };
  const [view] = tags.paneViews();
  view.renderer()!.draw(target as never);
  return { written, ctx };
}

function attach(tags: IndicatorTags) {
  const chart = {
    timeScale: () => ({ timeToCoordinate: (time: number) => time * 10 }),
    options: () => ({ layout: { background: { type: 'solid', color: '#ffffff' } } }),
  };
  tags.attached({ chart, requestUpdate: vi.fn() } as unknown as SeriesAttachedParameter<Time>);
}

describe('indicator tags', () => {
  it('moves tags down until none covers another, keeping their order', () => {
    expect(spreadTags([100, 105, 300, 50])).toEqual([100, 100 + TAG_HEIGHT, 300, 50]);
    expect(spreadTags([10, 10, 10], 12)).toEqual([10, 22, 34]);
  });

  it('finds the last bar left of a limit by halves', () => {
    const x = (i: number) => i * 10;
    expect(lastIndexBefore(100, x, 455)).toBe(45);
    expect(lastIndexBefore(100, x, 5000)).toBe(99);
    expect(lastIndexBefore(100, x, -1)).toBe(-1);
    expect(lastIndexBefore(0, x, 100)).toBe(-1);
  });

  it('names each line just after its last bar on screen, in its color there', () => {
    const tags = new IndicatorTags();
    attach(tags);
    const ema = line([
      { time: 1 },
      { time: 2, value: 100 },
      { time: 3, value: 110 },
      // Off screen to the right (x = 900 in a 700 px pane).
      { time: 90, value: 400 },
    ]);
    const trend = line([
      { time: 2, value: 200, color: '#089981' },
      { time: 3, value: 210, color: 'transparent' },
    ]);
    tags.setTags([
      { text: 'EMA 20', color: '#00bcd4', line: ema },
      { text: 'SuperTrend 10 3', color: '#089981', line: trend },
    ]);
    const { written, ctx } = draw(tags);
    expect(written).toEqual([
      { text: 'EMA 20', x: 36, y: 390, color: '#00bcd4', align: 'left' },
      // Transparent at its end (a flip): its own color.
      { text: 'SuperTrend 10 3', x: 36, y: 290, color: '#089981', align: 'left' },
    ]);
    // A rim in the chart's background keeps them readable.
    expect(ctx.strokeText).toHaveBeenCalledTimes(2);
  });

  it('writes the name before the end when the line reaches the right edge', () => {
    const tags = new IndicatorTags();
    attach(tags);
    tags.setTags([{ text: 'VWAP', color: '#2962ff', line: line([{ time: 69, value: 100 }]) }]);
    expect(draw(tags).written).toEqual([
      { text: 'VWAP', x: 684, y: 400, color: '#2962ff', align: 'right' },
    ]);
  });

  it("puts a pane's names at its top left, and nothing for a line with no bar in view", () => {
    const tags = new IndicatorTags();
    attach(tags);
    tags.setTags([
      { text: 'RSI 14', color: '#7e57c2' },
      { text: 'EMA 200', color: '#2962ff', line: line([{ time: 1 }]) },
    ]);
    expect(draw(tags).written).toEqual([
      { text: 'RSI 14', x: 6, y: 10, color: '#7e57c2', align: 'left' },
    ]);
  });
});
