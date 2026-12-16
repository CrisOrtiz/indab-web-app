import {
  DEFAULT_DRAWING_COLOR,
  canMoveLayer,
  cleanDrawing,
  defaultLevels,
  drawingFeatures,
  drawnStyle,
  fillOf,
  hexColor,
  levelsOf,
  moveLayer,
  resetDrawing,
  widthOf,
} from './drawing-style';
import type { Drawing, ShapeDrawing } from './replay-chart';

const shape = (kind: ShapeDrawing['kind'], extra: Partial<ShapeDrawing> = {}): ShapeDrawing => ({
  id: 1,
  kind,
  points: [
    { time: 1, price: 10 },
    { time: 2, price: 20 },
  ],
  color: DEFAULT_DRAWING_COLOR,
  ...extra,
});

describe('drawing-style', () => {
  it('offers each kind only the settings that mean something for it', () => {
    expect(drawingFeatures('trend')).toEqual({
      color: true,
      line: true,
      fill: false,
      levels: false,
      prices: false,
      points: true,
      offset: false,
      stop: false,
      profile: false,
    });
    expect(drawingFeatures('rect').fill).toBe(true);
    expect(drawingFeatures('fib')).toEqual(expect.objectContaining({ levels: true, prices: true }));
    expect(drawingFeatures('fibext')).toEqual(
      expect.objectContaining({ levels: true, prices: false }),
    );
    expect(drawingFeatures('long')).toEqual(
      expect.objectContaining({ color: false, line: false, stop: true }),
    );
    expect(drawingFeatures('vline').points).toBe(false);
    expect(drawingFeatures('channel').offset).toBe(true);
    expect(drawingFeatures('vprofile')).toEqual(
      expect.objectContaining({ color: false, profile: true, points: false }),
    );
  });

  it('reads colors, widths and backgrounds safely', () => {
    expect(hexColor('#F23645')).toBe('#f23645');
    expect(hexColor('red')).toBeNull();
    expect(hexColor(3)).toBeNull();
    expect(widthOf(shape('trend', { width: 3 }))).toBe(3);
    expect(widthOf(shape('trend', { width: 9 }))).toBe(2);
    expect(widthOf(shape('rect'))).toBe(1);
    expect(fillOf(shape('rect'))).toBe(0.12);
    expect(fillOf(shape('rect', { fill: 5 }))).toBe(0.6);
    expect(fillOf(shape('rect', { fill: -1 }))).toBe(0);
  });

  it("keeps a drawing's own levels when valid, the kind's otherwise", () => {
    expect(levelsOf(shape('fib'))).toEqual(defaultLevels('fib'));
    expect(levelsOf(shape('fib', { levels: [] }))).toEqual(defaultLevels('fib'));
    const own = levelsOf(
      shape('fib', {
        levels: [
          { ratio: 0.5, color: '#FF0000', on: false },
          { ratio: Number.NaN, color: null, on: true },
        ],
      }),
    );
    expect(own).toEqual([{ ratio: 0.5, color: '#ff0000', on: false }]);
    expect(defaultLevels('trend')).toEqual([]);
  });

  it('draws only the look that differs from the default', () => {
    expect(drawnStyle(shape('trend'))).toEqual({});
    expect(drawnStyle(shape('trend', { width: 3, dash: 'dotted' }))).toEqual({
      width: 3,
      dash: 'dotted',
    });
    expect(drawnStyle(shape('rect', { fill: 0.3 }))).toEqual({ fill: 0.3 });
    // A position's look is its tool's own.
    expect(drawnStyle(shape('long', { width: 4, fill: 0.3 }))).toEqual({});
  });

  it('saves only what the user changed, and resets to the tool’s look', () => {
    const clean = cleanDrawing(
      shape('fib', {
        color: '#F23645',
        width: 1,
        fill: 0.1,
        levels: defaultLevels('fib'),
        prices: false,
        label: 'Zona',
      }),
    );
    expect(clean).toEqual(shape('fib', { color: '#f23645', label: 'Zona' }));

    const custom = cleanDrawing(
      shape('rect', { width: 3, dash: 'dashed', fill: 0.333, label: 'Caja' }),
    );
    expect(custom).toEqual(shape('rect', { width: 3, dash: 'dashed', fill: 0.33, label: 'Caja' }));

    const reset = resetDrawing({ ...custom, color: '#f23645', stop: 5 });
    expect(reset).toEqual(shape('rect', { label: 'Caja', stop: 5 }));
  });

  it('keeps only the volume profile settings that differ from TradingView’s', () => {
    const clean = cleanDrawing(
      shape('vprofile', { profile: { rows: 24, valueArea: 68, side: 'right', up: '#2962FF' } }),
    );
    expect(clean.profile).toEqual({ valueArea: 68, side: 'right' });
    expect(cleanDrawing(shape('vprofile', { profile: { rows: 24 } })).profile).toBeUndefined();
    // Another kind keeps none.
    expect(cleanDrawing(shape('trend', { profile: { rows: 50 } })).profile).toBeUndefined();
    expect(resetDrawing(clean).profile).toBeUndefined();
  });

  describe('layers', () => {
    const list: Drawing[] = [
      shape('trend', { id: 1 }),
      { id: 2, kind: 'hline', price: 15 },
      shape('rect', { id: 3 }),
      shape('fib', { id: 4 }),
    ];
    const ids = (l: readonly Drawing[]) => l.map((d) => d.id);

    it('moves a drawing to the front, the back or one step, skipping price lines', () => {
      expect(ids(moveLayer(list, 1, 'front'))).toEqual([2, 3, 4, 1]);
      expect(ids(moveLayer(list, 4, 'back'))).toEqual([4, 1, 2, 3]);
      expect(ids(moveLayer(list, 1, 'up'))).toEqual([2, 3, 1, 4]);
      expect(ids(moveLayer(list, 3, 'down'))).toEqual([3, 1, 2, 4]);
      expect(ids(moveLayer(list, 3, 'up'))).toEqual([1, 2, 4, 3]);
    });

    it('leaves the list alone when nothing would move', () => {
      expect(moveLayer(list, 4, 'front')).toBe(list);
      expect(moveLayer(list, 4, 'up')).toBe(list);
      expect(moveLayer(list, 1, 'down')).toBe(list);
      expect(moveLayer(list, 99, 'up')).toBe(list);
    });

    it('says which moves would change anything', () => {
      expect(canMoveLayer(list, 1, 'up')).toBe(true);
      expect(canMoveLayer(list, 1, 'down')).toBe(false);
      expect(canMoveLayer(list, 1, 'back')).toBe(false);
      expect(canMoveLayer(list, 4, 'front')).toBe(false);
      expect(canMoveLayer(list, 4, 'down')).toBe(true);
      expect(canMoveLayer(list, 2, 'up')).toBe(false);
    });
  });
});
