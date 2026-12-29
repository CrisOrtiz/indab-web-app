import {
  DEFAULT_DRAWING_COLOR,
  type DrawingLook,
  canMoveLayer,
  cleanDrawing,
  defaultLevels,
  drawingFeatures,
  drawnStyle,
  fillOf,
  applyLook,
  hexColor,
  labelSideOf,
  levelsOf,
  lineLabel,
  lookOf,
  moveLayer,
  readLooks,
  resetDrawing,
  widthOf,
  withLook,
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
      values: false,
      valueSides: [],
      profile: false,
      labelOnLine: true,
    });
    expect(drawingFeatures('rect').fill).toBe(true);
    expect(drawingFeatures('fib')).toEqual(
      expect.objectContaining({ values: true, valueSides: ['left', 'right'] }),
    );
    expect(drawingFeatures('fibext').valueSides).toEqual(['left', 'right']);
    expect(drawingFeatures('gann').valueSides).toEqual(['both', 'left', 'right']);
    expect(drawingFeatures('range').valueSides).toEqual(['center', 'left', 'right']);
    expect(drawingFeatures('long').valueSides).toEqual(['left', 'right']);
    expect(drawingFeatures('gannsquare').valueSides).toEqual(['left', 'right']);
    expect(drawingFeatures('xabcd').valueSides).toEqual([]);
    expect(drawingFeatures('long').values).toBe(true);
    expect(drawingFeatures('xabcd').values).toBe(true);
    expect(drawingFeatures('fibspiral').values).toBe(false);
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

  it('keeps hidden or right values and the lock only where they mean something', () => {
    expect(
      cleanDrawing(shape('fib', { valuesHidden: true, valuesSide: 'right', locked: true })),
    ).toEqual(shape('fib', { valuesHidden: true, valuesSide: 'right', locked: true }));
    expect(cleanDrawing(shape('trend', { valuesHidden: true, valuesSide: 'right' }))).toEqual(
      shape('trend'),
    );
    // The tool's own place is not kept, nor one the kind can't write at.
    expect(cleanDrawing(shape('gann', { valuesSide: 'both', locked: false }))).toEqual(
      shape('gann'),
    );
    expect(cleanDrawing(shape('gann', { valuesSide: 'center' }))).toEqual(shape('gann'));
    expect(cleanDrawing(shape('gann', { valuesSide: 'left' }))).toEqual(
      shape('gann', { valuesSide: 'left' }),
    );
    expect(cleanDrawing(shape('range', { valuesSide: 'right' }))).toEqual(
      shape('range', { valuesSide: 'right' }),
    );
    expect(cleanDrawing(shape('fib', { valuesSide: 'left' }))).toEqual(shape('fib'));
    // "Restablecer" shows the values again where its tool puts them, and keeps the lock.
    expect(
      resetDrawing(shape('fib', { valuesHidden: true, valuesSide: 'right', locked: true })),
    ).toEqual(shape('fib', { locked: true }));
  });

  describe("a line's label along it (Cris, 2026-12-17)", () => {
    it('goes on the line by default, above or below where set, only for lines', () => {
      for (const kind of ['trend', 'ray', 'extended', 'arrow', 'hray', 'vline', 'level'] as const) {
        expect(drawingFeatures(kind).labelOnLine).toBe(true);
      }
      for (const kind of ['channel', 'rect', 'fib', 'long', 'xabcd', 'vprofile'] as const) {
        expect(drawingFeatures(kind).labelOnLine).toBe(false);
      }
      expect(labelSideOf(shape('trend'))).toBe('line');
      expect(labelSideOf(shape('trend', { labelSide: 'below' }))).toBe('below');
      expect(labelSideOf(shape('rect', { labelSide: 'below' }))).toBe('line');
      const odd = 'sideways' as unknown as ShapeDrawing['labelSide'];
      expect(labelSideOf(shape('ray', { labelSide: odd }))).toBe('line');
    });

    it('keeps only above or below, for lines, and for the next lines of that kind', () => {
      expect(cleanDrawing(shape('trend', { labelSide: 'above' }))).toEqual(
        shape('trend', { labelSide: 'above' }),
      );
      expect(cleanDrawing(shape('trend', { labelSide: 'line' }))).toEqual(shape('trend'));
      expect(cleanDrawing(shape('rect', { labelSide: 'above' }))).toEqual(shape('rect'));
      expect(resetDrawing(shape('trend', { labelSide: 'below', label: 'S1' }))).toEqual(
        shape('trend', { label: 'S1' }),
      );
      expect(lookOf(shape('hray', { labelSide: 'below' }))).toEqual({ labelSide: 'below' });
      expect(applyLook(shape('hray'), { hray: { labelSide: 'below' } })).toEqual(
        shape('hray', { labelSide: 'below' }),
      );
      expect(readLooks({ trend: { labelSide: 'above' }, rect: { labelSide: 'above' } })).toEqual({
        trend: { labelSide: 'above' },
      });
    });

    it('runs along the line, halfway between its points, never upside down', () => {
      const up = { x: 100, y: 200 };
      const right = { x: 200, y: 100 };
      expect(lineLabel('trend', up, right, [up, right], 'line')).toEqual({
        x: 150,
        y: 150,
        angle: -45,
        anchor: 'middle',
        side: 'line',
      });
      // Drawn right to left, it still reads left to right.
      expect(lineLabel('trend', right, up, [right, up], 'above').angle).toBe(-45);
      const flat = { x: 100, y: 200 };
      expect(lineLabel('arrow', up, flat, [up, flat], 'below').angle).toBe(0);
      const below = { x: 100, y: 300 };
      expect(lineLabel('trend', up, below, [up, below], 'line').angle).toBe(-90);
      // A ray's label sits on the part drawn, not out where it runs off the pane.
      expect(lineLabel('ray', up, right, [up, { x: 400, y: -100 }], 'line')).toEqual(
        expect.objectContaining({ x: 150, y: 150 }),
      );
    });

    it('starts just past a horizontal ray or level, and runs up a vertical line', () => {
      const a = { x: 120, y: 80 };
      expect(lineLabel('hray', a, a, [a, { x: 600, y: 80 }], 'below')).toEqual({
        x: 128,
        y: 80,
        angle: 0,
        anchor: 'start',
        side: 'below',
      });
      expect(
        lineLabel(
          'level',
          a,
          a,
          [
            { x: 0, y: 80 },
            { x: 600, y: 80 },
          ],
          'line',
        ),
      ).toEqual(expect.objectContaining({ x: 8, y: 80, anchor: 'start' }));
      expect(
        lineLabel(
          'vline',
          a,
          a,
          [
            { x: 120, y: 0 },
            { x: 120, y: 400 },
          ],
          'above',
        ),
      ).toEqual({
        x: 120,
        y: 200,
        angle: -90,
        anchor: 'middle',
        side: 'above',
      });
    });
  });

  describe('looks kept for the next drawings', () => {
    it('keeps only what differs from the tool, and forgets a look back to it', () => {
      const fib = shape('fib', { color: '#F23645', width: 2, valuesSide: 'right', label: 'Zona' });
      expect(lookOf(fib)).toEqual({ color: '#f23645', width: 2, valuesSide: 'right' });
      expect(lookOf(shape('fib', { locked: true }))).toEqual({});
      // A position's colors are its own.
      expect(lookOf(shape('long', { color: '#f23645' }))).toEqual({});

      const looks = withLook({}, fib);
      expect(looks).toEqual({ fib: { color: '#f23645', width: 2, valuesSide: 'right' } });
      expect(withLook(looks, shape('fib'))).toEqual({});
      expect(withLook(looks, shape('rect', { fill: 0.3 }))).toEqual({
        fib: { color: '#f23645', width: 2, valuesSide: 'right' },
        rect: { fill: 0.3 },
      });
    });

    it('draws a new drawing with its kind’s look, never locked or labeled by it', () => {
      const looks = { fib: { color: '#f23645', valuesHidden: true }, long: { color: '#000000' } };
      expect(applyLook(shape('fib'), looks)).toEqual(
        shape('fib', { color: '#f23645', valuesHidden: true }),
      );
      expect(applyLook(shape('trend'), looks)).toEqual(shape('trend'));
      expect(applyLook(shape('long'), looks)).toEqual(shape('long'));
      expect(applyLook(shape('fib'), null)).toEqual(shape('fib'));
      expect(
        applyLook(shape('fib'), { fib: { locked: true, label: 'x' } as unknown as DrawingLook }),
      ).toEqual(shape('fib'));
    });

    it('reads only well-formed looks from the saved settings', () => {
      expect(readLooks(null)).toEqual({});
      expect(readLooks(['fib'])).toEqual({});
      expect(
        readLooks({
          fib: { color: '#F23645', width: 99, valuesSide: 'right', script: 'x' },
          rect: 'red',
          trend: { color: 'red' },
        }),
      ).toEqual({ fib: { color: '#f23645', valuesSide: 'right' } });
    });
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
    // Kept for the next profiles too, as their colors (Alejandro Peredo via Cris, 2026-12-16).
    expect(lookOf(clean)).toEqual({ profile: { valueArea: 68, side: 'right' } });
    expect(applyLook(shape('vprofile'), { vprofile: lookOf(clean) }).profile).toEqual({
      valueArea: 68,
      side: 'right',
    });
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
