import { ChartOverlay } from './chart-overlay';

/** A canvas context that records what is drawn. */
function fakeContext() {
  const calls: [string, ...unknown[]][] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push([name, ...args]);
  const ctx = {
    calls,
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: '',
    textBaseline: '',
    fillRect: record('fillRect'),
    strokeRect: record('strokeRect'),
    fillText: record('fillText'),
    measureText: (text: string) => ({ width: text.length * 6 }),
    setLineDash: vi.fn(),
    beginPath: vi.fn(),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    stroke: vi.fn(),
  };
  return ctx;
}

describe('ChartOverlay', () => {
  // Bar times 0, 60, 120... sit at x = 10 per minute; y = 500 - price.
  const chart = {
    timeScale: () => ({
      options: () => ({ barSpacing: 10 }),
      timeToCoordinate: (time: number) => time / 6,
    }),
  };
  const series = {
    priceToCoordinate: (price: number) => 500 - price,
    priceFormatter: () => ({ format: (price: number) => price.toFixed(2) }),
  };

  const draw = (overlay: ChartOverlay) => {
    const ctx = fakeContext();
    const target = {
      useMediaCoordinateSpace: (f: (scope: unknown) => void) =>
        f({ context: ctx, mediaSize: { width: 700, height: 500 } }),
    };
    const views = overlay.paneViews();
    views.forEach((view) => view.renderer()!.draw(target as never));
    return { ctx, views };
  };

  it('draws boxes behind the candles and levels and words in front', () => {
    const overlay = new ChartOverlay();
    const requestUpdate = vi.fn();
    overlay.attached({ chart, series, requestUpdate } as never);
    overlay.setShapes([
      {
        kind: 'box',
        from: 60,
        to: 180,
        top: 120,
        bottom: 100,
        fill: 'blue',
        border: 'navy',
        label: 'Londres',
      },
      {
        kind: 'segment',
        from: 0,
        to: 120,
        price: 110,
        color: 'red',
        width: 1,
        label: 'R1',
        withPrice: true,
      },
      { kind: 'text', time: 240, price: 130, text: 'HH', color: 'green', below: false },
    ]);
    expect(requestUpdate).toHaveBeenCalled();
    const { ctx, views } = draw(overlay);
    expect(views.map((v) => v.zOrder!())).toEqual(['bottom', 'normal']);
    // From half a bar before the first to half a bar after the last.
    expect(ctx.calls).toContainEqual(['fillRect', 5, 380, 30, 20]);
    expect(ctx.calls).toContainEqual(['fillText', 'Londres', 8, 378]);
    expect(ctx.calls).toContainEqual(['moveTo', -5, 390.5]);
    // Its label stays on screen.
    expect(ctx.calls).toContainEqual(['fillText', 'R1 110.00', 2, 387]);
    expect(ctx.calls).toContainEqual(['fillText', 'HH', 40, 366]);
  });

  it('puts a break label after a line too short to hold it', () => {
    const overlay = new ChartOverlay();
    overlay.attached({ chart, series, requestUpdate: vi.fn() } as never);
    const segment = {
      kind: 'segment',
      price: 100,
      color: 'red',
      width: 1,
      labelAt: 'middle',
    } as const;
    overlay.setShapes([
      { ...segment, from: 0, to: 120, label: 'CHoCH' },
      { ...segment, from: 600, to: 2400, label: 'BOS' },
    ]);
    const { ctx } = draw(overlay);
    expect(ctx.calls).toContainEqual(['fillText', 'CHoCH', 28, 397]);
    expect(ctx.calls).toContainEqual(['fillText', 'BOS', 250, 397]);
  });

  it('draws nothing once taken off the chart', () => {
    const overlay = new ChartOverlay();
    overlay.attached({ chart, series, requestUpdate: vi.fn() } as never);
    overlay.setShapes([{ kind: 'text', time: 0, price: 1, text: 'LL', color: 'red', below: true }]);
    overlay.detached();
    expect(draw(overlay).ctx.calls).toEqual([]);
  });
});
