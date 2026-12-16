/**
 * Geometry of the drawing tools that are drawn as a "figure": a list of plain SVG lines,
 * curves, light areas and texts worked out from the drawing's points in pixels. The more
 * Fibonacci and Gann tools, chart patterns (XABCD, Cypher, head and shoulders, ABCD, triangle,
 * three drives) all go through here, so `ReplayChart` only needs one way to draw and hit them.
 *
 * Everything is in pixels of the chart's stage. The price scale is linear, so a ratio of
 * heights is the ratio of prices, and a ratio of widths is a ratio of bars.
 */

export interface FigurePoint {
  x: number;
  y: number;
}

/** A straight line; `color` null takes the drawing's. */
export interface FigureLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string | null;
  dash?: boolean;
  /** A thin, faint guide (grids). */
  faint?: boolean;
}

/** An SVG path: a curve (stroked) or a light area (filled). */
export interface FigurePath {
  d: string;
  color: string | null;
  dash?: boolean;
}

/** A Fibonacci level: its ratio and own color (null takes the drawing's). */
export interface FigureLevel {
  ratio: number;
  color: string | null;
}

export interface FigureText {
  x: number;
  y: number;
  text: string;
  color: string | null;
  anchor: 'start' | 'middle' | 'end';
  /** Labels of a pattern's points (X, A, B...), larger and bold. */
  strong?: boolean;
}

export interface Figure {
  lines: FigureLine[];
  curves: FigurePath[];
  areas: FigurePath[];
  texts: FigureText[];
  /** Segments that grab the drawing: its lines and curves, as short straight pieces. */
  hits: [FigurePoint, FigurePoint][];
}

/** The pane a figure is drawn in, in pixels of the stage. */
export interface FigureFrame {
  top: number;
  height: number;
  width: number;
}

/** Translated names a figure writes on the chart. */
export interface FigureNames {
  leftShoulder: string;
  head: string;
  rightShoulder: string;
  /** The price at a height, written for labels that show it; none leaves prices out. */
  price?: (y: number) => string | null;
}

export type FibTool =
  | 'fibext'
  | 'fibchannel'
  | 'fibtime'
  | 'fibfan'
  | 'fibtrendtime'
  | 'fibcircles'
  | 'fibspiral'
  | 'fibarcs'
  | 'fibwedge'
  | 'pitchfan';
export type GannTool = 'gannfixed' | 'gannsquare' | 'gannfan';
export type PatternTool =
  'xabcd' | 'cypher' | 'headshoulders' | 'abcd' | 'trianglepattern' | 'threedrives';
export type FigureTool = FibTool | GannTool | PatternTool;

export const FIB_TOOLS: FibTool[] = [
  'fibext',
  'fibchannel',
  'fibtime',
  'fibfan',
  'fibtrendtime',
  'fibcircles',
  'fibspiral',
  'fibarcs',
  'fibwedge',
  'pitchfan',
];
export const GANN_TOOLS: GannTool[] = ['gannfixed', 'gannsquare', 'gannfan'];
export const PATTERN_TOOLS: PatternTool[] = [
  'xabcd',
  'cypher',
  'headshoulders',
  'abcd',
  'trianglepattern',
  'threedrives',
];
export const FIGURE_TOOLS: ReadonlySet<string> = new Set<string>([
  ...FIB_TOOLS,
  ...GANN_TOOLS,
  ...PATTERN_TOOLS,
]);

/** Points each figure takes, in the order they are placed. */
export const FIGURE_POINTS: Record<FigureTool, number> = {
  fibext: 3,
  fibchannel: 3,
  fibtime: 2,
  fibfan: 2,
  fibtrendtime: 3,
  fibcircles: 2,
  fibspiral: 2,
  fibarcs: 2,
  fibwedge: 3,
  pitchfan: 3,
  gannfixed: 2,
  gannsquare: 2,
  gannfan: 2,
  xabcd: 5,
  cypher: 5,
  headshoulders: 7,
  abcd: 4,
  trianglepattern: 4,
  threedrives: 6,
};

/** Labels of a pattern's points, written next to each one ('' for none). */
export const PATTERN_LABELS: Record<PatternTool, string[]> = {
  xabcd: ['X', 'A', 'B', 'C', 'D'],
  cypher: ['X', 'A', 'B', 'C', 'D'],
  abcd: ['A', 'B', 'C', 'D'],
  trianglepattern: ['A', 'B', 'C', 'D'],
  threedrives: ['', '1', 'A', '2', 'B', '3'],
  // Names come from the translations (`FigureNames`).
  headshoulders: ['', '', '', '', '', '', ''],
};

const RED = '#f23645';
const GRAY = '#787b86';
/** The golden ratios stand out in red, as in Cris's retracement; the rest take the drawing's color. */
const GOLDEN = new Set([0.618, 1.618, 2.618]);
const levelColor = (ratio: number) => (GOLDEN.has(ratio) ? RED : null);

const FIB_PURPLE = '#9c27b0';
/**
 * Retracement levels and colors Cris uses in TradingView (2026-10-26); a level without a color
 * takes the drawing's. Ordered from the end of the move (0) past its start (1) and beyond.
 */
export const FIB_LEVELS: FigureLevel[] = [
  { ratio: -1, color: RED },
  { ratio: -0.618, color: FIB_PURPLE },
  { ratio: -0.5, color: FIB_PURPLE },
  { ratio: -0.27, color: '#5e35b1' },
  { ratio: 0, color: null },
  { ratio: 0.236, color: null },
  { ratio: 0.382, color: null },
  { ratio: 0.5, color: null },
  { ratio: 0.618, color: RED },
  { ratio: 0.71, color: RED },
  { ratio: 0.786, color: RED },
  { ratio: 0.81, color: '#7b1fa2' },
  { ratio: 1, color: null },
  { ratio: 1.12, color: null },
  { ratio: 1.1618, color: null },
  { ratio: 1.272, color: null },
  { ratio: 2.618, color: RED },
  { ratio: 3.272, color: '#787b86' },
  { ratio: 4.236, color: RED },
];

/**
 * Trend-based extension levels and colors Cris uses in TradingView (2026-12-11); a level
 * without a color takes the drawing's.
 */
export const FIB_EXT_LEVELS: FigureLevel[] = [
  { ratio: 0, color: null },
  { ratio: 0.236, color: null },
  { ratio: 0.382, color: null },
  { ratio: 0.5, color: '#787b86' },
  { ratio: 0.618, color: RED },
  { ratio: 0.786, color: RED },
  { ratio: 1, color: null },
  { ratio: 1.272, color: '#7b1fa2' },
  { ratio: 1.618, color: RED },
  { ratio: 1.8, color: RED },
  { ratio: 2, color: null },
  { ratio: 2.272, color: RED },
  { ratio: 2.618, color: null },
  { ratio: 3.618, color: null },
  { ratio: 4.236, color: null },
];
export const FIB_CHANNEL_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
/** Fibonacci numbers: bars from the first point, in units of the distance to the second. */
export const FIB_TIME_ZONES = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
export const FIB_TREND_TIME_LEVELS = [0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618, 3, 4.236];
export const FIB_FAN_LEVELS = [0.25, 0.382, 0.5, 0.618, 0.75];
export const FIB_CIRCLE_LEVELS = [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
export const FIB_ARC_LEVELS = [0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const PITCHFAN_LEVELS = [0, 0.382, 0.5, 0.618, 1];
/** Grid of a Gann square, as shares of its sides. */
export const GANN_SQUARE_LEVELS = [0.25, 0.382, 0.5, 0.618, 0.75];
/**
 * Gann angles: price units per time unit, steepest first. 1x1 goes through the second point;
 * "2x1" climbs twice as fast, "1x2" half as fast.
 */
export const GANN_ANGLES: { ratio: number; label: string; color: string | null }[] = [
  { ratio: 8, label: '8x1', color: '#f23645' },
  { ratio: 4, label: '4x1', color: '#ff9800' },
  { ratio: 3, label: '3x1', color: '#089981' },
  { ratio: 2, label: '2x1', color: '#00897b' },
  { ratio: 1, label: '1x1', color: null },
  { ratio: 1 / 2, label: '1x2', color: '#00897b' },
  { ratio: 1 / 3, label: '1x3', color: '#089981' },
  { ratio: 1 / 4, label: '1x4', color: '#ff9800' },
  { ratio: 1 / 8, label: '1x8', color: '#f23645' },
];
const PHI = (1 + Math.sqrt(5)) / 2;
/** Room (px) between a line and its text. */
const GAP = 4;
/** Narrowest (px) the levels of an extension are drawn. */
const MIN_LEVEL_WIDTH = 60;
/** Pieces a curve is cut in to be grabbed. */
const CURVE_STEPS = 48;

/** A ratio as TradingView writes it: no trailing zeros. */
export function ratioText(ratio: number): string {
  return String(Number(ratio.toFixed(3)));
}

/** About how wide (px) a character of a 10 px label is, and how tall a label is. */
const CHAR_WIDTH = 6;
const LABEL_HEIGHT = 10;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Builds a figure: lines, curves, areas and texts, and the segments that grab it. */
class Builder {
  readonly figure: Figure = { lines: [], curves: [], areas: [], texts: [], hits: [] };
  /** Where texts were written, to keep the next ones off them. */
  private readonly boxes: Box[] = [];

  line(
    a: FigurePoint,
    b: FigurePoint,
    color: string | null = null,
    style: Partial<FigureLine> = {},
  ) {
    this.figure.lines.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, color, ...style });
    if (!style.faint) {
      this.figure.hits.push([a, b]);
    }
  }

  /** A curve through `points`, stroked. */
  curve(points: FigurePoint[], color: string | null = null, dash = false) {
    if (points.length < 2) return;
    this.figure.curves.push({ d: pathThrough(points), color, dash });
    // Grab it by a sample of its pieces, enough for a pointer to find it.
    const step = Math.max(1, Math.floor(points.length / CURVE_STEPS));
    for (let i = step; i < points.length; i += step) {
      this.figure.hits.push([points[i - step], points[i]]);
    }
  }

  area(points: FigurePoint[], color: string | null = null) {
    if (points.length < 3) return;
    this.figure.areas.push({ d: pathThrough(points) + 'Z', color });
  }

  text(
    at: FigurePoint,
    text: string,
    color: string | null = null,
    anchor: FigureText['anchor'] = 'start',
    strong = false,
  ) {
    // A label that would cover one already written is left out (levels squeezed together when
    // the chart is zoomed out); the names of a pattern's points always show.
    const width = text.length * CHAR_WIDTH;
    const left = anchor === 'start' ? at.x : anchor === 'end' ? at.x - width : at.x - width / 2;
    // With a couple of pixels of room around it.
    const box = { left: left - 2, right: left + width + 2, top: at.y - LABEL_HEIGHT, bottom: at.y };
    if (!strong && this.boxes.some((b) => overlaps(b, box))) return;
    this.boxes.push(box);
    this.figure.texts.push({
      x: at.x,
      y: at.y,
      text,
      color,
      anchor,
      ...(strong ? { strong } : {}),
    });
  }

  /** A dashed line joining points of a move (A to B to C). */
  path(points: FigurePoint[]) {
    for (let i = 1; i < points.length; i++) {
      this.line(points[i - 1], points[i], null, { dash: true });
    }
  }
}

function pathThrough(points: FigurePoint[]): string {
  return points.map((p, i) => `${i ? 'L' : 'M'}${round(p.x)},${round(p.y)}`).join('');
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Where the line from `a` through `b` leaves the pane, past `b`. */
function rayEnd(a: FigurePoint, b: FigurePoint, frame: FigureFrame): FigurePoint {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (!dx && !dy) return b;
  // Far enough to cross the whole pane whichever way it goes; the pane clips it.
  const reach = (frame.width + frame.height * 4) / Math.hypot(dx, dy);
  return { x: a.x + dx * Math.max(1, reach), y: a.y + dy * Math.max(1, reach) };
}

/** Points of a circle (or ellipse) around `c`, from angle `from` to `to` (radians). */
function arc(c: FigurePoint, rx: number, ry: number, from: number, to: number): FigurePoint[] {
  const steps = Math.max(8, Math.ceil((Math.abs(to - from) / (2 * Math.PI)) * 96));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return { x: c.x + rx * Math.cos(angle), y: c.y + ry * Math.sin(angle) };
  });
}

const lerp = (a: FigurePoint, b: FigurePoint, t: number): FigurePoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const middle = (a: FigurePoint, b: FigurePoint) => lerp(a, b, 0.5);
/** A move's size as a share of another's, from heights (= prices). */
const share = (move: number, of: number) => (of ? Math.abs(move) / Math.abs(of) : 0);

/** The figure of `tool` through `p` (its points in pixels) in `frame`. */
export function figureOf(
  tool: FigureTool,
  p: FigurePoint[],
  frame: FigureFrame,
  names: FigureNames,
  /** The extension's levels as the user set them up (`drawing-style.ts`); Cris's by default. */
  levels: readonly FigureLevel[] = FIB_EXT_LEVELS,
  /**
   * The extension's and the Gann squares' values at the right instead of the left (Alejandro
   * Peredo, 2026-12-16).
   */
  side: 'left' | 'right' = 'left',
): Figure {
  const f = new Builder();
  if (p.length < FIGURE_POINTS[tool]) {
    // Still being placed: the points so far, joined, until the last one sets the figure.
    for (let i = 1; i < p.length; i++) f.line(p[i - 1], p[i]);
    if (tool in PATTERN_LABELS) pointLabels(f, p, PATTERN_LABELS[tool as PatternTool]);
    return f.figure;
  }
  switch (tool) {
    case 'fibext':
      fibExtension(f, p, levels, frame, names.price, side === 'right');
      break;
    case 'fibchannel':
      fibChannel(f, p);
      break;
    case 'fibtime':
      timeZones(f, p[0], p[1].x - p[0].x, FIB_TIME_ZONES, frame, (n) => String(n));
      f.path([p[0], p[1]]);
      break;
    case 'fibtrendtime':
      timeZones(f, p[2], p[1].x - p[0].x, FIB_TREND_TIME_LEVELS, frame, ratioText);
      f.path(p);
      break;
    case 'fibfan':
      speedFan(f, p[0], p[1], frame);
      break;
    case 'fibcircles':
      fibCircles(f, p[0], p[1]);
      break;
    case 'fibspiral':
      fibSpiral(f, p[0], p[1]);
      break;
    case 'fibarcs':
      fibArcs(f, p[0], p[1]);
      break;
    case 'fibwedge':
      fibWedge(f, p[0], p[1], p[2]);
      break;
    case 'pitchfan':
      pitchfan(f, p[0], p[1], p[2], frame);
      break;
    case 'gannsquare':
      gannSquare(f, p[0], p[1], side);
      break;
    case 'gannfixed':
      gannSquare(f, p[0], squareCorner(p[0], p[1]), side);
      break;
    case 'gannfan':
      gannFan(f, p[0], p[1], frame);
      break;
    case 'xabcd':
    case 'cypher':
      harmonic(f, p, tool);
      break;
    case 'abcd':
      abcd(f, p);
      break;
    case 'trianglepattern':
      trianglePattern(f, p, frame);
      break;
    case 'headshoulders':
      headAndShoulders(f, p, names);
      break;
    case 'threedrives':
      threeDrives(f, p);
      break;
  }
  return f.figure;
}

/** Corner of a Gann square fixed: as wide as drawn, as tall as wide, up or down as drawn. */
export function squareCorner(a: FigurePoint, b: FigurePoint): FigurePoint {
  const side = Math.abs(b.x - a.x);
  return { x: b.x, y: a.y + (b.y > a.y ? side : -side) };
}

/** Trend-based extension: the move A to B, projected from C. */
function fibExtension(
  f: Builder,
  [a, b, c]: FigurePoint[],
  levels: readonly FigureLevel[],
  frame: FigureFrame,
  price?: FigureNames['price'],
  valuesRight = false,
) {
  const left = Math.min(b.x, c.x);
  const right = Math.max(b.x, c.x) + Math.max(MIN_LEVEL_WIDTH, Math.abs(b.x - a.x) / 2);
  // The move A-B-C, a dashed gray line under the levels, as in Cris's TradingView.
  for (const [from, to] of [
    [a, b],
    [b, c],
  ]) {
    f.line(from, to, GRAY, { dash: true });
  }
  for (const { ratio, color } of levels) {
    const y = c.y + (b.y - a.y) * ratio;
    f.line({ x: left, y }, { x: right, y }, color);
    // The ratio and its price, left of the level ("0.618 (3,787.17)"), or over its start
    // when there is no room left of it (the pane's edge, on a phone).
    const at = price?.(y);
    const text = at ? `${ratioText(ratio)} (${at})` : ratioText(ratio);
    // At their right, the same way round: past the level's end, or over it near the edge.
    const width = text.length * CHAR_WIDTH;
    if (valuesRight && right + GAP + width <= frame.width) {
      f.text({ x: right + GAP, y: y + 4 }, text, color);
    } else if (valuesRight) {
      f.text({ x: right - GAP, y: y - 3 }, text, color, 'end');
    } else if (left - GAP - width >= 0) {
      f.text({ x: left - GAP, y: y + 4 }, text, color, 'end');
    } else {
      f.text({ x: left + GAP, y: y - 3 }, text, color);
    }
  }
}

/** Fibonacci channel: the line A-B and parallels at the ratios of the width set by C. */
function fibChannel(f: Builder, [a, b, c]: FigurePoint[]) {
  const lineY = a.x === b.x ? a.y : a.y + ((b.y - a.y) * (c.x - a.x)) / (b.x - a.x);
  const dy = c.y - lineY;
  const at = (ratio: number) => [
    { x: a.x, y: a.y + dy * ratio },
    { x: b.x, y: b.y + dy * ratio },
  ];
  const [a1, b1] = at(1);
  f.area([a, b, b1, a1]);
  for (const ratio of FIB_CHANNEL_LEVELS) {
    const [from, to] = at(ratio);
    const color = levelColor(ratio);
    f.line(from, to, color);
    const right = from.x >= to.x ? from : to;
    f.text({ x: right.x + GAP, y: right.y + 4 }, ratioText(ratio), color);
  }
}

/** Vertical lines at `start` + `step` × each level, across the pane, with their numbers. */
function timeZones(
  f: Builder,
  start: FigurePoint,
  step: number,
  levels: number[],
  frame: FigureFrame,
  label: (level: number) => string,
) {
  const top = frame.top;
  const bottom = frame.top + frame.height;
  let last = -Infinity;
  for (const level of levels) {
    const x = start.x + step * level;
    // Zones closer than a few pixels (a short step) would only be a smudge.
    if (Math.abs(x - last) < 3 && level) continue;
    last = x;
    const color = levelColor(level);
    f.line({ x, y: top }, { x, y: bottom }, color);
    f.text({ x: x + GAP, y: bottom - 6 }, label(level), color);
  }
}

/** Speed resistance fan: rays from A to the levels of the box A-B, on both sides. */
function speedFan(f: Builder, a: FigurePoint, b: FigurePoint, frame: FigureFrame) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // The box and its grid, faint.
  for (const ratio of [0, ...FIB_FAN_LEVELS, 1]) {
    f.line({ x: a.x, y: a.y + dy * ratio }, { x: b.x, y: a.y + dy * ratio }, null, { faint: true });
    f.line({ x: a.x + dx * ratio, y: a.y }, { x: a.x + dx * ratio, y: b.y }, null, { faint: true });
  }
  f.line(a, rayEnd(a, b, frame));
  for (const ratio of FIB_FAN_LEVELS) {
    const color = levelColor(ratio);
    const price = { x: b.x, y: a.y + dy * ratio };
    const time = { x: a.x + dx * ratio, y: b.y };
    f.line(a, rayEnd(a, price, frame), color);
    f.line(a, rayEnd(a, time, frame), color);
    f.text({ x: b.x + GAP, y: price.y + 4 }, ratioText(ratio), color);
    f.text({ x: time.x, y: b.y + (dy > 0 ? 14 : -6) }, ratioText(ratio), color, 'middle');
  }
}

/** Circles around A, the one at 1 through B. */
function fibCircles(f: Builder, a: FigurePoint, b: FigurePoint) {
  const radius = Math.hypot(b.x - a.x, b.y - a.y);
  for (const ratio of FIB_CIRCLE_LEVELS) {
    const r = radius * ratio;
    const color = levelColor(ratio);
    f.curve(arc(a, r, r, 0, 2 * Math.PI), color);
    f.text({ x: a.x, y: a.y - r - 3 }, ratioText(ratio), color, 'middle');
  }
  f.path([a, b]);
}

/** Golden spiral around A through B, growing by φ every quarter turn. */
function fibSpiral(f: Builder, a: FigurePoint, b: FigurePoint) {
  const r0 = Math.hypot(b.x - a.x, b.y - a.y);
  const start = Math.atan2(b.y - a.y, b.x - a.x);
  const points: FigurePoint[] = [];
  // From a few turns inside to two and a half outside, a point every 1/32 of a turn.
  for (let turn = -4 * Math.PI; turn <= 2.5 * Math.PI; turn += Math.PI / 16) {
    const r = r0 * Math.pow(PHI, turn / (Math.PI / 2));
    points.push({ x: a.x + r * Math.cos(start + turn), y: a.y + r * Math.sin(start + turn) });
  }
  f.curve(points);
  f.path([a, b]);
}

/** Speed resistance arcs: half circles around A towards B, the one at 1 through B. */
function fibArcs(f: Builder, a: FigurePoint, b: FigurePoint) {
  const radius = Math.hypot(b.x - a.x, b.y - a.y);
  // Over A when B is higher (smaller y), under it otherwise.
  const up = b.y <= a.y;
  for (const ratio of FIB_ARC_LEVELS) {
    const r = radius * ratio;
    const color = levelColor(ratio);
    f.curve(up ? arc(a, r, r, Math.PI, 2 * Math.PI) : arc(a, r, r, 0, Math.PI), color);
    f.text({ x: a.x, y: up ? a.y - r - 3 : a.y + r + 12 }, ratioText(ratio), color, 'middle');
  }
  f.path([a, b]);
}

/** Fibonacci wedge: arcs between the rays A-B and A-C, the one at 1 as far as B. */
function fibWedge(f: Builder, a: FigurePoint, b: FigurePoint, c: FigurePoint) {
  const radius = Math.hypot(b.x - a.x, b.y - a.y);
  const from = Math.atan2(b.y - a.y, b.x - a.x);
  let sweep = Math.atan2(c.y - a.y, c.x - a.x) - from;
  // The narrow side of the wedge.
  if (sweep > Math.PI) sweep -= 2 * Math.PI;
  if (sweep < -Math.PI) sweep += 2 * Math.PI;
  const edge = (angle: number) => ({
    x: a.x + radius * Math.cos(angle),
    y: a.y + radius * Math.sin(angle),
  });
  f.area([a, ...arc(a, radius, radius, from, from + sweep)]);
  f.line(a, edge(from));
  f.line(a, edge(from + sweep));
  for (const ratio of FIB_ARC_LEVELS) {
    const r = radius * ratio;
    const color = levelColor(ratio);
    f.curve(arc(a, r, r, from, from + sweep), color);
    const at = { x: a.x + r * Math.cos(from), y: a.y + r * Math.sin(from) };
    f.text({ x: at.x + GAP, y: at.y - 3 }, ratioText(ratio), color);
  }
}

/** Pitchfan: rays from A through the levels of the segment B-C, the median through its middle. */
function pitchfan(f: Builder, a: FigurePoint, b: FigurePoint, c: FigurePoint, frame: FigureFrame) {
  f.line(b, c, null, { dash: true });
  for (const ratio of PITCHFAN_LEVELS) {
    const through = lerp(b, c, ratio);
    const color = ratio === 0.5 ? null : levelColor(ratio);
    f.line(a, rayEnd(a, through, frame), color);
    f.text({ x: through.x + GAP, y: through.y - 3 }, ratioText(ratio), color);
  }
}

/**
 * Gann square from corner A to corner B: a light box, its grid, the two diagonals, a fan
 * from A to the quarters of the far sides and quarter arcs around A.
 */
function gannSquare(f: Builder, a: FigurePoint, b: FigurePoint, side: 'left' | 'right' = 'left') {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const c = { x: b.x, y: a.y };
  const d = { x: a.x, y: b.y };
  f.area([a, c, b, d]);
  f.line(a, c);
  f.line(c, b);
  f.line(b, d);
  f.line(d, a);
  for (const ratio of GANN_SQUARE_LEVELS) {
    f.line({ x: a.x + dx * ratio, y: a.y }, { x: a.x + dx * ratio, y: b.y }, null, { faint: true });
    f.line({ x: a.x, y: a.y + dy * ratio }, { x: b.x, y: a.y + dy * ratio }, null, { faint: true });
    // Ratios along the top and the left (or right) side, outside the box.
    const outside = dy > 0 ? -6 : 14;
    f.text({ x: a.x + dx * ratio, y: a.y + outside }, ratioText(ratio), null, 'middle');
    const right = side === 'right';
    f.text(
      { x: right ? Math.max(a.x, b.x) + GAP : Math.min(a.x, b.x) - GAP, y: a.y + dy * ratio + 4 },
      ratioText(ratio),
      null,
      right ? 'start' : 'end',
    );
  }
  f.line(a, b, RED);
  f.line(c, d, RED);
  for (const ratio of [0.25, 0.5, 0.75]) {
    f.line(a, { x: b.x, y: a.y + dy * ratio }, '#089981');
    f.line(a, { x: a.x + dx * ratio, y: b.y }, '#089981');
  }
  // Quarter arcs around A, inside the box.
  const start = Math.atan2(0, dx);
  const end = Math.atan2(dy, 0);
  for (const ratio of [0.5, 1]) {
    f.curve(arcBetween(a, Math.abs(dx) * ratio, Math.abs(dy) * ratio, start, end), '#ff9800');
  }
}

/** An ellipse's arc around `c` from angle `from` to `to`, the short way round. */
function arcBetween(c: FigurePoint, rx: number, ry: number, from: number, to: number) {
  let sweep = to - from;
  if (sweep > Math.PI) sweep -= 2 * Math.PI;
  if (sweep < -Math.PI) sweep += 2 * Math.PI;
  return arc(c, rx, ry, from, from + sweep);
}

/** Gann fan: the angles from A, the 1x1 through B. */
function gannFan(f: Builder, a: FigurePoint, b: FigurePoint, frame: FigureFrame) {
  const dx = b.x - a.x || 1;
  const dy = b.y - a.y;
  for (const angle of GANN_ANGLES) {
    const through = { x: a.x + dx, y: a.y + dy * angle.ratio };
    f.line(a, rayEnd(a, through, frame), angle.color);
    // Each name where its line leaves the box A-B: the steep ones on its top (or bottom), the
    // others on its far side, so none covers another.
    const at = angle.ratio > 1 ? { x: a.x + dx / angle.ratio, y: b.y } : through;
    const above = dy < 0;
    f.text(
      angle.ratio > 1 ? { x: at.x, y: at.y + (above ? -6 : 14) } : { x: at.x + GAP, y: at.y + 4 },
      angle.label,
      angle.color,
      angle.ratio > 1 ? 'middle' : 'start',
    );
  }
}

/** Ratio of a leg of a pattern, written on the dashed line between two of its points. */
function legRatio(f: Builder, from: FigurePoint, to: FigurePoint, value: number) {
  f.line(from, to, null, { dash: true });
  const at = middle(from, to);
  f.text({ x: at.x, y: at.y - 3 }, ratioText(value), null, 'middle');
}

/** A point's label: over it when it is a top (higher than its neighbours), under it if not. */
function pointLabels(f: Builder, p: FigurePoint[], labels: string[]) {
  p.forEach((point, i) => {
    if (!labels[i]) return;
    const neighbours = [p[i - 1], p[i + 1]].filter(Boolean);
    const top = neighbours.every((n) => point.y <= n.y);
    f.text({ x: point.x, y: top ? point.y - 8 : point.y + 16 }, labels[i], null, 'middle', true);
  });
}

/** XABCD and Cypher: the legs, two light triangles and the ratios of the legs. */
function harmonic(f: Builder, p: FigurePoint[], tool: 'xabcd' | 'cypher') {
  const [x, a, b, c, d] = p;
  f.area([x, a, b]);
  f.area([b, c, d]);
  for (let i = 1; i < p.length; i++) f.line(p[i - 1], p[i]);
  const xa = a.y - x.y;
  legRatio(f, x, b, share(b.y - a.y, xa));
  if (tool === 'xabcd') {
    legRatio(f, a, c, share(c.y - b.y, b.y - a.y));
    legRatio(f, b, d, share(d.y - c.y, c.y - b.y));
    legRatio(f, x, d, share(d.y - a.y, xa));
  } else {
    // Cypher: C extends X-A, D retraces X-C.
    legRatio(f, x, c, share(c.y - x.y, xa));
    legRatio(f, x, d, share(d.y - c.y, c.y - x.y));
  }
  pointLabels(f, p, PATTERN_LABELS[tool]);
}

/** ABCD: the three legs and the ratios of the second and third. */
function abcd(f: Builder, p: FigurePoint[]) {
  const [a, b, c, d] = p;
  for (let i = 1; i < p.length; i++) f.line(p[i - 1], p[i]);
  legRatio(f, a, c, share(c.y - b.y, b.y - a.y));
  legRatio(f, b, d, share(d.y - c.y, c.y - b.y));
  pointLabels(f, p, PATTERN_LABELS.abcd);
}

/** Triangle: the zigzag A-B-C-D, its two sides (A-C, B-D) to the right, and the area between. */
function trianglePattern(f: Builder, p: FigurePoint[], frame: FigureFrame) {
  const [a, b, c, d] = p;
  for (let i = 1; i < p.length; i++) f.line(p[i - 1], p[i]);
  f.area([a, b, d, c]);
  const apex = crossing(a, c, b, d);
  // The sides meet at the apex when it is ahead; otherwise they run on to the pane's edge.
  const ahead = apex && apex.x > Math.max(c.x, d.x) && apex.x < frame.width * 3;
  f.line(a, ahead ? apex : rayEnd(a, c, frame), null, { dash: true });
  f.line(b, ahead ? apex : rayEnd(b, d, frame), null, { dash: true });
  pointLabels(f, p, PATTERN_LABELS.trianglepattern);
}

/** Where the line through a and b crosses the line through c and d; null if parallel. */
function crossing(a: FigurePoint, b: FigurePoint, c: FigurePoint, d: FigurePoint) {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const cross = r.x * s.y - r.y * s.x;
  if (Math.abs(cross) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / cross;
  return { x: a.x + r.x * t, y: a.y + r.y * t };
}

/** Head and shoulders: the seven points, a light area, the neckline and the names. */
function headAndShoulders(f: Builder, p: FigurePoint[], names: FigureNames) {
  f.area(p);
  for (let i = 1; i < p.length; i++) f.line(p[i - 1], p[i]);
  // The neckline joins the two lows between the shoulders and the head, across the pattern.
  const [n1, n2] = [p[2], p[4]];
  const yAt = (x: number) =>
    n1.x === n2.x ? n1.y : n1.y + ((n2.y - n1.y) * (x - n1.x)) / (n2.x - n1.x);
  const left = Math.min(p[0].x, p[6].x);
  const right = Math.max(p[0].x, p[6].x);
  f.line({ x: left, y: yAt(left) }, { x: right, y: yAt(right) }, RED);
  const labels = ['', names.leftShoulder, '', names.head, '', names.rightShoulder, ''];
  pointLabels(f, p, labels);
}

/** Three drives: the zigzag, each retracement and drive as a share of the one before. */
function threeDrives(f: Builder, p: FigurePoint[]) {
  const [o, d1, a, d2, b, d3] = p;
  for (let i = 1; i < p.length; i++) f.line(p[i - 1], p[i]);
  legRatio(f, o, a, share(a.y - d1.y, d1.y - o.y));
  legRatio(f, d1, d2, share(d2.y - a.y, a.y - d1.y));
  legRatio(f, a, b, share(b.y - d2.y, d2.y - a.y));
  legRatio(f, d2, d3, share(d3.y - b.y, b.y - d2.y));
  pointLabels(f, p, PATTERN_LABELS.threedrives);
}
