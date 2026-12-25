import { DecimalPipe, NgTemplateOutlet, formatDate, isPlatformBrowser } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  TemplateRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  AutoscaleInfo,
  CandlestickSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LineSeries,
  LineStyle,
  Logical,
  SeriesMarker,
  Time,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts';
import type { CrosshairMode, SeriesType, TickMarkType } from 'lightweight-charts';
import { I18n } from '../../core/i18n/i18n.service';
import { ThemeService } from '../../core/theme/theme.service';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
// Registers the month names of every language for the times on the axis.
import '../../core/i18n/local-date.pipe';
import { Candle, OrderType, PracticeTrade, TpPart, TradeSide } from '../../core/models/practice';
import { NewsEvent, NewsMode } from '../../core/models/market-news';
import { NewsMark, newsMarks } from './news-marks';
import { operationColors } from './operation-colors';
import {
  ChartIndicators,
  IndicatorPane,
  PaneSizes,
  ShownIndicator,
  measurePaneSizes,
} from './chart-indicators';
import {
  DEFAULT_INDICATORS,
  INDICATORS,
  Indicator,
  IndicatorConfig,
  indicatorLabel,
  isDefaultConfig,
  readConfig,
} from './indicators';
import { IndicatorSettings } from './indicator-settings';
import { ChartAi, type PendingSuggestion } from './chart-ai';
import type { AiDrawing } from './chart-ai.service';
import type { SuggestedDrawing } from '../../core/models/strategy';
import { StrategyWindow } from '../strategy/strategy-window';
import type { AiHistoryEntry } from './chart-ai-history.service';
import { AppearanceSettings } from './appearance-settings';
import { IndicatorRow, IndicatorsWindow } from './indicators-window';
import { DrawingsWindow } from './drawings-window';
import { toggleFavorite } from './chart-windows';
import {
  AppearanceColor,
  CROSSHAIR_DEFAULT,
  ChartAppearance,
  CrosshairSnap,
  LABEL_DEFAULTS,
  LabelMode,
  defaultAlertColor,
  isDark,
} from './chart-appearance';
import {
  CHART_TYPE_GROUPS,
  CHART_TYPE_ICONS,
  ChartType,
  addTypeSeries,
  baselineOf,
  typePoints,
} from './chart-types';

import {
  formatBarCountdown,
  formatLots,
  priceDecimals,
  priceDigits,
  roundPrice,
  signedMoney,
} from './practice-format';
import { LOT_SIZE, LOT_STEP } from './replay';
import { filledTrades, tradeBox } from './trade-boxes';
import {
  FIB_TOOLS,
  FIGURE_POINTS,
  Figure,
  FigureTool,
  GANN_TOOLS,
  PATTERN_TOOLS,
  figureOf,
  squareCorner,
} from './drawing-figures';
import {
  DEFAULT_DRAWING_COLOR,
  DRAWING_LABEL_MAX,
  DrawingLevel,
  DrawingLook,
  DrawingLooks,
  DrawnStyle,
  LAYER_MOVES,
  LayerMove,
  LineDash,
  applyLook,
  canMoveLayer,
  drawingFeatures,
  drawnStyle,
  labelSideOf,
  levelsOf,
  lineLabel,
  moveLayer,
  valueSideOf,
  withLook,
  type LabelSide,
  type DrawingLineLabel,
  type ValueSide,
} from './drawing-style';
import { DrawingSettings } from './drawing-settings';
import { DrawingTemplate, DrawingTemplates, startingLooks } from './drawing-templates';
import {
  PROFILE_MIN_WIDTH,
  type ProfileBarsLoader,
  type ProfileSettings,
  profileCandles,
  profileOf,
  volumeProfile,
} from './volume-profile';

export { fade } from './indicators';
export { divergenceSegments } from './chart-indicators';
export { PROFILE_ROWS, volumeProfile, type ProfileBin } from './volume-profile';

/** The order being set up in the ticket, drawn as draggable lines before it is placed. */
export interface OrderDraft {
  side: TradeSide;
  orderType: OrderType;
  price: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  /** Units the order would buy or sell, to label the SL/TP lines with their P/L. */
  quantity?: number;
  /** Why the order cannot be placed as it is; its button is then off and a "!" says why. */
  error?: string | null;
  /**
   * Partial take profits (Operar, Cris 2026-12-21): with 2 to 4 parts, one TP line per part,
   * nearest first, each with its own size; `takeProfit` is then the first part's. The lines of
   * the parts after the first move as targets `draft#2`, `draft#3`… (field `takeProfit`).
   */
  parts?: { takeProfit: number | null; quantity: number }[];
}

export type LevelField = 'price' | 'stopLoss' | 'takeProfit';

/** A line dragged to a new price: on the draft (`target: 'draft'`) or on a trade (its id). */
export interface LevelMove {
  target: string;
  field: LevelField;
  price: number;
}

/**
 * The × of a stop loss or take profit label, or the level dragged back onto its entry; also a
 * click on a TP/SL tab, which asks for that level at its default distance.
 */
/** The lines of a placed order or position moved together, saved with its ✓. */
export interface LevelsMove {
  target: string;
  levels: Partial<Record<LevelField, number>>;
}

export interface LevelRemove {
  target: string;
  field: 'stopLoss' | 'takeProfit';
}

type ExitField = LevelRemove['field'];

type LabelAction =
  | { kind: 'close'; tradeId: string; label: string }
  | { kind: 'remove'; level: LevelRemove; label: string }
  | { kind: 'erase'; drawingId: number; label: string }
  | { kind: 'removeAlert'; alertId: string; label: string }
  | { kind: 'discard'; label: string };

/** The box on a line, as TradingView draws it: text, P/L and a × button. */
interface LineLabel {
  /** The side, at the start of the box; on the order being set up, a button that places it. */
  badge?: { text: string; side: TradeSide; submit: boolean };
  /**
   * Size of a placed order or open position, filled with its side's color (blue buy, red
   * sell): once placed, the line no longer names the side, as in TradingView.
   */
  qty?: { text: string; side: TradeSide; title: string; tradeId?: string };
  /** A placed order or position whose lines were moved: ✓ saves the move, ↺ undoes it. */
  confirm?: { tradeId: string };
  /**
   * The color of the label's operation when several are open (Cris, 2026-12-21), shown as a
   * small corner so each TP and SL can be matched to its entry.
   */
  mark?: string;
  /** Lots of the order being set up: a button that opens the quantity pad. */
  lots?: number;
  /** The text is the order type, a button that opens the order type menu. */
  typeMenu?: boolean;
  /** Why the order being set up cannot be placed. */
  warning?: string;
  /** TP and SL tabs for the levels the line does not have yet: drag one out, or click it. */
  tabs?: { bracket: Bracket; fields: ExitField[] };
  /**
   * A price alert: a bell and no text, so it takes little room over the candles; a tap on the
   * label shows its note in a tooltip (Cris, 2026-12-17).
   */
  alert?: { note: string };
  text: string;
  /**
   * The price of an order whose line is drawn off it (a buy order on candles of the bid, see
   * `Line.askAt`): written on the label, as the price scale shows the line's own place.
   */
  price?: number;
  /** A stop loss or take profit: drawn filled with its color, with the share of the account. */
  level?: boolean;
  /** P/L if the price reaches the line (or, for a position, at the last close). */
  pnl: number | null;
  action: LabelAction | null;
}

/** The entry of a position or of the order being set up: dragging away from it adds a TP/SL. */
interface Bracket {
  target: string;
  side: TradeSide;
  quantity?: number;
}

/** An order picked from the "+" menu, at the price where it was opened, to be set up. */
export interface OrderAt {
  side: TradeSide;
  /** A market order opens at the current price (`price` is then the menu's, unused). */
  orderType: OrderType;
  price: number;
}

/** The shaded band between the entry of the order being set up and its TP or SL. */
interface Zone {
  key: string;
  top: number;
  height: number;
  profit: boolean;
}

interface Line {
  key: string;
  price: number;
  color: string;
  style: LineStyle;
  /** Set when the line can be dragged. */
  drag?: { target: string; field: LevelField };
  label?: LineLabel;
  /** An open position, whose label P/L follows the last close. */
  position?: PracticeTrade;
  /** P/L at a price, so the label follows the line while it is dragged. */
  pnlAt?: (price: number) => number;
  bracket?: Bracket;
  /** The market order being set up, which sits on the last close. */
  atClose?: boolean;
  /** A TP/SL line's entry: dropping the line back on it removes the level. */
  entry?: () => number | null;
  /**
   * A buy limit or stop's own price. It fills when the ask reaches it, but the candles are the
   * bid, so its line is drawn the spread (`askSpread`) below, where the candles meet it: one line
   * that fills when a candle touches it (Cris, 2026-12-20, a buy limit the bid touched did not).
   */
  askAt?: number;
}

interface PlacedLabel extends LineLabel {
  key: string;
  color: string;
  /** Where the label is drawn: on its line, or below it when it would cover another label. */
  y: number;
  /** Where its line is. */
  lineY: number;
  line: Line;
}

export type Tool =
  | 'trend'
  | 'ray'
  | 'extended'
  | 'arrow'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'channel'
  | 'rect'
  | 'fib'
  | 'gann'
  | 'long'
  | 'short'
  | 'range'
  | 'vprofile'
  | 'elliott'
  | 'abc'
  | 'elliotttriangle'
  | 'elliottdouble'
  | 'elliotttriple'
  // Drawn as a figure (`drawing-figures.ts`): more Fibonacci and Gann tools, chart patterns.
  | FigureTool
  // "Preguntar a la IA" (Operar only): the range of bars to ask about, not a drawing.
  | 'ai';
/** Width of the news card (px), as in chart-studies.scss. */
const NEWS_CARD_WIDTH = 280;

/**
 * Drawings on the overlay: every tool but the horizontal line, which is a price line of the
 * candles. In an indicator's pane a horizontal line is drawn on the overlay too, as a `level`.
 */
type ShapeKind = Exclude<Tool, 'hline'> | 'level';
export interface ShapeDrawing {
  id: number;
  kind: ShapeKind;
  /** The indicator whose pane it is drawn in (its id, as `rsi14`); the candles' when absent. */
  pane?: string;
  /** One point (horizontal ray, vertical line) or two: the ends, corners or move. */
  points: ChartPoint[];
  color: string;
  /** Parallel channel: how far (price) its parallel line is from the first one. */
  offset?: number;
  /** Long/short position: the stop loss; the target is the second point's price. */
  stop?: number;
  /** The user's name for it, shown beside it and read by the AI (Cris, 2026-12-15). */
  label?: string;
  /** Its lines' width (px) when not the tool's own (`drawing-style.ts`). */
  width?: number;
  /** Its lines' style when not solid. */
  dash?: LineDash;
  /** Its background's opacity when not the tool's own. */
  fill?: number;
  /** Fibonacci levels as the user set them up; the tool's when missing. */
  levels?: DrawingLevel[];
  /** A retracement writes each level's price beside its ratio. */
  prices?: boolean;
  /** Its values (ratios, prices, measures) are not written (Alejandro Peredo, 2026-12-16). */
  valuesHidden?: boolean;
  /** Where it writes its values when not where its tool does (`drawing-style.ts`). */
  valuesSide?: ValueSide;
  /** A line's label just above or below it instead of on it (`drawing-style.ts`). */
  labelSide?: LabelSide;
  /** It can't be moved or reshaped on the chart until unlocked (its bar or settings). */
  locked?: boolean;
  /** A volume profile's inputs and style where the user changed them (`volume-profile.ts`). */
  profile?: ProfileSettings;
}
export type Drawing = { id: number; kind: 'hline'; price: number } | ShapeDrawing;
export interface ChartPoint {
  time: number;
  price: number;
}
interface Pixel {
  x: number;
  y: number;
}

/** A pane drawings go in, in pixels of the stage: the candles' or an indicator's. */
interface Frame {
  /** The indicator's id; undefined for the candles. */
  pane: string | undefined;
  top: number;
  width: number;
  height: number;
  /** A series on the pane's price scale, to turn prices (or values) into heights. */
  scale: Pick<ISeriesApi<SeriesType>, 'priceToCoordinate' | 'coordinateToPrice'>;
}

/**
 * A dot on the selected drawing. Dragging it moves the time (x) of point `timeOf` and the price
 * (y) of point `priceOf`: both for the ends of a line, one of them for a rectangle's sides. A
 * `level` handle moves a channel's parallel line or a position's stop loss instead.
 */
interface Handle {
  key: string;
  x: number;
  y: number;
  timeOf: number | null;
  priceOf: number | null;
  level?: 'offset' | 'stop';
}

/** A drawing of the overlay, in pixels. */
interface PlacedShape {
  id: number;
  kind: ShapeKind;
  color: string;
  /** The drawing's label, written at its top left, or along it for lines (`lineLabel`). */
  label?: string;
  lineLabel?: DrawingLineLabel;
  /** Its lines' width, line style and background, where the user changed them. */
  style: DrawnStyle;
  /** Its values (ratios, prices, measures) are not written. */
  valuesHidden?: boolean;
  /** Where it writes its values (left, right, both sides or centered). */
  valuesSide: ValueSide;
  /** Locked: no handles, and a drag pans the chart instead of moving it. */
  locked?: boolean;
  /** The pane it is drawn in, which clips it. */
  clip: { top: number; height: number };
  /** The drawing's points. */
  pixels: Pixel[];
  a: Pixel;
  b: Pixel;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** The line drawn: from `a` to `b`, past them for rays and extended lines. */
  segment: [Pixel, Pixel];
  /** A channel's parallel line. */
  parallel?: [Pixel, Pixel];
  /** An arrow's head, as SVG polygon points. */
  head?: string;
  /** Fibonacci levels: their ratio, price, height, own color (else the drawing's) and text. */
  levels: { ratio: number; price: number; y: number; color: string | null; text: string }[];
  /** Long/short position: its entry, target (profit) and stop (loss) bands, and labels. */
  position?: {
    entryY: number;
    profit: { top: number; height: number };
    loss: { top: number; height: number };
    labels: { key: string; y: number; up: boolean; text: string }[];
    ratio: string;
  };
  /** Price range: its label, where it goes and whether the price went up. */
  range?: { text: string; y: number; up: boolean };
  /** Elliott waves: the line through their points and each point's label. */
  wave?: { path: string; labels: { key: string; x: number; y: number; text: string }[] };
  /** Fixed range volume profile: its rows, point of control and value area, in pixels. */
  profile?: PlacedProfile;
  /** More Fibonacci and Gann tools and chart patterns: lines, curves, areas and texts. */
  figure?: Figure;
  handles: Handle[];
}

/** A volume profile row: its height, and its buy and sell volume as bars (x and width). */
interface ProfileRow {
  top: number;
  height: number;
  upX: number;
  up: number;
  downX: number;
  down: number;
  /** Inside the value area, where the setting's share of the volume traded. */
  value: boolean;
}

interface PlacedProfile {
  rows: ProfileRow[];
  /** Y of the point of control, the price with the most volume; null without volume or hidden. */
  pocY: number | null;
  /** Where the point of control's line ends: the range's right side or the chart's. */
  pocRight: number;
  /** Y of the value area's high and low lines, when they are shown. */
  vahY: number | null;
  valY: number | null;
  up: string;
  down: string;
  pocColor: string;
  vaColor: string;
}

/** A trade drawn as TradingView's long/short position box, in pixels of the candles' pane. */
interface PlacedBox {
  id: string;
  left: number;
  right: number;
  entryY: number;
  profit: { top: number; height: number } | null;
  loss: { top: number; height: number } | null;
  /** Where the trade closed, joined to the entry by a dashed line; null while open. */
  exit: Pixel | null;
  focused: boolean;
  pnl: number | null;
}

/** A press on the chart that is about drawings: placing a point, editing one, or a tap. */
interface Gesture {
  pointerId: number;
  start: Pixel;
  touch: boolean;
  moved: boolean;
  /** Placing a point: where the cursor was as the press started; whether a point was set. */
  place?: { from: Pixel; anchored: boolean };
  /** Moving a drawing by one of its handles, or whole when there is none. */
  edit?: { drawing: ShapeDrawing; from: Pixel[]; handle: Handle | null };
  /** A tap selects this drawing, or none. */
  select?: number | null;
}

/** The starred tools' bar: where it was dragged (fractions of the chart) and if it is folded. */
export interface FavBarPlace {
  x: number | null;
  y: number | null;
  collapsed: boolean;
  /** Switched off in the drawings window (Cris, 2026-12-11). */
  hidden: boolean;
}
/** How many starred tools the bar shows, the first starred (Cris, 2026-12-11). */
export const FAV_BAR_SIZE = 5;
const FAV_BAR_KEY = 'indab.chartFavBar';

/** The bar as the user left it on this device; its corner, unfolded, by default. */
export function readFavBar(): FavBarPlace {
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(FAV_BAR_KEY) ?? 'null');
    const fraction = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : null);
    const x = fraction(saved?.x);
    const y = fraction(saved?.y);
    return {
      x: x !== null && y !== null ? x : null,
      y: x !== null && y !== null ? y : null,
      collapsed: saved?.collapsed === true,
      hidden: saved?.hidden === true,
    };
  } catch {
    return { x: null, y: null, collapsed: false, hidden: false };
  }
}

function saveFavBar(place: FavBarPlace): void {
  try {
    globalThis.localStorage?.setItem(FAV_BAR_KEY, JSON.stringify(place));
  } catch {
    // Private mode: the bar goes back to its corner next time.
  }
}

/** Lot shortcuts of the quantity pad. */
export const LOT_PRESETS = [0.01, 0.05, 0.1, 0.5, 1];

/** Lines and buttons of buys and sells, in TradingView's blue and red. */
/** The take profit's green, TradingView's, in both themes. */
export const TP_GREEN = '#089981';
export const SIDE_COLORS: Record<TradeSide, string> = { long: '#2962ff', short: '#f23645' };

/** Whether a CSS colour (#rrggbb, #rgb or rgb()) is dark; anything else counts as light. */
function isDarkColor(color: string): boolean {
  const c = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return isDark(c);
  if (/^#[0-9a-f]{3}$/i.test(c)) return isDark('#' + [...c.slice(1)].map((d) => d + d).join(''));
  const rgb = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (rgb) {
    const [r, g, b] = rgb.slice(1).map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
  }
  return false;
}

/**
 * Entry-to-exit line of a closed trade (`tradePaths`), over every other series: black (Cris), or
 * white on a dark background, where black got lost (Cris, 2026-12-11).
 */
const TRADE_PATH_COLOR = { light: '#000000', dark: '#ffffff' };
/** At most this many of the newest bars are updated in place; more is another set of bars. */
const MAX_TAIL = 20;
const TRADE_PATH_ORDER = Number.MAX_SAFE_INTEGER;
/** Levels of the Gann box, from its first point (0) to the second (1), as TradingView draws it. */
export const GANN_LEVELS = [0, 0.25, 0.5, 0.75, 1];

/** Half a line label's height: how far from the candles' pane edge a pinned label sits. */
const LABEL_EDGE = 11;
/** Height of the bar's countdown box (px), centred on the last price. */
const COUNTDOWN_HEIGHT = 16;

/** Room (px) between a line label and the price scale: the label's joiner runs through it. */
const LABEL_INSET = 28;
/** Room (px) left between the bar's countdown and a line label on its row. */
const COUNTDOWN_GAP = 4;

/** Width (px) of the bar's countdown box: 11 px figures, a narrower colon, 3 px each side. */
export function countdownWidth(text: string): number {
  let width = 6;
  for (const ch of text) width += ch === ':' ? 3.5 : ch === ' ' ? 3 : 7;
  return Math.ceil(width);
}

/** Where the bar's countdown sits (px from the top) and its colours. */
interface CountdownPlace {
  y: number;
  background: string;
  color: string;
}

/** How close (px) the pointer must be to a line to grab it; a finger needs more room. */
const GRAB_DISTANCE = 6;
const TOUCH_GRAB_DISTANCE = 16;
/** Height (px) of a line label, of the TP/SL tabs under it, and the room kept between labels. */
const LABEL_HEIGHT = 22;
const TABS_HEIGHT = 20;
const LABEL_GAP = 2;

/**
 * Moves labels down, from the top of the chart, until none covers another (or the TP/SL tabs
 * of another), so several positions and orders at about the same price can all be read and
 * reached. Each label keeps `lineY`, its line, so a leader can join them. `pinned` (the label
 * being dragged) stays where it is and the others ignore it.
 */
export function stackLabels<T extends { y: number; tabs?: unknown }>(
  labels: T[],
  pinned?: (label: T) => boolean,
): (T & { lineY: number })[] {
  let bottom = -Infinity;
  const stacked = new Map<T, number>();
  for (const label of [...labels].sort((a, b) => a.y - b.y)) {
    if (pinned?.(label)) {
      continue;
    }
    const y = Math.max(label.y, bottom + LABEL_GAP + LABEL_HEIGHT / 2);
    stacked.set(label, y);
    bottom = y + LABEL_HEIGHT / 2 + (label.tabs ? TABS_HEIGHT : 0);
  }
  return labels.map((label) => ({ ...label, lineY: label.y, y: stacked.get(label) ?? label.y }));
}

/**
 * Labels stacked down past `bottom` (the candles' pane edge) move back up above it, pushing the
 * ones over them up in turn, so none spills onto the indicators below.
 */
export function keepAbove<T extends { y: number; tabs?: unknown }>(labels: T[], bottom: number) {
  let limit = bottom;
  for (const label of [...labels].sort((a, b) => b.y - a.y)) {
    const max = limit - (label.tabs ? TABS_HEIGHT : 0);
    if (label.y > max) label.y = max;
    limit = label.y - LABEL_HEIGHT - LABEL_GAP;
  }
}

/** How far (px) a press moves before it is a drag rather than a tap. */
const TAP_SLOP = 4;
const TOUCH_TAP_SLOP = 8;
/** Color of a new drawing; its settings (the bar's gear) change it. */
const DRAWING_COLOR = DEFAULT_DRAWING_COLOR;
/** Id of the drawing shown while its second point is being placed. */
const PREVIEW_ID = 0;
/** Drawings the AI suggests get ids from here down, so they are never picked or saved. */
const SUGGESTION_ID = -100;
/** The AI's colour for its suggestions (and for the ones the user keeps). */
export const AI_DRAWING_COLOR = '#7c4dff';

/** Where the drawing's bar was dragged: fractions of the room it has across and down. */
export interface BarSpot {
  x: number;
  y: number;
}
const BAR_SPOT_KEY = 'indab.drawingBar';
const clamp01 = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
export const clampSpot = (spot: BarSpot): BarSpot => ({ x: clamp01(spot.x), y: clamp01(spot.y) });

/** The bar's spot kept in this browser, or null (where it starts) when none or unreadable. */
export function readBarSpot(): BarSpot | null {
  try {
    const raw = globalThis.localStorage?.getItem(BAR_SPOT_KEY);
    const spot = raw ? (JSON.parse(raw) as Partial<BarSpot>) : null;
    if (typeof spot?.x !== 'number' || typeof spot.y !== 'number') return null;
    return clampSpot({ x: spot.x, y: spot.y });
  } catch {
    return null;
  }
}

function saveBarSpot(spot: BarSpot | null): void {
  try {
    if (spot) globalThis.localStorage?.setItem(BAR_SPOT_KEY, JSON.stringify(spot));
    else globalThis.localStorage?.removeItem(BAR_SPOT_KEY);
  } catch {
    // Private mode or full storage: the bar just starts where it does.
  }
}
/** Bars this long (a week, a month) start on the calendar rather than every N seconds. */
const CALENDAR_BAR_SECONDS = 604_800;

/** The start of the bar (of `times`, oldest first) that `time` falls in; itself before the first. */
export function barStartOf(times: readonly number[], time: number): number {
  let lo = 0;
  let hi = times.length - 1;
  if (hi < 0 || time < times[0]) return time;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  return times[lo];
}

/** Height (px) of the separator lightweight-charts puts between panes. */
const PANE_SEPARATOR = 1;
/** Tools that measure prices or volume, which only the candles' pane has. */
const CANDLES_ONLY: ReadonlySet<Tool> = new Set(['long', 'short', 'range', 'vprofile', 'ai']);
/** Id of the range picked for the AI, drawn with the drawings but never one of them. */
const AI_ID = -1;
/** Width (px) of the AI card beside its range. */
const AI_CARD_WIDTH = 320;
/** How long the chart may take to reach a saved question's range (symbol, timeframe, history). */
const AI_REOPEN_MS = 25_000;

/**
 * Whether `candles` hold a saved question's range at its timeframe: both ends are there and
 * bars inside it are `barSeconds` apart (another timeframe's bars may share the ends' times).
 */
export function holdsAiRange(candles: readonly Candle[], entry: AiHistoryEntry): boolean {
  const first = candles.findIndex((c) => c.time === entry.from);
  if (first < 0 || !candles.some((c) => c.time === entry.to)) return false;
  if (entry.from === entry.to) return true;
  const next = candles[first + 1];
  return !!next && next.time - candles[first].time === entry.barSeconds;
}
/** Fewest bars a finished replay is shown across, so a short one keeps some history. */
const MIN_REPLAY_VIEW = 60;
/** Length (px) of an arrow's head. */
const ARROW_HEAD = 12;

export type ToolGroup =
  'lines' | 'shapes' | 'fibonacci' | 'gann' | 'patterns' | 'elliott' | 'projection' | 'volume';
/** The drawings menu, in sections as TradingView groups its tools. */
export const TOOL_GROUPS: { group: ToolGroup; tools: Tool[] }[] = [
  { group: 'lines', tools: ['trend', 'ray', 'extended', 'arrow', 'hline', 'hray', 'vline'] },
  { group: 'shapes', tools: ['channel', 'rect'] },
  { group: 'fibonacci', tools: ['fib', ...FIB_TOOLS] },
  { group: 'gann', tools: ['gann', ...GANN_TOOLS] },
  { group: 'patterns', tools: PATTERN_TOOLS },
  {
    group: 'elliott',
    tools: ['elliott', 'abc', 'elliotttriangle', 'elliottdouble', 'elliotttriple'],
  },
  { group: 'projection', tools: ['long', 'short', 'range'] },
  { group: 'volume', tools: ['vprofile'] },
];

/** Points a drawing takes: a channel's third sets its width. */
const POINTS: Record<Tool, number> = {
  trend: 2,
  ray: 2,
  extended: 2,
  arrow: 2,
  hline: 1,
  hray: 1,
  vline: 1,
  channel: 3,
  rect: 2,
  fib: 2,
  gann: 2,
  long: 2,
  short: 2,
  range: 2,
  vprofile: 2,
  // Elliott impulse wave: its start (0) and the ends of waves 1 to 5.
  elliott: 6,
  // Elliott correction: its start and the ends of waves A, B and C.
  abc: 4,
  // Elliott triangle: start, A to E; double combination: start, W, X, Y; triple: W, X, Y, X, Z.
  elliotttriangle: 6,
  elliottdouble: 4,
  elliotttriple: 6,
  ai: 2,
  ...FIGURE_POINTS,
};

/** Chart patterns, whose points (like a wave's) each go on a bar of their own. */
const PATTERN_KINDS: ReadonlySet<Tool> = new Set(PATTERN_TOOLS);

/** Labels of the points of each Elliott wave; its start has none. */
const WAVE_LABELS: Partial<Record<Tool, string[]>> = {
  elliott: ['', '1', '2', '3', '4', '5'],
  abc: ['', 'A', 'B', 'C'],
  elliotttriangle: ['', 'A', 'B', 'C', 'D', 'E'],
  elliottdouble: ['', 'W', 'X', 'Y'],
  elliotttriple: ['', 'W', 'X', 'Y', 'X', 'Z'],
};

/** A profile asks for its lower-timeframe bars once it has stayed put this long (ms). */
const PROFILE_LOAD_MS = 400;
/** Most ranges whose lower-timeframe bars are kept in memory. */
const PROFILE_CACHE_MAX = 50;

/** Drawings whose two points must be on different bars, as they are lines through them. */
const LINE_KINDS: ReadonlySet<Tool> = new Set([
  'trend',
  'ray',
  'extended',
  'arrow',
  'channel',
  'long',
  'short',
  'vprofile',
  'elliott',
  'abc',
  'elliotttriangle',
  'elliottdouble',
  'elliotttriple',
  'fibtime',
  'fibtrendtime',
  ...PATTERN_TOOLS,
]);

const DECIMALS = new Map<number, Intl.NumberFormat>();
/** A price distance with the decimals of `price`, in en-US numbers as prices are. */
function formatDistance(value: number, price: number, signed = false): string {
  const digits = priceDecimals(price);
  const key = digits * 2 + Number(signed);
  let format = DECIMALS.get(key);
  if (!format) {
    format = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      signDisplay: signed ? 'exceptZero' : 'auto',
    });
    DECIMALS.set(key, format);
  }
  return format.format(value);
}

/** The account a chart trades on, for P/L in its currency and as a share of its balance. */
export interface ChartMoney {
  balance: number;
  /** Account currency per unit of the symbol's quote currency. */
  rate: number;
  currency: string;
}

/** A share of a price as a percentage with two decimals: "0.48%". */
function formatPercent(value: number, of: number, signed = false): string {
  const pct = of ? (value / of) * 100 : 0;
  return `${signed && pct > 0 ? '+' : ''}${pct.toFixed(2)}%`;
}

/**
 * What a label shows of a P/L (Cris, 2026-12-22): `main` in the label's size and, when the % and
 * the amount both show one big and one small, the small one in `small`. The % is of the account's
 * balance; without an account (or a balance) only the amount can show.
 */
export function pnlParts(
  pnl: number,
  money: ChartMoney | null,
  mode: LabelMode,
): { main: string; small: string | null } {
  const amount = `${signedMoney(pnl)} ${money?.currency ?? 'USD'}`;
  if (!money || !(money.balance > 0)) return { main: amount, small: null };
  const percent = formatPercent(pnl, money.balance, true);
  switch (mode) {
    case 'moneyFirst':
      return { main: amount, small: percent };
    case 'percentFirst':
      return { main: percent, small: amount };
    case 'money':
      return { main: amount, small: null };
    case 'percent':
      return { main: percent, small: null };
    default:
      return { main: `${percent} (${amount})`, small: null };
  }
}

/**
 * Candlestick chart for the replay (TradingView lightweight-charts, Apache-2.0), laid out like
 * TradingView. It draws the visible candles, a marker per entry and exit, and lines for the
 * order being set up, pending orders and open positions, each with a label showing its size and
 * P/L and a × to close the position, cancel the order or remove the SL/TP. Order prices, stop
 * losses and take profits can be dragged by the line or its label; each drop emits
 * `levelMoved` and the page decides whether to accept it. Dropping a TP/SL back on its entry
 * removes it.
 *
 * Orders are set up as in TradingView: nothing is on the chart until the student picks an order
 * from the "+" menu next to the price scale. The order's line then has its Buy/Sell button, a
 * quantity pad, an order type menu, TP/SL tabs to drag out and a × to discard it.
 *
 * A toolbar on top (content marked `chartToolbar`, such as the timeframes, goes first) has a
 * menu of indicators (EMA 100 and 200, volume, and the RSI in its own pane; the RSI alone until
 * the user saves their own, see `indicators`) and one of drawings, in TradingView's sections
 * (`TOOL_GROUPS`): lines, rays and arrows, parallel channels and rectangles, Fibonacci
 * retracements, Elliott waves, long/short positions, price ranges and volume profiles.
 * Indicators only use the candles shown, so they never peek ahead.
 *
 * Drawings work as in TradingView's app: a click or tap puts each point, and on a phone the
 * finger can also drag a crosshair to the point and let go, so it does not hide the spot. A
 * drawing being placed follows the cursor. A tap selects a drawing: its handles adjust it, a
 * drag moves it, and a bar recolors or deletes it. Lines, shapes, Fibonacci and waves also go
 * in an indicator's pane (the RSI's), clipped to it and hidden while the indicator is off, and
 * points may go past the last candle, on the bars still to come (Cris, 2026-11-19).
 */
/** A price alert drawn on the chart (Operar). */
export interface ChartAlert {
  id: string;
  price: number;
  label: string;
}
/** An alert dragged to another price on the chart (Cris, 2026-12-15). */
export interface AlertMove {
  id: string;
  price: number;
}
/** An alert the user asked for on the chart. */
export interface AlertRequest {
  price: number;
  label: string;
  source: 'manual' | 'ai';
}

export { DRAWING_LABEL_MAX };
/** Longest side (px) of the chart's picture sent to the AI: small, to spend little. */
export const AI_PICTURE_MAX = 768;

/** A drawing the AI suggested, as a drawing of the chart with `id`, in the AI's colour. */
export function suggestionDrawing(s: SuggestedDrawing, id: number): ShapeDrawing {
  const points = s.points.map((p) => ({ time: p.time, price: p.price }));
  return {
    id,
    // A suggested alert shows as a level; kept on a chart without alerts, it stays one.
    kind: s.kind === 'alert' ? 'hray' : s.kind,
    points,
    color: AI_DRAWING_COLOR,
    // The AI's name for it stays as the drawing's label, which the user can change or remove.
    ...(s.label.trim() ? { label: s.label.trim().slice(0, DRAWING_LABEL_MAX) } : {}),
    ...((s.kind === 'long' || s.kind === 'short') && s.stop !== null ? { stop: s.stop } : {}),
    ...(s.kind === 'channel' ? { offset: s.offset ?? 0 } : {}),
  };
}

/** Whether a placed shape is an AI suggestion (dashed, numbered). */
export function isSuggestion(id: number): boolean {
  return id <= SUGGESTION_ID;
}

/** The Keyboard Lock API (Chrome and Edge), not in TypeScript's DOM types yet. */
interface NavigatorWithKeyboard extends Navigator {
  keyboard?: { lock?(keys?: string[]): Promise<void>; unlock?(): void };
}

@Component({
  selector: 'app-replay-chart',
  imports: [
    DecimalPipe,
    NgTemplateOutlet,
    IndicatorSettings,
    DrawingSettings,
    AppearanceSettings,
    ChartAi,
    IndicatorsWindow,
    DrawingsWindow,
    StrategyWindow,
  ],
  host: {
    '[class.drawing]': '!!tool()',
    '[class.expanded]': 'expanded()',
    '(document:fullscreenchange)': 'onFullscreenChange()',
    '(document:pointerdown)': 'closeMenu($event)',
    '(pointerdown)': 'noteInput($event)',
    '(document:pointerup)': 'notePaneSizes()',
    '(document:pointercancel)': 'notePaneSizes()',
    '[class.touch-input]': 'touchInput()',
    '(document:keydown)': 'onKey($event)',
    // Safari (iPhone, iPad) zooms the page on a pinch even where `touch-action` says no in some
    // versions; its own gesture events can be held back. The chart's zoom runs on touch events,
    // so it keeps working.
    '(gesturestart)': '$event.preventDefault()',
    '(gesturechange)': '$event.preventDefault()',
  },
  templateUrl: './replay-chart.html',
  styleUrls: [
    './replay-chart.scss',
    './chart-tools.scss',
    './chart-studies.scss',
    './chart-favorites.scss',
    './chart-labels.scss',
    './drawing-style.scss',
    './drawing-bar.scss',
  ],
})
export class ReplayChart {
  protected readonly isSuggestion = isSuggestion;
  protected readonly suggestionNumber = (id: number) => SUGGESTION_ID - id + 1;
  readonly candles = input.required<Candle[]>();
  readonly trades = input<PracticeTrade[]>([]);
  readonly draft = input<OrderDraft | null>(null);
  /**
   * Why a placed order or position, with its lines as moved on the chart, cannot be saved
   * (Operar checks it against the live price): its ✓ is disabled and the label shows why.
   */
  readonly checkTrade = input<((trade: PracticeTrade) => string | null) | null>(null);
  /**
   * One-click trading (Operar, Cris 2026-12-16): a line moved on a placed order or position is
   * saved when dropped, as if its ✓ were pressed. A move the page can't save keeps its ✓ and ↺.
   */
  readonly autoSave = input(false);
  /**
   * The size of a placed order or position is a button that asks the page to edit it in its
   * order form (`tradeEdit`), as in TradingView (Operar, Cris 2026-12-16).
   */
  readonly editable = input(false);
  /** Hides dates on the time axis and crosshair so students cannot look up what comes next. */
  readonly hideDates = input(false);
  /** Shows the indicators and drawing toolbar. */
  readonly tools = input(true);
  /** A live practice: the "+" menu offers orders. */
  readonly trading = input(false);
  /** Length of a bar in seconds: trade markers and drawings snap to the bar they fall in. */
  readonly barSeconds = input(0);
  /**
   * Bars of a lower timeframe for volume profiles, so they show where the volume traded more
   * closely (Cris, 2026-12-16): Operar reads them from cTrader, Práctica from the replay's
   * minutes. A new loader (another symbol) forgets what the old one read.
   */
  readonly profileBars = input<ProfileBarsLoader | null>(null);
  /**
   * Shows all the bars at once (Operar's "all time"): each new set of bars, and turning this on,
   * fits the whole history in view instead of scrolling to the latest bar.
   */
  readonly fitAll = input(false);
  /** The set of bars last fitted in view by `fitAll` (symbol and first bar). */
  private fitted: string | null = null;
  /**
   * Draws each filled trade as TradingView's long/short position box (entry to TP in green,
   * entry to SL in red, from the entry bar to the exit bar). In a live practice only closed
   * trades get one: open positions have their lines.
   */
  readonly positionBoxes = input(true);
  /** A dashed line from each closed trade's entry to its exit, green won, red lost (Operar). */
  readonly tradePaths = input(false);
  /** A trade to scroll to, fit in the price scale and highlight. */
  readonly focusTrade = input<string | null>(null);
  /** Time (seconds) the replay started at, marked with a dotted line once it is over. */
  readonly startTime = input<number | null>(null);
  /** Whether the chart is in full screen, so a page can move its own controls into it. */
  readonly expandedChange = output<boolean>();
  readonly levelMoved = output<LevelMove>();
  /** A placed order's or position's moved lines, once the student presses their ✓. */
  readonly levelsMoved = output<LevelsMove>();
  readonly levelRemoved = output<LevelRemove>();
  /** The ⚠ of a label that cannot be placed or saved was tapped: its reason. */
  readonly warningShown = output<string>();
  /** The × of a position (close it) or pending order (cancel it). */
  readonly tradeClosed = output<string>();
  /** The size of a placed order or position was clicked (`editable`): its id. */
  readonly tradeEdit = output<string>();
  /** The side button on the line of the order being set up. */
  readonly draftSubmitted = output<void>();
  /** Lots picked on the quantity pad of the order being set up. */
  readonly lotsChanged = output<string>();
  /** The view reached the first bar: the page may load older ones ("Operar"). */
  readonly olderNeeded = output<void>();
  /** Order type picked on the line of the order being set up. */
  readonly draftTypeChanged = output<OrderType>();
  /** The × of the order being set up. */
  readonly draftDiscarded = output<void>();
  /** A TP/SL tab clicked without dragging: add that level at its default distance. */
  readonly levelAdded = output<LevelRemove>();
  readonly orderAt = output<OrderAt>();
  /** Price alerts of the symbol on screen (Operar), drawn as dotted lines (Cris, 2026-12-15). */
  readonly alerts = input<readonly ChartAlert[]>([]);
  /** The "+" menu offers an alert at its price, and AI alerts are kept as alerts (Operar). */
  readonly alertable = input(false);
  /** An alert asked for: from the "+" menu, or a suggestion of the AI the user kept. */
  readonly alertAdded = output<AlertRequest>();
  /** An alert dropped at another price by its label (Cris, 2026-12-15). */
  readonly alertMoved = output<AlertMove>();
  /** The × of an alert's label: the alert to delete (its id). */
  readonly alertRemoved = output<string>();
  /** The toolbar shows a button to the price alerts in place of the AI one (Operar). */
  readonly alertsButton = input(false);
  readonly alertsOpen = output<void>();
  /** Symbol named in the "+" menu. */
  readonly symbol = input('');
  /** The indicators the user keeps on (`ChartSettingsService`); null shows the defaults. */
  readonly indicators = input<readonly string[] | null>(null);
  /** How the user wants the chart to look (`ChartSettingsService.appearance`). */
  readonly appearance = input<ChartAppearance>({});
  /** A new look picked in the appearance dialog, to keep for the next sessions. */
  readonly appearanceChange = output<ChartAppearance>();
  /**
   * When the forming bar closes (ms, browser clock): its time left shows just left of the last
   * price's label, unless the user hid it (Operar, Cris 2026-12-16).
   */
  readonly barCloseAt = input<number | null>(null);
  /** The clock the countdown reads, moved each second while it shows. */
  private readonly now = signal(Date.now());
  /** Where the countdown's middle sits (px from the top), and its colours (the last bar's). */
  protected readonly countdownAt = signal<CountdownPlace | null>(null);
  /** Whether the user wants the countdown (`ChartAppearance.countdown`). */
  private readonly countdownOn = computed(
    () => this.barCloseAt() !== null && this.appearance().countdown !== false,
  );
  /** The time left on the forming bar, or null when none shows (closed market, hidden). */
  protected readonly countdown = computed(() => {
    const end = this.barCloseAt();
    if (end === null || !this.countdownOn()) return null;
    const left = end - this.now();
    // Past its close (no new price yet, or the market is shut), or a clock far off: nothing.
    const longest = Math.max(this.barSeconds(), 60) * 1000 * 1.1 + 60_000;
    return left > 0 && left <= longest ? formatBarCountdown(left) : null;
  });
  /** The appearance dialog offers the countdown where the chart can show it (Operar). */
  protected readonly countdownShown = computed(() => this.chartTypes());
  /** Whether the toolbar offers chart types (Operar only, Cris 2026-12-11). */
  readonly chartTypes = input(false);
  /** How the price is drawn (`ChartSettingsService.chartType`), when `chartTypes` is on. */
  readonly chartType = input<ChartType>('candles');
  /** A chart type picked in the menu, to keep for the next sessions. */
  readonly chartTypeChange = output<ChartType>();
  protected readonly chartTypeGroups = CHART_TYPE_GROUPS;
  protected readonly typeIconOf = (type: ChartType) => CHART_TYPE_ICONS[type];
  /** The chart type drawn: candles unless the page offers the others. */
  protected readonly shownType = computed<ChartType>(() =>
    this.chartTypes() ? this.chartType() : 'candles',
  );
  /** The indicators after the user switched one on or off, to keep for their next sessions. */
  readonly indicatorsChange = output<string[]>();
  /**
   * Economic news around the bars (`NewsService.feed`), shown as icons on the time axis, with
   * as much detail as `newsMode` allows.
   */
  readonly news = input<readonly NewsEvent[]>([]);
  /** How much of the news shows (see `NewsMode`): all, at their time, impact only, or none. */
  readonly newsMode = input<NewsMode>('full');
  /** Whether the news show (`ChartSettingsService.news`). */
  readonly showNews = input(true);
  /** Whether the indicators menu offers the news switch (Operar always shows them, Cris). */
  readonly newsSwitch = input(true);
  /** The news switched on or off in the indicators menu, to keep for the next sessions. */
  readonly showNewsChange = output<boolean>();
  /** How the user set up indicators (`ChartSettingsService`); the others are as they come. */
  readonly indicatorConfigs = input<Readonly<Record<string, IndicatorConfig>> | null>(null);
  /** Every setup after the user changed one in its settings dialog, to keep. */
  readonly indicatorConfigsChange = output<Record<string, IndicatorConfig>>();
  /** How tall the user left each indicator pane (`ChartSettingsService.paneSizes`). */
  readonly paneSizes = input<PaneSizes>({});
  /** The indicator panes' shares after the user dragged a separator, to keep. */
  readonly paneSizesChange = output<Record<string, number>>();
  /** Indicators the user starred (`ChartSettingsService.favoriteIndicators`). */
  readonly favoriteIndicators = input<readonly string[]>([]);
  /** The starred indicators after the user starred or unstarred one, to keep. */
  readonly favoriteIndicatorsChange = output<string[]>();
  /** Drawing tools the user starred, shown in a bar on the chart (`favoriteTools`). */
  readonly favoriteTools = input<readonly Tool[]>([]);
  /** The starred tools after the user starred or unstarred one, to keep. */
  readonly favoriteToolsChange = output<Tool[]>();
  /** How the user left each kind of drawing, for the next ones (`drawingStyles`). */
  readonly drawingStyles = input<DrawingLooks>({});
  /** The looks after the user accepted a drawing's settings, to keep. */
  readonly drawingStylesChange = output<Record<string, DrawingLook>>();
  /** Looks saved under a name by kind of drawing (`drawing-templates.ts`). */
  readonly drawingTemplates = input<DrawingTemplates>({});
  /** The templates after the user saved, renamed, removed or picked a default one, to keep. */
  readonly drawingTemplatesChange = output<Record<string, DrawingTemplate[]>>();
  /** The looks new drawings start with: each kind's default template, else its last look. */
  private readonly newLooks = computed(() =>
    startingLooks(this.drawingStyles(), this.drawingTemplates()),
  );

  protected readonly i18n = inject(I18n);
  private readonly theme = inject(ThemeService);
  private readonly timeZones = inject(TimeZoneService);
  protected readonly indicatorList = INDICATORS;
  protected readonly signed = signedMoney;
  protected readonly priceDigits = priceDigits;
  protected readonly formatLots = formatLots;
  protected readonly lotPresets = LOT_PRESETS;
  protected readonly orderTypes: OrderType[] = ['market', 'limit', 'stop'];
  /** Indicators switched on: the user's saved ones, or the defaults until they pick any. */
  protected readonly active = linkedSignal<ReadonlySet<string>>(
    () => new Set(this.indicators() ?? DEFAULT_INDICATORS),
  );
  protected readonly newsOn = linkedSignal(() => this.showNews());
  /** The news icons on screen. */
  protected readonly newsMarks = signal<NewsMark[]>([]);
  /** The bar whose news card is open. */
  private readonly newsOpen = signal<number | null>(null);
  protected readonly openNews = computed(() =>
    this.newsMarks().find((mark) => mark.key === this.newsOpen()),
  );
  /** Setups of indicators: the user's saved ones, then their changes. */
  private readonly configs = linkedSignal<Readonly<Record<string, IndicatorConfig>>>(
    () => this.indicatorConfigs() ?? {},
  );
  /** The indicator whose settings dialog is open. */
  protected readonly settingsOf = signal<Indicator | null>(null);
  /** The appearance dialog, with the theme's colours for those not picked. */
  protected readonly appearanceDefaults = signal<Record<AppearanceColor, string> | null>(null);
  /** The indicators drawn: those on, with their setups, unless hidden on this timeframe. */
  protected readonly shownIndicators = computed<ShownIndicator[]>(() => {
    const active = this.active();
    const seconds = this.barSeconds();
    return INDICATORS.filter((indicator) => active.has(indicator.id))
      .map((indicator) => ({ indicator, config: this.configOf(indicator) }))
      .filter(({ config }) => !config.hidden.includes(seconds));
  });
  protected readonly toolGroups = TOOL_GROUPS;
  /** The indicators or drawings window open over the page (Cris, 2026-12-11). */
  protected readonly chartWindow = signal<'indicators' | 'drawings' | null>(null);
  protected readonly favIndicators = linkedSignal<readonly string[]>(() =>
    this.favoriteIndicators(),
  );
  protected readonly favTools = linkedSignal<readonly Tool[]>(() => this.favoriteTools());
  /** Every indicator as the window lists it, named with the user's setup. */
  protected readonly indicatorRows = computed<IndicatorRow[]>(() => {
    this.configs();
    this.i18n.messages();
    return INDICATORS.map((indicator) => ({
      indicator,
      name: this.indicatorName(indicator),
      detail: this.indicatorDetail(indicator),
      label: indicatorLabel(indicator, this.configOf(indicator)) ?? '',
    }));
  });
  protected readonly layerMoves = LAYER_MOVES;
  protected readonly labelMax = DRAWING_LABEL_MAX;
  protected readonly tool = signal<Tool | null>(null);
  /**
   * Whether the user draws with a finger (the last press was a touch, or the device has no
   * mouse): then a tool shows TradingView's mobile cursor at once, a drag anywhere moves it and
   * a tap sets the point there, so the finger never covers it (Cris, 2026-12-11).
   */
  protected readonly touchInput = signal(
    !!globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches,
  );
  /** "1 de 4": the point being placed, of how many the tool takes. */
  protected readonly toolStep = computed(() => {
    const tool = this.tool();
    return tool
      ? { at: Math.min(this.anchors().length + 1, POINTS[tool]), of: POINTS[tool] }
      : null;
  });
  /** The drawing tool that is on, for the drawings menu's button (the AI range has its own). */
  protected readonly drawingTool = computed(() => (this.tool() === 'ai' ? null : this.tool()));
  /** Points put so far of a drawing being placed. */
  protected readonly anchors = signal<ChartPoint[]>([]);
  /** Where the next point goes while a tool is on; `touch` shows it as a crosshair. */
  protected readonly cursor = signal<(Pixel & { touch: boolean }) | null>(null);
  /** The drawings on the chart; the practice page keeps them to put them back after a reload. */
  readonly drawings = model<Drawing[]>([]);
  /** The drawing whose handles and bar are shown. */
  protected readonly selected = signal<number | null>(null);
  /** The selected drawing while it is being dragged, until it is dropped. */
  private readonly editing = signal<ShapeDrawing | null>(null);
  /** The indicators or drawings menu of the toolbar, open below its button. */
  protected readonly toolMenu = signal<{
    kind: 'types';
    left: number | null;
    right: number | null;
    top: number | null;
    /** Set instead of top when the toolbar sits at the bottom (a phone's full screen). */
    bottom: number | null;
  } | null>(null);
  protected readonly labels = signal<PlacedLabel[]>([]);
  /** The color each open operation got, kept until it closes (`operationMarks`). */
  private operationColors = new Map<string, string>();
  /**
   * Lines of placed orders and positions moved on the chart but not saved yet, by trade, with
   * the status the trade had: as in TradingView, a move only counts once its ✓ is pressed.
   */
  private readonly edits = new Map<
    string,
    { status: PracticeTrade['status']; levels: Partial<Record<LevelField, number>> }
  >();
  protected readonly shapes = signal<PlacedShape[]>([]);
  protected readonly selectedShape = computed(() =>
    this.shapes().find((s) => s.id === this.selected() && s.id !== PREVIEW_ID),
  );
  /** What to do next with the tool that is on. */
  protected readonly hint = computed(() => {
    const tool = this.tool();
    const hints = tool ? this.i18n.messages().chart.hints[tool] : [];
    return hints[Math.min(this.anchors().length, hints.length - 1)] ?? '';
  });
  /** Price at the touch crosshair, for its tag on the price scale. */
  protected readonly cursorPrice = computed(() => {
    const cursor = this.cursor();
    this.shapes();
    const frame = cursor?.touch ? this.placingFrame() : null;
    const price = frame ? frame.scale.coordinateToPrice(cursor!.y - frame.top) : null;
    return price !== null && Number.isFinite(price) && (frame?.pane || price > 0)
      ? roundPrice(price)
      : null;
  });
  /** Date and time at the touch cursor, for its tag on the time scale (not with hidden dates). */
  protected readonly cursorTime = computed(() => {
    const cursor = this.cursor();
    this.shapes();
    if (!cursor?.touch || this.hideDates()) return null;
    const time = this.xToTime(cursor.x);
    if (time === null) return null;
    const ms = time * 1000;
    return formatDate(ms, 'EEE d MMM yy, HH:mm', this.i18n.language(), this.timeZones.offset(ms));
  });
  protected readonly zones = signal<Zone[]>([]);
  /** The bands, unless the user turned their colour off (`ChartAppearance.zones`). */
  protected readonly shownZones = computed(() =>
    this.appearance().zones === false ? [] : this.zones(),
  );
  protected readonly boxes = signal<PlacedBox[]>([]);
  /** X of the replay start line, between the last bar of history and the first replayed. */
  protected readonly startX = signal<number | null>(null);
  /** Size of the candles' pane, which clips the position boxes. */
  protected readonly paneSize = signal({ width: 0, height: 0 });
  /** The quantity pad or order type menu of the order being set up. */
  protected readonly popup = signal<'lots' | 'type' | null>(null);
  /** The label of the order being set up, where its popups open. */
  protected readonly draftLabel = computed(() => this.labels().find((l) => l.badge?.submit));
  /** Height of the pointer over the candles, where the "+" button sits. */
  protected readonly hoverY = signal<number | null>(null);
  /** The "+" menu, open at a price. */
  protected readonly menu = signal<{ y: number; price: number } | null>(null);
  private readonly plusMenu = viewChild<ElementRef<HTMLElement>>('plusMenu');
  /**
   * "Añadir alerta" of the "+" menu: the price picked, waiting for an optional note typed on the
   * chart before the alert is made (Cris, 2026-12-15).
   */
  protected readonly alertDraft = signal<{ y: number; price: number } | null>(null);
  /** The alert (its line's key) whose note shows in a tooltip, after a tap on its label. */
  protected readonly alertTip = signal<string | null>(null);
  private readonly alertNoteInput = viewChild<ElementRef<HTMLInputElement>>('alertNote');
  /** Longest note of an alert (ALERT_LABEL_MAX of core/models/price-alert, kept off Firestore). */
  protected readonly alertNoteMax = 40;
  /** The "+" menu's own height (px), measured once shown, to keep it inside the chart. */
  protected readonly menuHeight = signal(0);
  protected readonly menuOrders = computed(() => {
    const menu = this.menu();
    const close = this.drawnClose();
    if (!menu || close === null) {
      return [];
    }
    const lots = formatLots(this.lots());
    const tr = this.i18n.messages().trading;
    const below = menu.price < close;
    return (['long', 'short'] as const).map((side) => {
      const orderType: OrderAt['orderType'] = (side === 'long') === below ? 'limit' : 'stop';
      return {
        side,
        orderType,
        text: `${side === 'long' ? tr.buy : tr.sell} ${lots} ${this.symbol()} @`,
        price: this.menuPrice(side, orderType, menu.price),
        type: tr.orderTypes[orderType].toLowerCase(),
      };
    });
  });
  /** Lots of the order panel, which new orders from the menu start with. */
  readonly lots = input(0.01);
  /**
   * The ask minus the bid when the candles are the bid (Operar): buy limit and stop lines are
   * drawn this much below their price, where a candle that touches them fills them (`askAt`).
   * 0 (practice, one price) draws every line on its price.
   */
  readonly askSpread = input(0);
  /** Units in one lot (trade quantities are in units): 100 oz of practice gold by default. */
  readonly lotUnits = input(LOT_SIZE);
  /**
   * The real account behind the chart ("Operar"): P/L on lines is in its currency (prices times
   * units times `rate`) and SL/TP labels add the share of the balance it would win or lose.
   */
  readonly money = input<ChartMoney | null>(null);
  /** The last close, as a signal for the menu. */
  private readonly drawnClose = signal<number | null>(null);
  /** Width of the price scale, so labels sit just left of it. */
  protected readonly scaleWidth = signal(0);
  /** Height of the chart, so menus near its bottom open upwards instead of being cut off. */
  protected readonly stageHeight = signal(0);

  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');
  private chart?: IChartApi;
  private series?: ISeriesApi<'Candlestick'>;
  /**
   * The series of a chart type other than candles. The candle series stays underneath, unseen,
   * so price lines, markers, drawings and the price scale keep working as with candles.
   */
  private typeSeries: ISeriesApi<SeriesType, Time> | null = null;
  /** The chart type `typeSeries` draws. */
  private typeDrawn: ChartType = 'candles';
  /** The candles' colours of the user's look, for the candle series and the chart types. */
  private candleLook = {
    up: '#089981',
    down: '#f23645',
    borderUp: '#089981',
    borderDown: '#f23645',
    wickUp: '#089981',
    wickDown: '#f23645',
  };
  private markers?: ISeriesMarkersPluginApi<Time>;
  /** The dashed entry-to-exit lines of `tradePaths`, and what they were drawn from. */
  private paths: ISeriesApi<'Line'>[] = [];
  private pathsKey = '';
  private priceLines: { line: Line; api: IPriceLine }[] = [];
  /** Colour of the alert lines: the user's, or white (black on a light background). */
  private alertColor: string = defaultAlertColor('#000000');
  private dragging?: {
    line: Line;
    api: IPriceLine;
    price: number;
    /** Set when a new TP/SL is being pulled out of the entry at `origin`. */
    bracket?: Bracket;
    origin: number;
    /** The TP/SL tab it was pulled from: a click without moving adds that level. */
    tab?: ExitField;
    /** How far (px) below its line the grabbed label is drawn, which the pointer keeps. */
    offset?: number;
    /**
     * Where the press began: until the pointer moves past the tap slop it is a click, which
     * moves nothing (a click on a position's lots added a take profit at the label, Cris
     * 2026-12-16).
     */
    press: { y: number; touch: boolean; moved: boolean };
  };
  private gesture?: Gesture;
  /** Whether buy orders are drawn off their price, the spread below (`askSpread` above 0). */
  private offAsk = false;
  /** The pane of the drawing being placed: an indicator's id, or undefined for the candles. */
  private drawPane: string | undefined;
  private drawn: Candle[] = [];
  /** Lower-timeframe bars read for volume profiles, by `seconds:from:to`. */
  private readonly profileCache = new Map<string, Candle[] | null | 'loading'>();
  /** Ranges whose lower-timeframe bars a profile on the chart is waiting for. */
  private readonly profileWanted = new Map<string, { from: number; to: number; seconds: number }>();
  private profileTimer?: ReturnType<typeof setTimeout>;
  /** Counts the reads that came back, so the profiles are drawn again with them. */
  private readonly profileRead = signal(0);
  private indicatorLines?: ChartIndicators;
  private colors = {
    up: '',
    down: '',
    text: '',
    muted: '',
    candleUp: '',
    candleDown: '',
    path: TRADE_PATH_COLOR.light,
  };
  /** Prices of the focused trade, kept inside the price scale. */
  private focusLevels: number[] = [];
  /** The trade the chart last scrolled to, so it scrolls once per pick, not on every bar. */
  private shown: string | null = null;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor() {
    // The countdown ticks each second while it shows.
    effect((onCleanup) => {
      if (!this.countdownOn() || !this.browser) return;
      this.now.set(Date.now());
      const timer = setInterval(() => this.now.set(Date.now()), 1000);
      onCleanup(() => clearInterval(timer));
    });
    // Picking another drawing (or none) closes the label box and the order buttons.
    effect(() => {
      this.selected();
      untracked(() => {
        this.labelEditing.set(false);
        this.layersOpen.set(false);
      });
    });
    afterNextRender(() => {
      this.chart = createChart(this.canvas().nativeElement, {
        autoSize: true,
        timeScale: { timeVisible: true, rightOffset: 8 },
      });
      this.series = this.chart.addSeries(CandlestickSeries, {
        autoscaleInfoProvider: (base: () => AutoscaleInfo | null) => this.autoscale(base()),
      });
      this.applyColors();
      this.markers = createSeriesMarkers(this.series, []);
      this.draw(untracked(this.candles));
      this.applyDates(untracked(this.hideDates));
      this.drawTrades(untracked(this.trades), untracked(this.draft));
      this.indicatorLines = new ChartIndicators(this.chart, () => this.colors, {
        series: () => this.series,
        texts: () => ({
          sessions: this.i18n.messages().chart.sessionNames,
          prism: this.i18n.messages().chart.prism,
        }),
        font: () => this.chart?.options().layout.fontFamily ?? 'sans-serif',
      });
      this.drawIndicators(untracked(this.candles), untracked(this.shownIndicators));
      this.showTrade(untracked(this.focusTrade));
      this.listen();
      // Labels follow their lines when the chart scrolls, zooms or resizes.
      const relayout = () => this.layoutLabels();
      this.chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        // The bars in view while on screen, for `resume` (a page kept off screen has no size).
        const canvas = this.canvas().nativeElement;
        if (range && canvas.isConnected && canvas.clientWidth > 0) {
          this.shownRange = { from: range.from, to: range.to, bars: this.drawn.length };
        }
        relayout();
        // Fewer than 20 bars left to the left: ask for history (the page ignores repeats).
        if (range && range.from < 20 && this.drawn.length) this.olderNeeded.emit();
      });
      this.chart.timeScale().subscribeSizeChange(relayout);
      this.chart.subscribeCrosshairMove(relayout);
      this.followPriceScale();
    });

    effect(() => this.draw(this.candles()));
    // The "+" menu's height, for menuPlace; scrollHeight is its full height even when it scrolls.
    afterRenderEffect(() => {
      const height = this.plusMenu()?.nativeElement.scrollHeight ?? 0;
      if (height !== untracked(this.menuHeight)) this.menuHeight.set(height);
    });
    effect(() => {
      const first = this.candles()[0]?.time;
      const key = this.fitAll() && first != null ? `${this.symbol()}:${first}` : null;
      // A new set of bars is fitted when drawn (see draw); this covers turning it on over the
      // same bars, once the chart exists.
      if (key === this.fitted || !this.chart) return;
      this.fitted = key;
      if (key) untracked(() => this.chart?.timeScale().fitContent());
    });
    effect(() => {
      // A spread that comes or goes draws buy orders off or on their price (`askAt`); one that
      // changes moves their lines, as each new price does.
      const off = this.askSpread() > 0;
      untracked(() => {
        if (off !== this.offAsk) {
          this.offAsk = off;
          this.drawTrades(this.trades(), this.draft());
        } else {
          this.layoutLabels();
        }
      });
    });
    effect(() => {
      // The alerts are drawn with the trade lines, so they drag and delete by their label.
      this.alerts();
      this.i18n.messages();
      untracked(() => this.drawTrades(this.trades(), this.draft()));
    });
    effect(() => {
      // Light or dark mode: the canvas takes the page's colors again, and the lines and labels
      // drawn with them are redrawn.
      this.theme.theme();
      this.appearance();
      untracked(() => {
        if (this.chart) {
          this.applyColors();
          this.drawTrades(this.trades(), this.draft(), this.drawings());
        }
      });
    });
    effect(() => {
      const type = this.shownType();
      untracked(() => {
        if (this.chart && type !== this.typeDrawn) this.applyType();
      });
    });
    effect(() => {
      // The chosen time zone also changes how times read.
      this.timeZones.zone();
      this.applyDates(this.hideDates());
    });
    effect(() => {
      // A start given after the bars frames the replay too.
      this.startTime();
      untracked(() => this.showReplay());
    });
    effect(() => {
      // Labels and markers are drawn in the current language, and with the account's money.
      this.i18n.messages();
      this.money();
      this.lotUnits();
      this.checkTrade();
      this.drawTrades(this.trades(), this.draft(), this.drawings());
    });
    effect(() => {
      // Session names on the chart follow the language; saved pane heights size the panes.
      this.i18n.messages();
      this.paneSizes();
      this.drawIndicators(this.candles(), this.shownIndicators());
    });
    effect(() => {
      // News arriving or switched on or off.
      this.news();
      this.newsOn();
      this.newsMode();
      untracked(() => this.layoutLabels());
    });
    effect(() => {
      const id = this.focusTrade();
      this.positionBoxes();
      this.startTime();
      this.trades();
      this.candles();
      untracked(() => {
        this.showTrade(id);
        this.layoutLabels();
      });
    });
    effect(() => {
      this.drawings();
      this.anchors();
      this.cursor();
      // Measurements are labelled in the current language.
      this.i18n.messages();
      this.editing();
      this.barSeconds();
      this.aiRange();
      this.aiSuggestions();
      this.profileRead();
      untracked(() => this.series && this.shapes.set(this.placeShapes()));
    });
    effect(() => {
      // Another symbol's loader: what the old one read is of another market, so the profiles
      // are placed again and ask the new one.
      this.profileBars();
      untracked(() => {
        this.profileCache.clear();
        this.profileWanted.clear();
        this.profileRead.update((n) => n + 1);
      });
    });
    effect(() => {
      // Another symbol or timeframe: the range asked about is gone (unless the chart is going
      // to a saved question's range, which comes back below once its bars are in).
      this.symbol();
      this.barSeconds();
      untracked(() => {
        this.aiRange.set(null);
        if (!this.aiPending()) this.aiSaved.set(null);
      });
    });
    effect(() => {
      const entry = this.aiPending();
      const candles = this.candles();
      const ready =
        !!entry &&
        this.symbol() === entry.symbol &&
        this.barSeconds() === entry.barSeconds &&
        holdsAiRange(candles, entry);
      if (ready) untracked(() => this.showAiEntry(entry));
    });
    effect(() => {
      // While a tool is on, the chart stays still so presses place points.
      const still = !!this.tool();
      untracked(() => this.chart?.applyOptions({ handleScroll: !still, handleScale: !still }));
    });
    inject(DestroyRef).onDestroy(() => {
      this.chart?.remove();
      clearTimeout(this.profileTimer);
      if (this.expanded()) {
        this.host.ownerDocument.body.style.overflow = '';
        this.lockEscape(false);
      }
    });
  }

  protected configOf(indicator: Indicator): IndicatorConfig {
    return readConfig(indicator, this.configs()[indicator.id]);
  }

  /** The indicator's name in the menu: "EMA 100" for averages and the RSI, else its name. */
  protected indicatorName(indicator: Indicator): string {
    const t = this.i18n.messages().chart;
    return indicator.kind === 'ema' || indicator.kind === 'rsi'
      ? indicatorLabel(indicator, this.configOf(indicator))!
      : t.indicatorNames[indicator.kind];
  }

  /** Its settings next to its name in the menu, for those named in words. */
  protected indicatorDetail(indicator: Indicator): string | null {
    if (indicator.kind === 'ema' || indicator.kind === 'rsi' || !indicator.inputs.length) {
      return null;
    }
    // "BB 20 2" reads "20 2" after "Bollinger Bands".
    const detail = indicatorLabel(indicator, this.configOf(indicator))!
      .split(' ')
      .slice(1)
      .join(' ');
    return detail || null;
  }

  /** Opens the settings dialog of an indicator, from the menu. */
  protected openSettings(indicator: Indicator): void {
    this.toolMenu.set(null);
    this.settingsOf.set(indicator);
  }

  /** Keeps a new setup of an indicator: back to how it comes is no setup at all. */
  protected saveSettings(indicator: Indicator, config: IndicatorConfig): void {
    const next = { ...this.configs() };
    if (isDefaultConfig(indicator, config)) {
      delete next[indicator.id];
    } else {
      next[indicator.id] = config;
    }
    this.configs.set(next);
    this.settingsOf.set(null);
    this.indicatorConfigsChange.emit(next);
  }

  protected toggleIndicator(id: string): void {
    const next = new Set(this.active());
    if (!next.delete(id)) {
      next.add(id);
    }
    this.active.set(next);
    this.indicatorsChange.emit(INDICATORS.map((i) => i.id).filter((i) => next.has(i)));
  }

  /** The news switch of the indicators menu. */
  protected toggleNews(): void {
    const on = !this.newsOn();
    this.newsOn.set(on);
    this.newsOpen.set(null);
    this.showNewsChange.emit(on);
  }

  /** Opens the card of a news icon, or closes it. */
  protected toggleNewsCard(key: number): void {
    this.newsOpen.update((open) => (open === key ? null : key));
  }

  /** Left of the news card: centred on its icon, inside the candles' pane. */
  protected newsCardLeft(x: number): number {
    const width = Math.min(NEWS_CARD_WIDTH, this.paneSize().width - 8);
    return Math.max(4, Math.min(x - width / 2, this.paneSize().width - width - 4));
  }

  /** Whether a release shows its name and figures, or only its impact. */
  protected newsDetailed(released: boolean): boolean {
    const mode = this.newsMode();
    return mode === 'full' || (mode === 'reveal' && released);
  }

  protected closeNewsCard(): void {
    this.newsOpen.set(null);
  }

  /** When a release comes out, in the user's language and time zone. */
  protected newsTime(seconds: number): string {
    const ms = seconds * 1000;
    return formatDate(ms, 'EEE d MMM, HH:mm', this.i18n.language(), this.timeZones.offset(ms));
  }

  /** Opens the indicators or drawings menu below its button, or closes it. */
  protected toggleToolMenu(kind: 'types', event: MouseEvent): void {
    if (this.toolMenu()?.kind === kind) {
      this.toolMenu.set(null);
      return;
    }
    const host = this.host.getBoundingClientRect();
    const button = (event.currentTarget as HTMLElement).getBoundingClientRect();
    // Menus are at most 260 px wide (chart-tools.scss): near the right edge they open
    // leftwards, and never past the chart's left edge (long tool names on a phone).
    const left = button.left - host.left;
    const fits = left + 260 <= host.width;
    // A toolbar at the bottom of the chart: the menu opens upwards.
    const above = button.top - host.top > host.height / 2;
    this.toolMenu.set({
      kind,
      left: fits ? left : null,
      right: fits ? null : Math.max(4, Math.min(host.right - button.right, host.width - 264)),
      top: above ? null : button.bottom - host.top + 4,
      bottom: above ? host.bottom - button.top + 4 : null,
    });
  }

  /**
   * Where the starred tools' bar sits, as fractions of the chart (null: its corner) and whether
   * it is folded, kept per device (screens differ) in localStorage.
   */
  protected readonly favBar = signal<FavBarPlace>(readFavBar());
  private readonly favBarEl = viewChild<ElementRef<HTMLElement>>('favBarBox');
  protected readonly favBarLeft = computed(() => {
    const x = this.favBar().x;
    return x === null ? null : `clamp(0px, ${(x * 100).toFixed(2)}%, calc(100% - 46px))`;
  });
  protected readonly favBarTop = computed(() => {
    const y = this.favBar().y;
    return y === null ? null : `clamp(0px, ${(y * 100).toFixed(2)}%, calc(100% - 84px))`;
  });
  protected readonly favBarMaxHeight = computed(() => {
    const y = this.favBar().y;
    return y === null ? null : `calc(${((1 - y) * 100).toFixed(2)}% - 8px)`;
  });

  /** The bar's tools: the first starred ones. */
  protected readonly favBarTools = computed(() => this.favTools().slice(0, FAV_BAR_SIZE));

  /** The drawings window's switch: the bar shows or not. */
  protected showFavBar(shown: boolean): void {
    this.favBar.update((bar) => ({ ...bar, hidden: !shown }));
    saveFavBar(this.favBar());
  }

  protected toggleFavBar(): void {
    this.favBar.update((bar) => ({ ...bar, collapsed: !bar.collapsed }));
    saveFavBar(this.favBar());
  }

  /** Drags the starred tools' bar by its grip, inside the chart. */
  protected grabFavBar(event: PointerEvent): void {
    const bar = this.favBarEl()?.nativeElement;
    const stage = this.stage().nativeElement;
    if (!bar) return;
    event.preventDefault();
    event.stopPropagation();
    const box = bar.getBoundingClientRect();
    const dx = event.clientX - box.left;
    const dy = event.clientY - box.top;
    const grip = event.currentTarget as HTMLElement;
    grip.setPointerCapture?.(event.pointerId);
    const move = (e: PointerEvent) => {
      const area = stage.getBoundingClientRect();
      const x = Math.min(Math.max(e.clientX - dx - area.left, 0), area.width - box.width);
      const y = Math.min(Math.max(e.clientY - dy - area.top, 0), area.height - box.height);
      this.favBar.update((place) => ({
        ...place,
        x: area.width ? Math.max(0, x) / area.width : 0,
        y: area.height ? Math.max(0, y) / area.height : 0,
      }));
    };
    const end = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      saveFavBar(this.favBar());
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  }

  /** Opens the indicators or drawings window; menus and the tool being placed go away. */
  protected openWindow(kind: 'indicators' | 'drawings'): void {
    this.toolMenu.set(null);
    this.menu.set(null);
    this.popup.set(null);
    this.chartWindow.set(kind);
  }

  /** A tool picked in the drawings window: it is on and the window closes. */
  protected pickFromWindow(tool: Tool): void {
    this.chartWindow.set(null);
    if (this.tool() !== tool) this.pick(tool);
  }

  /** The gear of an indicator in the window: its settings dialog replaces the window. */
  protected settingsFromWindow(indicator: Indicator): void {
    this.chartWindow.set(null);
    this.openSettings(indicator);
  }

  protected toggleFavoriteIndicator(id: string): void {
    const next = toggleFavorite(this.favIndicators(), id);
    this.favIndicators.set(next);
    this.favoriteIndicatorsChange.emit(next);
  }

  protected toggleFavoriteTool(tool: Tool): void {
    const next = toggleFavorite(this.favTools(), tool);
    this.favTools.set(next);
    this.favoriteToolsChange.emit(next);
  }

  protected clearFromWindow(): void {
    this.chartWindow.set(null);
    this.clearDrawings();
  }

  /** Picks a drawing tool from the menu; picking the one that is on puts it down. */
  protected pick(tool: Tool | null): void {
    this.toolMenu.set(null);
    this.tool.update((current) => (current === tool ? null : tool));
    if (tool === 'ai') this.closeAi();
    this.anchors.set([]);
    this.drawPane = undefined;
    this.cursor.set(null);
    this.selected.set(null);
    if (this.tool() && this.touchInput()) {
      // TradingView's phone cursor, in the middle of the candles until a drag moves it.
      const frame = this.frameOf(undefined);
      const size = this.paneSize();
      const width = frame?.width ?? size.width;
      const top = frame?.top ?? 0;
      const height = frame?.height ?? size.height;
      if (width > 0 && height > 0) {
        this.cursor.set({ x: Math.round(width / 2), y: Math.round(top + height / 2), touch: true });
      }
    }
  }

  /** Remembers whether the user works with a finger or a mouse. */
  protected noteInput(event: PointerEvent): void {
    if (event.pointerType === 'touch') this.touchInput.set(true);
    else if (event.pointerType === 'mouse') this.touchInput.set(false);
    this.paneHeights = this.heights();
  }

  /** The panes' heights when a press on the chart began, to tell a separator drag. */
  private paneHeights: number[] | null = null;

  private heights(): number[] | null {
    return this.chart?.panes().map((p) => p.getHeight()) ?? null;
  }

  /**
   * After a press on the chart: if the same panes changed height, the user dragged a separator,
   * and the indicator panes' new shares are kept (Cris, 2026-12-11).
   */
  protected notePaneSizes(): void {
    const before = this.paneHeights;
    this.paneHeights = null;
    const after = this.heights();
    const own = this.indicatorLines?.panes() ?? [];
    if (!before || !after || !own.length || before.length !== after.length) return;
    if (before.every((h, i) => Math.abs(h - after[i]) < 2)) return;
    const sizes = measurePaneSizes(
      own.map((p) => p.id),
      after,
    );
    this.paneSizesChange.emit({ ...untracked(this.paneSizes), ...sizes });
  }

  protected clearDrawings(): void {
    this.toolMenu.set(null);
    this.drawings.set([]);
    this.pick(null);
  }

  /** The drawing whose settings dialog is open (the bar's gear), as it was when opened. */
  protected readonly drawingSettings = signal<ShapeDrawing | null>(null);
  /** Which order moves would change anything for the drawing whose settings are open. */
  protected readonly drawingMoves = computed(() => {
    const id = this.drawingSettings()?.id;
    const list = this.drawings();
    return Object.fromEntries(
      LAYER_MOVES.map((m) => [m, id !== undefined && canMoveLayer(list, id, m)]),
    ) as Record<LayerMove, boolean>;
  });
  /** The bar's buttons that move the selected drawing over or under the others are shown. */
  protected readonly layersOpen = signal(false);

  /** The bar of the selected drawing: its gear opens its settings. */
  protected openDrawingSettings(): void {
    const id = this.selected();
    const drawing = this.drawings().find(
      (d): d is ShapeDrawing => d.id === id && d.kind !== 'hline',
    );
    this.labelEditing.set(false);
    this.layersOpen.set(false);
    this.drawingSettings.set(drawing ? structuredClone(drawing) : null);
  }

  /** "Aceptar" in the drawing's settings: the drawing as they left it, where it was. */
  protected saveDrawingSettings(edited: ShapeDrawing): void {
    this.drawingSettings.set(null);
    this.drawings.update((list) =>
      list.map((d) => (d.id === edited.id && d.kind !== 'hline' ? edited : d)),
    );
    // The next drawings of its kind start as this one looks (Alejandro Peredo via Cris).
    const looks = this.drawingStyles();
    const next = withLook(looks, edited);
    if (JSON.stringify(next) !== JSON.stringify(looks)) this.drawingStylesChange.emit(next);
  }

  /** The bar's lock: the selected drawing stays where it is until unlocked. */
  protected toggleLock(): void {
    const id = this.selected();
    this.labelEditing.set(false);
    this.layersOpen.set(false);
    this.drawings.update((list) =>
      list.map((d) => {
        if (d.id !== id || d.kind === 'hline') return d;
        const next: ShapeDrawing = { ...d, locked: true };
        if (d.locked) delete next.locked;
        return next;
      }),
    );
  }

  /**
   * Where the user dragged the drawing's bar (Alejandro Peredo via Cris, 2026-12-16): its
   * left/top as fractions of the chart, kept in this browser; null where it starts.
   */
  protected readonly barSpot = signal<BarSpot | null>(readBarSpot());
  private barGrab: { x: number; y: number; spot: BarSpot; w: number; h: number } | null = null;

  /** The bar's grip: dragging it moves the bar within the chart. */
  protected grabBar(event: PointerEvent, bar: HTMLElement): void {
    if (event.button > 0) return;
    event.preventDefault();
    event.stopPropagation();
    const box = this.stage().nativeElement.getBoundingClientRect();
    const own = bar.getBoundingClientRect();
    const w = Math.max(1, box.width - own.width);
    const h = Math.max(1, box.height - own.height);
    const spot = clampSpot({ x: (own.left - box.left) / w, y: (own.top - box.top) / h });
    this.barGrab = { x: event.clientX, y: event.clientY, w, h, spot };
    (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
  }

  protected dragBar(event: PointerEvent): void {
    const grab = this.barGrab;
    if (!grab) return;
    this.barSpot.set(
      clampSpot({
        x: grab.spot.x + (event.clientX - grab.x) / grab.w,
        y: grab.spot.y + (event.clientY - grab.y) / grab.h,
      }),
    );
  }

  protected dropBar(): void {
    if (!this.barGrab) return;
    this.barGrab = null;
    saveBarSpot(this.barSpot());
  }

  /** The grip's arrow keys move the bar a little; Home puts it back where it starts. */
  protected nudgeBar(event: KeyboardEvent): void {
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const step = steps[event.key];
    if (!step && event.key !== 'Home') return;
    event.preventDefault();
    event.stopPropagation();
    if (!step) {
      this.resetBar();
      return;
    }
    const spot = this.barSpot() ?? { x: 0.5, y: 1 };
    this.barSpot.set(clampSpot({ x: spot.x + step[0] * 0.05, y: spot.y + step[1] * 0.05 }));
    saveBarSpot(this.barSpot());
  }

  /** A double click on the grip puts the bar back where it starts. */
  protected resetBar(): void {
    this.barSpot.set(null);
    saveBarSpot(null);
  }

  /** Moves a drawing over or under the others, from its bar or its settings. */
  protected moveDrawing(move: LayerMove, id = this.selected()): void {
    if (id === null) return;
    const list = this.drawings();
    const next = moveLayer(list, id, move);
    if (next !== list) this.drawings.set([...next]);
  }

  /** Whether a move would change the order of the drawing `id`, to switch its button off. */
  protected canMove(move: LayerMove, id = this.selected()): boolean {
    return id !== null && canMoveLayer(this.drawings(), id, move);
  }

  /** The label box of the selected drawing is open. */
  protected readonly labelEditing = signal(false);

  /** The bar of the selected drawing: its label, or none when `text` is empty. */
  protected relabel(text: string): void {
    const id = this.selected();
    const label = text.replace(/\s+/g, ' ').trim().slice(0, DRAWING_LABEL_MAX);
    this.drawings.update((list) =>
      list.map((d) => {
        if (d.id !== id || d.kind === 'hline') return d;
        const next: ShapeDrawing = { ...d, label };
        if (!label) delete next.label;
        return next;
      }),
    );
  }

  /**
   * A small picture of the chart for the AI (Cris, 2026-12-15): the candles and indicators
   * around the range, at most AI_PICTURE_MAX px, as a JPEG of a few tens of KB. Null when the
   * range is off screen or the browser can't draw it.
   */
  private chartPicture(from: number, to: number): string | null {
    try {
      const chart = this.chart;
      if (!chart) return null;
      const x0 = this.timeToX(from);
      const x1 = this.timeToX(to);
      if (x0 === null && x1 === null) return null;
      const shot = chart.takeScreenshot();
      const width = this.canvas().nativeElement.clientWidth || shot.width;
      const ratio = shot.width / width;
      const left = Math.max(0, Math.min(x0 ?? 0, x1 ?? width));
      const right = Math.min(width, Math.max(x0 ?? 0, x1 ?? width));
      // Some bars either side, so the range is seen in its context.
      const pad = Math.max(40, (right - left) * 0.2);
      const sx = Math.max(0, (left - pad) * ratio);
      const sw = Math.min(shot.width, (right + pad) * ratio) - sx;
      if (sw <= 0 || !shot.height) return null;
      const k = Math.min(1, AI_PICTURE_MAX / Math.max(sw, shot.height));
      const out = document.createElement('canvas');
      out.width = Math.round(sw * k);
      out.height = Math.round(shot.height * k);
      const ctx = out.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(shot, sx, 0, sw, shot.height, 0, 0, out.width, out.height);
      const url = out.toDataURL('image/jpeg', 0.7);
      return url.startsWith('data:image/jpeg') ? url : null;
    } catch {
      return null;
    }
  }

  protected eraseSelected(): void {
    const id = this.selected();
    this.selected.set(null);
    this.drawings.update((list) => list.filter((d) => d.id !== id));
  }

  /** An id after every drawing's, including drawings put back from a saved session. */
  private newDrawingId(): number {
    return Math.max(PREVIEW_ID, ...untracked(this.drawings).map((d) => d.id)) + 1;
  }

  /** Escape puts down the tool and closes menus; Delete erases the selected drawing. */
  /**
   * The chart fills the screen (Cris, 2026-12-10): the browser's own full screen where it allows
   * an element to (not on iPhone), and in any case a fixed layer over the page.
   */
  protected readonly expanded = signal(false);
  /**
   * What the browser's full screen shows: the chart alone by default, or a page's box holding it
   * and more ("Operar" keeps its order ticket at the right, Cris 2026-12-10).
   */
  readonly fullscreenTarget = input<HTMLElement | null>(null);
  /** The "Preguntar a la IA" button and card (Operar only, Cris 2026-12-11). */
  readonly ai = input(false);
  /**
   * The page shows the AI card in a box of its own, through `aiTemplate` (Operar: a tab of the
   * order ticket), so the card never covers the chart and the drawings it suggests (Cris,
   * 2026-12-12). Without it the card opens over the chart, beside its range.
   */
  readonly aiOutside = input(false);
  /** The AI card, for a page that shows it outside the chart (`aiOutside`). */
  readonly aiTemplate = viewChild<TemplateRef<unknown>>('aiTpl');
  /** The range picked for the AI (its two ends' bars), while its card is open. */
  protected readonly aiRange = signal<[ChartPoint, ChartPoint] | null>(null);
  /** The AI card open on its history alone, with no range picked. */
  protected readonly aiPanel = signal(false);
  /** A question from the history shown in the card. */
  protected readonly aiSaved = signal<AiHistoryEntry | null>(null);
  /** A saved question whose range the chart is going to (symbol, timeframe, older bars). */
  protected readonly aiPending = signal<AiHistoryEntry | null>(null);
  protected readonly aiUnreachable = signal(false);
  private aiTimer: ReturnType<typeof setTimeout> | undefined;
  /** Drawings the AI suggested, dashed on the chart until kept or discarded (Cris, 2026-12-12). */
  protected readonly aiSuggestions = signal<PendingSuggestion[]>([]);
  /** The suggestion tapped in the AI card's list, shown on the chart (Cris, 2026-12-15). */
  private readonly focusKey = signal<number | null>(null);
  /** The tapped suggestion's key while it is still waiting; null once kept or discarded. */
  protected readonly focusedSuggestion = computed(() => {
    const key = this.focusKey();
    return this.aiSuggestions().some((p) => p.key === key) ? key : null;
  });
  /** Whether a drawing on the chart is the tapped suggestion. */
  protected readonly isFocused = (id: number): boolean =>
    isSuggestion(id) &&
    this.aiSuggestions()[this.suggestionNumber(id) - 1]?.key === this.focusedSuggestion();
  private suggestionKey = 0;
  /** Drawings moved to the AI's fix, with how they were before (for "Deshacer"). */
  private readonly fixedBefore = signal<ReadonlyMap<number, Drawing>>(new Map());
  protected readonly aiFixedIds = computed(() => new Set(this.fixedBefore().keys()));
  /** "Mi estrategia" is open; the version tells the card to count its sources again. */
  protected readonly strategyOpen = signal(false);
  protected readonly sourcesVersion = signal(0);
  /** The RSI length the chart draws (and marks divergences with), for the AI to read the same. */
  protected readonly aiRsiLength = computed(() =>
    Number(this.configOf(INDICATORS.find((i) => i.kind === 'rsi')!).inputs['length']),
  );
  /** The user's drawings as the AI reads them (the candles' only). */
  protected readonly aiDrawings = computed<AiDrawing[]>(() =>
    this.drawings().flatMap((d): AiDrawing[] => {
      if (d.kind === 'hline') {
        return [{ id: d.id, kind: 'hline', points: [{ time: 0, price: d.price }] }];
      }
      if (d.pane || d.kind === 'ai' || d.kind === 'level') return [];
      return [
        {
          id: d.id,
          kind: d.kind,
          points: d.points.map((p) => ({ time: p.time, price: p.price })),
          ...(d.stop !== undefined ? { stop: d.stop } : {}),
          ...(d.label ? { label: d.label } : {}),
        },
      ];
    }),
  );
  /** A picture of the chart for the AI card (null when there is no chart to take it from). */
  protected readonly aiPicture = (from: number, to: number): string | null =>
    this.chartPicture(from, to);
  /**
   * Asks the page for a saved question's symbol and timeframe, and bars back to its range
   * ("Operar" switches and loads older bars); the card waits until they are in.
   */
  readonly aiGoTo = output<AiHistoryEntry>();
  /** Where the AI card goes: beside its range, on the side with room. */
  protected readonly aiCard = computed(() => {
    const shape = this.shapes().find((s) => s.id === AI_ID);
    const range = this.aiRange();
    const width = Math.min(AI_CARD_WIDTH, this.paneSize().width - 16);
    if (!shape || !range) {
      // The history alone, or a saved question on its way: top right of the chart.
      return this.aiPanel() || this.aiPending()
        ? { left: Math.max(8, this.paneSize().width - width - 8), width, from: null, to: null }
        : null;
    }
    const room = this.paneSize().width - shape.right - 12;
    const left =
      room >= width
        ? shape.right + 10
        : shape.left - width - 10 >= 0
          ? shape.left - width - 10
          : Math.max(8, this.paneSize().width - width - 8);
    return { left, width, from: range[0].time, to: range[1].time };
  });

  /** The AI card is open (a range, the history, or a saved question on its way). */
  readonly aiOpen = computed(() => !!this.aiCard());
  /** The AI's range is being picked on the chart. */
  readonly aiPicking = computed(() => this.tool() === 'ai');

  /** Starts picking a range for the AI, as the toolbar's button does (unless it already is). */
  startAi(): void {
    if (this.tool() !== 'ai') this.pick('ai');
  }

  /** Opens the AI history from the range hint, without picking a range. */
  openAiHistory(): void {
    this.pick(null);
    this.aiSaved.set(null);
    this.aiPanel.set(true);
  }

  /** A new answer's drawings replace the ones still waiting. */
  protected showSuggestions(list: SuggestedDrawing[]): void {
    this.aiSuggestions.set(list.map((drawing) => ({ key: ++this.suggestionKey, drawing })));
  }

  /** Keeps a suggestion (or all of them) as the user's own drawing, in the AI's colour. */
  protected keepSuggestion(key: number | 'all'): void {
    const kept = this.aiSuggestions().filter((p) => key === 'all' || p.key === key);
    if (!kept.length) return;
    // A suggested alert becomes an alert where the page takes them (Cris, 2026-12-15).
    const alertable = this.alertable();
    const alerts = kept.filter((p) => alertable && p.drawing.kind === 'alert');
    const shapes = kept.filter((p) => !alerts.includes(p));
    for (const p of alerts) {
      const price = p.drawing.points[0]?.price;
      if (price !== undefined) {
        this.alertAdded.emit({ price, label: p.drawing.label.trim(), source: 'ai' });
      }
    }
    if (shapes.length) {
      this.drawings.update((list) => {
        let id = Math.max(PREVIEW_ID, ...list.map((d) => d.id));
        return [...list, ...shapes.map((p) => suggestionDrawing(p.drawing, ++id))];
      });
    }
    this.discardSuggestion(key);
  }

  /**
   * A tap on a suggestion in the AI card: it stands out on the chart, and the chart moves to it
   * when it is out of view, keeping the zoom.
   */
  protected focusSuggestion(key: number): void {
    const pending = this.aiSuggestions().find((p) => p.key === key);
    this.focusKey.set(pending ? key : null);
    const scale = this.chart?.timeScale();
    const shown = scale?.getVisibleLogicalRange();
    if (!pending || !scale || !shown || !this.drawn.length) return;
    const times = pending.drawing.points.map((p) => p.time);
    const from = this.indexAt(Math.min(...times));
    const to = this.indexAt(Math.max(...times));
    if (from >= shown.from && to <= shown.to) return;
    const width = Math.max(shown.to - shown.from, to - from + 20);
    const mid = (from + to) / 2;
    scale.setVisibleLogicalRange({ from: mid - width / 2, to: mid + width / 2 });
  }

  protected discardSuggestion(key: number | 'all'): void {
    this.aiSuggestions.update((list) => (key === 'all' ? [] : list.filter((p) => p.key !== key)));
  }

  /** "Corregir en el gráfico": moves a drawing to the points the AI gave. */
  protected fixDrawing(change: { id: number; points: ChartPoint[] }): void {
    const before = this.drawings().find((d) => d.id === change.id);
    if (!before || before.kind === 'hline') {
      if (before?.kind === 'hline' && change.points[0]) {
        this.fixedBefore.update((m) => new Map(m).set(before.id, before));
        this.drawings.update((list) =>
          list.map((d) => (d.id === before.id ? { ...before, price: change.points[0].price } : d)),
        );
      }
      return;
    }
    if (change.points.length !== before.points.length) return;
    this.fixedBefore.update((m) => new Map(m).set(before.id, before));
    this.drawings.update((list) =>
      list.map((d) =>
        d.id === before.id
          ? { ...before, points: change.points.map((p) => ({ time: p.time, price: p.price })) }
          : d,
      ),
    );
  }

  protected undoFix(id: number): void {
    const before = this.fixedBefore().get(id);
    if (!before) return;
    this.drawings.update((list) => list.map((d) => (d.id === id ? before : d)));
    this.fixedBefore.update((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
  }

  openStrategy(): void {
    this.strategyOpen.set(true);
  }

  protected strategyClosed(): void {
    this.strategyOpen.set(false);
    this.sourcesVersion.update((v) => v + 1);
  }

  protected closeAi(): void {
    clearTimeout(this.aiTimer);
    this.aiSuggestions.set([]);
    this.fixedBefore.set(new Map());
    this.aiRange.set(null);
    this.aiPanel.set(false);
    this.aiSaved.set(null);
    this.aiPending.set(null);
    this.aiUnreachable.set(false);
  }

  /** A question picked in the history: its range on the chart, and its saved answer. */
  protected reopenAi(entry: AiHistoryEntry): void {
    clearTimeout(this.aiTimer);
    this.aiSaved.set(entry);
    this.aiUnreachable.set(false);
    if (
      this.symbol() === entry.symbol &&
      this.barSeconds() === entry.barSeconds &&
      holdsAiRange(this.candles(), entry)
    ) {
      this.showAiEntry(entry);
      return;
    }
    this.aiRange.set(null);
    this.aiPending.set(entry);
    this.aiGoTo.emit(entry);
    this.aiTimer = setTimeout(() => {
      if (this.aiPending() !== entry) return;
      this.aiPending.set(null);
      this.aiPanel.set(true);
      this.aiUnreachable.set(true);
    }, AI_REOPEN_MS);
  }

  /** Marks a saved question's range again and scrolls the chart to it. */
  private showAiEntry(entry: AiHistoryEntry): void {
    clearTimeout(this.aiTimer);
    const candles = this.candles();
    const price = (time: number) => candles.find((c) => c.time === time)?.close ?? 0;
    this.aiPending.set(null);
    this.aiPanel.set(false);
    this.aiSaved.set(entry);
    this.aiRange.set([
      { time: entry.from, price: price(entry.from) },
      { time: entry.to, price: price(entry.to) },
    ]);
    // After the chart has drawn the bars it just got.
    requestAnimationFrame(() => {
      if (!this.chart || !this.drawn.length) return;
      const from = this.indexAt(entry.from);
      const to = this.indexAt(entry.to);
      const pad = Math.max(20, to - from);
      this.chart.timeScale().setVisibleLogicalRange({ from: from - pad / 2, to: to + pad * 1.5 });
    });
  }

  /** The alerts live under the chart, so a full-screen chart shrinks back to show them. */
  protected openAlerts(): void {
    if (this.expanded()) this.toggleExpanded();
    this.alertsOpen.emit();
  }

  /** The bars in view the last time the chart was on screen with a size. */
  private shownRange: { from: number; to: number; bars: number } | null = null;

  /**
   * The page is kept off screen (Operar while the user looks at Fondeos, Cris 2026-12-16): the
   * chart leaves full screen, which would otherwise lock the next page's scroll.
   */
  hold(): void {
    if (this.expanded()) this.toggleExpanded();
  }

  /** Back on screen: the same bars in view as when it left, once the chart has its size again. */
  resume(): void {
    const range = this.shownRange;
    if (!range) return;
    requestAnimationFrame(() => {
      // Following the last bar when it left: keep following it over the bars added meanwhile.
      const added = range.to >= range.bars - 1 ? Math.max(0, this.drawn.length - range.bars) : 0;
      this.chart
        ?.timeScale()
        .setVisibleLogicalRange({ from: range.from + added, to: range.to + added });
    });
  }

  protected toggleExpanded(): void {
    const doc = this.host.ownerDocument;
    this.toolMenu.set(null);
    if (this.expanded()) {
      this.setExpanded(false);
      if (doc.fullscreenElement) this.settle(doc.exitFullscreen?.());
    } else {
      this.setExpanded(true);
      const target = this.fullscreenTarget() ?? this.host;
      // Firefox 151+ and Safari 26.4+: Escape stays the page's (see lockEscape). Browsers that do
      // not know the option ignore it.
      this.settle(target.requestFullscreen?.({ keyboardLock: 'browser' } as FullscreenOptions));
    }
  }

  /**
   * Requests to enter or leave the browser's full screen still waiting for it. Out and straight
   * back in, the change event of the leave lands while the chart fills the screen again: it is
   * the chart's own doing, so it must not shrink it.
   */
  private pendingFullscreen = 0;

  private settle(request: Promise<void> | undefined): void {
    if (!request) return;
    this.pendingFullscreen++;
    void request.catch(() => undefined).finally(() => this.pendingFullscreen--);
  }

  /** Leaving the browser's full screen (Esc, the system gesture) shrinks the chart back too. */
  protected onFullscreenChange(): void {
    this.lockEscape(!!this.host.ownerDocument.fullscreenElement);
    if (this.pendingFullscreen) return;
    if (!this.host.ownerDocument.fullscreenElement && this.expanded()) this.setExpanded(false);
  }

  /**
   * In the browser's full screen, Escape leaves it before the page sees the key, so pressing it to
   * close a window or a menu threw the chart out of full screen (Cris, 2026-12-15). Chrome and
   * Edge let the page keep Escape with the Keyboard Lock API (Firefox and Safari through
   * `requestFullscreen`'s `keyboardLock`): one press then closes what is on top (`onKey`), the
   * next leaves full screen, and holding Escape always leaves it, so the keyboard is never
   * trapped (WCAG 2.1.2). Without the API nothing changes.
   */
  private lockEscape(on: boolean): void {
    const keyboard = (globalThis.navigator as NavigatorWithKeyboard | undefined)?.keyboard;
    if (on) keyboard?.lock?.(['Escape']).catch(() => undefined);
    else keyboard?.unlock?.();
  }

  private setExpanded(on: boolean): void {
    this.expanded.set(on);
    this.expandedChange.emit(on);
    // The page behind must not scroll under a finger dragging the chart.
    this.host.ownerDocument.body.style.overflow = on ? 'hidden' : '';
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.host.ownerDocument.fullscreenElement) {
      // Escape is the page's in full screen (lockEscape); Safari keeps full screen only if the
      // key is cancelled, and a cancelled Escape no longer closes a dialog by itself, so the
      // dialog on top is asked to close here, as the browser would.
      event.preventDefault();
      const dialog = event.target instanceof Element ? event.target.closest('dialog') : null;
      if (dialog?.open) {
        if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
        return;
      }
    }
    if (
      event.key === 'Escape' &&
      this.expanded() &&
      // A page's dialog open over the full screen (the symbol search) closes alone.
      !(event.target instanceof Element && event.target.closest('dialog')) &&
      !this.toolMenu() &&
      !this.menu() &&
      !this.alertDraft() &&
      !this.popup() &&
      !this.tool()
    ) {
      this.toggleExpanded();
    } else if (event.key === 'Escape') {
      this.newsOpen.set(null);
      this.menu.set(null);
      this.alertDraft.set(null);
      this.popup.set(null);
      this.toolMenu.set(null);
      this.closeAi();
      this.pick(null);
    } else if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      this.selected() !== null &&
      !(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) &&
      // A key in a dialog (the drawing's settings) is the dialog's.
      !(event.target instanceof Element && event.target.closest('dialog'))
    ) {
      this.eraseSelected();
    }
  }

  /** SVG polygon points through `pixels`. */
  protected polygon(...pixels: Pixel[]): string {
    return pixels.map((p) => `${p.x},${p.y}`).join(' ');
  }

  /** A handle of the selected drawing: dragging it reshapes the drawing. */
  protected grabHandle(shape: PlacedShape, handle: Handle, event: PointerEvent): void {
    this.startEdit(shape, handle, event);
  }

  /** The × of a label. */
  protected act(action: LabelAction): void {
    if (action.kind === 'close') {
      this.tradeClosed.emit(action.tradeId);
    } else if (action.kind === 'remove') {
      this.levelRemoved.emit(action.level);
    } else if (action.kind === 'discard') {
      this.popup.set(null);
      this.draftDiscarded.emit();
    } else if (action.kind === 'removeAlert') {
      this.alertRemoved.emit(action.alertId);
    } else {
      this.drawings.update((list) => list.filter((d) => d.id !== action.drawingId));
    }
  }

  /** Saves the moved lines of a placed order or position, checked together. */
  protected confirmEdit(tradeId: string): void {
    const trade = this.trades().find((t) => t.id === tradeId);
    if (trade && this.checkTrade()?.(this.withEdits(trade))) return;
    const edit = this.edits.get(tradeId);
    this.edits.delete(tradeId);
    if (edit) {
      this.levelsMoved.emit({ target: tradeId, levels: { ...edit.levels } });
    }
    // A move the page rejects leaves the trade as it was: draw it there.
    setTimeout(() => this.drawTrades(this.trades(), this.draft()));
  }

  /** Puts the moved lines of a placed order or position back. */
  protected undoEdit(tradeId: string): void {
    this.edits.delete(tradeId);
    this.drawTrades(this.trades(), this.draft());
  }

  /** A placed trade as moved on the chart, or itself if nothing waits for its ✓. */
  private withEdits(trade: PracticeTrade): PracticeTrade {
    const edit = this.edits.get(trade.id);
    if (!edit) {
      return trade;
    }
    if (edit.status !== trade.status) {
      // It filled, closed or was cancelled meanwhile: the move no longer applies.
      this.edits.delete(trade.id);
      return trade;
    }
    const { price, stopLoss, takeProfit } = edit.levels;
    return {
      ...trade,
      ...(price !== undefined ? { orderPrice: price, entryPrice: price } : {}),
      ...(stopLoss !== undefined ? { stopLoss } : {}),
      ...(takeProfit !== undefined ? { takeProfit } : {}),
    };
  }

  /** Keeps a line moved on a placed trade until its ✓; the order being set up moves at once. */
  private moveLevel(move: LevelMove): void {
    const trade = this.trades().find((t) => t.id === move.target);
    if (!trade) {
      this.levelMoved.emit(move);
      return;
    }
    const edit = this.edits.get(trade.id) ?? { status: trade.status, levels: {} };
    edit.levels[move.field] = move.price;
    this.edits.set(trade.id, edit);
    if (this.autoSave()) this.confirmEdit(trade.id);
  }

  /** Opens the "+" menu at the price under the pointer. */
  protected openMenu(): void {
    const y = this.hoverY();
    const price = y === null ? null : this.series?.coordinateToPrice(y);
    if (y !== null && price !== null && price !== undefined && price > 0) {
      this.menu.set({ y, price: roundPrice(price) });
    }
  }

  protected closeMenu(event: Event): void {
    const target = event.target;
    const inside = (selector: string) => target instanceof Element && !!target.closest(selector);
    if (!inside('.plus, .plus-menu')) {
      this.menu.set(null);
    }
    if (!inside('.plus-menu, .alert-note-pop')) {
      this.alertDraft.set(null);
    }
    if (!inside('.alert-tip, .line-label.alert')) {
      this.alertTip.set(null);
    }
    if (!inside('.popup, .opener')) {
      this.popup.set(null);
    }
    if (!inside('.tool-menu, .menu-trigger')) {
      this.toolMenu.set(null);
    }
    if (!inside('.news-mark, .news-card')) {
      this.newsOpen.set(null);
    }
  }

  /** A buy or sell from the "+" menu: its line appears, ready to adjust and place. */
  protected orderFromMenu(side: TradeSide, orderType: OrderAt['orderType']): void {
    const menu = this.menu();
    this.menu.set(null);
    if (menu) {
      this.orderAt.emit({ side, orderType, price: this.menuPrice(side, orderType, menu.price) });
    }
  }

  /**
   * The price of an order from the "+" menu opened at `at`: a buy's line is drawn the spread below
   * its price (`askAt`), so its price is the spread above, and the line appears where it was asked.
   */
  private menuPrice(side: TradeSide, orderType: OrderType, at: number): number {
    return this.firesOnAsk(side, orderType) ? this.aboveBid(at) : at;
  }

  /** Where the line of a buy order at `price` is drawn: where the bid is when the ask is there. */
  private belowAsk(price: number): number {
    const spread = untracked(this.askSpread);
    return spread > 0 ? roundPrice(price - spread) : price;
  }

  /** The price of a buy order whose line is drawn at `drawn` (the inverse of `belowAsk`). */
  private aboveBid(drawn: number): number {
    const spread = untracked(this.askSpread);
    return spread > 0 ? roundPrice(drawn + spread) : drawn;
  }

  /** A buy limit or stop on candles of the bid, whose line is drawn off its price (`askAt`). */
  private firesOnAsk(side: TradeSide, orderType: OrderType): boolean {
    return side === 'long' && orderType !== 'market' && untracked(this.askSpread) > 0;
  }

  /** "Add order": the order panel's side, as a limit or stop at the menu's price. */
  protected addOrderAt(): void {
    const side = this.draft()?.side ?? 'long';
    const order = this.menuOrders().find((o) => o.side === side);
    if (order) {
      this.orderFromMenu(order.side, order.orderType);
    }
  }

  /**
   * Where the "+" menu opened at `y` goes: on its side as `below` says, or on the other one if it
   * only fits there; if neither, as low as it fits inside the chart, scrolling when taller than
   * the chart. It used to run past the bottom of the chart (Cris, 2026-12-15).
   */
  protected menuPlace(y: number): {
    top: number | null;
    bottom: number | null;
    max: number | null;
  } {
    const height = this.stageHeight();
    const menu = this.menuHeight();
    const side = this.below(y);
    if (!height || !menu) return { ...side, max: null };
    const gap = 14;
    const edge = 4;
    const under = { top: y + gap, bottom: null, max: null };
    const over = { top: null, bottom: height - y + gap, max: null };
    const fitsUnder = y + gap + menu <= height - edge;
    const fitsOver = y - gap - menu >= edge;
    const first =
      side.top !== null
        ? [fitsUnder && under, fitsOver && over]
        : [fitsOver && over, fitsUnder && under];
    const fits = first.find((p) => !!p);
    if (fits) return fits;
    return { top: Math.max(edge, height - edge - menu), bottom: null, max: height - 2 * edge };
  }

  /** Where a menu opened at `y` goes: below it, or above it in the lower half of the chart. */
  protected below(y: number): { top: number | null; bottom: number | null } {
    const height = this.stageHeight();
    return height && y > height / 2
      ? { top: null, bottom: height - y + 14 }
      : { top: y + 14, bottom: null };
  }

  /** Account currency per unit of price move times units (1 without an account). */
  private rate(): number {
    return untracked(this.money)?.rate ?? 1;
  }

  /**
   * A label's P/L as the user picked in the chart's look (Cris, 2026-12-22): one setting for the SL
   * and TP labels ("−1.25% (−125.00 USD)" unless changed), another for an entry's P/L now (the
   * amount unless changed).
   */
  protected labelPnl(pnl: number, level: boolean): { main: string; small: string | null } {
    const look = this.appearance();
    const mode = level
      ? (look.levelLabel ?? LABEL_DEFAULTS.levelLabel)
      : (look.entryLabel ?? LABEL_DEFAULTS.entryLabel);
    return pnlParts(pnl, this.money(), mode);
  }

  protected togglePopup(popup: 'lots' | 'type'): void {
    this.popup.update((open) => (open === popup ? null : popup));
  }

  /** Lots on the quantity pad: typed, stepped with −/+ or picked from a shortcut. */
  protected pickLots(lots: number): void {
    this.lotsChanged.emit(formatLots(Math.max(LOT_STEP, lots)));
  }

  protected pickType(type: OrderType): void {
    this.popup.set(null);
    this.draftTypeChanged.emit(type);
  }

  /** A TP/SL tab: dragging it pulls the level out of the entry; a click adds it. */
  protected grabTab(tabs: NonNullable<LineLabel['tabs']>, field: ExitField, event: PointerEvent) {
    const entry = this.priceLines.find((p) => p.line.label?.tabs === tabs);
    if (entry) {
      this.pull(entry.line.askAt ?? entry.line.price, tabs.bracket, field, event);
    }
  }

  /** Shows the note of the alert on `key` in a tooltip, or hides it when it shows. */
  protected toggleAlertTip(key: string): void {
    this.alertTip.update((open) => (open === key ? null : key));
  }

  /** "Añadir alerta" of the "+" menu: asks for a note on the chart, then the alert (Operar). */
  protected alertAt(): void {
    const menu = this.menu();
    this.menu.set(null);
    if (!menu) return;
    this.alertDraft.set({ y: menu.y, price: menu.price });
    setTimeout(() => this.alertNoteInput()?.nativeElement.focus());
  }

  /** The note's "Crear alerta" (or Enter): the alert at the picked price, with the note. */
  protected addAlertFromChart(note: string): void {
    const draft = this.alertDraft();
    this.alertDraft.set(null);
    if (draft) this.alertAdded.emit({ price: draft.price, label: note.trim(), source: 'manual' });
  }

  /**
   * The price alerts' lines (Operar): dotted, in the alert colour, each with a label that drags it
   * to another price and a × that deletes it, as the SL and TP do (Cris, 2026-12-15).
   */
  private alertLines(alerts: readonly ChartAlert[]): Line[] {
    const chart = untracked(this.i18n.messages).chart;
    return alerts.map((a) => ({
      key: `alert:${a.id}`,
      price: a.price,
      color: this.alertColor,
      style: LineStyle.Dotted,
      drag: { target: `alert:${a.id}`, field: 'price' },
      label: {
        alert: { note: a.label?.trim() ?? '' },
        text: '',
        pnl: null,
        action: { kind: 'removeAlert', alertId: a.id, label: chart.removeAlert },
      },
    }));
  }

  protected drawLineAt(): void {
    const menu = this.menu();
    this.menu.set(null);
    if (menu) {
      const id = this.newDrawingId();
      this.drawings.update((list) => [...list, { id, kind: 'hline', price: menu.price }]);
    }
  }

  /** Dragging a line by its label. */
  protected grab(label: PlacedLabel, event: PointerEvent): void {
    const entry = this.priceLines.find((p) => p.line === label.line);
    if (entry && (entry.line.drag || entry.line.bracket)) {
      this.startDrag(entry, event, label.y - label.lineY);
    }
  }

  /**
   * When the replay moves forward only the last bar changes (a new minute of the forming bar)
   * or it completes and a new one starts: update those. Anything else redraws everything.
   */
  private draw(candles: Candle[]): void {
    if (!this.series) {
      return;
    }
    const previous = this.drawn;
    const changed = this.changedTail(previous, candles);
    if (changed !== null) {
      // The same bars with the newest ones changed (the forming bar, or broker bars put in place
      // of drawn ones) or added: updated in place, so zoom and scroll stay (Cris, 2026-12-10).
      for (let i = changed; i < candles.length; i++) {
        if (candles[i] !== previous[i]) {
          this.series.update(this.point(candles[i]), i < previous.length - 1);
        }
      }
      this.drawType(candles, previous, changed);
    } else if (this.prepended(previous, candles) > 0) {
      // Older bars added in front (scrolling back): the view stays on the same bars.
      const added = this.prepended(previous, candles);
      const range = this.chart?.timeScale().getVisibleLogicalRange();
      this.series.setData(candles.map((c) => this.point(c)));
      this.drawType(candles, previous, null);
      if (range) {
        this.chart
          ?.timeScale()
          .setVisibleLogicalRange({ from: range.from + added, to: range.to + added });
      }
    } else {
      this.series.setData(candles.map((c) => this.point(c)));
      this.drawType(candles, previous, null);
      // A new set of bars (another timeframe) gets the price range fitted again, even if the
      // student had dragged the price scale, and shows the latest bar; a finished replay is
      // shown whole instead, from its first bar.
      this.chart?.priceScale('right').applyOptions({ autoScale: true });
      this.drawn = candles;
      if (untracked(this.fitAll) && candles.length) {
        this.chart?.timeScale().fitContent();
        this.fitted = `${untracked(this.symbol)}:${candles[0].time}`;
      } else if (!this.showReplay()) {
        this.chart?.timeScale().scrollToRealTime();
      }
      // Other bars: the focused trade is scrolled to again.
      this.shown = null;
    }
    this.drawn = candles;
    this.layoutLabels();
  }

  /**
   * Where `candles` first differs from `previous`, when it is the same bars with only some of the
   * newest changed (same times) and maybe more after them; null for any other set of bars.
   */
  private changedTail(previous: Candle[], candles: Candle[]): number | null {
    if (!previous.length || candles.length < previous.length) return null;
    if (candles.length > previous.length + MAX_TAIL) return null;
    let i = previous.length - 1;
    while (i >= 0 && candles[i] !== previous[i]) {
      if (candles[i].time !== previous[i].time) return null;
      i--;
    }
    if (previous.length - 1 - i > MAX_TAIL) return null;
    // The rest is the very same bars.
    if (i >= 0 && candles[0] !== previous[0]) return null;
    return i + 1;
  }

  /** How many bars were added in front of `previous` (0 when it is another set of bars). */
  private prepended(previous: Candle[], candles: Candle[]): number {
    if (!previous.length || candles.length <= previous.length) return 0;
    const added = candles.findIndex((c) => c.time === previous[0].time);
    if (added <= 0) return 0;
    // The rest is the same bars, give or take the newest one moving or starting.
    const same = candles[added + previous.length - 2]?.time === previous.at(-2)?.time;
    return previous.length < 2 || same ? added : 0;
  }

  private get lastClose(): number | undefined {
    return this.drawn.at(-1)?.close;
  }

  /** Times on the axis and the crosshair: hidden, or in the user's time zone. */
  private applyDates(hide: boolean): void {
    const format = (time: Time, pattern: string) => {
      const ms = (time as number) * 1000;
      return formatDate(ms, pattern, this.i18n.language(), this.timeZones.offset(ms));
    };
    // By `TickMarkType`: year, month, day of month, time, time with seconds.
    const ticks = ['y', 'MMM', 'd', 'HH:mm', 'HH:mm:ss'];
    this.chart?.applyOptions({
      localization: {
        timeFormatter: hide ? () => '' : (time: Time) => format(time, 'EEE d MMM y, HH:mm'),
      },
      timeScale: {
        tickMarkFormatter: hide
          ? () => ''
          : (time: Time, type: TickMarkType) => format(time, ticks[type]),
      },
    });
  }

  /**
   * `tradePaths`: one small dashed line series per closed trade, from its entry bar and price to
   * its exit bar and price, drawn over the candles. Only trades inside the loaded bars, and redrawn only when they change.
   */
  private drawPaths(trades: PracticeTrade[]): void {
    const chart = this.chart;
    if (!chart) return;
    const bar = this.snap(this.barSeconds());
    const first = untracked(this.candles)[0]?.time;
    const segments = untracked(this.tradePaths)
      ? trades
          .filter((t) => t.status === 'closed' && t.exitTime !== undefined && t.exitPrice != null)
          .map((t) => ({
            from: bar(t.entryTime),
            to: bar(t.exitTime!),
            entry: t.entryPrice,
            exit: t.exitPrice!,
          }))
          .filter((s) => first !== undefined && s.from >= first && s.to > s.from)
      : [];
    const color = this.colors.path;
    const key = JSON.stringify([color, segments]);
    if (key === this.pathsKey) return;
    this.pathsKey = key;
    this.paths.forEach((series) => chart.removeSeries(series));
    this.paths = segments.map((s) => {
      const series = chart.addSeries(LineSeries, {
        // Plain black (Cris), with small dots at the entry and the exit.
        color,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        pointMarkersVisible: true,
        pointMarkersRadius: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        // The candles alone set the price scale.
        autoscaleInfoProvider: () => null,
      });
      series.setData([
        { time: s.from as Time, value: s.entry },
        { time: s.to as Time, value: s.exit },
      ]);
      // Over the candles, whatever series come later (Cris).
      series.setSeriesOrder(TRADE_PATH_ORDER);
      return series;
    });
  }

  private drawTrades(
    trades: PracticeTrade[],
    draft: OrderDraft | null,
    drawings: Drawing[] = untracked(this.drawings),
  ): void {
    // Mid-drag the lines stay put; the drop redraws them.
    if (!this.series || !this.markers || this.dragging) {
      return;
    }
    const { up, down, muted } = this.colors;
    const tr = untracked(this.i18n.messages).trading;
    const bar = this.snap(this.barSeconds());
    const markers: SeriesMarker<Time>[] = [];
    for (const t of trades) {
      if (t.status !== 'open' && t.status !== 'closed') {
        continue;
      }
      const long = t.side === 'long';
      markers.push({
        time: bar(t.entryTime) as Time,
        position: long ? 'belowBar' : 'aboveBar',
        shape: long ? 'arrowUp' : 'arrowDown',
        color: long ? up : down,
        text: long ? tr.long : tr.short,
      });
      if (t.status === 'closed' && t.exitTime !== undefined) {
        markers.push({
          time: bar(t.exitTime) as Time,
          position: long ? 'aboveBar' : 'belowBar',
          shape: 'circle',
          color: muted,
          text: signedMoney(t.pnl ?? 0),
        });
      }
    }
    markers.sort((a, b) => (a.time as number) - (b.time as number));
    this.markers.setMarkers(markers);
    this.drawPaths(trades);

    this.priceLines.forEach(({ api }) => this.series!.removePriceLine(api));
    this.priceLines = this.lines(trades, draft, drawings).map((line) => ({
      line,
      api: this.series!.createPriceLine({
        price: line.price,
        color: line.color,
        title: '',
        lineWidth: line.drag ? 2 : 1,
        lineStyle: line.style,
        // A line drawn off its price shows the price on its label, not a second one on the scale.
        axisLabelVisible: line.askAt === undefined,
      }),
    }));
    this.layoutLabels();
  }

  private lines(trades: PracticeTrade[], draft: OrderDraft | null, drawings: Drawing[]): Line[] {
    const { chart, trading: tr } = untracked(this.i18n.messages);
    const lines: Line[] = [];
    const ids = new Set(trades.map((t) => t.id));
    for (const id of this.edits.keys()) {
      if (!ids.has(id)) {
        this.edits.delete(id);
      }
    }
    // Simultaneous operations get a color each, on a corner of all their labels (Cris, 2026-12-21).
    const marks = this.operationMarks(trades);
    const markFrom = (from: number, mark: string | undefined) => {
      if (!mark) return;
      for (let i = from; i < lines.length; i++) {
        const label = lines[i].label;
        if (label) lines[i].label = { ...label, mark };
      }
    };
    for (const placed of trades) {
      const t = this.withEdits(placed);
      const from = lines.length;
      const mark = marks.get(t.operation ?? t.id);
      const confirm = t === placed ? undefined : { tradeId: t.id };
      const warning = confirm ? (untracked(this.checkTrade)?.(t) ?? undefined) : undefined;
      const lots = formatLots(Math.round((t.quantity / this.lotUnits()) * 1e4) / 1e4);
      const color = SIDE_COLORS[t.side];
      const qty = {
        text: lots,
        side: t.side,
        title: t.side === 'long' ? tr.long : tr.short,
        tradeId: t.id,
      };
      const part = t.tpPart;
      if (part && !part.lead && (t.status === 'open' || t.status === 'pending')) {
        // A later part of an order with partial take profits: only its TP, which carries its ✓.
        if (t.takeProfit !== null) {
          const entry = () => (t.status === 'open' ? t.entryPrice : t.orderPrice);
          const line = this.levelLine(
            t.id,
            t.side,
            'takeProfit',
            t.takeProfit,
            entry,
            part.quantity,
            LineStyle.Dashed,
            `TP${part.n}`,
          );
          line.label = { ...line.label!, confirm, warning };
          lines.push(line);
        }
        markFrom(from, mark);
        continue;
      }
      if (t.status === 'open') {
        const bracket = { target: t.id, side: t.side, quantity: t.quantity };
        lines.push({
          key: t.id,
          price: t.entryPrice,
          color,
          style: LineStyle.Solid,
          position: t,
          bracket,
          label: {
            qty,
            confirm,
            warning,
            text: '',
            pnl: null,
            tabs: this.tabs(bracket, t),
            action: { kind: 'close', tradeId: t.id, label: chart.closePosition },
          },
        });
        lines.push(...this.stops(t.id, t, () => t.entryPrice, t.quantity, LineStyle.Dashed, part));
      } else if (t.status === 'pending') {
        const askAt = this.firesOnAsk(t.side, t.orderType) ? t.orderPrice! : undefined;
        lines.push({
          key: t.id,
          price: askAt !== undefined ? this.belowAsk(askAt) : t.orderPrice!,
          askAt,
          color,
          style: LineStyle.Dashed,
          drag: { target: t.id, field: 'price' },
          label: {
            qty,
            confirm,
            warning,
            text: tr.orderTypes[t.orderType],
            ...(askAt !== undefined ? { price: askAt } : {}),
            pnl: null,
            tabs: this.tabs({ target: t.id, side: t.side, quantity: t.quantity }, t),
            action: { kind: 'close', tradeId: t.id, label: chart.cancelOrder },
          },
        });
        lines.push(...this.stops(t.id, t, () => t.orderPrice, t.quantity, LineStyle.Dashed, part));
      }
      markFrom(from, mark);
    }
    if (draft) {
      const bracket = { target: 'draft', side: draft.side, quantity: draft.quantity };
      const label: LineLabel = {
        badge: {
          text: draft.side === 'long' ? tr.buy : tr.sell,
          side: draft.side,
          submit: true,
        },
        lots: (draft.quantity ?? 0) / this.lotUnits(),
        typeMenu: true,
        warning: draft.error ?? undefined,
        tabs: this.tabs(bracket, draft),
        text: tr.orderTypes[draft.orderType],
        pnl: null,
        action: { kind: 'discard', label: chart.discardOrder },
      };
      const market = draft.orderType === 'market';
      const close = this.lastClose;
      if (market && close !== undefined) {
        lines.push({
          key: 'draft:market',
          price: close,
          color: SIDE_COLORS[draft.side],
          style: LineStyle.Dotted,
          atClose: true,
          bracket,
          label,
        });
      } else if (!market && draft.price !== null) {
        const askAt = this.firesOnAsk(draft.side, draft.orderType) ? draft.price : undefined;
        lines.push({
          key: 'draft:price',
          price: askAt !== undefined ? this.belowAsk(askAt) : draft.price,
          askAt,
          color: SIDE_COLORS[draft.side],
          style: LineStyle.Dotted,
          drag: { target: 'draft', field: 'price' },
          label: askAt !== undefined ? { ...label, price: askAt } : label,
        });
      }
      const entry = () => (market ? (this.lastClose ?? null) : draft.price);
      const parts = draft.parts && draft.parts.length > 1 ? draft.parts : null;
      if (!parts) {
        lines.push(...this.stops('draft', draft, entry, draft.quantity, LineStyle.Dotted));
      } else {
        // One TP line per part: TP1 is the draft's own, the others move as draft#2, draft#3…
        lines.push(
          ...this.stops(
            'draft',
            { ...draft, takeProfit: null },
            entry,
            draft.quantity,
            LineStyle.Dotted,
          ),
        );
        parts.forEach((p, i) => {
          if (p.takeProfit === null) return;
          const target = i === 0 ? 'draft' : `draft#${i + 1}`;
          lines.push(
            this.levelLine(
              target,
              draft.side,
              'takeProfit',
              p.takeProfit,
              entry,
              p.quantity,
              LineStyle.Dotted,
              `TP${i + 1}`,
            ),
          );
        });
      }
    }
    for (const d of drawings) {
      if (d.kind === 'hline') {
        lines.push({
          key: `drawing:${d.id}`,
          price: d.price,
          color: DRAWING_COLOR,
          style: LineStyle.Solid,
          drag: { target: `drawing:${d.id}`, field: 'price' },
          label: {
            text: '',
            pnl: null,
            action: { kind: 'erase', drawingId: d.id, label: chart.eraseLine },
          },
        });
      }
    }
    lines.push(...this.alertLines(untracked(this.alerts)));
    return lines;
  }

  /**
   * The color of each open position's or pending order's operation, by `operation` (or id), when
   * two or more are on the chart. An operation keeps its color while it stays open.
   */
  private operationMarks(trades: PracticeTrade[]): Map<string, string> {
    const ops = trades
      .filter((t) => t.status === 'open' || t.status === 'pending')
      .map((t) => ({ key: t.operation ?? t.id, since: t.placedTime }));
    const keys = new Set(ops.map((o) => o.key));
    const marks = operationColors(ops, this.operationColors);
    // Remembered while open, so an operation left alone gets its color back if another opens.
    this.operationColors = new Map(
      [...this.operationColors, ...marks].filter(([key]) => keys.has(key)),
    );
    return marks;
  }

  /** The TP/SL tabs of a line, for the levels it does not have yet. */
  private tabs(
    bracket: Bracket,
    levels: Pick<OrderDraft, 'stopLoss' | 'takeProfit'>,
  ): LineLabel['tabs'] {
    const fields = (['takeProfit', 'stopLoss'] as const).filter((f) => levels[f] === null);
    return fields.length ? { bracket, fields } : undefined;
  }

  /** SL and TP lines, labelled with their size and the P/L at that price. */
  private stops(
    target: string,
    t: Pick<OrderDraft, 'side' | 'stopLoss' | 'takeProfit'>,
    entry: () => number | null,
    quantity: number | undefined,
    style: LineStyle,
    part?: TpPart,
  ): Line[] {
    const result: Line[] = [];
    for (const field of ['stopLoss', 'takeProfit'] as const) {
      const price = t[field];
      if (price !== null) {
        // The lead part of partial take profits: its TP is its own size, named TP1, TP2…
        const own = field === 'takeProfit' && part;
        result.push(
          this.levelLine(
            target,
            t.side,
            field,
            price,
            entry,
            own ? part.quantity : quantity,
            style,
            own ? `TP${part.n}` : undefined,
          ),
        );
      }
    }
    return result;
  }

  private levelLine(
    target: string,
    side: TradeSide,
    field: 'stopLoss' | 'takeProfit',
    price: number,
    entry: () => number | null,
    quantity: number | undefined,
    style: LineStyle,
    /** A take profit of partial take profits: "TP2", always with its own size. */
    name?: string,
  ): Line {
    const stop = field === 'stopLoss';
    const { chart, trading } = untracked(this.i18n.messages);
    const pnlAt = (at: number) => {
      const from = entry();
      return from === null || !quantity
        ? 0
        : (side === 'long' ? at - from : from - at) * quantity * this.rate();
    };
    const known = entry() !== null && !!quantity;
    return {
      key: `${target}:${field}`,
      price,
      // The stop loss is the Sell button's red (Cris, 2026-12-10), in both themes.
      // ...and the take profit a deep green that reads on dark too (Cris, 2026-12-10).
      color: stop ? SIDE_COLORS.short : TP_GREEN,
      style,
      drag: { target, field },
      entry,
      pnlAt: known ? pnlAt : undefined,
      label: {
        // With an account (Cris, 2026-12-10) the label reads "SL · −1.25% (−125.00 USD)".
        text: `${name ?? (stop ? 'SL' : 'TP')}${
          quantity && (name || !untracked(this.money))
            ? ` ${formatLots(quantity / this.lotUnits())}`
            : ''
        }`,
        level: true,
        pnl: known ? pnlAt(price) : null,
        action: {
          kind: 'remove',
          level: { target, field },
          label: chart.removeLevel(trading[field]),
        },
      },
    };
  }

  /**
   * The chart reports no event when its price scale is stretched (dragging the axis on the right,
   * or a double click that resets it), so after each pointer move, wheel or click on the chart
   * the labels and drawings are laid out again on the next frame if the scale changed.
   */
  private followPriceScale(): void {
    let scale = '';
    let frame = 0;
    const check = () => {
      frame = 0;
      const series = this.series;
      const close = this.lastClose;
      if (!series || close === undefined) {
        return;
      }
      const now = [
        series.priceToCoordinate(close),
        series.priceToCoordinate(close * 1.01),
        this.chart?.timeScale().options().barSpacing,
      ].join(':');
      if (now !== scale) {
        scale = now;
        this.layoutLabels();
      }
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(check);
    };
    const stage = this.stage().nativeElement;
    for (const type of ['pointermove', 'pointerup', 'wheel', 'dblclick', 'touchmove']) {
      stage.addEventListener(type, schedule, { capture: true, passive: true });
    }
  }

  /** Puts each label on its line, and refreshes the P/L of open positions. */
  private layoutLabels(): void {
    if (!this.series || !this.chart) {
      return;
    }
    const close = this.lastClose;
    this.drawnClose.set(close ?? null);
    const placed: Omit<PlacedLabel, 'lineY'>[] = [];
    const zones: Zone[] = [];
    // A price off the candles' pane keeps its label at the pane's edge, never over the RSI or
    // another indicator below (Cris, 2026-12-10), still or dragged.
    const paneHeight = this.pane()?.height ?? 0;
    const edge = LABEL_EDGE;
    const inPane = (y: number) =>
      paneHeight > 2 * edge ? Math.min(Math.max(y, edge), paneHeight - edge) : y;
    const clip = (y: number) => (paneHeight > 0 ? Math.min(Math.max(y, 0), paneHeight) : y);
    for (const { line, api } of this.priceLines) {
      // The market order being set up follows the price.
      if (line.atClose && close !== undefined && line.price !== close) {
        line.price = close;
        api.applyOptions({ price: close });
      }
      // A buy order's line follows the spread, so it stays where a candle fills it.
      if (line.askAt !== undefined && this.dragging?.line !== line) {
        const at = this.belowAsk(line.askAt);
        if (line.price !== at) {
          line.price = at;
          api.applyOptions({ price: at });
        }
      }
      if (!line.label) {
        continue;
      }
      const price = this.dragging?.line === line ? this.dragging.price : line.price;
      const y = this.series.priceToCoordinate(price);
      if (y === null) {
        continue;
      }
      // The order being set up shades from its entry to each TP (every part's) and its SL.
      const from = line.drag?.target.startsWith('draft') ? line.entry?.() : null;
      const fromY = from ? this.series.priceToCoordinate(from) : null;
      if (fromY !== null) {
        const top = clip(Math.min(y, fromY));
        zones.push({
          key: line.key,
          top,
          height: clip(Math.max(y, fromY)) - top,
          profit: line.drag!.field === 'takeProfit',
        });
      }
      let { pnl } = line.label;
      if (line.position && close !== undefined) {
        const t = line.position;
        pnl =
          (t.side === 'long' ? close - t.entryPrice : t.entryPrice - close) *
          t.quantity *
          this.rate();
      } else if (line.pnlAt) {
        pnl = line.pnlAt(price);
      }
      const offset = this.dragging?.line === line ? (this.dragging.offset ?? 0) : 0;
      placed.push({
        ...line.label,
        // A dragged buy order's label reads the price it would be moved to.
        ...(line.askAt !== undefined
          ? { price: price === line.price ? line.askAt : this.aboveBid(price) }
          : {}),
        pnl,
        key: line.key,
        color: line.color,
        y: inPane(y + offset),
        line,
      });
    }
    const dragged = this.dragging?.line;
    const stacked = stackLabels(placed, (label) => label.line === dragged);
    if (paneHeight > 2 * edge) keepAbove(stacked, paneHeight - edge);
    if (dragged) {
      // The dragged label stays under the pointer; its line is where the pointer moves it.
      const label = stacked.find((l) => l.line === dragged);
      if (label) {
        label.lineY = label.y - (this.dragging!.offset ?? 0);
      }
    }
    this.labels.set(stacked);
    this.zones.set(zones);
    this.boxes.set(this.placeBoxes());
    this.startX.set(this.placeStart());
    this.newsMarks.set(this.placeNews());
    this.paneSize.set(this.pane()!);
    this.scaleWidth.set(this.chart.priceScale('right').width());
    this.stageHeight.set(this.stage().nativeElement.clientHeight);
    this.countdownAt.set(this.placeCountdown(paneHeight));
    this.shapes.set(this.placeShapes());
  }

  /**
   * How far from the chart's right edge a line label ends: clear of the price scale, and on the
   * row of the bar's countdown also clear of it, which a market order (on the last price) used
   * to cover (Cris, 2026-12-17).
   */
  protected labelRight(label: { y: number }): number {
    const right = this.scaleWidth() + LABEL_INSET;
    const left = this.countdown();
    const at = this.countdownAt();
    if (!left || !at || Math.abs(label.y - at.y) >= COUNTDOWN_HEIGHT / 2 + LABEL_EDGE) {
      return right;
    }
    return Math.max(right, this.scaleWidth() + countdownWidth(left) + COUNTDOWN_GAP);
  }

  /**
   * The countdown's place: just left of the last price's label, on its line (Cris, 2026-12-16),
   * in that label's colours (the last bar's), while it fits inside the candles' pane.
   */
  private placeCountdown(paneHeight: number): CountdownPlace | null {
    const last = this.drawn.at(-1);
    if (!last || !this.series) return null;
    const y = this.series.priceToCoordinate(last.close);
    const half = COUNTDOWN_HEIGHT / 2;
    if (y === null || y < half || (paneHeight > 0 && y + half > paneHeight)) return null;
    const background = last.close >= last.open ? this.candleLook.up : this.candleLook.down;
    const color = /^#[0-9a-f]{6}$/i.test(background) && !isDark(background) ? '#131722' : '#ffffff';
    return { y, background, color };
  }

  /** The position boxes of the filled trades, in pixels. */
  private placeBoxes(): PlacedBox[] {
    const series = this.series!;
    const last = this.drawn.at(-1);
    if (!untracked(this.positionBoxes) || !last) {
      return [];
    }
    const focus = untracked(this.focusTrade);
    // A trade opened and closed in the same bar still gets a bar's width.
    const spacing = this.chart!.timeScale().options().barSpacing;
    const band = (from: number, to: number | null) => {
      const a = series.priceToCoordinate(from);
      const b = to === null ? null : series.priceToCoordinate(to);
      return a === null || b === null ? null : { top: Math.min(a, b), height: Math.abs(a - b) };
    };
    const boxes: PlacedBox[] = [];
    const live = untracked(this.trading);
    for (const trade of filledTrades(untracked(this.trades))) {
      if (live && trade.status !== 'closed') {
        continue;
      }
      const box = tradeBox(trade, last.time);
      const left = this.timeToX(box.start);
      const end = this.timeToX(box.end);
      const entryY = series.priceToCoordinate(box.entry);
      if (left === null || end === null || entryY === null) {
        continue;
      }
      const right = Math.max(end, left + spacing);
      const exitY = box.exit === null ? null : series.priceToCoordinate(box.exit);
      boxes.push({
        id: box.id,
        left,
        right,
        entryY,
        profit: band(box.entry, box.profit),
        loss: band(box.entry, box.loss),
        exit: exitY === null ? null : { x: right, y: exitY },
        focused: box.id === focus,
        pnl: box.pnl,
      });
    }
    return boxes;
  }

  /** The news icons of the bars on screen. */
  private placeNews(): NewsMark[] {
    const chart = this.chart;
    if (!chart || !untracked(this.newsOn) || untracked(this.newsMode) === 'off') {
      return [];
    }
    const scale = chart.timeScale();
    return newsMarks(
      untracked(this.news),
      this.drawn.map((c) => c.time),
      untracked(this.barSeconds),
      (index) => scale.logicalToCoordinate(index as Logical),
      scale.width(),
    );
  }

  /** The replay start line's x, half a bar before the first replayed bar. */
  private placeStart(): number | null {
    const first = this.firstReplayed();
    if (first === null || !this.chart) {
      return null;
    }
    const x = this.chart.timeScale().logicalToCoordinate(first as Logical);
    return x === null ? null : x - this.chart.timeScale().options().barSpacing / 2;
  }

  /**
   * Index of the first bar the replay showed: the first at or after `startTime` (the market may
   * have been closed at the start itself). Null without a start, or with no history before it.
   */
  private firstReplayed(): number | null {
    const start = untracked(this.startTime);
    const last = this.drawn.at(-1);
    if (start === null || !last || start > last.time || start <= this.drawn[0].time) {
      return null;
    }
    const index = this.indexAt(start);
    return this.drawn[index].time < start ? index + 1 : index;
  }

  /**
   * Fits a finished replay in view, from a little before its first bar (with the start line)
   * to its last, and at least `MIN_REPLAY_VIEW` bars wide. False when there is no start.
   */
  private showReplay(): boolean {
    const first = this.firstReplayed();
    if (first === null || !this.chart) {
      return false;
    }
    const last = this.drawn.length - 1;
    const pad = Math.max(3, Math.round((last - first) * 0.05));
    const from = Math.min(first - pad, last - MIN_REPLAY_VIEW);
    this.chart.timeScale().setVisibleLogicalRange({ from, to: last + pad });
    return true;
  }

  /** Scrolls to a trade, from a little before its entry to a little after its exit. */
  private showTrade(id: string | null): void {
    const trade = id ? untracked(this.trades).find((t) => t.id === id) : undefined;
    this.focusLevels = trade
      ? [trade.entryPrice, trade.stopLoss, trade.takeProfit, trade.exitPrice].filter(
          (p): p is number => typeof p === 'number',
        )
      : [];
    if (!this.chart || !trade || !this.drawn.length) {
      this.shown = null;
      return;
    }
    if (this.shown === id) {
      return;
    }
    this.shown = trade.id;
    const from = this.indexAt(trade.entryTime);
    const to =
      trade.status === 'closed' && trade.exitTime !== undefined
        ? this.indexAt(trade.exitTime)
        : this.drawn.length - 1;
    const pad = Math.max(20, to - from);
    this.chart.timeScale().setVisibleLogicalRange({ from: from - pad, to: to + pad / 2 });
    this.chart.priceScale('right').applyOptions({ autoScale: true });
    // The price scale refits on the chart's next frame; the boxes follow it then.
    requestAnimationFrame(() => requestAnimationFrame(() => this.layoutLabels()));
  }

  /** The candles' price range, stretched to the focused trade's entry, exit, SL and TP. */
  private autoscale(info: AutoscaleInfo | null): AutoscaleInfo | null {
    const levels = this.focusLevels;
    if (!info?.priceRange || !levels.length) {
      return info;
    }
    const { minValue, maxValue } = info.priceRange;
    return {
      ...info,
      priceRange: {
        minValue: Math.min(minValue, ...levels),
        maxValue: Math.max(maxValue, ...levels),
      },
    };
  }

  /** The drawings of the overlay in pixels, with the one being placed. */
  private placeShapes(): PlacedShape[] {
    const editing = untracked(this.editing);
    const list = untracked(this.drawings).map((d) => (editing?.id === d.id ? editing : d));
    const preview = this.preview();
    if (preview) {
      list.push(preview);
    }
    const ai = untracked(this.aiRange);
    if (ai && !(preview?.kind === 'ai')) {
      list.push({ id: AI_ID, kind: 'ai', points: [...ai], color: DRAWING_COLOR });
    }
    untracked(this.aiSuggestions).forEach((p, i) => {
      list.push(suggestionDrawing(p.drawing, SUGGESTION_ID - i));
    });
    const shapes: PlacedShape[] = [];
    for (const d of list) {
      const shape = d.kind === 'hline' ? null : this.placeShape(d);
      if (shape) {
        shapes.push(shape);
      }
    }
    return shapes;
  }

  /** One drawing in pixels: its lines, handles and, for measures, their labels. */
  private placeShape(d: ShapeDrawing): PlacedShape | null {
    // A drawing in the pane of an indicator that is off waits for it to come back.
    const frame = this.frameOf(d.pane);
    if (!frame) {
      return null;
    }
    const pixels: Pixel[] = [];
    for (const point of d.points) {
      const pixel = this.toPixel(point, frame);
      if (!pixel) {
        return null;
      }
      pixels.push(pixel);
    }
    /** Height of a price (or value) in the drawing's pane. */
    const yOf = (price: number) => {
      const y = frame.scale.priceToCoordinate(price);
      return y === null ? null : y + frame.top;
    };
    const a = pixels[0];
    const b = pixels[1] ?? a;
    const pane = frame;
    const tr = untracked(this.i18n.messages).chart;
    const shape: PlacedShape = {
      id: d.id,
      kind: d.kind,
      color: d.color,
      ...(d.label ? { label: d.label } : {}),
      style: drawnStyle(d),
      ...(d.valuesHidden && drawingFeatures(d.kind).values ? { valuesHidden: true } : {}),
      valuesSide: valueSideOf(d),
      ...(d.locked ? { locked: true } : {}),
      clip: { top: frame.top, height: frame.height },
      pixels,
      a,
      b,
      left: Math.min(a.x, b.x),
      right: Math.max(a.x, b.x),
      top: Math.min(a.y, b.y),
      bottom: Math.max(a.y, b.y),
      segment: [a, b],
      levels: [],
      handles: [
        { key: 'a', ...a, timeOf: 0, priceOf: 0 },
        { key: 'b', ...b, timeOf: 1, priceOf: 1 },
      ],
    };
    switch (d.kind) {
      case 'ray':
        shape.segment = [a, extend(a, b, pane.width)];
        break;
      case 'extended':
        shape.segment = [extend(b, a, pane.width), extend(a, b, pane.width)];
        break;
      case 'arrow':
        shape.head = arrowHead(a, b);
        break;
      case 'hray':
        shape.segment = [a, { x: Math.max(a.x, pane.width), y: a.y }];
        shape.handles = [{ key: 'a', ...a, timeOf: 0, priceOf: 0 }];
        break;
      case 'level':
        // A horizontal line across an indicator's pane, moved up and down by its handle.
        shape.segment = [
          { x: 0, y: a.y },
          { x: pane.width, y: a.y },
        ];
        shape.handles = [{ key: 'a', ...a, timeOf: 0, priceOf: 0 }];
        break;
      case 'vline':
        shape.segment = [
          { x: a.x, y: pane.top },
          { x: a.x, y: pane.top + pane.height },
        ];
        shape.handles = [
          { key: 'a', x: a.x, y: pane.top + pane.height / 2, timeOf: 0, priceOf: null },
        ];
        break;
      case 'channel': {
        // The offset is a price distance; the price scale is linear, so it is one height.
        const dy = (yOf(d.points[0].price + (d.offset ?? 0)) ?? a.y) - a.y;
        const parallel: [Pixel, Pixel] = [
          { x: a.x, y: a.y + dy },
          { x: b.x, y: b.y + dy },
        ];
        shape.parallel = parallel;
        shape.top = Math.min(shape.top, shape.top + dy);
        shape.bottom = Math.max(shape.bottom, shape.bottom + dy);
        shape.handles.push({
          key: 'offset',
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2 + dy,
          timeOf: null,
          priceOf: null,
          level: 'offset',
        });
        break;
      }
      case 'rect':
        shape.handles = this.rectHandles(a, b, shape);
        break;
      case 'fib':
        // A retracement runs from the end of the move (0) back to its start (1).
        shape.levels = levelsOf(d)
          .filter((l) => l.on)
          .map(({ ratio, color }) => {
            const [pa, pb] = d.points;
            const price = roundPrice(pb.price + (pa.price - pb.price) * ratio);
            const text = String(ratio);
            return {
              ratio,
              price,
              y: yOf(price) ?? 0,
              color,
              // "Mostrar precios" in its settings: "0.618 (3,787.17)", as the extension writes.
              text: d.prices ? `${text} (${formatDistance(price, price)})` : text,
            };
          });
        break;
      case 'gann':
        // Four corners; the levels split the box evenly between its two prices.
        shape.handles = this.rectHandles(a, b, shape).filter((h) => h.key.length === 2);
        shape.levels = GANN_LEVELS.map((ratio) => {
          const [pa, pb] = d.points;
          const price = roundPrice(pa.price + (pb.price - pa.price) * ratio);
          return { ratio, price, y: yOf(price) ?? 0, color: null, text: String(ratio) };
        });
        break;
      case 'long':
      case 'short': {
        const entry = d.points[0].price;
        const target = d.points[1].price;
        const stop = d.stop ?? entry;
        const stopY = yOf(stop) ?? a.y;
        const reward = Math.abs(target - entry);
        const risk = Math.abs(entry - stop);
        const band = (y: number) => ({ top: Math.min(a.y, y), height: Math.abs(a.y - y) });
        // Labels sit outside the box, past the target and the stop.
        const outside = (y: number) => (y < a.y ? y - 5 : y + 13);
        shape.top = Math.min(b.y, stopY);
        shape.bottom = Math.max(b.y, stopY);
        shape.position = {
          entryY: a.y,
          profit: band(b.y),
          loss: band(stopY),
          labels: [
            {
              key: 'target',
              y: outside(b.y),
              up: true,
              text: tr.positionTarget(formatDistance(reward, entry), formatPercent(reward, entry)),
            },
            {
              key: 'stop',
              y: outside(stopY),
              up: false,
              text: tr.positionStop(formatDistance(risk, entry), formatPercent(risk, entry)),
            },
          ],
          ratio: tr.riskReward(risk ? (reward / risk).toFixed(2) : '-'),
        };
        shape.handles = [
          { key: 'entry', ...a, timeOf: 0, priceOf: 0 },
          { key: 'target', x: a.x, y: b.y, timeOf: null, priceOf: 1 },
          { key: 'stop', x: a.x, y: stopY, timeOf: null, priceOf: null, level: 'stop' },
          { key: 'end', x: b.x, y: a.y, timeOf: 1, priceOf: null },
        ];
        break;
      }
      case 'elliott':
      case 'abc':
      case 'elliotttriangle':
      case 'elliottdouble':
      case 'elliotttriple': {
        const names = WAVE_LABELS[d.kind]!;
        shape.left = Math.min(...pixels.map((p) => p.x));
        shape.right = Math.max(...pixels.map((p) => p.x));
        shape.top = Math.min(...pixels.map((p) => p.y));
        shape.bottom = Math.max(...pixels.map((p) => p.y));
        shape.wave = {
          path: this.polygon(...pixels),
          // A label sits above a point higher than the one before it, below a lower one.
          labels: pixels.slice(1).map((p, i) => ({
            // By place: a triple combination has two X.
            key: String(i),
            x: p.x,
            y: p.y < pixels[i].y ? p.y - 8 : p.y + 16,
            text: names[i + 1],
          })),
        };
        shape.handles = pixels.map((p, i) => ({ key: `p${i}`, ...p, timeOf: i, priceOf: i }));
        break;
      }
      case 'vprofile': {
        const profile = this.placeProfile(d, shape, frame.width);
        shape.profile = profile;
        const middle = (shape.top + shape.bottom) / 2;
        shape.handles = [
          { key: 'a', x: a.x, y: middle, timeOf: 0, priceOf: null },
          { key: 'b', x: b.x, y: middle, timeOf: 1, priceOf: null },
        ];
        break;
      }
      case 'fibext':
      case 'fibchannel':
      case 'fibtime':
      case 'fibfan':
      case 'fibtrendtime':
      case 'fibcircles':
      case 'fibspiral':
      case 'fibarcs':
      case 'fibwedge':
      case 'pitchfan':
      case 'gannfixed':
      case 'gannsquare':
      case 'gannfan':
      case 'xabcd':
      case 'cypher':
      case 'headshoulders':
      case 'abcd':
      case 'trianglepattern':
      case 'threedrives': {
        shape.figure = figureOf(
          d.kind,
          pixels,
          frame,
          {
            leftShoulder: tr.patternNames.leftShoulder,
            head: tr.patternNames.head,
            rightShoulder: tr.patternNames.rightShoulder,
            price: (y) => {
              const price = frame.scale.coordinateToPrice(y - frame.top);
              return price === null ? null : formatDistance(roundPrice(price), price);
            },
          },
          d.kind === 'fibext' ? levelsOf(d).filter((l) => l.on) : undefined,
          shape.valuesSide === 'right' ? 'right' : 'left',
        );
        if (shape.valuesHidden) {
          // The names of a pattern's points (X, A, B...) are not values: they stay.
          shape.figure.texts = shape.figure.texts.filter((text) => text.strong);
        }
        shape.left = Math.min(...pixels.map((p) => p.x));
        shape.right = Math.max(...pixels.map((p) => p.x));
        shape.top = Math.min(...pixels.map((p) => p.y));
        shape.bottom = Math.max(...pixels.map((p) => p.y));
        // A dot on each point; a Gann square fixed's second one sits on its corner.
        shape.handles = pixels.map((p, i) => ({
          key: `p${i}`,
          ...(d.kind === 'gannfixed' && i === 1 ? squareCorner(pixels[0], p) : p),
          timeOf: i,
          priceOf: i,
        }));
        break;
      }
      case 'ai':
        // The whole height of the candles' pane, between its two bars.
        shape.top = frame.top;
        shape.bottom = frame.top + frame.height;
        shape.handles = [];
        break;
      case 'range': {
        const [from, to] = d.points;
        const change = to.price - from.price;
        const bars = Math.round(this.logicalAt(to.time) - this.logicalAt(from.time));
        const middle = (shape.left + shape.right) / 2;
        shape.segment = [
          { x: middle, y: a.y },
          { x: middle, y: b.y },
        ];
        shape.head = arrowHead(...shape.segment);
        shape.range = {
          up: change >= 0,
          y: change >= 0 ? shape.top - 6 : shape.bottom + 14,
          text: tr.rangeLabel(
            formatDistance(change, from.price, true),
            formatPercent(change, from.price, true),
            bars,
          ),
        };
        break;
      }
    }
    if (d.label && drawingFeatures(d.kind).labelOnLine) {
      shape.lineLabel = lineLabel(d.kind, a, b, shape.segment, labelSideOf(d));
    }
    return shape;
  }

  /**
   * The volume profile of `d`'s bars, laid over `shape` (whose top and bottom become the
   * profile's): rows from its left or right side, their width by volume, as its settings say.
   * Bars of a lower timeframe make it closer to where the volume traded, once they are read.
   */
  private placeProfile(
    d: ShapeDrawing,
    shape: Pick<PlacedShape, 'left' | 'right' | 'top' | 'bottom'>,
    chartRight: number,
  ): PlacedProfile {
    const settings = profileOf(d.profile);
    const series = this.series!;
    const from = Math.min(d.points[0].time, d.points[1].time);
    const to = Math.max(d.points[0].time, d.points[1].time);
    const first = this.indexAt(from);
    const last = this.indexAt(to);
    const fine = this.profileFine(first, last);
    const profile = volumeProfile(
      profileCandles(this.drawn, first, last, fine, this.barSeconds()),
      settings.rows,
      settings.valueArea,
    );
    const colors = {
      up: settings.up,
      down: settings.down,
      pocColor: settings.pocColor,
      vaColor: settings.vaColor,
    };
    if (!profile) {
      return { rows: [], pocY: null, pocRight: shape.right, vahY: null, valY: null, ...colors };
    }
    const top = series.priceToCoordinate(profile.high) ?? shape.top;
    const bottom = series.priceToCoordinate(profile.low) ?? shape.bottom;
    shape.top = Math.min(top, bottom);
    shape.bottom = Math.max(top, bottom);
    const width = Math.max(PROFILE_MIN_WIDTH, ((shape.right - shape.left) * settings.width) / 100);
    const most = Math.max(...profile.rows.map((r) => r.up + r.down)) || 1;
    const right = settings.side === 'right';
    const rows = profile.rows.map((row) => {
      const rowTop = series.priceToCoordinate(row.high) ?? 0;
      const rowBottom = series.priceToCoordinate(row.low) ?? 0;
      const up = (row.up / most) * width;
      const down = (row.down / most) * width;
      // From the left side: buying, then selling; from the right, the same mirrored.
      const upX = right ? shape.right - up - down : shape.left;
      return {
        top: Math.min(rowTop, rowBottom),
        // A pixel apart, as TradingView draws them.
        height: Math.max(1, Math.abs(rowBottom - rowTop) - 1),
        upX,
        up,
        downX: upX + up,
        down,
        value: row.value,
      };
    });
    const poc = profile.rows[profile.poc];
    const vah = profile.rows[profile.valueHigh];
    const val = profile.rows[profile.valueLow];
    return {
      rows,
      pocY: settings.poc ? series.priceToCoordinate((poc.low + poc.high) / 2) : null,
      pocRight: settings.extend ? Math.max(shape.right, chartRight) : shape.right,
      vahY: settings.vaLines ? series.priceToCoordinate(vah.high) : null,
      valY: settings.vaLines ? series.priceToCoordinate(val.low) : null,
      ...colors,
    };
  }

  /**
   * The lower-timeframe bars of a profile over the chart's bars `first` to `last`, when the page
   * reads them (`profileBars`) and they are in; asks for them otherwise, once the drawing stops
   * moving, and draws again when they come. Null until then: the chart's own bars are used.
   */
  private profileFine(first: number, last: number): Candle[] | null {
    const loader = this.profileBars();
    const seconds = this.barSeconds();
    if (!loader || seconds <= 0 || !this.drawn.length) return null;
    const from = this.drawn[first].time;
    // The bar still forming is the chart's own: the lower bars stop where it starts.
    const end = Math.min(last + 1, this.drawn.length - 1);
    if (end <= first) return null;
    const to = this.drawn[end].time;
    const key = `${seconds}:${from}:${to}`;
    const cached = this.profileCache.get(key);
    if (cached !== undefined) return cached === 'loading' ? null : cached;
    this.profileWanted.set(key, { from, to, seconds });
    clearTimeout(this.profileTimer);
    this.profileTimer = setTimeout(() => this.loadProfiles(), PROFILE_LOAD_MS);
    return null;
  }

  /** Reads the lower-timeframe bars of the profiles still on the chart as they were asked. */
  private loadProfiles(): void {
    const loader = this.profileBars();
    const wanted = [...this.profileWanted];
    this.profileWanted.clear();
    if (!loader) return;
    for (const [key, { from, to, seconds }] of wanted) {
      if (this.profileCache.has(key) || seconds !== this.barSeconds()) continue;
      if (this.profileCache.size >= PROFILE_CACHE_MAX) this.profileCache.clear();
      this.profileCache.set(key, 'loading');
      loader(from, to, seconds)
        .catch(() => null)
        .then((bars) => {
          if (this.profileBars() !== loader) return;
          this.profileCache.set(key, bars?.length ? bars : null);
          this.profileRead.update((n) => n + 1);
        });
    }
  }

  /** A rectangle's corners and the middle of its sides, each moving what it sits on. */
  private rectHandles(
    a: Pixel,
    b: Pixel,
    box: Pick<PlacedShape, 'left' | 'right' | 'top' | 'bottom'>,
  ): Handle[] {
    const left = a.x <= b.x ? 0 : 1;
    const top = a.y <= b.y ? 0 : 1;
    const right = left === 0 ? 1 : 0;
    const bottom = top === 0 ? 1 : 0;
    const midX = (box.left + box.right) / 2;
    const midY = (box.top + box.bottom) / 2;
    return [
      { key: 'tl', x: box.left, y: box.top, timeOf: left, priceOf: top },
      { key: 't', x: midX, y: box.top, timeOf: null, priceOf: top },
      { key: 'tr', x: box.right, y: box.top, timeOf: right, priceOf: top },
      { key: 'r', x: box.right, y: midY, timeOf: right, priceOf: null },
      { key: 'br', x: box.right, y: box.bottom, timeOf: right, priceOf: bottom },
      { key: 'b', x: midX, y: box.bottom, timeOf: null, priceOf: bottom },
      { key: 'bl', x: box.left, y: box.bottom, timeOf: left, priceOf: bottom },
      { key: 'l', x: box.left, y: midY, timeOf: left, priceOf: null },
    ];
  }

  /** The drawing being placed, from its points so far to the cursor. */
  private preview(): ShapeDrawing | null {
    const tool = untracked(this.tool);
    const anchors = untracked(this.anchors);
    const cursor = untracked(this.cursor);
    const frame = this.placingFrame();
    const point = cursor && frame && this.toPoint(cursor, frame);
    if (!tool || tool === 'hline' || !point || (POINTS[tool] > 1 && !anchors.length)) {
      return null;
    }
    return this.build(tool, [...anchors, point], PREVIEW_ID, frame);
  }

  /**
   * A drawing of `tool` through `points` in `frame`; a channel of two points is still a line,
   * and a horizontal line in an indicator's pane is a level.
   */
  private build(tool: Tool, points: ChartPoint[], id: number, frame: Frame): ShapeDrawing {
    // Drawn with the look the user left its kind in (Alejandro Peredo via Cris, 2026-12-16).
    // A kind's default template wins (Alejandro Peredo via Cris, 2026-12-17).
    return applyLook(this.shapeOf(tool, points, id, frame), this.newLooks());
  }

  private shapeOf(tool: Tool, points: ChartPoint[], id: number, frame: Frame): ShapeDrawing {
    const color = DRAWING_COLOR;
    // Firestore refuses undefined values, so the candles' drawings have no pane at all.
    const pane = frame.pane ? { pane: frame.pane } : {};
    if (tool === 'hline') {
      return { id, kind: 'level', points: points.slice(0, 1), color, ...pane };
    }
    if (tool === 'channel') {
      const [a, b = a, c] = points;
      const offset = c ? this.offsetOf(a, b, c, frame) : 0;
      return { id, kind: tool, points: [a, b], color, offset, ...pane };
    }
    if (tool === 'long' || tool === 'short') {
      const [entry, end] = points;
      const up = tool === 'long' ? 1 : -1;
      // The second point sets the target, or the stop when it is on the losing side; the
      // other one mirrors it, for a risk/reward of 1 to adjust from.
      const move = (end.price - entry.price) * up;
      const mirror = roundPrice(entry.price - move * up);
      return {
        id,
        kind: tool,
        points: [entry, { time: end.time, price: move >= 0 ? end.price : mirror }],
        color,
        stop: move >= 0 ? mirror : end.price,
      };
    }
    return { id, kind: tool, points: points.slice(0, POINTS[tool]), color, ...pane };
  }

  /** Price distance from the line through `a` and `b` to `c`, at `c`'s bar. */
  private offsetOf(a: ChartPoint, b: ChartPoint, c: ChartPoint, frame: Frame): number {
    const [pa, pb, pc] = [a, b, c].map((p) => this.toPixel(p, frame));
    if (!pa || !pb || !pc || pa.x === pb.x) {
      return roundPrice(c.price - a.price);
    }
    const y = pa.y + ((pb.y - pa.y) * (pc.x - pa.x)) / (pb.x - pa.x);
    const price = frame.scale.coordinateToPrice(y - frame.top);
    return price === null ? 0 : roundPrice(c.price - price);
  }

  private toPixel(point: ChartPoint, frame: Frame): Pixel | null {
    const x = this.timeToX(point.time);
    const y = frame.scale.priceToCoordinate(point.price);
    return x === null || y === null ? null : { x, y: y + frame.top };
  }

  /**
   * The bar and price at a pixel of `frame`: a price of the candles, or a value of the
   * indicator (which may be zero or negative, as the MACD's).
   */
  private toPoint(pixel: Pixel, frame: Frame): ChartPoint | null {
    const time = this.xToTime(pixel.x);
    const price = frame.scale.coordinateToPrice(pixel.y - frame.top);
    if (time === null || price === null || !Number.isFinite(price)) {
      return null;
    }
    if (!frame.pane && price <= 0) {
      return null;
    }
    return { time, price: price ? roundPrice(price) : 0 };
  }

  /**
   * Time of the bar at x. Past the last candle, the time of a bar still to come, one bar
   * apart, so drawings reach into the future as in TradingView; before the first, the first.
   */
  private xToTime(x: number): number | null {
    const logical = this.chart?.timeScale().coordinateToLogical(x);
    if (logical === null || logical === undefined || !this.drawn.length) {
      return null;
    }
    const last = this.drawn.length - 1;
    const index = Math.max(0, Math.round(logical));
    const step = untracked(this.barSeconds);
    if (index > last && step > 0) {
      return this.drawn[last].time + (index - last) * step;
    }
    return this.drawn[Math.min(last, index)].time;
  }

  /** X of the bar a time falls in, or of a bar still to come; earlier times stick to the first. */
  private timeToX(time: number): number | null {
    if (!this.drawn.length || !this.chart) {
      return null;
    }
    return this.chart.timeScale().logicalToCoordinate(this.logicalAt(time) as Logical);
  }

  /** Logical index of a time: its bar's, or past the last candle, one bar each `barSeconds`. */
  private logicalAt(time: number): number {
    const last = this.drawn.length - 1;
    const step = untracked(this.barSeconds);
    const lastTime = this.drawn[last]?.time;
    if (lastTime !== undefined && time > lastTime && step > 0) {
      return last + Math.floor((time - lastTime) / step);
    }
    return this.indexAt(time);
  }

  /** Index of the bar a time falls in; times outside the candles stick to the first or last. */
  private indexAt(time: number): number {
    const candles = this.drawn;
    let low = 0;
    let high = candles.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (candles[mid].time <= time) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return low;
  }

  /** The theme's own chart colours (styles.scss), before the user's appearance. */
  private themeColors() {
    const css = getComputedStyle(this.host);
    const color = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    return {
      candleUp: color('--color-candle-up', '#089981'),
      candleDown: color('--color-candle-down', '#f23645'),
      background: color('--color-bg', '#ffffff'),
      grid: color('--color-surface', '#f5f5f5'),
      up: color('--color-up', '#0f7b4d'),
      down: color('--color-down', '#b3261e'),
      text: color('--color-text', '#111111'),
      muted: color('--color-muted', '#5f5f5f'),
    };
  }

  /**
   * Reads the color tokens of the current theme (styles.scss) into the chart, then the user's
   * appearance over them. On a background of their own, text and grid follow its lightness.
   */
  /**
   * The chart library's crosshair mode for each choice of the appearance dialog: `Normal` (0)
   * follows the pointer, `Magnet` (1) sticks to the close, `MagnetOHLC` (3) to the nearest OHLC
   * price. As numbers, so the tests' stand-in library needs no enum.
   */
  private static readonly CROSSHAIR_MODES: Record<CrosshairSnap, CrosshairMode> = {
    free: 0 as CrosshairMode,
    close: 1 as CrosshairMode,
    ohlc: 3 as CrosshairMode,
  };

  private applyColors(): void {
    const theme = this.themeColors();
    const look = untracked(this.appearance);
    const up = look.candleUp ?? theme.candleUp;
    const down = look.candleDown ?? theme.candleDown;
    const own = look.background;
    const dark = own ? isDark(own) : false;
    const text = own ? (dark ? '#d1d4dc' : '#131722') : theme.text;
    this.colors = {
      up: theme.up,
      down: theme.down,
      text,
      muted: own ? (dark ? '#8a8f9c' : '#5f5f5f') : theme.muted,
      candleUp: up,
      candleDown: down,
      path: isDarkColor(own ?? theme.background) ? TRADE_PATH_COLOR.dark : TRADE_PATH_COLOR.light,
    };
    const grid =
      look.grid === false
        ? 'rgba(0, 0, 0, 0)'
        : own
          ? dark
            ? 'rgba(255, 255, 255, 0.07)'
            : 'rgba(0, 0, 0, 0.07)'
          : theme.grid;
    // A line's label on the line cuts it with the chart's own background (chart-labels.scss).
    this.host.style.setProperty('--chart-bg', own ?? theme.background);
    this.chart?.applyOptions({
      layout: { background: { color: own ?? theme.background }, textColor: text },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
      // Free unless the user sticks it to the candle (Alejandro: it jumped to the close).
      crosshair: { mode: ReplayChart.CROSSHAIR_MODES[look.crosshair ?? CROSSHAIR_DEFAULT] },
    });
    // The trade lines take the new background's contrast.
    if (this.chart) this.drawPaths(untracked(this.trades));
    this.candleLook = {
      up,
      down,
      borderUp: look.borderUp ?? up,
      borderDown: look.borderDown ?? down,
      wickUp: look.wickUp ?? up,
      wickDown: look.wickDown ?? down,
    };
    // The alert lines take it when the trade lines are drawn again.
    this.alertColor = look.alert ?? defaultAlertColor(own ?? theme.background);
    // The chart type is drawn again in the new colours.
    this.applyType();
  }

  /**
   * Draws the chart type picked: plain candles on the candle series, any other on a series of its
   * own over the candle series, which then stays transparent and without its price label.
   */
  private applyType(): void {
    if (!this.chart || !this.series) return;
    const type = untracked(this.shownType);
    if (this.typeSeries) {
      this.chart.removeSeries(this.typeSeries);
      this.typeSeries = null;
    }
    this.typeDrawn = type;
    const look = this.candleLook;
    const hidden = type !== 'candles';
    const clear = 'rgba(0, 0, 0, 0)';
    this.series.applyOptions({
      upColor: hidden ? clear : look.up,
      downColor: hidden ? clear : look.down,
      borderUpColor: hidden ? clear : look.borderUp,
      borderDownColor: hidden ? clear : look.borderDown,
      wickUpColor: hidden ? clear : look.wickUp,
      wickDownColor: hidden ? clear : look.wickDown,
      lastValueVisible: !hidden,
      priceLineVisible: !hidden,
    });
    if (!hidden) return;
    this.typeSeries = addTypeSeries(this.chart, type, this.typeColors(), this.drawn);
    this.typeSeries?.setData(typePoints(type, this.drawn, this.typeColors()) as never);
  }

  private typeColors() {
    return {
      up: this.candleLook.up,
      down: this.candleLook.down,
      borderUp: this.candleLook.borderUp,
      borderDown: this.candleLook.borderDown,
      line: SIDE_COLORS.long,
      text: this.colors.text,
    };
  }

  /** Keeps the chart type's series on the same bars as the candle series. */
  private drawType(candles: Candle[], previous: Candle[], changed: number | null): void {
    const series = this.typeSeries;
    if (!series) return;
    const points = typePoints(this.typeDrawn, candles, this.typeColors());
    if (changed === null) {
      series.setData(points as never);
      if (this.typeDrawn === 'baseline') {
        series.applyOptions({ baseValue: { type: 'price', price: baselineOf(candles) } } as never);
      }
      return;
    }
    for (let i = changed; i < points.length; i++) {
      if (candles[i] !== previous[i]) series.update(points[i] as never, i < previous.length - 1);
    }
  }

  /** Picks a chart type from the menu. */
  protected pickChartType(type: ChartType): void {
    this.toolMenu.set(null);
    if (type !== this.chartType()) this.chartTypeChange.emit(type);
  }

  protected openAppearance(): void {
    this.toolMenu.set(null);
    const theme = this.themeColors();
    this.appearanceDefaults.set({
      candleUp: theme.candleUp,
      candleDown: theme.candleDown,
      borderUp: theme.candleUp,
      borderDown: theme.candleDown,
      wickUp: theme.candleUp,
      wickDown: theme.candleDown,
      background: theme.background,
      alert: defaultAlertColor(theme.background),
    });
  }

  protected saveAppearance(look: ChartAppearance): void {
    this.appearanceDefaults.set(null);
    this.appearanceChange.emit(look);
  }

  private drawIndicators(candles: Candle[], shown: ShownIndicator[]): void {
    if (this.indicatorLines?.draw(candles, shown, untracked(this.paneSizes))) {
      // Panes came or went: drawings move with theirs once the chart has laid them out.
      requestAnimationFrame(() => this.layoutLabels());
    }
  }

  /** Maps a time to the start of its bar. */
  private snap(barSeconds: number): (time: number) => number {
    // Week and month bars start on the calendar: a time goes to the bar it falls in.
    if (barSeconds >= CALENDAR_BAR_SECONDS) {
      const times = untracked(this.candles).map((c) => c.time);
      return (time) => barStartOf(times, time);
    }
    return (time) => (barSeconds > 0 ? Math.floor(time / barSeconds) * barSeconds : time);
  }

  /** The candles' pane, in pixels of the stage: drawings live there. */
  private pane(): { width: number; height: number } | null {
    const chart = this.chart;
    return chart
      ? { width: chart.timeScale().width(), height: chart.panes()[0].getHeight() }
      : null;
  }

  /**
   * The panes drawings go in, from the top: the candles' and each indicator's below them.
   * Their heights come from the chart; where each starts, from the page when it is laid out.
   */
  private frames(): Frame[] {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) {
      return [];
    }
    const width = chart.timeScale().width();
    const own: readonly IndicatorPane[] = this.indicatorLines?.panes() ?? [];
    const panes = chart.panes();
    const first = panes[0]?.getHTMLElement?.()?.getBoundingClientRect();
    const frames: Frame[] = [];
    let top = 0;
    panes.forEach((pane, i) => {
      const height = pane.getHeight();
      const box = i > 0 ? pane.getHTMLElement?.()?.getBoundingClientRect() : undefined;
      const at = box?.height && first ? box.top - first.top : top;
      const indicator = i > 0 ? own[i - 1] : undefined;
      if (i === 0 || indicator) {
        frames.push({
          pane: indicator?.id,
          top: at,
          width,
          height,
          scale: indicator?.series ?? series,
        });
      }
      top = at + height + PANE_SEPARATOR;
    });
    return frames;
  }

  /** The pane of a drawing: the candles' (no id) or the indicator's, if it is on. */
  private frameOf(pane: string | undefined): Frame | undefined {
    return this.frames().find((f) => f.pane === pane);
  }

  /** The pane under a pixel, if any (not the scales nor the separators). */
  private frameAt(p: Pixel): Frame | undefined {
    return this.frames().find(
      (f) => p.x >= 0 && p.x <= f.width && p.y >= f.top && p.y <= f.top + f.height,
    );
  }

  /** The pane of the drawing being placed. */
  private placingFrame(): Frame | undefined {
    return this.frameOf(this.drawPane) ?? this.frameOf(undefined);
  }

  /**
   * Where the next point of the current tool goes for the pointer at `p`: inside the pane of
   * the drawing's first point, or before it, of the pane under the pointer that takes the tool.
   */
  private aim(p: Pixel): Pixel {
    const tool = untracked(this.tool);
    if (!untracked(this.anchors).length) {
      const under = this.frameAt(p);
      if (under && (!under.pane || !tool || !CANDLES_ONLY.has(tool))) {
        this.drawPane = under.pane;
      }
    }
    const frame = this.placingFrame();
    if (!frame) {
      return p;
    }
    return {
      x: Math.min(frame.width, Math.max(0, p.x)),
      y: Math.min(frame.top + frame.height, Math.max(frame.top, p.y)),
    };
  }

  /** The drawing under the pointer: the selected one first, then the one on top. */
  private shapeAt(p: Pixel, touch: boolean): PlacedShape | undefined {
    const reach = touch ? TOUCH_GRAB_DISTANCE : GRAB_DISTANCE;
    const selected = untracked(this.selected);
    const shapes = untracked(this.shapes)
      .filter((s) => s.id > PREVIEW_ID && p.y >= s.clip.top && p.y <= s.clip.top + s.clip.height)
      .reverse()
      .sort((s, t) => Number(t.id === selected) - Number(s.id === selected));
    return shapes.find((s) => {
      if (s.parallel) {
        return (
          distanceToSegment(p, ...s.segment) <= reach ||
          distanceToSegment(p, ...s.parallel) <= reach ||
          insideChannel(p, s.segment, s.parallel)
        );
      }
      if (['trend', 'ray', 'extended', 'arrow', 'hray', 'vline', 'level'].includes(s.kind)) {
        return distanceToSegment(p, ...s.segment) <= reach;
      }
      if (s.wave) {
        return s.pixels.some((a, i) => i > 0 && distanceToSegment(p, s.pixels[i - 1], a) <= reach);
      }
      if (s.figure) {
        return s.figure.hits.some(([a, b]) => distanceToSegment(p, a, b) <= reach);
      }
      const ys = s.kind === 'fib' ? s.levels.map((l) => l.y) : [s.top, s.bottom];
      return (
        p.x >= s.left - reach &&
        p.x <= s.right + reach &&
        p.y >= Math.min(...ys) - reach &&
        p.y <= Math.max(...ys) + reach
      );
    });
  }

  /** Starts placing a point of the drawing of the current tool. */
  private startPlacing(p: Pixel, event: PointerEvent): void {
    const tool = untracked(this.tool)!;
    const touch = event.pointerType === 'touch';
    this.holdPointer(event);
    // With a mouse, the press puts the first point (a drag then draws the whole shape); with a
    // finger, a drag moves the cursor by as much as the finger moves and a tap sets the point
    // where the cursor is (TradingView's app).
    const anchored = untracked(this.anchors).length > 0;
    const shown = untracked(this.cursor);
    if (touch && shown?.touch) {
      this.gesture = {
        pointerId: event.pointerId,
        start: p,
        touch,
        moved: false,
        place: { from: { x: shown.x, y: shown.y }, anchored },
      };
      return;
    }
    p = this.aim(p);
    const frame = this.placingFrame();
    if (!touch && !anchored && POINTS[tool] > 1 && frame) {
      const point = this.toPoint(p, frame);
      if (point) {
        this.anchors.set([point]);
      }
    }
    const cursor = untracked(this.cursor);
    const from = touch && cursor ? { x: cursor.x, y: cursor.y } : p;
    this.gesture = {
      pointerId: event.pointerId,
      start: p,
      touch,
      moved: false,
      place: { from, anchored },
    };
    this.cursor.set({ ...from, touch });
  }

  /** Starts dragging the selected drawing, by a handle or whole. */
  private startEdit(shape: PlacedShape, handle: Handle | null, event: PointerEvent): void {
    const drawing = untracked(this.drawings).find((d) => d.id === shape.id);
    // A locked drawing stays where it is (Alejandro Peredo, 2026-12-16).
    if (!drawing || drawing.kind === 'hline' || drawing.locked) {
      return;
    }
    this.holdPointer(event);
    const box = this.stage().nativeElement.getBoundingClientRect();
    this.gesture = {
      pointerId: event.pointerId,
      start: { x: event.clientX - box.left, y: event.clientY - box.top },
      touch: event.pointerType === 'touch',
      moved: false,
      edit: { drawing, from: shape.pixels, handle },
    };
  }

  /** Follows a press about drawings; true when the chart should not see the move. */
  private moveGesture(gesture: Gesture, p: Pixel): boolean {
    const dx = p.x - gesture.start.x;
    const dy = p.y - gesture.start.y;
    if (!gesture.moved && Math.hypot(dx, dy) >= (gesture.touch ? TOUCH_TAP_SLOP : TAP_SLOP)) {
      gesture.moved = true;
    }
    if (gesture.place) {
      // A finger moves the crosshair by as much as it moves, from where it was.
      const { from } = gesture.place;
      const at = gesture.touch ? { x: from.x + dx, y: from.y + dy } : p;
      this.cursor.set({ ...this.aim(at), touch: gesture.touch });
      return true;
    }
    if (gesture.edit && gesture.moved) {
      this.editing.set(this.reshape(gesture.edit, dx, dy));
    }
    return !!gesture.edit;
  }

  /** Ends a press about drawings. */
  private endGesture(gesture: Gesture, p: Pixel): void {
    if (gesture.place) {
      this.release();
      const cursor = untracked(this.cursor);
      if (gesture.touch) {
        // A drag only moved the cursor; a tap sets the point where the cursor is.
        if (!gesture.moved && cursor) this.placePoint(gesture, { x: cursor.x, y: cursor.y });
        return;
      }
      this.placePoint(gesture, this.aim(p));
    } else if (gesture.edit) {
      this.release();
      const edited = untracked(this.editing);
      this.editing.set(null);
      if (edited) {
        this.drawings.update((list) => list.map((d) => (d.id === edited.id ? edited : d)));
      }
    } else if (!gesture.moved) {
      this.selected.set(gesture.select ?? null);
    }
  }

  /** Puts a point of the drawing of the current tool at `at`. */
  private placePoint(gesture: Gesture, at: Pixel): void {
    const tool = untracked(this.tool);
    const frame = this.placingFrame();
    const point = frame && this.toPoint(at, frame);
    if (!tool || !frame || !point) {
      return;
    }
    if (tool === 'hline' && frame.pane) {
      // In an indicator's pane, a level on the overlay; on the candles, a price line.
      const id = this.newDrawingId();
      this.drawings.update((list) => [...list, this.build(tool, [point], id, frame)]);
      this.pick(null);
      this.selected.set(id);
      return;
    }
    if (tool === 'hline') {
      const id = this.newDrawingId();
      this.drawings.update((list) => [...list, { id, kind: 'hline', price: point.price }]);
      this.pick(null);
      return;
    }
    const anchors = untracked(this.anchors);
    const needed = POINTS[tool];
    if (needed > 1 && !anchors.length) {
      // A finger lifted on the first point: the crosshair stays there for the next one.
      this.anchors.set([point]);
      this.cursor.set({ ...at, touch: gesture.touch });
      return;
    }
    if (needed > 1 && !gesture.touch && !gesture.place!.anchored && !gesture.moved) {
      // The click that put the first point: the next one comes with the next click.
      return;
    }
    // A channel's width may be set on its second point's bar; a wave's next point may not.
    const last =
      anchors.length === 1 || WAVE_LABELS[tool] || PATTERN_KINDS.has(tool)
        ? (anchors.at(-1) ?? null)
        : null;
    if (last && last.time === point.time && (LINE_KINDS.has(tool) || last.price === point.price)) {
      return;
    }
    const points = [...anchors, point];
    if (points.length < needed) {
      this.anchors.set(points);
      this.cursor.set({ ...at, touch: gesture.touch });
      return;
    }
    if (tool === 'ai') {
      // Not a drawing: the range opens the AI card, left to right.
      const [a, b] = points.slice(0, 2).sort((p, q) => p.time - q.time);
      this.pick(null);
      this.aiSaved.set(null);
      this.aiPanel.set(false);
      this.aiRange.set([a, b]);
      return;
    }
    // Lines, channels and rectangles go left to right; rays, arrows, retracements, positions
    // and measures keep the direction they were drawn in.
    if (
      tool === 'trend' ||
      tool === 'extended' ||
      tool === 'channel' ||
      tool === 'rect' ||
      tool === 'gann' ||
      tool === 'vprofile'
    ) {
      points.splice(0, 2, ...points.slice(0, 2).sort((p, q) => p.time - q.time));
    }
    const id = this.newDrawingId();
    this.drawings.update((list) => [...list, this.build(tool, points, id, frame)]);
    this.pick(null);
    this.selected.set(id);
  }

  /** The drawing being edited, moved by (dx, dy) pixels: one handle's coordinates, or all. */
  private reshape(edit: NonNullable<Gesture['edit']>, dx: number, dy: number): ShapeDrawing {
    const { drawing, from, handle } = edit;
    const frame = this.frameOf(drawing.pane);
    if (!frame) {
      return drawing;
    }
    if (handle?.level) {
      // A channel's width or a position's stop: by the price the handle moved.
      const was = frame.scale.coordinateToPrice(handle.y - frame.top);
      const now = frame.scale.coordinateToPrice(handle.y - frame.top + dy);
      if (was === null || now === null) {
        return drawing;
      }
      const value = roundPrice((drawing[handle.level] ?? 0) + now - was);
      return handle.level === 'stop' ? { ...drawing, stop: value } : { ...drawing, offset: value };
    }
    const points = drawing.points.map((point, i) => {
      const moveX = !handle || handle.timeOf === i;
      const moveY = !handle || handle.priceOf === i;
      const next = this.toPoint(
        { x: from[i].x + (moveX ? dx : 0), y: from[i].y + (moveY ? dy : 0) },
        frame,
      );
      return {
        time: moveX && next ? next.time : point.time,
        price: moveY && next ? next.price : point.price,
      };
    });
    const moved = { ...drawing, points };
    if (!handle && drawing.stop !== undefined) {
      // A position moved whole takes its stop along.
      moved.stop = roundPrice(drawing.stop + points[0].price - drawing.points[0].price);
    }
    return moved;
  }

  private startDrag(entry: { line: Line; api: IPriceLine }, event: PointerEvent, offset = 0): void {
    const bracket = entry.line.drag ? undefined : entry.line.bracket;
    if (bracket) {
      // Dragging away from an entry pulls out a new take profit or stop loss.
      this.pull(entry.line.askAt ?? entry.line.price, bracket, undefined, event, offset);
      return;
    }
    this.holdPointer(event);
    // The grab keeps the press from the page, so another line's grab closes an alert's note.
    if (!entry.line.key.startsWith('alert:')) this.alertTip.set(null);
    this.dragging = {
      ...entry,
      price: entry.line.price,
      origin: entry.line.price,
      offset,
      press: pressOf(event),
    };
    this.grabbing(true);
  }

  /** The closed hand while a line is dragged, the open one when it is let go (Cris, 2026-12-10). */
  private grabbing(on: boolean): void {
    const stage = this.stage().nativeElement;
    stage.style.cursor = on ? 'grabbing' : '';
    stage.classList.toggle('grabbing', on);
  }

  /** Starts pulling a new TP/SL out of the entry at `price`, from the line or one of its tabs. */
  private pull(
    price: number,
    bracket: Bracket,
    tab: ExitField | undefined,
    event: PointerEvent,
    offset = 0,
  ) {
    this.holdPointer(event);
    const line = this.levelLine(
      bracket.target,
      bracket.side,
      tab ?? 'takeProfit',
      price,
      () => price,
      bracket.quantity,
      LineStyle.Dashed,
    );
    const api = this.series!.createPriceLine({
      price,
      color: line.color,
      title: '',
      lineWidth: 2,
      lineStyle: line.style,
    });
    this.priceLines.push({ line, api });
    // From a label drawn away from its line, the new level starts on the entry, not at the label.
    this.dragging = {
      line,
      api,
      price,
      bracket,
      origin: price,
      tab,
      offset,
      press: pressOf(event),
    };
    this.grabbing(true);
  }

  /** Keeps the pointer for the drag: the chart neither pans nor zooms meanwhile. */
  private holdPointer(event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.chart!.applyOptions({ handleScroll: false, handleScale: false });
    this.stage().nativeElement.setPointerCapture?.(event.pointerId);
  }

  /** Gives the chart its panning and zooming back, unless a drawing tool is on. */
  private release(): void {
    const still = !!untracked(this.tool);
    this.chart!.applyOptions({ handleScroll: !still, handleScale: !still });
  }

  /**
   * Lets the pointer grab draggable lines, place drawings and select them; the chart pans and
   * zooms as usual elsewhere.
   */
  private listen(): void {
    const stage = this.stage().nativeElement;
    const y = (event: PointerEvent) => event.clientY - stage.getBoundingClientRect().top;
    /**
     * The horizontal-line drawing closest to the pointer, if one is within reach. Orders, SL and
     * TP move only by their label (grip included), never by the line or the price on the scale:
     * on phones a stray touch moved them (Cris, 2026-12-10).
     */
    const near = (event: PointerEvent) => {
      let best: (typeof this.priceLines)[number] | undefined;
      let bestDistance = event.pointerType === 'touch' ? TOUCH_GRAB_DISTANCE : GRAB_DISTANCE;
      for (const entry of this.priceLines) {
        const grabbable = entry.line.drag?.target.startsWith('drawing:');
        const at = grabbable ? this.series!.priceToCoordinate(entry.line.price) : null;
        const distance = at === null ? Infinity : Math.abs(at - y(event));
        if (distance <= bestDistance) {
          best = entry;
          bestDistance = distance;
        }
      }
      return best;
    };

    const at = (event: PointerEvent): Pixel => {
      const box = stage.getBoundingClientRect();
      return { x: event.clientX - box.left, y: event.clientY - box.top };
    };

    // Capture phase, so a grab never reaches the chart's own pan handling.
    this.canvas().nativeElement.addEventListener(
      'pointerdown',
      (event) => {
        const p = at(event);
        // Before a grab stops it from reaching the host's own listener.
        this.noteInput(event);
        const tool = untracked(this.tool);
        if (tool) {
          // The panes take drawings (the candles' and the indicators'), not the scales. The
          // next point of a drawing goes in the pane of its first; position and measure
          // tools only on the candles.
          // A finger moves the phone cursor from anywhere on the chart, scales included.
          if (event.pointerType === 'touch' && untracked(this.cursor)?.touch) {
            this.startPlacing(p, event);
            return;
          }
          const frame = this.frameAt(p);
          const anchored = untracked(this.anchors).length > 0;
          if (frame && (anchored || !frame.pane || !CANDLES_ONLY.has(tool))) {
            this.startPlacing(p, event);
          }
          return;
        }
        const touch = event.pointerType === 'touch';
        const shape = this.frameAt(p) ? this.shapeAt(p, touch) : undefined;
        if (shape && shape.id === untracked(this.selected) && !shape.locked) {
          this.startEdit(shape, null, event);
          return;
        }
        // A tap selects the drawing under it (a locked one too, to unlock it), or puts the
        // selection down; a drag pans, even over a locked drawing.
        this.gesture = {
          pointerId: event.pointerId,
          start: p,
          touch,
          moved: false,
          select: shape?.id ?? null,
        };
        const hit = shape ? undefined : near(event);
        if (hit) {
          this.gesture = undefined;
          this.startDrag(hit, event);
        } else if (touch && !shape) {
          // A phone has no hover: a tap on the candles puts the "+" at that price.
          this.hoverY.set(this.overCandles(event) ? y(event) : null);
        }
      },
      { capture: true },
    );
    stage.addEventListener(
      'pointermove',
      (event) => {
        const gesture = this.gesture;
        if (gesture && this.moveGesture(gesture, at(event))) {
          event.stopPropagation();
          return;
        }
        if (!this.dragging) {
          const tool = untracked(this.tool);
          if (tool && event.pointerType !== 'touch') {
            // A mouse leads the drawing being placed.
            this.cursor.set({ ...this.aim(at(event)), touch: false });
          }
          const shape = tool ? undefined : this.shapeAt(at(event), false);
          stage.style.cursor = tool
            ? 'crosshair'
            : shape?.id === untracked(this.selected) && shape
              ? 'move'
              : shape
                ? 'pointer'
                : near(event)
                  ? 'grab'
                  : '';
          const onPlus = event.target instanceof Element && event.target.closest('.plus');
          if (!onPlus) {
            this.hoverY.set(this.overCandles(event) ? y(event) : null);
          }
          return;
        }
        event.stopPropagation();
        const press = this.dragging.press;
        if (!press.moved) {
          // A click (or a shaky tap) is not a drag: the line stays on its price.
          const slop = press.touch ? TOUCH_TAP_SLOP : TAP_SLOP;
          if (Math.abs(event.clientY - press.y) < slop) return;
          press.moved = true;
        }
        const price = this.series!.coordinateToPrice(y(event) - (this.dragging.offset ?? 0));
        if (price !== null && price > 0) {
          this.dragging.price = roundPrice(price);
          this.dragging.api.applyOptions({ price: this.dragging.price });
          if (this.dragging.bracket) {
            const { line, bracket, origin } = this.dragging;
            this.pullLevel(line, bracket, origin, this.dragging.price);
            this.dragging.api.applyOptions({ color: this.dragging.line.color });
          }
          this.layoutLabels();
        }
      },
      { capture: true },
    );
    const drop = (event: PointerEvent) => {
      const gesture = this.gesture;
      if (gesture) {
        this.gesture = undefined;
        if (gesture.place || gesture.edit) {
          event.stopPropagation();
        }
        if (event.type === 'pointercancel') {
          this.editing.set(null);
          this.release();
        } else {
          this.endGesture(gesture, at(event));
        }
        return;
      }
      const dragging = this.dragging;
      if (!dragging) {
        return;
      }
      event.stopPropagation();
      this.dragging = undefined;
      this.grabbing(false);
      this.release();
      const { target, field } = dragging.line.drag!;
      if (dragging.bracket && dragging.price === dragging.origin) {
        this.drawTrades(this.trades(), this.draft());
        if (dragging.tab) {
          this.levelAdded.emit({ target: dragging.bracket.target, field: dragging.tab });
        }
        return;
      }
      if (target.startsWith('alert:')) {
        if (!dragging.press.moved) {
          // A tap (or click) on the label or line, not a drag: shows or hides the note's tooltip.
          if (event.type === 'pointerup') this.toggleAlertTip(dragging.line.key);
          return;
        }
        // The page saves the new price; the line stays where it was let go until the alert
        // comes back moved, or is put back if the page can't move it.
        if (dragging.price !== dragging.origin) {
          this.alertMoved.emit({ id: target.slice('alert:'.length), price: dragging.price });
        }
        return;
      }
      if (target.startsWith('drawing:')) {
        const id = Number(target.slice('drawing:'.length));
        this.drawings.update((list) =>
          list.map((d) =>
            d.id === id && d.kind === 'hline' ? { ...d, price: dragging.price } : d,
          ),
        );
        return;
      }
      if (field !== 'price' && !dragging.bracket && this.onEntry(dragging.line, dragging.price)) {
        // A TP/SL dropped back on its entry is taken off, as in TradingView.
        delete this.edits.get(target)?.levels[field];
        this.levelRemoved.emit({ target, field });
      } else {
        this.moveLevel({ target, field, price: this.droppedPrice(dragging) });
      }
      // If the page rejects the move its inputs stay the same, so put the line back.
      setTimeout(() => this.drawTrades(this.trades(), this.draft()));
    };
    // On a touch screen a drag would also scroll the page and pan the chart: the pointerdown
    // that grabbed a line comes first, so its touches are kept from both.
    const holdTouch = (event: TouchEvent) => {
      if (keepsOwnTouch(event.target, event.type)) {
        return;
      }
      if (this.dragging || this.gesture?.place || this.gesture?.edit || untracked(this.tool)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    stage.addEventListener('touchstart', holdTouch, { capture: true, passive: false });
    stage.addEventListener('touchmove', holdTouch, { capture: true, passive: false });
    // A finger leaves the stage on every lift, so a tapped "+" stays until the next tap.
    stage.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') {
        this.hoverY.set(null);
      }
    });
    stage.addEventListener('pointerup', drop, { capture: true });
    stage.addEventListener('pointercancel', drop, { capture: true });
  }

  /**
   * The price a dropped line is moved to: where it was let go, or for a buy order drawn off its
   * price (`askAt`) the spread above. A line that did not move keeps its price, whatever the
   * spread did meanwhile.
   */
  private droppedPrice(dragging: { line: Line; price: number; origin: number }): number {
    const { askAt } = dragging.line;
    if (askAt === undefined) return dragging.price;
    return dragging.price === dragging.origin ? askAt : this.aboveBid(dragging.price);
  }

  /** Whether a TP/SL at `price` sits on its line's entry, within grabbing distance. */
  private onEntry(line: Line, price: number): boolean {
    const entry = line.entry?.();
    const at = this.series!.priceToCoordinate(price);
    const from = entry ? this.series!.priceToCoordinate(entry) : null;
    return at !== null && from !== null && Math.abs(at - from) <= GRAB_DISTANCE;
  }

  /** Whether the pointer is over the candles of a live practice, where "+" is offered. */
  private overCandles(event: PointerEvent): boolean {
    const chart = this.chart;
    if (!chart || !untracked(this.trading) || untracked(this.tool)) {
      return false;
    }
    const box = this.canvas().nativeElement.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    return x >= 0 && x <= chart.timeScale().width() && y >= 0 && y <= chart.panes()[0].getHeight();
  }

  /** Turns the line pulled out of an entry into a take profit or a stop loss, by its side. */
  private pullLevel(line: Line, bracket: Bracket, origin: number, price: number): void {
    const profit = price > origin === (bracket.side === 'long');
    Object.assign(
      line,
      this.levelLine(
        bracket.target,
        bracket.side,
        profit ? 'takeProfit' : 'stopLoss',
        price,
        () => origin,
        bracket.quantity,
        LineStyle.Dashed,
      ),
    );
  }

  private point(candle: Candle) {
    return { ...candle, time: candle.time as Time };
  }
}

/** Where a press on a line's label began, to tell a click from a drag. */
function pressOf(event: PointerEvent) {
  return { y: event.clientY, touch: event.pointerType === 'touch', moved: false };
}

/** Where the line from `a` through `b` leaves the pane, past `b` (x = 0 or `width`). */
function extend(a: Pixel, b: Pixel, width: number): Pixel {
  const dx = b.x - a.x;
  if (!dx) {
    return b;
  }
  const x = dx > 0 ? Math.max(width, b.x) : Math.min(0, b.x);
  return { x, y: a.y + ((b.y - a.y) * (x - a.x)) / dx };
}

/** The head of an arrow from `a` to `b`, as SVG polygon points. */
function arrowHead(a: Pixel, b: Pixel): string {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const wing = (turn: number) =>
    `${b.x - ARROW_HEAD * Math.cos(angle + turn)},${b.y - ARROW_HEAD * Math.sin(angle + turn)}`;
  return `${b.x},${b.y} ${wing(0.45)} ${wing(-0.45)}`;
}

/** Whether `p` is between a channel's two lines. */
function insideChannel(p: Pixel, line: [Pixel, Pixel], parallel: [Pixel, Pixel]): boolean {
  const [a, b] = line;
  if (p.x < Math.min(a.x, b.x) || p.x > Math.max(a.x, b.x) || a.x === b.x) {
    return false;
  }
  const y = a.y + ((b.y - a.y) * (p.x - a.x)) / (b.x - a.x);
  const offset = parallel[0].y - a.y;
  return p.y >= Math.min(y, y + offset) && p.y <= Math.max(y, y + offset);
}

/** Distance from `p` to the segment from `a` to `b`, in pixels. */
function distanceToSegment(p: Pixel, a: Pixel, b: Pixel): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** A price row of a volume profile: its prices and the volume of rising and falling bars. */

/**
 * Whether a touch on the chart's stage belongs to something over the chart, which handles it
 * itself: the chart's drag and drawing handling must not hold it back. Buttons over the chart (the
 * cancel bin, the starred tools' bar) keep their taps, as a touch held back would never click them;
 * text fields keep theirs, as iOS Safari only focuses a field (and opens the keyboard) on a touch
 * that was not held back. The windows opened from the chart ("Mi estrategia", the drawings and
 * indicators windows) are dialogs inside the stage: every touch in them is theirs, so their fields
 * take text and their lists scroll while a drawing tool (the AI's range too) is on.
 */
export function keepsOwnTouch(target: EventTarget | null, type: string): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('dialog')) return true;
  return (
    type === 'touchstart' &&
    !!target.closest(
      'button, input, textarea, select, label, a, [contenteditable], .fav-tools, .tool-hint',
    )
  );
}
