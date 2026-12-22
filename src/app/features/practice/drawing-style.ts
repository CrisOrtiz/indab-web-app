import { FIB_EXT_LEVELS, FIB_LEVELS, FIGURE_TOOLS, FigureLevel } from './drawing-figures';
import type { Drawing, ShapeDrawing } from './replay-chart';
import { cleanProfile } from './volume-profile';

/**
 * How a drawing looks and what its settings dialog offers, per kind of drawing (Cris,
 * 2026-12-15: a gear in the drawing's bar, as TradingView's, instead of five colors). The look
 * is kept on the drawing itself (`ShapeDrawing`), only where it differs from the default, so
 * drawings saved before keep working and "Restablecer" just drops it.
 */

/** Longest label of a drawing (functions/src/ai/strategy.ts LABEL_MAX). */
export const DRAWING_LABEL_MAX = 40;
/** Default color of a new drawing, TradingView's blue. */
export const DEFAULT_DRAWING_COLOR = '#2962ff';
/** Line widths offered (px). */
export const DRAWING_WIDTHS = [1, 2, 3, 4];
export type LineDash = 'dashed' | 'dotted';
/** Line styles offered; solid when the drawing has none. */
export const LINE_DASHES: ('solid' | LineDash)[] = ['solid', 'dashed', 'dotted'];
/** Most a background's opacity goes, so a drawing never hides the candles under it. */
export const MAX_FILL = 0.6;
/** Most levels a Fibonacci drawing keeps. */
export const MAX_LEVELS = 30;

/** A Fibonacci level as the user set it up: shown or not, its ratio and own color. */
export interface DrawingLevel extends FigureLevel {
  on: boolean;
}

/** What the settings of a kind of drawing can change. */
export interface DrawingFeatures {
  /** Its color (positions and volume profiles keep TradingView's own). */
  color: boolean;
  /** The width and style of its lines. */
  line: boolean;
  /** How strong its background is. */
  fill: boolean;
  /** Fibonacci levels: which show, their ratios and colors. */
  levels: boolean;
  /** Prices written beside the levels' ratios (the extension always writes them). */
  prices: boolean;
  /** The prices of its points (none for drawings placed only by time). */
  points: boolean;
  /** A parallel channel's width. */
  offset: boolean;
  /** A long/short position's stop loss. */
  stop: boolean;
  /**
   * Writes values (ratios, prices, measures) that can be hidden (Alejandro Peredo via Cris,
   * 2026-12-16: "poder ocultar los valores").
   */
  values: boolean;
  /**
   * Where its values can be written, the tool's own first (Alejandro Peredo via Cris,
   * 2026-12-16); empty when there is no choice.
   */
  valueSides: readonly ValueSide[];
  /** A volume profile's inputs (rows, value area) and style (`volume-profile.ts`). */
  profile: boolean;
  /**
   * A line whose label is written along it, on it or just above or below (Cris, 2026-12-17:
   * "el texto tiene que estar sobre la linea"); the others write it at their top left.
   */
  labelOnLine: boolean;
}

/** Where a drawing writes its values: beside its left or right edge, both, or centered. */
export type ValueSide = 'left' | 'right' | 'both' | 'center';

/**
 * Where a line writes its label: on the line itself, which it cuts (the default, Cris
 * 2026-12-17: "por defecto el texto en la linea como tal"), or just above or below it.
 */
export type LabelSide = 'line' | 'above' | 'below';
export const LABEL_SIDES: readonly LabelSide[] = ['line', 'above', 'below'];
/** The line tools, whose label goes along the line (`lineLabel`). */
const LABEL_ON_LINE = new Set(['trend', 'ray', 'extended', 'arrow', 'hray', 'vline', 'level']);

/** The places each kind can write its values at, the tool's own first. */
const VALUE_SIDES: Readonly<Record<string, readonly ValueSide[]>> = {
  fib: ['left', 'right'],
  fibext: ['left', 'right'],
  long: ['left', 'right'],
  short: ['left', 'right'],
  range: ['center', 'left', 'right'],
  gann: ['both', 'left', 'right'],
  gannsquare: ['left', 'right'],
  gannfixed: ['left', 'right'],
};

/** Fixed colors: a position's target and stop (a volume profile has its own, in `profile`). */
const FIXED_COLOR = new Set(['long', 'short', 'vprofile', 'ai']);
/** Drawings with a background: their own or a figure's areas. */
const FILLED = new Set([
  'rect',
  'channel',
  'range',
  'gann',
  'fibchannel',
  'fibwedge',
  'gannsquare',
  'gannfixed',
  'xabcd',
  'cypher',
  'trianglepattern',
  'headshoulders',
]);
/** Placed only by time: their points' prices mean nothing. */
const BY_TIME = new Set(['vline', 'vprofile', 'ai', 'fibtime']);
/** Figures that write no numbers, only their points' names (or nothing). */
const NO_VALUES = new Set(['fibspiral', 'headshoulders', 'trianglepattern']);
/** Drawings that write values of their own beside them. */
const VALUED = new Set(['fib', 'gann', 'range', 'long', 'short']);

export function drawingFeatures(kind: string): DrawingFeatures {
  const colored = !FIXED_COLOR.has(kind);
  return {
    color: colored,
    line: colored,
    fill: FILLED.has(kind),
    levels: kind === 'fib' || kind === 'fibext',
    prices: kind === 'fib',
    points: !BY_TIME.has(kind),
    offset: kind === 'channel',
    stop: kind === 'long' || kind === 'short',
    values: VALUED.has(kind) || (FIGURE_TOOLS.has(kind) && !NO_VALUES.has(kind)),
    valueSides: VALUE_SIDES[kind] ?? [],
    profile: kind === 'vprofile',
    labelOnLine: LABEL_ON_LINE.has(kind),
  };
}

/** Where a line writes its label: as the user set it, or on the line. */
export function labelSideOf(d: Pick<ShapeDrawing, 'kind' | 'labelSide'>): LabelSide {
  return drawingFeatures(d.kind).labelOnLine && LABEL_SIDES.includes(d.labelSide as LabelSide)
    ? (d.labelSide as LabelSide)
    : 'line';
}

interface Point {
  x: number;
  y: number;
}

/** Where a line's label is written: its anchor, turned by `angle` degrees about it. */
export interface DrawingLineLabel {
  x: number;
  y: number;
  /** Kept between -90 and 90, so the text never reads upside down. */
  angle: number;
  /** The anchor is the text's middle, or its start for horizontal rays. */
  anchor: 'start' | 'middle';
  side: LabelSide;
}

/**
 * Where a line drawing writes its label (pixels of the stage): halfway between its two points
 * and along it for lines, rays and arrows; just past the start of a horizontal ray or a pane's
 * level; halfway down a vertical line, read upwards ("above" is then its left side).
 */
export function lineLabel(
  kind: string,
  a: Point,
  b: Point,
  segment: readonly [Point, Point],
  side: LabelSide,
): DrawingLineLabel {
  if (kind === 'hray') return { x: a.x + 8, y: a.y, angle: 0, anchor: 'start', side };
  if (kind === 'level') {
    const x = Math.min(segment[0].x, segment[1].x) + 8;
    return { x, y: a.y, angle: 0, anchor: 'start', side };
  }
  if (kind === 'vline') {
    const [p, q] = segment;
    return { x: p.x, y: (p.y + q.y) / 2, angle: -90, anchor: 'middle', side };
  }
  let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  else if (angle <= -90) angle += 180;
  if (angle === 90) angle = -90;
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    angle: Math.round(angle * 100) / 100 || 0,
    anchor: 'middle',
    side,
  };
}

/** Where `d` writes its values: as the user set it, or the tool's own. */
export function valueSideOf(d: Pick<ShapeDrawing, 'kind' | 'valuesSide'>): ValueSide {
  const sides = drawingFeatures(d.kind).valueSides;
  return d.valuesSide && sides.includes(d.valuesSide) ? d.valuesSide : (sides[0] ?? 'left');
}

/** Width (px) a kind's main lines are drawn with when the user left it (the styles' own). */
export function defaultWidth(kind: string): number {
  if (kind === 'rect' || kind === 'fib' || kind === 'range' || FIGURE_TOOLS.has(kind)) return 1;
  return 2;
}

/** How strong a kind's background is when the user left it (the styles' own). */
export function defaultFill(kind: string): number {
  switch (kind) {
    case 'channel':
      return 0.08;
    case 'gann':
      return 0.15;
    case 'rect':
    case 'range':
      return 0.12;
    default:
      return 0.1;
  }
}

/** The levels a kind starts with: Cris's TradingView levels and colors. */
export function defaultLevels(kind: string): DrawingLevel[] {
  const base = kind === 'fibext' ? FIB_EXT_LEVELS : kind === 'fib' ? FIB_LEVELS : [];
  return base.map((l) => ({ ...l, on: true }));
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A color as the chart keeps it (`#rrggbb`, lower case), or null when it isn't one. */
export function hexColor(value: unknown): string | null {
  return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : null;
}

/** A drawing's levels: its own when it has valid ones, the kind's otherwise. */
export function levelsOf(d: Pick<ShapeDrawing, 'kind' | 'levels'>): DrawingLevel[] {
  const own = Array.isArray(d.levels)
    ? d.levels
        .filter((l) => l && typeof l.ratio === 'number' && Number.isFinite(l.ratio))
        .slice(0, MAX_LEVELS)
        .map((l) => ({ ratio: l.ratio, color: hexColor(l.color), on: l.on !== false }))
    : [];
  return own.length ? own : defaultLevels(d.kind);
}

/** The width a drawing's lines take, kept to the ones offered. */
export function widthOf(d: Pick<ShapeDrawing, 'kind' | 'width'>): number {
  const w = Number(d.width);
  return DRAWING_WIDTHS.includes(w) ? w : defaultWidth(d.kind);
}

/** The opacity a drawing's background takes, kept between none and `MAX_FILL`. */
export function fillOf(d: Pick<ShapeDrawing, 'kind' | 'fill'>): number {
  const f = Number(d.fill);
  return d.fill !== undefined && Number.isFinite(f)
    ? Math.min(MAX_FILL, Math.max(0, f))
    : defaultFill(d.kind);
}

/** The look of a drawing on the chart: only what differs from the default is set. */
export interface DrawnStyle {
  width?: number;
  dash?: LineDash;
  fill?: number;
}

export function drawnStyle(d: ShapeDrawing): DrawnStyle {
  const features = drawingFeatures(d.kind);
  const style: DrawnStyle = {};
  if (features.line && d.width !== undefined) style.width = widthOf(d);
  if (features.line && (d.dash === 'dashed' || d.dash === 'dotted')) style.dash = d.dash;
  if (features.fill && d.fill !== undefined) style.fill = fillOf(d);
  return style;
}

/**
 * A drawing as its settings dialog leaves it: the look kept only where it differs from the
 * default, and levels only when they differ from the kind's.
 */
export function cleanDrawing(d: ShapeDrawing): ShapeDrawing {
  const features = drawingFeatures(d.kind);
  const next: ShapeDrawing = { ...d };
  delete next.width;
  delete next.dash;
  delete next.fill;
  delete next.levels;
  delete next.prices;
  delete next.valuesHidden;
  delete next.valuesSide;
  delete next.labelSide;
  delete next.profile;
  next.color = (features.color && hexColor(d.color)) || d.color;
  if (features.line) {
    const width = widthOf(d);
    if (width !== defaultWidth(d.kind)) next.width = width;
    if (d.dash === 'dashed' || d.dash === 'dotted') next.dash = d.dash;
  }
  if (features.fill && d.fill !== undefined) {
    const fill = Math.round(fillOf(d) * 100) / 100;
    if (fill !== defaultFill(d.kind)) next.fill = fill;
  }
  if (features.levels) {
    const levels = levelsOf(d);
    if (JSON.stringify(levels) !== JSON.stringify(defaultLevels(d.kind))) next.levels = levels;
  }
  if (features.prices && d.prices) next.prices = true;
  if (features.values && d.valuesHidden) next.valuesHidden = true;
  const side = d.valuesSide;
  if (side && side !== features.valueSides[0] && features.valueSides.includes(side)) {
    next.valuesSide = side;
  }
  if (features.labelOnLine && (d.labelSide === 'above' || d.labelSide === 'below')) {
    next.labelSide = d.labelSide;
  }
  if (d.locked) next.locked = true;
  else delete next.locked;
  if (features.profile) {
    const profile = cleanProfile(d.profile);
    if (profile) next.profile = profile;
  }
  return next;
}

/**
 * "Restablecer": the drawing as its tool draws it (color, lines, background, levels, values),
 * keeping where it is, its label and whether it is locked.
 */
export function resetDrawing(d: ShapeDrawing): ShapeDrawing {
  const next: ShapeDrawing = { ...d, color: DEFAULT_DRAWING_COLOR };
  for (const key of LOOK_KEYS) delete next[key];
  return next;
}

/**
 * How the user last left a kind of drawing in its settings (Alejandro Peredo via Cris,
 * 2026-12-16: "cuando cambias el color o colores de un dibujo que persistan"): the next ones of
 * that kind start with it, as TradingView does. Only what differs from the tool's own.
 */
export type DrawingLook = Partial<
  Pick<
    ShapeDrawing,
    | 'color'
    | 'width'
    | 'dash'
    | 'fill'
    | 'levels'
    | 'prices'
    | 'valuesHidden'
    | 'valuesSide'
    | 'labelSide'
    | 'profile'
  >
>;
/** The user's looks, by kind of drawing (`ChartSettings.drawingStyles`). */
export type DrawingLooks = Readonly<Record<string, DrawingLook>>;

const LOOK_KEYS = [
  'width',
  'dash',
  'fill',
  'levels',
  'prices',
  'valuesHidden',
  'valuesSide',
  'labelSide',
  'profile',
] as const satisfies readonly (keyof DrawingLook)[];

/** The look of a drawing to keep for its kind: what differs from the tool's own; may be empty. */
export function lookOf(d: ShapeDrawing): DrawingLook {
  const clean = cleanDrawing(d);
  const look: DrawingLook = {};
  if (drawingFeatures(d.kind).color && clean.color !== DEFAULT_DRAWING_COLOR) {
    look.color = clean.color;
  }
  for (const key of LOOK_KEYS) {
    if (clean[key] !== undefined) (look as Record<string, unknown>)[key] = clean[key];
  }
  return look;
}

/** The looks with `d`'s kind now looking as `d` does (or as its tool when it is the tool's). */
export function withLook(looks: DrawingLooks, d: ShapeDrawing): Record<string, DrawingLook> {
  const next: Record<string, DrawingLook> = { ...looks };
  const look = lookOf(d);
  if (Object.keys(look).length) next[d.kind] = look;
  else delete next[d.kind];
  return next;
}

/** A new drawing with the look the user left its kind in, checked as a saved drawing is. */
export function applyLook(d: ShapeDrawing, looks: DrawingLooks | null | undefined): ShapeDrawing {
  const look = looks?.[d.kind];
  if (!look || typeof look !== 'object') return d;
  // Only the look: never a lock, a label or points that a stored look might carry.
  const next: ShapeDrawing = { ...d };
  for (const key of LOOK_KEYS) {
    if (look[key] !== undefined) (next as unknown as Record<string, unknown>)[key] = look[key];
  }
  // A position or a profile keeps its own colors.
  if (drawingFeatures(d.kind).color) next.color = hexColor(look.color) ?? d.color;
  return cleanDrawing(next);
}

/** Most kinds of drawing a user keeps a look for (there are about 40 tools). */
const MAX_LOOKS = 60;

/** The looks as read from the user's settings: only well formed ones, the rest dropped. */
export function readLooks(value: unknown): Record<string, DrawingLook> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const looks: Record<string, DrawingLook> = {};
  for (const [kind, raw] of Object.entries(value).slice(0, MAX_LOOKS)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const saved = raw as DrawingLook;
    const look = lookOf({
      ...saved,
      id: 0,
      kind: kind as ShapeDrawing['kind'],
      points: [],
      color: hexColor(saved.color) ?? DEFAULT_DRAWING_COLOR,
    });
    if (Object.keys(look).length) looks[kind] = look;
  }
  return looks;
}

/** Where a drawing goes among the others (Cris, 2026-12-15). */
export type LayerMove = 'front' | 'up' | 'down' | 'back';
export const LAYER_MOVES: LayerMove[] = ['front', 'up', 'down', 'back'];

/**
 * The drawings with `id` moved over or under the others: they are drawn (and picked by a tap)
 * in the list's order, the last on top. Horizontal lines of the candles are price lines, under
 * every drawing, so a step up or down skips them. The same list when nothing moves.
 */
export function moveLayer<T extends Pick<Drawing, 'id' | 'kind'>>(
  list: readonly T[],
  id: number,
  move: LayerMove,
): readonly T[] {
  const from = list.findIndex((d) => d.id === id);
  if (from < 0) return list;
  const others = (i: number) => list[i].kind !== 'hline';
  let to = from;
  if (move === 'front') {
    to = list.length - 1;
  } else if (move === 'back') {
    to = 0;
  } else {
    const step = move === 'up' ? 1 : -1;
    for (let i = from + step; i >= 0 && i < list.length; i += step) {
      if (others(i)) {
        to = i;
        break;
      }
    }
  }
  if (to === from) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Whether a move would change anything for the drawing with `id`. */
export function canMoveLayer(
  list: readonly Pick<Drawing, 'id' | 'kind'>[],
  id: number,
  move: LayerMove,
): boolean {
  const shapes = list.filter((d) => d.kind !== 'hline');
  const at = shapes.findIndex((d) => d.id === id);
  if (at < 0) return false;
  return move === 'front' || move === 'up' ? at < shapes.length - 1 : at > 0;
}
