import { HttpsError } from 'firebase-functions/v2/https';
import {
  ANSWER_FORMAT,
  describeDrawing,
  parseDrawings,
  sourcesBlock,
  type AiDrawing,
  type PromptSource,
} from './strategy.js';
import { PIVOT_BARS, rsiDivergences } from './divergence.js';
import { describeMark, parseIndicators, type ChartIndicator } from './indicators.js';
import { rangeSwings, swingLabels } from './swings.js';
import { detectPatterns, patternsBlock } from './patterns.js';
import { detectSmc, smcBlock } from './smc.js';
import { candlesBlock, detectCandles } from './candles.js';
import type { ChartImage } from './providers.js';

/** What the student asks about the range picked on the chart. */
export type ChartAiAction =
  | 'explain'
  | 'events'
  | 'technicals'
  | 'patterns'
  | 'candles'
  | 'drawings'
  | 'plan'
  | 'question';
export type ChartAiLang = 'es' | 'en' | 'pt';
/** One bar: open time (seconds, UTC), open, high, low, close and volume (0 when unknown). */
export type Bar = [number, number, number, number, number, number];

/** The `chartAi` callable's request, as the chart sends it. */
export interface ChartAiRequest {
  action: ChartAiAction;
  /** The student's own question (action `question`), at most QUESTION_MAX characters. */
  question?: string;
  symbol: string;
  /** Length of one bar of the chart's timeframe, in seconds. */
  barSeconds: number;
  lang: ChartAiLang;
  /** First and last bar of the range (open times, seconds). */
  from: number;
  to: number;
  /**
   * The range's bars plus up to HISTORY_MAX bars before it (for the indicators) and up to
   * PIVOT_BARS after it (they confirm the RSI pivots the chart already marks), oldest first.
   */
  bars: Bar[];
  /** The RSI length on the student's chart (14 unless they changed it). */
  rsiLength: number;
  /** The indicators the student has on, as the chart draws them over the range. */
  indicators: ChartIndicator[];
  /** The user's drawings on the chart (for "Revisar mis dibujos", and as context). */
  drawings: AiDrawing[];
  /** A small picture of the chart around the range, for the models that can see it. */
  image?: ChartImage;
}

/** A release of INDAB's own calendar (marketNews) inside the range. */
export interface RangeNews {
  time: number;
  name: string;
  country: string;
  impact: string;
  actual: string | null;
  forecast: string | null;
  previous: string | null;
}

export const QUESTION_MAX = 300;
/** Bars of the range itself the chart may send. */
export const RANGE_MAX = 600;
/** Bars before the range, enough for the 200 EMA. */
export const HISTORY_MAX = 300;
/** Bars after the range: the chart knows an RSI pivot 5 bars later. */
export const AFTER_MAX = PIVOT_BARS;
/** RSI lengths the chart's settings allow. */
export const RSI_LENGTH_MIN = 2;
export const RSI_LENGTH_MAX = 100;
/** Rows of candles written in the prompt; longer ranges are merged into this many. */
export const PROMPT_ROWS = 120;
/** Longest picture of the chart, in base64 characters (about 300 KB; the page sends ~50 KB). */
export const IMAGE_MAX = 400_000;
/**
 * Questions that get the picture: those about the chart's shapes. "¿Cumple mi plan?" reads the
 * rules against the data, so it goes without, to spend less (Cris, 2026-12-15).
 */
export const IMAGE_ACTIONS: readonly ChartAiAction[] = [
  'technicals',
  'patterns',
  'candles',
  'drawings',
  'question',
];
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** The chart's picture from a data URL, or undefined when it is missing, too big or not one. */
export function parseImage(raw: unknown): ChartImage | undefined {
  if (typeof raw !== 'string' || raw.length > IMAGE_MAX + 32) return undefined;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw);
  if (!m || m[2].length > IMAGE_MAX) return undefined;
  const mimeType = IMAGE_TYPES.find((t) => t === m[1]);
  return mimeType ? { mimeType, data: m[2] } : undefined;
}

const ACTIONS: readonly ChartAiAction[] = [
  'explain',
  'events',
  'technicals',
  'patterns',
  'candles',
  'drawings',
  'plan',
  'question',
];
const LANGS: readonly ChartAiLang[] = ['es', 'en', 'pt'];

const invalid = (message: string) => new HttpsError('invalid-argument', message);

/** Checks and cleans the request; throws `invalid-argument` for anything off. */
export function parseRequest(data: unknown): ChartAiRequest {
  const d = (data ?? {}) as Record<string, unknown>;
  const action = d['action'] as ChartAiAction;
  if (!ACTIONS.includes(action)) throw invalid('Unknown action.');
  const lang = LANGS.includes(d['lang'] as ChartAiLang) ? (d['lang'] as ChartAiLang) : 'es';
  const question = typeof d['question'] === 'string' ? d['question'].trim() : '';
  if (action === 'question' && !question) throw invalid('Write a question.');
  if (question.length > QUESTION_MAX) throw invalid('The question is too long.');
  const symbol = typeof d['symbol'] === 'string' ? d['symbol'].trim().slice(0, 24) : '';
  if (!/^[\w./\- ]{1,24}$/.test(symbol)) throw invalid('Unknown symbol.');
  const barSeconds = Number(d['barSeconds']);
  if (!Number.isInteger(barSeconds) || barSeconds < 1 || barSeconds > 31 * 86400) {
    throw invalid('Unknown timeframe.');
  }
  const from = Number(d['from']);
  const to = Number(d['to']);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) throw invalid('Bad range.');
  if (!Array.isArray(d['bars'])) throw invalid('No bars.');
  const bars: Bar[] = [];
  for (const raw of d['bars'] as unknown[]) {
    if (!Array.isArray(raw) || raw.length < 5) throw invalid('Bad bar.');
    const [t, o, h, l, c, v = 0] = raw.map(Number);
    if (![t, o, h, l, c, v].every(Number.isFinite) || h < l) throw invalid('Bad bar.');
    if (bars.length && t <= bars[bars.length - 1][0]) throw invalid('Bars out of order.');
    bars.push([t, o, h, l, c, Math.max(0, v)]);
  }
  // Only the first bars after the range are kept: they confirm RSI pivots at its end.
  const after = bars.findIndex((b) => b[0] > to);
  if (after >= 0) bars.splice(after + AFTER_MAX);
  const drawings = parseDrawings(d['drawings']);
  const inRange = bars.filter((b) => b[0] >= from && b[0] <= to).length;
  if (inRange < 2) throw invalid('Pick at least two bars.');
  if (inRange > RANGE_MAX || bars.length > RANGE_MAX + HISTORY_MAX + AFTER_MAX) {
    throw invalid('The range is too long.');
  }
  const image = IMAGE_ACTIONS.includes(action) ? parseImage(d['image']) : undefined;
  const length = d['rsiLength'] === undefined ? 14 : Number(d['rsiLength']);
  if (!Number.isInteger(length) || length < RSI_LENGTH_MIN || length > RSI_LENGTH_MAX) {
    throw invalid('Unknown RSI length.');
  }
  return {
    action,
    question: action === 'question' ? question : undefined,
    symbol,
    barSeconds,
    lang,
    from,
    to,
    bars,
    rsiLength: length,
    indicators: parseIndicators(d['indicators'], inRange),
    drawings,
    // A picture that can't be read is left out: the question still goes from the data.
    ...(image ? { image } : {}),
  };
}

/** Exponential moving average of the closes, at every bar (NaN until it has `period` bars). */
export function ema(closes: readonly number[], period: number): number[] {
  const out: number[] = [];
  const k = 2 / (period + 1);
  let value = NaN;
  for (let i = 0; i < closes.length; i++) {
    if (i === period - 1) {
      value = closes.slice(0, period).reduce((s, c) => s + c, 0) / period;
    } else if (i >= period) {
      value = closes[i] * k + value * (1 - k);
    }
    out.push(i >= period - 1 ? value : NaN);
  }
  return out;
}

/** Wilder's RSI of the closes, at every bar (NaN until it has `period` changes). */
export function rsi(closes: readonly number[], period = 14): number[] {
  const out: number[] = [NaN];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const up = Math.max(change, 0);
    const down = Math.max(-change, 0);
    if (i <= period) {
      gain += up / period;
      loss += down / period;
    } else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + down) / period;
    }
    out.push(i < period ? NaN : loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  }
  return out;
}

/** Wilder's average true range, at every bar (NaN until it has `period` bars). */
export function atr(bars: readonly Bar[], period = 14): number[] {
  const out: number[] = [];
  let value = NaN;
  let sum = 0;
  bars.forEach((b, i) => {
    const prev = i ? bars[i - 1][4] : b[4];
    const tr = Math.max(b[2] - b[3], Math.abs(b[2] - prev), Math.abs(b[3] - prev));
    if (i < period) {
      sum += tr;
      if (i === period - 1) value = sum / period;
    } else {
      value = (value * (period - 1) + tr) / period;
    }
    out.push(i >= period - 1 ? value : NaN);
  });
  return out;
}

/** Decimals that keep a price readable: 2 for gold or indices, 3 for yen pairs, else 5. */
export function digitsFor(price: number): number {
  const abs = Math.abs(price);
  return abs >= 500 ? 2 : abs >= 20 ? 3 : 5;
}

/** The [first, last] indexes of `length` bars split into at most `rows` groups. */
export function mergeGroups(length: number, rows: number): [number, number][] {
  const size = length > rows ? length / rows : 1;
  const out: [number, number][] = [];
  for (let r = 0; r < Math.min(rows, length); r++) {
    const start = Math.round(r * size);
    const end = Math.round((r + 1) * size) - 1;
    if (end >= start) out.push([start, end]);
  }
  return out;
}

/** Bars merged into at most `rows` (open of the first, high/low of all, close of the last). */
export function mergeBars(bars: readonly Bar[], rows: number): Bar[] {
  if (bars.length <= rows) return bars.slice();
  const out: Bar[] = [];
  for (const [start, end] of mergeGroups(bars.length, rows)) {
    const group = bars.slice(start, end + 1);
    out.push([
      group[0][0],
      group[0][1],
      Math.max(...group.map((b) => b[2])),
      Math.min(...group.map((b) => b[3])),
      group[group.length - 1][4],
      group.reduce((s, b) => s + b[5], 0),
    ]);
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-12-10 14:30 UTC". */
export function utcLabel(seconds: number): string {
  const d = new Date(seconds * 1000);
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`
  );
}

/** "1m", "4h", "1D": the timeframe in the usual trading shorthand. */
export function timeframeLabel(seconds: number): string {
  if (seconds % 604800 === 0) return `${seconds / 604800}W`;
  if (seconds % 86400 === 0) return `${seconds / 86400}D`;
  if (seconds % 3600 === 0) return `${seconds / 3600}h`;
  if (seconds % 60 === 0) return `${seconds / 60}m`;
  return `${seconds}s`;
}

const LANGUAGE: Record<ChartAiLang, string> = {
  es: 'Latin American Spanish',
  en: 'English',
  pt: 'Brazilian Portuguese',
};

const TASKS: Record<Exclude<ChartAiAction, 'question'>, string> = {
  explain:
    'Explain this price move: how the price travelled through the range (phases, impulses, ' +
    'pullbacks, where buyers or sellers took control), how strong it was compared with the bars ' +
    'before it, and what likely drove it according to the data.',
  events:
    'Find the events behind this move. Use ONLY the INDAB calendar releases listed below: say ' +
    'which ones fall in or right before the range, what their figures were against forecast ' +
    'and previous, and how the price reacted around them (bar by bar). If none are listed, say ' +
    'that INDAB’s calendar has no scheduled release in this range and that the move then ' +
    'came from the market itself (technical levels, liquidity, session opens), without ' +
    'inventing any news.',
  technicals:
    'Analyze the technicals in this area: trend and structure (highs and lows), the EMA 100 and ' +
    'EMA 200, the RSI (momentum, overbought/oversold, and the divergences listed below, which ' +
    'are the ones the chart marks), volatility (ATR), volume if given, every indicator the ' +
    'student has on the chart (listed below, as drawn), and the key support and resistance ' +
    'levels with their prices.',
  patterns:
    'Find the chart patterns and smart money concepts in this range. Start from CHART PATTERNS ' +
    'FOUND BY CODE and SMART MONEY CONCEPTS FOUND BY CODE below: they are measured with fixed ' +
    'rules on the real bars, so report them as listed, with their status (confirmed or forming, ' +
    'mitigated or not, filled or open) and exact prices, and draw them by copying their "draw" ' +
    'objects exactly. Cover what is there: classic patterns (head and shoulders, double and ' +
    'triple tops and bottoms, triangles, wedges, channels), market structure (BOS and CHoCH, and ' +
    'where the structure points now), order blocks, fair value gaps, liquidity sweeps and resting ' +
    'liquidity, supply and demand zones, AMD (accumulation, manipulation, distribution, with the ' +
    'sessions when given) and Wyckoff. You may add a classic pattern the code did not list (a ' +
    'flag, a pennant, a harmonic ABCD or XABCD) only when it is clearly there on the SWING POINTS, ' +
    'and then say that it is your own reading. Never contradict or move the code\'s findings. ' +
    'Give a measured target as what the pattern projects, never as a promise. Most important ' +
    'first; draw at most 8 items: patterns first, then unmitigated order blocks, open gaps and ' +
    'the latest structure break. If the code found nothing and nothing is clear, say so plainly ' +
    'and draw nothing: never force one.',
  candles:
    'Find the Japanese candlestick patterns in this range. Use only CANDLESTICK PATTERNS FOUND BY ' +
    'CODE below (measured on the real bars). For the meaningful ones (at a swing point, at a ' +
    'level, order block, gap or zone listed below, or confirmed by the next close) say in "text" ' +
    'the name, when, what it means where it formed (the move before it and the level it sits ' +
    'at) and whether the next close confirmed it. A candle pattern alone is weak evidence: say ' +
    'how much weight it carries here. Draw them by copying their "draw" objects exactly, at most ' +
    '8, the most meaningful first. If none is listed, say so plainly and draw nothing.',
  drawings:
    'Review the student’s drawings listed below: for each one say whether it is well placed on ' +
    'these bars ("ok"), roughly right ("warn") or wrong ("bad"), and why. Check that a ' +
    'Fibonacci runs from the wick of one swing to the wick of the other (the real high and low), ' +
    'that a fair value gap spans exactly from the high of candle 1 to the low of candle 3 (or the ' +
    'reverse for a bearish one), that an order block is the last opposite candle before the ' +
    'impulse, that levels sit on real highs, lows or reactions, and that positions respect the ' +
    'student’s risk rules. When a drawing has the student’s label, check it is what the label ' +
    'says (a rectangle labelled "OB" against the order block rules, and so on), and refer to it ' +
    'by that label. Apply the student’s strategy sources when they say how to draw. Give ' +
    'the corrected points in "fix" for the ones that are off. In "text" give a one-line overall ' +
    'summary. If no drawings are listed, say that the range has none and to pick a range with ' +
    'them.',
  plan:
    'Check whether the setup at the end of this range meets the student’s plan: go through the ' +
    'rules of their strategy sources that apply now and fill "checklist" and "verdict". Use the ' +
    'student’s drawings (a long/short position is the trade they are planning). If there are no ' +
    'sources, check the usual INDAB basics (trend, level, confirmation, risk/reward of at least ' +
    '1:2) and say in "text" that they can add their plan in "Mi estrategia".',
};

/** The system instruction: who the model is and the rules of every answer. */
export function systemPrompt(req: Pick<ChartAiRequest, 'lang'>): string {
  return [
    'You are the trading tutor of INDAB Academy, a trading school. A student selected a range ' +
      'of bars on a price chart and asks about it.',
    `Always answer in ${LANGUAGE[req.lang]}.`,
    'Base the answer only on the data in the message: bars, indicator values and the listed ' +
      'INDAB calendar releases. Never invent news, figures, events or prices. If the data does ' +
      'not explain something, say so plainly.',
    'This is education, not financial advice: do not tell the student to buy or sell, and do ' +
      'not promise where the price will go next.',
    'Quote prices with the same decimals as the data. Keep "text" under 220 words: a one-line ' +
      'summary first, then short bullet points. Plain text; **bold** is allowed, no tables, no ' +
      'headings.',
    'When the student has strategy sources, follow them over general trading advice and cite ' +
      'them. Times in the data are UTC; drawings and suggestions use unix seconds of bars.',
    ANSWER_FORMAT,
    'If the question is not about trading or this chart, answer in one sentence that you can ' +
      'only help with this chart.',
  ].join('\n');
}

/** The user message: the task, the range summary, indicators, merged candles and news. */
export function userPrompt(
  req: ChartAiRequest,
  news: readonly RangeNews[],
  sources: readonly PromptSource[] = [],
): string {
  const bars = req.bars;
  const first = bars.findIndex((b) => b[0] >= req.from);
  const range = bars.filter((b) => b[0] >= req.from && b[0] <= req.to);
  const last = first + range.length - 1;
  const closes = bars.map((b) => b[4]);
  const digits = digitsFor(range[0][4]);
  const p = (n: number) => (Number.isFinite(n) ? n.toFixed(digits) : 'n/a');
  const when = utcLabel;
  const ema100 = ema(closes, 100);
  const ema200 = ema(closes, 200);
  const rsiN = rsi(closes, req.rsiLength);
  const rsiLabel = `RSI${req.rsiLength}`;
  const rsiText = (i: number) => (Number.isFinite(rsiN[i]) ? rsiN[i].toFixed(1) : 'n/a');
  const atr14 = atr(bars);
  const open = range[0][1];
  const close = range[range.length - 1][4];
  const high = range.reduce((m, b) => (b[2] > m[2] ? b : m));
  const low = range.reduce((m, b) => (b[3] < m[3] ? b : m));
  const change = close - open;
  const volume = (list: readonly Bar[]) =>
    list.length ? list.reduce((s, b) => s + b[5], 0) / list.length : 0;
  const before = bars.slice(Math.max(0, first - range.length), first);
  const hasVolume = range.some((b) => b[5] > 0);
  const biggest = [...range]
    .sort((a, b) => Math.abs(b[4] - b[1]) - Math.abs(a[4] - a[1]))
    .slice(0, 3)
    .map((b) => `${when(b[0])} ${b[4] >= b[1] ? 'up' : 'down'} ${p(Math.abs(b[4] - b[1]))}`);
  const at = (i: number) =>
    `close ${p(closes[i])}, EMA100 ${p(ema100[i])}, EMA200 ${p(ema200[i])}, ` +
    `${rsiLabel} ${rsiText(i)}, ATR14 ${p(atr14[i])}`;
  // The chart's "Bull" and "Bear" marks whose second pivot falls in the range.
  const divergences = rsiDivergences(
    bars.map((b) => ({ low: b[3], high: b[2] })),
    rsiN,
  ).filter((d) => d.to >= first && d.to <= last);
  const divergence = ({ kind, from, to }: (typeof divergences)[number]) =>
    kind === 'bull'
      ? `- Bullish ("Bull") at ${when(bars[to][0])}: price low ${p(bars[to][3])} below the low ` +
        `${p(bars[from][3])} of ${when(bars[from][0])}, while the RSI made a higher low ` +
        `(${rsiText(to)} against ${rsiText(from)}).`
      : `- Bearish ("Bear") at ${when(bars[to][0])}: price high ${p(bars[to][2])} above the high ` +
        `${p(bars[from][2])} of ${when(bars[from][0])}, while the RSI made a lower high ` +
        `(${rsiText(to)} against ${rsiText(from)}).`;
  // Swing highs and lows on exact bars, for structure and for the points of chart patterns.
  const swings = rangeSwings(bars, first, last);
  const scale = atr14[last] || (high[2] - low[3]) / 10;
  const labels = swingLabels(swings, scale * 0.1);
  // Patterns, smart money concepts and candles measured by code, which the model reports.
  const patterns = detectPatterns(bars, swings, {
    last,
    barSeconds: req.barSeconds,
    atr: scale,
    lang: req.lang,
  });
  const smc = detectSmc(bars, swings, { first, last, atr: scale });
  const candles = detectCandles(bars, swings, { first, last, atr: scale, lang: req.lang });
  const groups = mergeGroups(range.length, PROMPT_ROWS);
  // The student's own indicators: their lines become columns of the bar rows, the rest a list.
  const ownRsi = req.indicators.some((i) => i.kind === 'rsi');
  const columns = req.indicators.flatMap((i) =>
    i.lines.map((line) => ({ name: line.name, values: line.values, price: i.pane === 'price' })),
  );
  const value = (v: number | null, price: boolean) =>
    v === null ? 'n/a' : price ? p(v) : String(Number(v.toPrecision(4)));
  const header = [
    'unix time = UTC time',
    'open',
    'high',
    'low',
    'close',
    ...(ownRsi ? [] : [`${rsiLabel} at the close`]),
    ...columns.map((c) => c.name),
    ...(hasVolume ? ['volume'] : []),
  ].join(', ');
  const indicatorLine = (i: ChartIndicator) => {
    const lines = i.lines.length
      ? ` (lines in the bar rows: ${i.lines.map((l) => l.name).join(', ')})`
      : '';
    const tail = i.marks.length ? ':' : i.lines.length ? '' : ': nothing drawn in this range';
    return `- ${i.name}${lines}${tail}`;
  };
  const indicatorLines = req.indicators.length
    ? req.indicators.flatMap((i) => [
        indicatorLine(i),
        ...i.marks.map((m) => `  - ${describeMark(m, p, when)}`),
      ])
    : ['- none'];

  const task =
    req.action === 'question'
      ? `Answer the student's question about this range: "${req.question}"`
      : TASKS[req.action];
  // Each ready question gets the blocks it reads: candles don't need the chart patterns, nor
  // chart patterns the candles, and every block left out is tokens saved (Cris, 2026-12-15).
  const wants = (block: 'patterns' | 'candles') =>
    req.action === block || !['patterns', 'candles'].includes(req.action);
  const lines = [
    `TASK: ${task}`,
    ...(req.image
      ? [
          'A picture of the student’s chart is attached (candles and indicators around the ' +
            'range; their drawings are listed below). Use it to see the shapes and what the data ' +
            'alone may miss; ' +
            'take every price and time from the data below, never from the picture.',
        ]
      : []),
    '',
    `Symbol: ${req.symbol}. Timeframe: ${timeframeLabel(req.barSeconds)}. Broker chart (cTrader).`,
    `Range: ${when(range[0][0])} to ${when(range[range.length - 1][0])} (${range.length} bars).`,
    `Open ${p(open)}, close ${p(close)}, change ${change >= 0 ? '+' : ''}${p(change)} (${(
      (change / open) *
      100
    ).toFixed(2)}%).`,
    `High ${p(high[2])} at ${when(high[0])}; low ${p(low[3])} at ${when(low[0])}.`,
    `Largest bodies: ${biggest.join('; ')}.`,
    hasVolume
      ? `Average volume per bar: ${volume(range).toFixed(0)} in the range, ${volume(before).toFixed(
          0,
        )} in the ${before.length} bars before it.`
      : 'Volume: not available.',
    `At the range start: ${at(first)}.`,
    `At the range end: ${at(last)}.`,
    '',
    `${rsiLabel} divergences the student's chart marks (regular, as TradingView's RSI ` +
      '"Calculate divergence": RSI pivots 5 bars each side, 6 to 61 bars apart). Report these ' +
      'and only these as divergences; none means the chart marks none in the range:',
    ...(divergences.length ? divergences.map(divergence) : ['- none']),
    '',
    'SWING POINTS of the range (pivot highs and lows on exact bars, oldest first; HH higher ' +
      'high, LH lower high, HL higher low, LL lower low, EQH/EQL about equal). Chart patterns ' +
      'and levels go on these:',
    ...(swings.length
      ? swings.map(
          (s, i) =>
            `- ${labels[i]} ${s.kind} ${s.time} = ${when(s.time)} @ ${p(s.price)}`,
        )
      : ['- none (too few bars)']),
    '',
    ...(wants('patterns')
      ? [
          ...patternsBlock(patterns, bars, p, when),
          '',
          ...smcBlock(smc, bars, req.barSeconds, p, when, req.lang),
          '',
        ]
      : []),
    ...(wants('candles') ? [...candlesBlock(candles, bars, p, when), ''] : []),
    'INDAB calendar releases (only these; none means none scheduled):',
    ...(news.length
      ? news.map(
          (n) =>
            `- ${when(n.time)}: ${n.country} ${n.name} (impact ${n.impact}); actual ${
              n.actual ?? 'n/a'
            }, forecast ${n.forecast ?? 'n/a'}, previous ${n.previous ?? 'n/a'}`,
        )
      : ['- none']),
    '',
    'Indicators the student has on the chart, with their settings, as the chart draws them ' +
      'over the range (values at each row are at its last bar):',
    ...indicatorLines,
    '',
    `Bars of the range${range.length > PROMPT_ROWS ? ` merged into ${PROMPT_ROWS} rows` : ''} ` +
      `(${header}):`,
    ...mergeBars(range, PROMPT_ROWS).map((b, r) => {
      const end = groups[r][1];
      return [
        `${b[0]} = ${when(b[0])}`,
        p(b[1]),
        p(b[2]),
        p(b[3]),
        p(b[4]),
        ...(ownRsi ? [] : [rsiText(first + end)]),
        ...columns.map((c) => value(c.values[end], c.price)),
        ...(hasVolume ? [b[5].toFixed(0)] : []),
      ].join(', ');
    }),
    '',
    'Bar times as unix seconds (first and last of the range): ' +
      `${range[0][0]} and ${range[range.length - 1][0]}; one bar is ${req.barSeconds} s.`,
    '',
    'The student’s drawings on the chart:',
    ...(req.drawings.length ? req.drawings.map((d) => describeDrawing(d, p, when)) : ['- none']),
    ...sourcesBlock(sources),
  ];
  return lines.join('\n');
}
