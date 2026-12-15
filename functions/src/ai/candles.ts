import type { Bar, ChartAiLang } from './prompt.js';
import { drawJson, type PatternDrawing } from './patterns.js';
import type { Swing } from './swings.js';

/**
 * Japanese candlestick patterns found by code (Cris, 2026-12-15, "Buscar patrones de velas"):
 * each with its bars, the move before it, whether it sits at a swing and whether the next bar
 * confirmed it, so the model explains real ones instead of reading candles from merged rows.
 */

export type CandleId =
  | 'bullishEngulfing'
  | 'bearishEngulfing'
  | 'hammer'
  | 'hangingMan'
  | 'shootingStar'
  | 'invertedHammer'
  | 'doji'
  | 'bullishHarami'
  | 'bearishHarami'
  | 'piercingLine'
  | 'darkCloudCover'
  | 'morningStar'
  | 'eveningStar'
  | 'threeWhiteSoldiers'
  | 'threeBlackCrows'
  | 'tweezerTop'
  | 'tweezerBottom';

export interface CandlePattern {
  id: CandleId;
  name: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  /** First and last bar of the pattern. */
  start: number;
  end: number;
  /** The move of the 5 closes before it. */
  before: 'up' | 'down' | 'flat';
  /** At (within a bar of) a swing high or low. */
  atSwing: 'high' | 'low' | null;
  /** The next bar closed beyond the pattern in its direction (null: no next bar yet). */
  confirmed: boolean | null;
  draw: PatternDrawing;
}

/** Patterns listed in the prompt at most: those at swings first, then the most recent. */
export const CANDLES_MAX = 12;

const NAMES: Record<CandleId, string> = {
  bullishEngulfing: 'Bullish engulfing',
  bearishEngulfing: 'Bearish engulfing',
  hammer: 'Hammer',
  hangingMan: 'Hanging man',
  shootingStar: 'Shooting star',
  invertedHammer: 'Inverted hammer',
  doji: 'Doji',
  bullishHarami: 'Bullish harami',
  bearishHarami: 'Bearish harami',
  piercingLine: 'Piercing line',
  darkCloudCover: 'Dark cloud cover',
  morningStar: 'Morning star',
  eveningStar: 'Evening star',
  threeWhiteSoldiers: 'Three white soldiers',
  threeBlackCrows: 'Three black crows',
  tweezerTop: 'Tweezer top',
  tweezerBottom: 'Tweezer bottom',
};

const LABELS: Record<ChartAiLang, Record<CandleId, string>> = {
  es: {
    bullishEngulfing: 'Envolvente alcista',
    bearishEngulfing: 'Envolvente bajista',
    hammer: 'Martillo',
    hangingMan: 'Hombre colgado',
    shootingStar: 'Estrella fugaz',
    invertedHammer: 'Martillo invertido',
    doji: 'Doji',
    bullishHarami: 'Harami alcista',
    bearishHarami: 'Harami bajista',
    piercingLine: 'Pauta penetrante',
    darkCloudCover: 'Nube oscura',
    morningStar: 'Estrella de la mañana',
    eveningStar: 'Estrella del atardecer',
    threeWhiteSoldiers: 'Tres soldados blancos',
    threeBlackCrows: 'Tres cuervos negros',
    tweezerTop: 'Techo en pinza',
    tweezerBottom: 'Suelo en pinza',
  },
  en: { ...NAMES },
  pt: {
    bullishEngulfing: 'Engolfo de alta',
    bearishEngulfing: 'Engolfo de baixa',
    hammer: 'Martelo',
    hangingMan: 'Enforcado',
    shootingStar: 'Estrela cadente',
    invertedHammer: 'Martelo invertido',
    doji: 'Doji',
    bullishHarami: 'Harami de alta',
    bearishHarami: 'Harami de baixa',
    piercingLine: 'Linha de penetração',
    darkCloudCover: 'Nuvem negra',
    morningStar: 'Estrela da manhã',
    eveningStar: 'Estrela da noite',
    threeWhiteSoldiers: 'Três soldados brancos',
    threeBlackCrows: 'Três corvos negros',
    tweezerTop: 'Topo em pinça',
    tweezerBottom: 'Fundo em pinça',
  },
};

const BIAS: Record<CandleId, CandlePattern['bias']> = {
  bullishEngulfing: 'bullish',
  bearishEngulfing: 'bearish',
  hammer: 'bullish',
  hangingMan: 'bearish',
  shootingStar: 'bearish',
  invertedHammer: 'bullish',
  doji: 'neutral',
  bullishHarami: 'bullish',
  bearishHarami: 'bearish',
  piercingLine: 'bullish',
  darkCloudCover: 'bearish',
  morningStar: 'bullish',
  eveningStar: 'bearish',
  threeWhiteSoldiers: 'bullish',
  threeBlackCrows: 'bearish',
  tweezerTop: 'bearish',
  tweezerBottom: 'bullish',
};

const open = (b: Bar) => b[1];
const high = (b: Bar) => b[2];
const low = (b: Bar) => b[3];
const close = (b: Bar) => b[4];
const body = (b: Bar) => Math.abs(b[4] - b[1]);
const span = (b: Bar) => b[2] - b[3];
const upper = (b: Bar) => b[2] - Math.max(b[1], b[4]);
const lower = (b: Bar) => Math.min(b[1], b[4]) - b[3];
const green = (b: Bar) => b[4] > b[1];
const red = (b: Bar) => b[4] < b[1];
const mid = (b: Bar) => (b[1] + b[4]) / 2;

/** The patterns that end at bar `i`. */
function at(bars: readonly Bar[], i: number, atr: number, before: 'up' | 'down' | 'flat'): CandleId[] {
  const out: CandleId[] = [];
  const c = bars[i];
  const b = bars[i - 1];
  const a = bars[i - 2];
  const big = (x: Bar) => body(x) >= 0.6 * atr;
  const small = (x: Bar) => body(x) <= 0.3 * span(x);
  if (span(c) >= 0.5 * atr) {
    if (body(c) <= 0.1 * span(c)) out.push('doji');
    else if (lower(c) >= 2 * body(c) && upper(c) <= 0.25 * span(c)) {
      if (before === 'down') out.push('hammer');
      if (before === 'up') out.push('hangingMan');
    } else if (upper(c) >= 2 * body(c) && lower(c) <= 0.25 * span(c)) {
      if (before === 'up') out.push('shootingStar');
      if (before === 'down') out.push('invertedHammer');
    }
  }
  if (b) {
    if (red(b) && green(c) && open(c) <= close(b) && close(c) >= open(b) && body(c) > body(b)) {
      out.push('bullishEngulfing');
    }
    if (green(b) && red(c) && open(c) >= close(b) && close(c) <= open(b) && body(c) > body(b)) {
      out.push('bearishEngulfing');
    }
    const inside = Math.max(open(c), close(c)) <= Math.max(open(b), close(b)) &&
      Math.min(open(c), close(c)) >= Math.min(open(b), close(b));
    if (big(b) && inside && body(c) <= 0.5 * body(b)) {
      if (red(b) && green(c)) out.push('bullishHarami');
      if (green(b) && red(c)) out.push('bearishHarami');
    }
    if (big(b) && red(b) && green(c) && open(c) < close(b) && close(c) > mid(b) && close(c) < open(b)) {
      out.push('piercingLine');
    }
    if (big(b) && green(b) && red(c) && open(c) > close(b) && close(c) < mid(b) && close(c) > open(b)) {
      out.push('darkCloudCover');
    }
    const tweezer = 0.05 * atr;
    if (before === 'up' && Math.abs(high(b) - high(c)) <= tweezer && green(b) && red(c)) {
      out.push('tweezerTop');
    }
    if (before === 'down' && Math.abs(low(b) - low(c)) <= tweezer && red(b) && green(c)) {
      out.push('tweezerBottom');
    }
  }
  if (a && b) {
    if (big(a) && red(a) && small(b) && green(c) && close(c) > mid(a)) out.push('morningStar');
    if (big(a) && green(a) && small(b) && red(c) && close(c) < mid(a)) out.push('eveningStar');
    const strong = (x: Bar) => body(x) >= 0.5 * atr && body(x) >= 0.6 * span(x);
    if ([a, b, c].every((x) => green(x) && strong(x)) && close(b) > close(a) && close(c) > close(b)) {
      out.push('threeWhiteSoldiers');
    }
    if ([a, b, c].every((x) => red(x) && strong(x)) && close(b) < close(a) && close(c) < close(b)) {
      out.push('threeBlackCrows');
    }
  }
  return out;
}

const LENGTH: Partial<Record<CandleId, number>> = {
  bullishEngulfing: 2,
  bearishEngulfing: 2,
  bullishHarami: 2,
  bearishHarami: 2,
  piercingLine: 2,
  darkCloudCover: 2,
  tweezerTop: 2,
  tweezerBottom: 2,
  morningStar: 3,
  eveningStar: 3,
  threeWhiteSoldiers: 3,
  threeBlackCrows: 3,
};

/** The candlestick patterns of `bars[first..last]`, those at swings first, then the newest. */
export function detectCandles(
  bars: readonly Bar[],
  swings: readonly Swing[],
  opts: { first: number; last: number; atr: number; lang: ChartAiLang },
): CandlePattern[] {
  if (!(opts.atr > 0)) return [];
  const found: CandlePattern[] = [];
  for (let i = Math.max(opts.first, 2); i <= opts.last; i++) {
    const past = bars[Math.max(0, i - 6)][4];
    const move = bars[i - 1][4] - past;
    const before = Math.abs(move) < 0.5 * opts.atr ? 'flat' : move > 0 ? 'up' : 'down';
    for (const id of at(bars, i, opts.atr, before)) {
      const start = i - (LENGTH[id] ?? 1) + 1;
      const pattern = bars.slice(start, i + 1);
      const top = Math.max(...pattern.map(high));
      const bottom = Math.min(...pattern.map(low));
      const swing = swings.find((s) => s.index >= start - 1 && s.index <= i + 1);
      const next = bars[i + 1];
      const bias = BIAS[id];
      const confirmed =
        !next || i + 1 > opts.last || bias === 'neutral'
          ? null
          : bias === 'bullish'
            ? close(next) > top
            : close(next) < bottom;
      // A box around the pattern's bars; a one-bar pattern's box takes in its neighbours.
      let [left, right] = [start, i];
      if (left === right) {
        left = Math.max(opts.first, start - 1);
        right = Math.min(opts.last, i + 1);
      }
      found.push({
        id,
        name: NAMES[id],
        bias,
        start,
        end: i,
        before,
        atSwing: swing?.kind ?? null,
        confirmed,
        draw: {
          kind: 'rect',
          label: LABELS[opts.lang][id],
          points: [
            { time: bars[left][0], price: top },
            { time: bars[right][0], price: bottom },
          ],
          stop: null,
        },
      });
    }
  }
  return found
    .sort((a, b) => Number(!!b.atSwing) - Number(!!a.atSwing) || b.end - a.end)
    .slice(0, CANDLES_MAX)
    .sort((a, b) => a.end - b.end);
}

/** The prompt block of the candlestick patterns, with their counts in the whole range. */
export function candlesBlock(
  list: readonly CandlePattern[],
  bars: readonly Bar[],
  p: (n: number) => string,
  when: (t: number) => string,
): string[] {
  const lines = [
    'CANDLESTICK PATTERNS FOUND BY CODE (fixed rules on the real bars, not on merged rows; ' +
      'those at swing points first; each has its ready "draw" object, copy it exactly):',
  ];
  if (!list.length) lines.push('- none');
  for (const c of list) {
    const span = bars.slice(c.start, c.end + 1);
    const top = Math.max(...span.map(high));
    const bottom = Math.min(...span.map(low));
    const times = `${when(bars[c.start][0])}${c.end > c.start ? ` to ${when(bars[c.end][0])}` : ''}`;
    const before = c.before === 'flat' ? 'a flat stretch' : `a move ${c.before}`;
    const confirmed =
      c.confirmed === null
        ? 'no next bar yet to confirm it'
        : c.confirmed
          ? 'confirmed by the next close'
          : 'not confirmed by the next close';
    lines.push(
      `- ${c.name} (${c.bias}) at ${times}: high ${p(top)}, low ${p(bottom)}, close ` +
        `${p(bars[c.end][4])}; after ${before}${c.atSwing ? `, at a swing ${c.atSwing}` : ''}; ` +
        `${confirmed}. Draw: ${drawJson([c.draw], p)}`,
    );
  }
  return lines;
}
