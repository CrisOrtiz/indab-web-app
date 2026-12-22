import {
  FIB_EXT_LEVELS,
  FIB_TIME_ZONES,
  FIGURE_POINTS,
  FigureTool,
  GANN_ANGLES,
  figureOf,
  ratioText,
  squareCorner,
} from './drawing-figures';

const frame = { top: 0, height: 400, width: 800 };
const names = { leftShoulder: 'LS', head: 'H', rightShoulder: 'RS' };
const texts = (tool: FigureTool, points: { x: number; y: number }[]) =>
  figureOf(tool, points, frame, names).texts.map((t) => t.text);

describe('drawing figures', () => {
  it('writes ratios without trailing zeros', () => {
    expect([0, 0.5, 1.618, 1 / 3, 4.2361].map(ratioText)).toEqual([
      '0',
      '0.5',
      '1.618',
      '0.333',
      '4.236',
    ]);
  });

  it('projects a trend-based extension of A-B from C', () => {
    // A 300, B 200 (a move of 100 px up), C 250.
    const f = figureOf(
      'fibext',
      [
        { x: 0, y: 300 },
        { x: 50, y: 200 },
        { x: 80, y: 250 },
      ],
      frame,
      { ...names, price: (y) => (500 - y).toFixed(2) },
    );
    const levels = f.lines.filter((l) => !l.dash);
    expect(levels.map((l) => l.y1)).toEqual(FIB_EXT_LEVELS.map((l) => 250 - 100 * l.ratio));
    // Cris's levels, each with its price.
    expect(f.texts.map((t) => t.text).slice(0, 5)).toEqual([
      '0 (250.00)',
      '0.236 (273.60)',
      '0.382 (288.20)',
      '0.5 (300.00)',
      '0.618 (311.80)',
    ]);
    // From B (the leftmost of B and C) past C.
    expect(levels[0].x1).toBe(50);
    expect(levels.find((l) => Math.abs(l.y1 - (250 - 127.2)) < 1e-9)!.color).toBe('#7b1fa2');
    expect(levels[0].x2).toBeGreaterThan(80);
    expect(levels.find((l) => Math.abs(l.y1 - (250 - 161.8)) < 1e-9)!.color).toBe('#f23645');
    // The move A-B-C as two dashed legs.
    expect(f.lines.filter((l) => l.dash)).toHaveLength(2);
  });

  it("writes an extension's values at the right of its levels when asked", () => {
    const points = [
      { x: 100, y: 300 },
      { x: 150, y: 200 },
      { x: 180, y: 250 },
    ];
    const left = figureOf('fibext', points, frame, names);
    const right = figureOf('fibext', points, frame, names, FIB_EXT_LEVELS, 'right');
    const end = Math.max(...right.lines.filter((l) => !l.dash).map((l) => l.x2));
    expect(left.texts.every((t) => t.x < 150)).toBe(true);
    expect(right.texts.every((t) => t.x > end && t.anchor !== 'end')).toBe(true);
    // Near the pane's right edge they go over the level's end instead.
    const edge = figureOf(
      'fibext',
      points,
      { ...frame, width: end + 5 },
      names,
      FIB_EXT_LEVELS,
      'right',
    );
    expect(edge.texts.every((t) => t.x < end && t.anchor === 'end')).toBe(true);
  });

  it("writes a Gann square's side ratios at its left or its right, however it was drawn", () => {
    // Drawn from right to left: A is the box's right edge.
    const points = [
      { x: 300, y: 100 },
      { x: 200, y: 200 },
    ];
    const side = (f: ReturnType<typeof figureOf>) => f.texts.filter((t) => t.anchor !== 'middle');
    const left = side(figureOf('gannsquare', points, frame, names));
    const right = side(figureOf('gannsquare', points, frame, names, undefined, 'right'));
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((t) => t.x < 200 && t.anchor === 'end')).toBe(true);
    expect(right.every((t) => t.x > 300 && t.anchor === 'start')).toBe(true);
  });

  it('puts the Fibonacci time zones at Fibonacci numbers of bars', () => {
    const f = figureOf(
      'fibtime',
      [
        { x: 10, y: 100 },
        { x: 20, y: 100 },
      ],
      frame,
      names,
    );
    const zones = f.lines.filter((l) => !l.dash);
    expect(zones.map((l) => l.x1)).toEqual(FIB_TIME_ZONES.map((n) => 10 + 10 * n));
    expect(zones[0]).toMatchObject({ y1: 0, y2: 400 });
  });

  it('draws a Fibonacci channel parallel to its base line, as wide as the third point says', () => {
    const f = figureOf(
      'fibchannel',
      [
        { x: 0, y: 200 },
        { x: 100, y: 100 },
        { x: 50, y: 250 },
      ],
      frame,
      names,
    );
    // The base line passes y 150 at x 50, so the width is 100 px down.
    const one = f.lines.find((l, i) => f.texts[i]?.text === '1')!;
    expect(one).toMatchObject({ x1: 0, y1: 300, x2: 100, y2: 200 });
    expect(f.areas).toHaveLength(1);
  });

  it('keeps a Gann square fixed square, up or down as drawn', () => {
    expect(squareCorner({ x: 0, y: 100 }, { x: 40, y: 90 })).toEqual({ x: 40, y: 60 });
    expect(squareCorner({ x: 0, y: 100 }, { x: -30, y: 300 })).toEqual({ x: -30, y: 130 });
  });

  it('fans the Gann angles from the origin, the 1x1 through the second point', () => {
    const f = figureOf(
      'gannfan',
      [
        { x: 0, y: 350 },
        { x: 400, y: 50 },
      ],
      frame,
      names,
    );
    expect(f.texts.map((t) => t.text)).toEqual(GANN_ANGLES.map((a) => a.label));
    // Squeezed into a narrow box, names that would cover others are left out.
    const narrow = figureOf(
      'gannfan',
      [
        { x: 0, y: 300 },
        { x: 60, y: 200 },
      ],
      frame,
      names,
    );
    expect(narrow.texts.length).toBeLessThan(GANN_ANGLES.length);
    const oneToOne = f.lines[4];
    // Same slope as A-B, carried past the pane.
    expect((oneToOne.y2 - oneToOne.y1) / (oneToOne.x2 - oneToOne.x1)).toBeCloseTo(-0.75);
    expect(oneToOne.x2).toBeGreaterThan(800);
  });

  it('names head and shoulders and draws its neckline across the pattern', () => {
    const points = [
      { x: 0, y: 300 },
      { x: 20, y: 200 },
      { x: 40, y: 260 },
      { x: 60, y: 120 },
      { x: 80, y: 280 },
      { x: 100, y: 210 },
      { x: 120, y: 320 },
    ];
    const f = figureOf('headshoulders', points, frame, names);
    expect(f.texts.map((t) => t.text)).toEqual(['LS', 'H', 'RS']);
    // The neckline joins (40, 260) and (80, 280), from the first point's bar to the last's.
    const neck = f.lines.find((l) => l.color === '#f23645')!;
    expect(neck).toMatchObject({ x1: 0, y1: 240, x2: 120, y2: 300 });
  });

  it('measures the legs of an ABCD and the drives of a three drives pattern', () => {
    // A 300, B 200, C 261.8 (0.618 of AB), D 100 (1.618 of BC).
    const abcd = [
      { x: 0, y: 300 },
      { x: 10, y: 200 },
      { x: 20, y: 261.8 },
      { x: 30, y: 161.8 },
    ];
    expect(texts('abcd', abcd)).toEqual(['0.618', '1.618', 'A', 'B', 'C', 'D']);
    const drives = [
      { x: 0, y: 300 },
      { x: 10, y: 200 },
      { x: 20, y: 261.8 },
      { x: 30, y: 183.19 },
      { x: 40, y: 231.7 },
      { x: 50, y: 170 },
    ];
    expect(texts('threedrives', drives).slice(0, 2)).toEqual(['0.618', '1.272']);
    expect(texts('threedrives', drives).slice(4)).toEqual(['1', 'A', '2', 'B', '3']);
  });

  it('closes a triangle pattern at its apex when the sides meet ahead', () => {
    const f = figureOf(
      'trianglepattern',
      [
        { x: 0, y: 100 },
        { x: 20, y: 300 },
        { x: 40, y: 150 },
        { x: 60, y: 250 },
      ],
      frame,
      names,
    );
    const sides = f.lines.filter((l) => l.dash);
    // A-C goes down 1.25 px a pixel and B-D up as much: they meet at x 90, y 212.5.
    for (const side of sides) {
      expect(side.x2).toBeCloseTo(90);
      expect(side.y2).toBeCloseTo(212.5);
    }
  });

  it('draws every figure and can be grabbed, and joins the points while being placed', () => {
    for (const [tool, count] of Object.entries(FIGURE_POINTS) as [FigureTool, number][]) {
      const points = Array.from({ length: count }, (_, i) => ({
        x: 100 + i * 30,
        y: i % 2 ? 150 : 250,
      }));
      const f = figureOf(tool, points, frame, names);
      expect(f.lines.length + f.curves.length, tool).toBeGreaterThan(0);
      expect(f.hits.length, tool).toBeGreaterThan(0);
      for (const path of [...f.curves, ...f.areas]) {
        expect(path.d, tool).not.toContain('NaN');
      }
      const partial = figureOf(tool, points.slice(0, 2), frame, names);
      if (count > 2) {
        expect(partial.lines, tool).toHaveLength(1);
      }
    }
  });
});
