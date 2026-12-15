import type { Bar, ChartAiLang } from './prompt.js';
import type { SuggestionKind } from './strategy.js';
import type { Swing } from './swings.js';

/**
 * Classic chart patterns found by code on the range's swing points, before the model is asked
 * (Cris, 2026-12-15): the model then explains patterns measured with fixed rules instead of
 * guessing them from rows of numbers, and copies their drawings as they are.
 */

export type PatternId =
  | 'headShouldersTop'
  | 'headShouldersBottom'
  | 'tripleTop'
  | 'tripleBottom'
  | 'doubleTop'
  | 'doubleBottom'
  | 'ascendingTriangle'
  | 'descendingTriangle'
  | 'symmetricalTriangle'
  | 'risingWedge'
  | 'fallingWedge'
  | 'ascendingChannel'
  | 'descendingChannel'
  | 'rangeChannel';

export interface PatternDrawing {
  kind: SuggestionKind;
  label: string;
  points: { time: number; price: number }[];
  stop: null;
}

export interface ChartPattern {
  id: PatternId;
  /** The pattern's name in English, for the prompt. */
  name: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  /** Confirmed: a close beyond the neckline or breakout line after the pattern. */
  confirmed: boolean;
  /** The breakout bar (index into the bars) and the line's price there, when confirmed. */
  breakout: { index: number; price: number } | null;
  /** Which way it broke out (a triangle can break either way). */
  broke: 'up' | 'down' | null;
  /** Neckline or breakout level at the last swing of the pattern. */
  level: number;
  /** The pattern's height, projected from the breakout for the measured move. */
  height: number;
  /** Textbook measured move: the height projected from the breakout (or the level). */
  target: number;
  /** Whether a bar after the breakout already reached the target. */
  reached: boolean;
  /** Swings the pattern is built on (indexes into the swing list). */
  swings: number[];
  /** First and last bar of the pattern. */
  start: number;
  end: number;
  /** Ready drawings, with the chart's tools and labels in the student's language. */
  draw: PatternDrawing[];
}

/** Patterns listed in the prompt at most (the answer draws at most 3). */
export const PATTERNS_MAX = 4;
/** A pattern lower than this many ATRs is noise at this timeframe. */
const MIN_HEIGHT_ATR = 1.5;
/** Bars past the last one a target arrow may reach (the chart's suggestion limit is 60). */
const ARROW_FUTURE_MAX = 40;

const LABELS: Record<ChartAiLang, Record<PatternId | 'neckline' | 'target', string>> = {
  es: {
    headShouldersTop: 'Hombro-cabeza-hombro',
    headShouldersBottom: 'HCH invertido',
    tripleTop: 'Triple techo',
    tripleBottom: 'Triple suelo',
    doubleTop: 'Doble techo',
    doubleBottom: 'Doble suelo',
    ascendingTriangle: 'Triángulo ascendente',
    descendingTriangle: 'Triángulo descendente',
    symmetricalTriangle: 'Triángulo simétrico',
    risingWedge: 'Cuña ascendente',
    fallingWedge: 'Cuña descendente',
    ascendingChannel: 'Canal alcista',
    descendingChannel: 'Canal bajista',
    rangeChannel: 'Rango lateral',
    neckline: 'Línea clavicular',
    target: 'Objetivo medido',
  },
  en: {
    headShouldersTop: 'Head and shoulders',
    headShouldersBottom: 'Inverse H&S',
    tripleTop: 'Triple top',
    tripleBottom: 'Triple bottom',
    doubleTop: 'Double top',
    doubleBottom: 'Double bottom',
    ascendingTriangle: 'Ascending triangle',
    descendingTriangle: 'Descending triangle',
    symmetricalTriangle: 'Symmetrical triangle',
    risingWedge: 'Rising wedge',
    fallingWedge: 'Falling wedge',
    ascendingChannel: 'Ascending channel',
    descendingChannel: 'Descending channel',
    rangeChannel: 'Sideways range',
    neckline: 'Neckline',
    target: 'Measured target',
  },
  pt: {
    headShouldersTop: 'Ombro-cabeça-ombro',
    headShouldersBottom: 'OCO invertido',
    tripleTop: 'Topo triplo',
    tripleBottom: 'Fundo triplo',
    doubleTop: 'Topo duplo',
    doubleBottom: 'Fundo duplo',
    ascendingTriangle: 'Triângulo ascendente',
    descendingTriangle: 'Triângulo descendente',
    symmetricalTriangle: 'Triângulo simétrico',
    risingWedge: 'Cunha ascendente',
    fallingWedge: 'Cunha descendente',
    ascendingChannel: 'Canal de alta',
    descendingChannel: 'Canal de baixa',
    rangeChannel: 'Lateralização',
    neckline: 'Linha de pescoço',
    target: 'Alvo medido',
  },
};

const NAMES: Record<PatternId, string> = {
  headShouldersTop: 'Head and shoulders top',
  headShouldersBottom: 'Inverse head and shoulders',
  tripleTop: 'Triple top',
  tripleBottom: 'Triple bottom',
  doubleTop: 'Double top',
  doubleBottom: 'Double bottom',
  ascendingTriangle: 'Ascending triangle',
  descendingTriangle: 'Descending triangle',
  symmetricalTriangle: 'Symmetrical triangle',
  risingWedge: 'Rising wedge',
  fallingWedge: 'Falling wedge',
  ascendingChannel: 'Ascending channel',
  descendingChannel: 'Descending channel',
  rangeChannel: 'Horizontal range (rectangle)',
};

/** Reversal patterns first: when two share swings, the one higher here is kept. */
const PRIORITY: Record<PatternId, number> = {
  headShouldersTop: 0,
  headShouldersBottom: 0,
  tripleTop: 1,
  tripleBottom: 1,
  doubleTop: 2,
  doubleBottom: 2,
  ascendingTriangle: 3,
  descendingTriangle: 3,
  symmetricalTriangle: 3,
  risingWedge: 3,
  fallingWedge: 3,
  ascendingChannel: 4,
  descendingChannel: 4,
  rangeChannel: 4,
};

interface Context {
  bars: readonly Bar[];
  swings: readonly Swing[];
  /** Last bar of the range: breakouts are looked for up to it. */
  last: number;
  barSeconds: number;
  atr: number;
  labels: (typeof LABELS)['es'];
}

/** The price on the line through two swings, at bar `i`. */
const lineAt = (a: Swing, b: Swing, i: number) =>
  a.price + ((b.price - a.price) * (i - a.index)) / (b.index - a.index);

/** A bar's open time, or past the last bar on its grid. */
function timeAt(ctx: Context, i: number): number {
  return i <= ctx.last ? ctx.bars[i][0] : ctx.bars[ctx.last][0] + (i - ctx.last) * ctx.barSeconds;
}

/**
 * The first close beyond `line` after bar `after` (dir -1: below it, +1: above it), with the
 * line's price there; null when the range has none yet.
 */
function breakoutOf(
  ctx: Context,
  after: number,
  dir: 1 | -1,
  line: (i: number) => number,
): { index: number; price: number } | null {
  for (let i = after + 1; i <= ctx.last; i++) {
    if ((ctx.bars[i][4] - line(i)) * dir > 0) return { index: i, price: line(i) };
  }
  return null;
}

/** Whether a close after `after` went beyond `price` (dir +1: above, -1: below). */
function closedBeyond(ctx: Context, after: number, price: number, dir: 1 | -1): boolean {
  for (let i = after + 1; i <= ctx.last; i++) if ((ctx.bars[i][4] - price) * dir > 0) return true;
  return false;
}

/** Whether a bar after `from` touched the target (dir: the breakout's direction). */
function reachedTarget(ctx: Context, from: number, target: number, dir: 1 | -1): boolean {
  for (let i = from; i <= ctx.last; i++) {
    if (dir > 0 ? ctx.bars[i][2] >= target : ctx.bars[i][3] <= target) return true;
  }
  return false;
}

/** The measured-move arrow from the breakout to the target, a third of the pattern later. */
function targetArrow(
  ctx: Context,
  breakout: { index: number; price: number },
  target: number,
  length: number,
): PatternDrawing {
  const ahead = Math.max(3, Math.round(length / 3));
  const end = Math.min(breakout.index + ahead, ctx.last + ARROW_FUTURE_MAX);
  return {
    kind: 'arrow',
    label: ctx.labels.target,
    points: [
      { time: ctx.bars[breakout.index][0], price: breakout.price },
      { time: timeAt(ctx, end), price: target },
    ],
    stop: null,
  };
}

const at = (s: Swing) => ({ time: s.time, price: s.price });

/**
 * Head and shoulders (dir +1, a top) or its inverse (dir -1) on swings k..k+5: start, left
 * shoulder, neckline, head, neckline, right shoulder.
 */
function headShoulders(ctx: Context, k: number, dir: 1 | -1): ChartPattern | null {
  const s = ctx.swings;
  if (k + 5 >= s.length) return null;
  const [start, left, neckA, head, neckB, right] = s.slice(k, k + 6);
  if (left.kind !== (dir > 0 ? 'high' : 'low')) return null;
  const v = (price: number) => price * dir;
  const neck = (i: number) => lineAt(neckA, neckB, i);
  const height = v(head.price) - v(neck(head.index));
  if (height < MIN_HEIGHT_ATR * ctx.atr) return null;
  // The head stands out, the shoulders are alike and well beyond the neckline.
  if (v(head.price) - Math.max(v(left.price), v(right.price)) < 0.1 * height) return null;
  if (Math.abs(left.price - right.price) > 0.5 * height) return null;
  if (v(left.price) - v(neck(left.index)) < 0.3 * height) return null;
  if (v(right.price) - v(neck(right.index)) < 0.3 * height) return null;
  if (Math.abs(neckA.price - neckB.price) > 0.6 * height) return null;
  // A close beyond the head after the right shoulder undoes the pattern.
  if (closedBeyond(ctx, right.index, head.price, dir)) return null;
  const breakout = breakoutOf(ctx, right.index, dir > 0 ? -1 : 1, neck);
  const target = (breakout?.price ?? neck(right.index)) - dir * height;
  const id: PatternId = dir > 0 ? 'headShouldersTop' : 'headShouldersBottom';
  const endIndex = breakout?.index ?? s[k + 6]?.index ?? ctx.last;
  if (endIndex <= right.index) return null;
  const end = { time: ctx.bars[endIndex][0], price: neck(endIndex) };
  const draw: PatternDrawing[] = [
    {
      kind: 'headshoulders',
      label: ctx.labels[id],
      points: [at(start), at(left), at(neckA), at(head), at(neckB), at(right), end],
      stop: null,
    },
    { kind: 'trend', label: ctx.labels.neckline, points: [at(neckA), end], stop: null },
  ];
  if (breakout) draw.push(targetArrow(ctx, breakout, target, right.index - left.index));
  return {
    id,
    name: NAMES[id],
    bias: dir > 0 ? 'bearish' : 'bullish',
    confirmed: !!breakout,
    breakout,
    broke: breakout ? (dir > 0 ? 'down' : 'up') : null,
    level: neck(right.index),
    height,
    target,
    reached: !!breakout && reachedTarget(ctx, breakout.index, target, dir > 0 ? -1 : 1),
    swings: [k, k + 1, k + 2, k + 3, k + 4, k + 5],
    start: start.index,
    end: endIndex,
    draw,
  };
}

/**
 * Double (2 tops) or triple (3 tops) top (dir +1) or bottom (dir -1) on swings from k: tops
 * about level, with the neckline at the deepest swing between them.
 */
function multiTop(ctx: Context, k: number, tops: 2 | 3, dir: 1 | -1): ChartPattern | null {
  const s = ctx.swings;
  const last = k + 2 * (tops - 1);
  if (last >= s.length || s[k].kind !== (dir > 0 ? 'high' : 'low')) return null;
  const peaks = Array.from({ length: tops }, (_, i) => s[k + 2 * i]);
  const valleys = Array.from({ length: tops - 1 }, (_, i) => s[k + 2 * i + 1]);
  const v = (price: number) => price * dir;
  const neckline = valleys.reduce((m, x) => (v(x.price) < v(m.price) ? x : m)).price;
  const lowestPeak = Math.min(...peaks.map((p) => v(p.price)));
  const height = lowestPeak - v(neckline);
  if (height < MIN_HEIGHT_ATR * ctx.atr) return null;
  const spread = Math.max(...peaks.map((p) => v(p.price))) - lowestPeak;
  if (spread > Math.max(0.25 * height, 0.5 * ctx.atr)) return null;
  if (peaks[peaks.length - 1].index - peaks[0].index < 5 * (tops - 1)) return null;
  const top = peaks.reduce((m, p) => (v(p.price) > v(m.price) ? p : m));
  // A close beyond the highest top after the last one undoes the pattern.
  if (closedBeyond(ctx, peaks[tops - 1].index, top.price, dir)) return null;
  const breakout = breakoutOf(ctx, peaks[tops - 1].index, dir > 0 ? -1 : 1, () => neckline);
  const target = neckline - dir * height;
  const id: PatternId =
    tops === 3 ? (dir > 0 ? 'tripleTop' : 'tripleBottom') : dir > 0 ? 'doubleTop' : 'doubleBottom';
  const draw: PatternDrawing[] = [
    {
      kind: 'trend',
      label: ctx.labels[id],
      points: [at(peaks[0]), at(peaks[tops - 1])],
      stop: null,
    },
    {
      kind: 'hray',
      label: ctx.labels.neckline,
      points: [{ time: valleys[0].time, price: neckline }],
      stop: null,
    },
  ];
  if (breakout) {
    draw.push(targetArrow(ctx, breakout, target, peaks[tops - 1].index - peaks[0].index));
  }
  return {
    id,
    name: NAMES[id],
    bias: dir > 0 ? 'bearish' : 'bullish',
    confirmed: !!breakout,
    breakout,
    broke: breakout ? (dir > 0 ? 'down' : 'up') : null,
    level: neckline,
    height,
    target,
    reached: !!breakout && reachedTarget(ctx, breakout.index, target, dir > 0 ? -1 : 1),
    swings: Array.from({ length: 2 * tops - 1 }, (_, i) => k + i),
    start: peaks[0].index,
    end: breakout?.index ?? peaks[tops - 1].index,
    draw,
  };
}

/**
 * Triangles, wedges and channels on 4 alternating swings from k: a line through the 2 highs and
 * one through the 2 lows, classified by their slopes and whether they converge.
 */
function lines(ctx: Context, k: number): ChartPattern | null {
  const s = ctx.swings;
  if (k + 3 >= s.length) return null;
  const window = s.slice(k, k + 4);
  const highs = window.filter((x) => x.kind === 'high');
  const lows = window.filter((x) => x.kind === 'low');
  if (highs.length !== 2 || lows.length !== 2) return null;
  const [h1, h2] = highs;
  const [l1, l2] = lows;
  const upper = (i: number) => lineAt(h1, h2, i);
  const lower = (i: number) => lineAt(l1, l2, i);
  const first = window[0].index;
  const lastSwing = window[3].index;
  const span = lastSwing - first;
  const startWidth = upper(first) - lower(first);
  const endWidth = upper(lastSwing) - lower(lastSwing);
  if (startWidth < MIN_HEIGHT_ATR * ctx.atr || endWidth <= 0 || span < 8) return null;
  // The bars between the swings stay inside the lines (half an ATR of slack).
  for (let i = first; i <= lastSwing; i++) {
    const close = ctx.bars[i][4];
    if (close > upper(i) + 0.5 * ctx.atr || close < lower(i) - 0.5 * ctx.atr) return null;
  }
  const flat = 0.15 * startWidth;
  const rise = (a: Swing, b: Swing) => ((b.price - a.price) * span) / (b.index - a.index);
  const up = rise(h1, h2);
  const down = rise(l1, l2);
  const dir = (move: number) => (Math.abs(move) <= flat ? 0 : Math.sign(move));
  const [u, d] = [dir(up), dir(down)];
  let id: PatternId | null = null;
  if (endWidth < 0.75 * startWidth) {
    if (u === 0 && d > 0) id = 'ascendingTriangle';
    else if (u < 0 && d === 0) id = 'descendingTriangle';
    else if (u < 0 && d > 0) id = 'symmetricalTriangle';
    else if (u > 0 && d > 0) id = 'risingWedge';
    else if (u < 0 && d < 0) id = 'fallingWedge';
  } else if (Math.abs(endWidth - startWidth) <= 0.2 * startWidth) {
    if (u > 0 && d > 0) id = 'ascendingChannel';
    else if (u < 0 && d < 0) id = 'descendingChannel';
    else if (u === 0 && d === 0) id = 'rangeChannel';
  }
  if (!id) return null;
  const channel = id.endsWith('Channel');
  const bias: ChartPattern['bias'] =
    id === 'ascendingTriangle' || id === 'fallingWedge' || id === 'ascendingChannel'
      ? 'bullish'
      : id === 'descendingTriangle' || id === 'risingWedge' || id === 'descendingChannel'
        ? 'bearish'
        : 'neutral';
  // The first close outside either line after the last swing.
  let breakout: { index: number; price: number } | null = null;
  let breakDir: 1 | -1 = 1;
  for (let i = lastSwing + 1; i <= ctx.last && !breakout; i++) {
    const close = ctx.bars[i][4];
    if (close > upper(i)) [breakout, breakDir] = [{ index: i, price: upper(i) }, 1];
    else if (close < lower(i)) [breakout, breakDir] = [{ index: i, price: lower(i) }, -1];
  }
  const level = bias === 'bearish' ? lower(lastSwing) : upper(lastSwing);
  const target = breakout
    ? breakout.price + breakDir * startWidth
    : level + (bias === 'bearish' ? -1 : 1) * startWidth;
  const label = ctx.labels[id];
  const draw: PatternDrawing[] = channel
    ? [{ kind: 'channel', label, points: [at(h1), at(h2), at(l1)], stop: null }]
    : [{ kind: 'trianglepattern', label, points: window.map(at), stop: null }];
  if (breakout) draw.push(targetArrow(ctx, breakout, target, span));
  return {
    id,
    name: NAMES[id],
    bias,
    confirmed: !!breakout,
    breakout,
    broke: breakout ? (breakDir > 0 ? 'up' : 'down') : null,
    level,
    height: startWidth,
    target,
    reached: !!breakout && reachedTarget(ctx, breakout.index, target, breakDir),
    swings: [k, k + 1, k + 2, k + 3],
    start: first,
    end: breakout?.index ?? lastSwing,
    draw,
  };
}

/**
 * The chart patterns on the range's swings, the most recent first (reversals before triangles
 * when they end on the same swing), without two that share more than one swing.
 */
export function detectPatterns(
  bars: readonly Bar[],
  swings: readonly Swing[],
  opts: { last: number; barSeconds: number; atr: number; lang: ChartAiLang },
): ChartPattern[] {
  if (!(opts.atr > 0) || swings.length < 3) return [];
  const ctx: Context = {
    bars,
    swings,
    last: opts.last,
    barSeconds: opts.barSeconds,
    atr: opts.atr,
    labels: LABELS[opts.lang],
  };
  const found: ChartPattern[] = [];
  for (let k = 0; k < swings.length; k++) {
    for (const dir of [1, -1] as const) {
      const hs = headShoulders(ctx, k, dir);
      if (hs) found.push(hs);
      for (const tops of [3, 2] as const) {
        const m = multiTop(ctx, k, tops, dir);
        if (m) found.push(m);
      }
    }
    const l = lines(ctx, k);
    if (l) found.push(l);
  }
  const lastSwing = (p: ChartPattern) => p.swings[p.swings.length - 1];
  found.sort((a, b) => lastSwing(b) - lastSwing(a) || PRIORITY[a.id] - PRIORITY[b.id]);
  const kept: ChartPattern[] = [];
  for (const p of found) {
    if (kept.length >= PATTERNS_MAX) break;
    const shared = (q: ChartPattern) => p.swings.filter((i) => q.swings.includes(i)).length;
    if (kept.some((q) => shared(q) > 1)) continue;
    kept.push(p);
  }
  return kept;
}

/** Ready drawings as JSON for the prompt, with prices in the data's decimals. */
export function drawJson(draw: readonly PatternDrawing[], p: (n: number) => string): string {
  return JSON.stringify(draw, (key, value) =>
    key === 'price' && typeof value === 'number' ? Number(p(value)) : value,
  );
}

/** The prompt block of the chart patterns found by code. */
export function patternsBlock(
  list: readonly ChartPattern[],
  bars: readonly Bar[],
  p: (n: number) => string,
  when: (t: number) => string,
): string[] {
  const lines = [
    'CHART PATTERNS FOUND BY CODE (measured on the SWING POINTS with fixed rules: equal tops ' +
      'within a quarter of the height, a head beyond both shoulders, converging or parallel ' +
      'lines with the bars inside them; each has its ready "draw" objects, copy them exactly):',
  ];
  if (!list.length) lines.push('- none (no classic pattern meets the rules in this range)');
  for (const c of list) {
    const line = `${/Channel|Triangle|Wedge/.test(c.id) ? 'pattern line' : 'neckline'}, ${
      c.broke === 'up' ? 'upward' : 'downward'
    }`;
    const reached = c.reached ? '(already reached)' : '(not reached yet)';
    const status = c.breakout
      ? `confirmed: close through the ${line} at ${when(bars[c.breakout.index][0])} @ ` +
        `${p(c.breakout.price)}; measured target ${p(c.target)} ${reached}`
      : `forming (no close beyond its line yet); key level ${p(c.level)}; measured target if ` +
        `it breaks ${p(c.target)}`;
    lines.push(
      `- ${c.name} (${c.bias}) from ${when(bars[c.start][0])} to ${when(bars[c.end][0])}, ` +
        `height ${p(c.height)}; ${status}. Draw: ${drawJson(c.draw, p)}`,
    );
  }
  return lines;
}
