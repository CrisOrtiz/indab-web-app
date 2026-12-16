import { Candle } from '../../core/models/practice';
import { prism, prismOptions } from './prism';

/** One value of an indicator, at a candle's time (seconds). */
export interface IndicatorPoint {
  time: number;
  value: number;
}

/** A point of a plot: no value leaves a gap (a SuperTrend line on the other side); its own color. */
export interface PlotPoint {
  time: number;
  value?: number;
  color?: string;
}

export type IndicatorKind =
  | 'ema'
  | 'rsi'
  | 'volume'
  | 'bollinger'
  | 'macd'
  | 'stochastic'
  | 'atr'
  | 'supertrend'
  | 'vwap'
  | 'sessions'
  | 'pivots'
  | 'fvg'
  | 'structure'
  | 'levels'
  | 'orderblocks'
  | 'liquidity'
  | 'adx'
  | 'premium'
  | 'smc'
  | 'prism';

/** Indicators drawn as boxes, levels and words over the candles (`ChartOverlay`), not as series. */
export const OVERLAY_KINDS: readonly IndicatorKind[] = [
  'sessions',
  'pivots',
  'fvg',
  'structure',
  'levels',
  'orderblocks',
  'liquidity',
  'premium',
  'smc',
];

/**
 * A setting of the "Inputs" tab: a number (length, multiplier), a switch, or a time of day
 * (minutes since midnight, shown as a clock).
 */
export interface IndicatorInput {
  key: string;
  type: 'number' | 'bool' | 'time';
  value: number | boolean;
  min?: number;
  max?: number;
  step?: number;
}

/** A line (or the histogram's bars) of the "Style" tab: its color, and width for lines. */
export interface IndicatorPlot {
  key: string;
  color: string;
  /** Line width in px; histograms have none. */
  width?: number;
  /** Solid, dashed or dotted, for lines that offer it in the "Style" tab. */
  style?: LineStyle;
}

/** How a line is drawn, as TradingView's style picker offers it. */
export type LineStyle = 'solid' | 'dashed' | 'dotted';
export const LINE_STYLES: LineStyle[] = ['solid', 'dashed', 'dotted'];

export interface Indicator {
  id: string;
  kind: IndicatorKind;
  /** On the candles, or in a pane of its own under them, as in TradingView. */
  pane: 'price' | 'own';
  /** The menu's swatch. */
  color: string;
  inputs: IndicatorInput[];
  plots: IndicatorPlot[];
}

/** What a user changed of an indicator in its settings dialog, kept for their next sessions. */
export interface IndicatorConfig {
  inputs: Record<string, number | boolean>;
  colors: Record<string, string>;
  widths: Record<string, number>;
  /** Line styles, only for indicators whose lines offer one. */
  styles?: Record<string, LineStyle>;
  /** Timeframes (bar seconds) it is hidden on: TradingView's "Visibility" tab. */
  hidden: number[];
  /**
   * Whether the chart writes what it is next to it ("EMA 20" at the end of its line, a pane's
   * name at its top left, the words of the ICT boxes and levels), as drawings carry their label
   * (Cris, 2026-12-15). On unless switched off in its settings.
   */
  label: boolean;
  /**
   * Whether its last value shows on the price scale, as TradingView's "Values on price scale"
   * (Alejandro Peredo via Cris, 2026-12-16): on for a pane of its own, off on the candles.
   */
  values: boolean;
}

/** Whether `indicator` has a value to show on the price scale (not volume or the shapes). */
export function hasScaleValue(indicator: Indicator): boolean {
  return indicator.kind !== 'volume' && !OVERLAY_KINDS.includes(indicator.kind);
}

const length = (value: number, max = 500): IndicatorInput => ({
  key: 'length',
  type: 'number',
  value,
  min: 1,
  max,
  step: 1,
});
const whole = (key: string, value: number, max = 500): IndicatorInput => ({
  ...length(value, max),
  key,
});
const multiplier = (key: string, value: number): IndicatorInput => ({
  key,
  type: 'number',
  value,
  min: 0.1,
  max: 20,
  step: 0.1,
});
const toggle = (key: string, value: boolean): IndicatorInput => ({ key, type: 'bool', value });
/** A time of day in minutes (0 to 23:55, in steps of 5 minutes). */
const clock = (key: string, hours: number): IndicatorInput => ({
  key,
  type: 'time',
  value: hours * 60,
  min: 0,
  max: 1435,
  step: 5,
});

/** A Fibonacci level: whether it is drawn, and its ratio of the current structure. */
const fib = (n: number, ratio: number): IndicatorInput[] => [
  toggle(`fib${n}`, true),
  { key: `fib${n}Level`, type: 'number', value: ratio, min: 0, max: 1, step: 0.001 },
];

/** TradingView's colors for the lines it draws by default. */
const BLUE = '#2962ff';
const ORANGE = '#ff6d00';
const GREEN = '#089981';
const RED = '#f23645';

/**
 * The indicators students can switch on. Cris trades with the EMA 100 and 200 (2026-10-26),
 * the RSI 14 with its smoothing and divergences, and volume; on 2026-11-06 Cris added the
 * classics with TradingView's default settings: Bollinger Bands, MACD, Stochastic, ATR,
 * SuperTrend and VWAP; on 2026-12-11 the EMA 20 and 50 and INDAB's own ICT tools: sessions
 * (killzones), pivot points, fair value gaps and market structure (`smart-money.ts`), then
 * previous day/week/month highs and lows, order blocks and liquidity (equal highs/lows, sweeps);
 * on 2026-12-15 the ADX with its DMI and the last leg's premium/discount with its OTE. Every one
 * can be set up from its settings dialog (`IndicatorConfig`). Volume is drawn as bars at the foot of the candles, in their colors.
 */
export const INDICATORS: Indicator[] = [
  {
    id: 'ema20',
    kind: 'ema',
    pane: 'price',
    color: '#00bcd4',
    inputs: [length(20)],
    plots: [{ key: 'ema', color: '#00bcd4', width: 1 }],
  },
  {
    id: 'ema50',
    kind: 'ema',
    pane: 'price',
    color: '#e91e63',
    inputs: [length(50)],
    plots: [{ key: 'ema', color: '#e91e63', width: 2 }],
  },
  {
    id: 'ema100',
    kind: 'ema',
    pane: 'price',
    color: '#ff9800',
    inputs: [length(100)],
    plots: [{ key: 'ema', color: '#ff9800', width: 2 }],
  },
  {
    id: 'ema200',
    kind: 'ema',
    pane: 'price',
    color: BLUE,
    inputs: [length(200)],
    plots: [{ key: 'ema', color: BLUE, width: 2 }],
  },
  {
    id: 'rsi14',
    kind: 'rsi',
    pane: 'own',
    color: '#7e57c2',
    inputs: [length(14, 100), whole('smoothing', 14, 100), toggle('divergences', true)],
    plots: [
      { key: 'rsi', color: '#7e57c2', width: 1 },
      { key: 'smoothing', color: '#fdd835', width: 1 },
    ],
  },
  { id: 'volume', kind: 'volume', pane: 'price', color: '#787b86', inputs: [], plots: [] },
  {
    id: 'bollinger',
    kind: 'bollinger',
    pane: 'price',
    color: ORANGE,
    inputs: [length(20), multiplier('mult', 2)],
    plots: [
      { key: 'basis', color: ORANGE, width: 1 },
      { key: 'upper', color: BLUE, width: 1 },
      { key: 'lower', color: BLUE, width: 1 },
    ],
  },
  {
    id: 'macd',
    kind: 'macd',
    pane: 'own',
    color: BLUE,
    inputs: [whole('fast', 12), whole('slow', 26), whole('signal', 9)],
    plots: [
      { key: 'macd', color: BLUE, width: 1 },
      { key: 'signal', color: ORANGE, width: 1 },
      { key: 'rising', color: '#26a69a' },
      { key: 'falling', color: '#ef5350' },
    ],
  },
  {
    id: 'stochastic',
    kind: 'stochastic',
    pane: 'own',
    color: BLUE,
    inputs: [whole('kLength', 14, 100), whole('kSmoothing', 1, 100), whole('dSmoothing', 3, 100)],
    plots: [
      { key: 'k', color: BLUE, width: 1 },
      { key: 'd', color: ORANGE, width: 1 },
    ],
  },
  {
    id: 'atr',
    kind: 'atr',
    pane: 'own',
    color: '#b71c1c',
    inputs: [length(14, 100)],
    plots: [{ key: 'atr', color: '#b71c1c', width: 1 }],
  },
  {
    // Trend or range before an entry (Cris, 2026-12-15), TradingView's colors and defaults.
    id: 'adx',
    kind: 'adx',
    pane: 'own',
    color: '#f50057',
    inputs: [length(14, 100), whole('adxSmoothing', 14, 100)],
    plots: [
      { key: 'adx', color: '#f50057', width: 2 },
      { key: 'plus', color: BLUE, width: 1 },
      { key: 'minus', color: ORANGE, width: 1 },
    ],
  },
  {
    id: 'supertrend',
    kind: 'supertrend',
    pane: 'price',
    color: GREEN,
    inputs: [whole('atrLength', 10, 100), multiplier('factor', 3), toggle('signals', true)],
    plots: [
      // One line in two colors: its width is the uptrend's.
      { key: 'up', color: GREEN, width: 2 },
      { key: 'down', color: RED },
    ],
  },
  {
    // INDAB's PRISM (Cris, 2026-12-16, after TradingView's "PRISM [JOAT]", his settings as the
    // defaults): an ATR trail that widens with volatility, graded signals, SL and 3 targets and a
    // dashboard. Maths in `prism.ts`; the chart draws its extras with `PrismPrimitive`.
    id: 'prism',
    kind: 'prism',
    pane: 'price',
    color: '#10b981',
    inputs: [
      whole('atrLength', 12, 100),
      multiplier('baseMult', 3),
      { key: 'refraction', type: 'number', value: 0.35, min: 0, max: 1, step: 0.05 },
      whole('rankWindow', 200, 500),
      toggle('grading', true),
      whole('momentumLength', 12, 100),
      whole('volumeLength', 20, 100),
      whole('checksRequired', 2, 3),
      toggle('signals', true),
      toggle('triangles', true),
      toggle('gradeLine', true),
      toggle('trail', true),
      toggle('glow', true),
      toggle('levels', true),
      toggle('slAtr', true),
      whole('slAtrLength', 14, 100),
      multiplier('slAtrMult', 1.5),
      { key: 'slPercent', type: 'number', value: 1, min: 0.1, max: 10, step: 0.1 },
      multiplier('tp1', 1),
      multiplier('tp2', 2),
      multiplier('tp3', 3),
      toggle('showSl', true),
      toggle('showTp1', true),
      toggle('showTp2', true),
      toggle('showTp3', true),
      toggle('dashboard', true),
    ],
    plots: [
      // One line in two colors, as SuperTrend: its width is the uptrend's.
      { key: 'bull', color: '#10b981', width: 2 },
      { key: 'bear', color: '#673ab7' },
      { key: 'tp', color: '#10b981' },
      { key: 'sl', color: '#673ab7' },
    ],
  },
  {
    id: 'vwap',
    kind: 'vwap',
    pane: 'price',
    color: BLUE,
    inputs: [],
    plots: [{ key: 'vwap', color: BLUE, width: 2 }],
  },
  // INDAB's own ICT tools (Cris, 2026-12-11), computed in `smart-money.ts`.
  {
    id: 'sessions',
    kind: 'sessions',
    pane: 'price',
    color: '#9c27b0',
    // Killzones in New York time (`KILLZONES`), each with its switch.
    inputs: [
      toggle('asia', true),
      clock('asiaStart', 20),
      clock('asiaEnd', 0),
      toggle('london', true),
      clock('londonStart', 2),
      clock('londonEnd', 5),
      toggle('newYork', true),
      clock('newYorkStart', 7),
      clock('newYorkEnd', 10),
    ],
    plots: [
      { key: 'asia', color: '#9c27b0' },
      { key: 'london', color: BLUE },
      { key: 'newYork', color: ORANGE },
    ],
  },
  {
    id: 'pivots',
    kind: 'pivots',
    pane: 'price',
    color: '#ff9800',
    inputs: [whole('days', 3, 30), toggle('prices', true)],
    plots: [
      { key: 'pivot', color: '#ff9800', width: 1 },
      { key: 'resistance', color: RED, width: 1 },
      { key: 'support', color: GREEN, width: 1 },
    ],
  },
  {
    id: 'fvg',
    kind: 'fvg',
    pane: 'price',
    color: GREEN,
    inputs: [
      { key: 'minSize', type: 'number', value: 0, min: 0, max: 5, step: 0.05 },
      whole('maxGaps', 10, 50),
      toggle('showFilled', false),
    ],
    plots: [
      { key: 'bull', color: GREEN },
      { key: 'bear', color: RED },
    ],
  },
  {
    id: 'structure',
    kind: 'structure',
    pane: 'price',
    color: '#787b86',
    inputs: [whole('swingLength', 5, 50), toggle('swings', true), toggle('breaks', true)],
    plots: [
      { key: 'bull', color: GREEN, width: 1 },
      { key: 'bear', color: RED, width: 1 },
    ],
  },
  {
    id: 'prevLevels',
    kind: 'levels',
    pane: 'price',
    color: BLUE,
    inputs: [
      toggle('day', true),
      toggle('week', true),
      toggle('month', false),
      toggle('prices', true),
    ],
    plots: [
      { key: 'day', color: BLUE, width: 1 },
      { key: 'week', color: ORANGE, width: 1 },
      { key: 'month', color: '#9c27b0', width: 1 },
    ],
  },
  {
    id: 'orderBlocks',
    kind: 'orderblocks',
    pane: 'price',
    color: '#26a69a',
    inputs: [whole('swingLength', 5, 50), whole('maxBlocks', 5, 30), toggle('showBroken', false)],
    plots: [
      { key: 'bull', color: GREEN },
      { key: 'bear', color: RED },
    ],
  },
  {
    id: 'liquidity',
    kind: 'liquidity',
    pane: 'price',
    color: '#ef5350',
    inputs: [
      whole('swingLength', 5, 50),
      { key: 'tolerance', type: 'number', value: 0.1, min: 0, max: 2, step: 0.05 },
      toggle('equals', true),
      toggle('sweeps', true),
    ],
    plots: [
      { key: 'highs', color: RED, width: 1 },
      { key: 'lows', color: GREEN, width: 1 },
    ],
  },
  {
    // The last leg's premium and discount halves and its OTE (Cris, 2026-12-15).
    id: 'premiumDiscount',
    kind: 'premium',
    pane: 'price',
    color: '#ff9800',
    inputs: [whole('swingLength', 5, 50), toggle('ote', true), toggle('prices', true)],
    plots: [
      { key: 'premium', color: RED },
      { key: 'discount', color: GREEN },
      { key: 'equilibrium', color: '#787b86', width: 1 },
      { key: 'ote', color: '#ff9800' },
    ],
  },
  {
    // Like TradingView's "SMC Structures and FVG", with its defaults (Cris, 2026-12-16):
    // BOS and CHoCH, the current structure with its Fibonacci levels, and open FVGs.
    id: 'smcStructures',
    kind: 'smc',
    pane: 'price',
    color: '#ffeb3b',
    inputs: [
      whole('swingLength', 3, 50),
      toggle('body', true),
      toggle('breaks', true),
      whole('maxBreaks', 10, 50),
      toggle('structureRange', true),
      toggle('gaps', true),
      whole('maxGaps', 5, 50),
      toggle('reduceMitigated', false),
      ...fib(1, 0.786),
      ...fib(2, 0.705),
      ...fib(3, 0.618),
      ...fib(4, 0.5),
      ...fib(5, 0.382),
    ],
    plots: [
      { key: 'bosBull', color: '#b2b5be', width: 1, style: 'solid' },
      { key: 'bosBear', color: '#b2b5be', width: 1, style: 'solid' },
      { key: 'chochBull', color: '#ffeb3b', width: 1, style: 'solid' },
      { key: 'chochBear', color: '#ffeb3b', width: 1, style: 'solid' },
      { key: 'structure', color: BLUE, width: 1, style: 'solid' },
      { key: 'fvgBull', color: GREEN },
      { key: 'fvgBear', color: RED },
      { key: 'mitigated', color: '#787b86' },
      { key: 'fib1', color: '#64b5f6', width: 1, style: 'solid' },
      { key: 'fib2', color: RED, width: 1, style: 'solid' },
      { key: 'fib3', color: GREEN, width: 1, style: 'solid' },
      { key: 'fib4', color: '#4caf50', width: 1, style: 'solid' },
      { key: 'fib5', color: '#81c784', width: 1, style: 'solid' },
    ],
  },
];

/**
 * Indicators shown until a student picks their own (Cris, 2026-10-30: RSI on, EMAs off); after
 * that their choice is kept for their next sessions (`ChartSettingsService`).
 */
export const DEFAULT_INDICATORS = ['rsi14'];

/** Sections of the indicators window, as TradingView sorts its built-in ones. */
export type IndicatorCategory = 'trend' | 'oscillators' | 'volatility' | 'volume' | 'smc';
export const INDICATOR_CATEGORIES: IndicatorCategory[] = [
  'trend',
  'oscillators',
  'volatility',
  'volume',
  'smc',
];
/** The section of each kind of indicator. */
export const INDICATOR_CATEGORY: Record<IndicatorKind, IndicatorCategory> = {
  ema: 'trend',
  supertrend: 'trend',
  rsi: 'oscillators',
  macd: 'oscillators',
  stochastic: 'oscillators',
  bollinger: 'volatility',
  atr: 'volatility',
  volume: 'volume',
  vwap: 'volume',
  pivots: 'smc',
  sessions: 'smc',
  fvg: 'smc',
  structure: 'smc',
  levels: 'smc',
  orderblocks: 'smc',
  liquidity: 'smc',
  adx: 'trend',
  premium: 'smc',
  smc: 'smc',
  prism: 'trend',
};

/** Timeframes (bar seconds) of the "Visibility" tab, as the practice offers them. */
export const VISIBILITY_TIMEFRAMES = [
  { seconds: 60, label: '1m' },
  { seconds: 180, label: '3m' },
  { seconds: 300, label: '5m' },
  { seconds: 900, label: '15m' },
  { seconds: 3600, label: '1h' },
  { seconds: 14400, label: '4h' },
];

/** Line widths offered in the "Style" tab. */
export const LINE_WIDTHS = [1, 2, 3, 4];

export function findIndicator(id: string): Indicator | undefined {
  return INDICATORS.find((indicator) => indicator.id === id);
}

/** Whether `ids` only names known indicators, as a saved choice must. */
export function knownIndicators(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every((id) => typeof id === 'string' && !!findIndicator(id));
}

/** An indicator as it comes, before the user changes anything. */
export function defaultConfig(indicator: Indicator): IndicatorConfig {
  const styled = indicator.plots.filter((plot) => plot.style);
  return {
    inputs: Object.fromEntries(indicator.inputs.map((input) => [input.key, input.value])),
    colors: Object.fromEntries(indicator.plots.map((plot) => [plot.key, plot.color])),
    widths: Object.fromEntries(
      indicator.plots.filter((plot) => plot.width).map((plot) => [plot.key, plot.width!]),
    ),
    ...(styled.length
      ? { styles: Object.fromEntries(styled.map((plot) => [plot.key, plot.style!])) }
      : {}),
    hidden: [],
    label: true,
    values: indicator.pane === 'own' && hasScaleValue(indicator),
  };
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A number of an input, rounded to its step and kept inside its bounds. */
export function clampInput(input: IndicatorInput, value: number): number {
  const step = input.step ?? 1;
  const rounded = Math.round(value / step) * step;
  const decimals = step < 1 ? (String(step).split('.')[1]?.length ?? 2) : 0;
  const fixed = Number(rounded.toFixed(decimals));
  return Math.min(input.max ?? Infinity, Math.max(input.min ?? -Infinity, fixed));
}

/**
 * A saved (or edited) setup of `indicator`, made safe: every input, color and width it has,
 * the defaults where `saved` lacks one or has one that does not fit.
 */
export function readConfig(indicator: Indicator, saved: unknown): IndicatorConfig {
  const config = defaultConfig(indicator);
  if (!saved || typeof saved !== 'object') {
    return config;
  }
  const value = saved as Partial<Record<keyof IndicatorConfig, unknown>>;
  const record = (field: unknown) =>
    field && typeof field === 'object' ? (field as Record<string, unknown>) : {};
  const inputs = record(value.inputs);
  for (const input of indicator.inputs) {
    const given = inputs[input.key];
    if (input.type === 'bool' && typeof given === 'boolean') {
      config.inputs[input.key] = given;
    } else if (input.type !== 'bool' && typeof given === 'number' && Number.isFinite(given)) {
      config.inputs[input.key] = clampInput(input, given);
    }
  }
  const colors = record(value.colors);
  const widths = record(value.widths);
  const styles = record(value.styles);
  for (const plot of indicator.plots) {
    const color = colors[plot.key];
    if (typeof color === 'string' && HEX.test(color)) {
      config.colors[plot.key] = color.toLowerCase();
    }
    const width = widths[plot.key];
    if (plot.width && typeof width === 'number' && LINE_WIDTHS.includes(width)) {
      config.widths[plot.key] = width;
    }
    const style = styles[plot.key];
    if (plot.style && config.styles && LINE_STYLES.includes(style as LineStyle)) {
      config.styles[plot.key] = style as LineStyle;
    }
  }
  if (Array.isArray(value.hidden)) {
    config.hidden = VISIBILITY_TIMEFRAMES.map((t) => t.seconds).filter((s) =>
      (value.hidden as unknown[]).includes(s),
    );
  }
  if (typeof value.label === 'boolean') {
    config.label = value.label;
  }
  if (typeof value.values === 'boolean' && hasScaleValue(indicator)) {
    config.values = value.values;
  }
  return config;
}

/** The saved setups of known indicators, each made safe; unknown ids are dropped. */
export function readConfigs(saved: unknown): Record<string, IndicatorConfig> {
  if (!saved || typeof saved !== 'object') {
    return {};
  }
  return Object.fromEntries(
    Object.entries(saved as Record<string, unknown>)
      .map(([id, config]) => [id, findIndicator(id), config] as const)
      .filter(([, indicator]) => !!indicator)
      .map(([id, indicator, config]) => [id, readConfig(indicator!, config)]),
  );
}

/** Whether `config` is how `indicator` comes, so there is nothing to keep. */
export function isDefaultConfig(indicator: Indicator, config: IndicatorConfig): boolean {
  return JSON.stringify(config) === JSON.stringify(defaultConfig(indicator));
}

const num = (config: IndicatorConfig, key: string) => Number(config.inputs[key]);

/**
 * The indicator's short name with its settings, as TradingView labels it ("EMA 100",
 * "BB 20 2"); null for volume, whose name is translated.
 */
export function indicatorLabel(
  indicator: Indicator,
  config = defaultConfig(indicator),
): string | null {
  const values = indicator.inputs.filter((i) => i.type === 'number').map((i) => num(config, i.key));
  switch (indicator.kind) {
    case 'volume':
      return null;
    case 'rsi':
      // The smoothing is RSI's own line, not part of its name.
      return `RSI ${values[0]}`;
    // Named by what they are; their inputs are not lengths.
    case 'sessions':
      return 'Killzones';
    case 'pivots':
      return 'Pivots';
    case 'fvg':
      return 'FVG';
    case 'structure':
      return `BOS/CHoCH ${values[0]}`;
    case 'levels':
      return 'PDH/PDL';
    case 'orderblocks':
      return `OB ${values[0]}`;
    case 'liquidity':
      return `EQH/EQL ${values[0]}`;
    case 'premium':
      return `Premium/Discount ${values[0]}`;
    case 'smc':
      return `SMC ${values[0]}`;
    case 'prism':
      return `PRISM ${num(config, 'atrLength')} ${num(config, 'baseMult')}`;
    default: {
      const short: Record<IndicatorKind, string> = {
        ema: 'EMA',
        rsi: 'RSI',
        volume: '',
        bollinger: 'BB',
        macd: 'MACD',
        stochastic: 'Stoch',
        atr: 'ATR',
        supertrend: 'SuperTrend',
        vwap: 'VWAP',
        sessions: '',
        pivots: '',
        fvg: '',
        structure: '',
        levels: '',
        orderblocks: '',
        liquidity: '',
        adx: 'ADX',
        premium: '',
        smc: '',
        prism: '',
      };
      return [short[indicator.kind], ...values].join(' ');
    }
  }
}

/** A color with transparency, from `#rrggbb`; any other color is returned as is. */
export function fade(color: string, alpha = 0.5): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) {
    return color;
  }
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** RSI levels drawn as dotted guides in its pane (Cris's TradingView, 2026-10-30). */
export const RSI_LEVELS = [70, 60, 50, 40, 30];
/** Stochastic levels drawn as dotted guides in its pane (TradingView's). */
export const STOCHASTIC_LEVELS = [80, 50, 20];

/** Period of the RSI's smoothing average (SMA, as Cris has it in TradingView). */
export const RSI_SMOOTHING = 14;
/** Colors of the RSI's smoothing average and of its bullish and bearish divergences. */
export const RSI_COLORS = { smoothing: '#fdd835', bull: GREEN, bear: RED };
/** Overbought and oversold: the RSI above 70 is shaded red, below 30 green. */
export const RSI_OVERBOUGHT = 70;
export const RSI_OVERSOLD = 30;

const closes = (candles: Candle[]): IndicatorPoint[] =>
  candles.map((c) => ({ time: c.time, value: c.close }));

/** Exponential moving average of values, seeded with the SMA of the first `period`. */
export function emaOf(points: IndicatorPoint[], period: number): IndicatorPoint[] {
  if (points.length < period || period < 1) {
    return [];
  }
  const k = 2 / (period + 1);
  let value = points.slice(0, period).reduce((sum, p) => sum + p.value, 0) / period;
  const result = [{ time: points[period - 1].time, value }];
  for (const p of points.slice(period)) {
    value = p.value * k + value * (1 - k);
    result.push({ time: p.time, value });
  }
  return result;
}

/** Exponential moving average of the closes, seeded with the SMA of the first `period`. */
export function ema(candles: Candle[], period: number): IndicatorPoint[] {
  return emaOf(closes(candles), period);
}

/** Relative strength index with Wilder's smoothing, as TradingView computes it. */
export function rsi(candles: Candle[], period: number): IndicatorPoint[] {
  if (candles.length <= period) {
    return [];
  }
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = candles[i].close - candles[i - 1].close;
    gain += Math.max(change, 0);
    loss += Math.max(-change, 0);
  }
  gain /= period;
  loss /= period;
  const value = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  const points = [{ time: candles[period].time, value: value() }];
  for (let i = period + 1; i < candles.length; i++) {
    const change = candles[i].close - candles[i - 1].close;
    gain = (gain * (period - 1) + Math.max(change, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-change, 0)) / period;
    points.push({ time: candles[i].time, value: value() });
  }
  return points;
}

/** Volume of each candle (0 where it is unknown). */
export function volume(candles: Candle[]): IndicatorPoint[] {
  return candles.map((c) => ({ time: c.time, value: c.volume ?? 0 }));
}

/** Simple moving average of indicator values (the RSI's smoothing line). */
export function sma(points: IndicatorPoint[], period: number): IndicatorPoint[] {
  const result: IndicatorPoint[] = [];
  let sum = 0;
  points.forEach((p, i) => {
    sum += p.value;
    if (i >= period) {
      sum -= points[i - period].value;
    }
    if (i >= period - 1) {
      result.push({ time: p.time, value: sum / period });
    }
  });
  return result;
}

/**
 * Bollinger Bands: the SMA of the closes and, `mult` standard deviations (of the population, as
 * TradingView's `ta.stdev`) above and below it, the bands.
 */
export function bollinger(
  candles: Candle[],
  period: number,
  mult: number,
): { basis: IndicatorPoint[]; upper: IndicatorPoint[]; lower: IndicatorPoint[] } {
  const basis = sma(closes(candles), period);
  const upper: IndicatorPoint[] = [];
  const lower: IndicatorPoint[] = [];
  basis.forEach((b, i) => {
    const window = candles.slice(i, i + period);
    const variance = window.reduce((sum, c) => sum + (c.close - b.value) ** 2, 0) / period;
    const dev = mult * Math.sqrt(variance);
    upper.push({ time: b.time, value: b.value + dev });
    lower.push({ time: b.time, value: b.value - dev });
  });
  return { basis, upper, lower };
}

/**
 * MACD: the fast EMA minus the slow one, its signal line (an EMA of it) and the histogram
 * between them, in TradingView's four shades: strong while it grows, faded while it shrinks.
 */
export function macd(
  candles: Candle[],
  fast: number,
  slow: number,
  signalPeriod: number,
  colors: { rising: string; falling: string } = { rising: '#26a69a', falling: '#ef5350' },
): { macd: IndicatorPoint[]; signal: IndicatorPoint[]; histogram: PlotPoint[] } {
  const fastLine = new Map(ema(candles, fast).map((p) => [p.time, p.value]));
  const line = ema(candles, slow)
    .filter((p) => fastLine.has(p.time))
    .map((p) => ({ time: p.time, value: fastLine.get(p.time)! - p.value }));
  const signal = emaOf(line, signalPeriod);
  const byTime = new Map(line.map((p) => [p.time, p.value]));
  let previous: number | null = null;
  const histogram = signal.map((s) => {
    const value = byTime.get(s.time)! - s.value;
    const growing = previous === null || Math.abs(value) >= Math.abs(previous);
    const color = value >= 0 ? colors.rising : colors.falling;
    previous = value;
    return { time: s.time, value, color: growing ? color : fade(color, 0.4) };
  });
  return { macd: line, signal, histogram };
}

/**
 * Stochastic: where the close sits in the range of the last `kPeriod` bars (0 to 100), its
 * %K (an SMA of `kSmoothing`) and %D (an SMA of %K). A flat range reads 50.
 */
export function stochastic(
  candles: Candle[],
  kPeriod: number,
  kSmoothing: number,
  dSmoothing: number,
): { k: IndicatorPoint[]; d: IndicatorPoint[] } {
  const raw: IndicatorPoint[] = [];
  for (let i = kPeriod - 1; i < candles.length; i++) {
    const window = candles.slice(i - kPeriod + 1, i + 1);
    const high = Math.max(...window.map((c) => c.high));
    const low = Math.min(...window.map((c) => c.low));
    const value = high === low ? 50 : (100 * (candles[i].close - low)) / (high - low);
    raw.push({ time: candles[i].time, value });
  }
  const k = sma(raw, kSmoothing);
  return { k, d: sma(k, dSmoothing) };
}

/** Average true range with Wilder's smoothing (`ta.atr`), the first true range being high - low. */
export function atr(candles: Candle[], period: number): IndicatorPoint[] {
  if (candles.length < period || period < 1) {
    return [];
  }
  const ranges = candles.map((c, i) => {
    const close = candles[i - 1]?.close;
    return close === undefined
      ? c.high - c.low
      : Math.max(c.high - c.low, Math.abs(c.high - close), Math.abs(c.low - close));
  });
  let value = ranges.slice(0, period).reduce((sum, r) => sum + r, 0) / period;
  const points = [{ time: candles[period - 1].time, value }];
  for (let i = period; i < candles.length; i++) {
    value = (value * (period - 1) + ranges[i]) / period;
    points.push({ time: candles[i].time, value });
  }
  return points;
}

/** ADX above this level reads as a trend, below it as a range (the usual line, dotted). */
export const ADX_TREND = 25;

/**
 * Directional movement (DMI) and the ADX as TradingView's built-in "ADX"/"DMI" (Wilder): +DM and
 * -DM (the larger move of the high up or the low down), each and the true range smoothed with
 * Wilder's average (RMA) over `length`; +DI and -DI are their share of the range, the DX their
 * spread over their sum, and the ADX the DX smoothed over `smoothing`. A rising ADX above 25 is
 * a trend, whichever way the DIs point (Cris, 2026-12-15).
 */
export function adx(
  candles: Candle[],
  length: number,
  smoothing: number,
): { adx: IndicatorPoint[]; plus: IndicatorPoint[]; minus: IndicatorPoint[] } {
  const plus: IndicatorPoint[] = [];
  const minus: IndicatorPoint[] = [];
  const dx: IndicatorPoint[] = [];
  if (length < 1 || smoothing < 1 || candles.length <= length) {
    return { adx: [], plus, minus };
  }
  // Wilder's average: the first value the plain mean of `n`, then (previous * (n - 1) + x) / n.
  const rma = (n: number) => {
    let sum = 0;
    let count = 0;
    let value: number | null = null;
    return (x: number): number | null => {
      if (value !== null) {
        value = (value * (n - 1) + x) / n;
      } else {
        sum += x;
        count++;
        if (count === n) value = sum / n;
      }
      return value;
    };
  };
  const [tr, up, down] = [rma(length), rma(length), rma(length)];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const move = c.high - prev.high;
    const drop = prev.low - c.low;
    const range = Math.max(
      c.high - c.low,
      Math.abs(c.high - prev.close),
      Math.abs(c.low - prev.close),
    );
    const r = tr(range);
    const p = up(move > drop && move > 0 ? move : 0);
    const m = down(drop > move && drop > 0 ? drop : 0);
    if (r === null || p === null || m === null) {
      continue;
    }
    const plusDi = r === 0 ? 0 : (100 * p) / r;
    const minusDi = r === 0 ? 0 : (100 * m) / r;
    const sum = plusDi + minusDi;
    plus.push({ time: c.time, value: plusDi });
    minus.push({ time: c.time, value: minusDi });
    dx.push({ time: c.time, value: (100 * Math.abs(plusDi - minusDi)) / (sum === 0 ? 1 : sum) });
  }
  const smooth = rma(smoothing);
  const line: IndicatorPoint[] = [];
  for (const point of dx) {
    const value = smooth(point.value);
    if (value !== null) line.push({ time: point.time, value });
  }
  return { adx: line, plus, minus };
}

/** A SuperTrend flip: the trend turned up (buy) or down (sell) at this bar. */
export interface TrendSignal {
  time: number;
  kind: 'buy' | 'sell';
}

/**
 * SuperTrend exactly as TradingView's `ta.supertrend`: bands `factor` ATRs around the middle of
 * each bar that only tighten while the trend lasts. In an uptrend the line is the lower band
 * (`up`), in a downtrend the upper one (`down`); the other has a gap there. Each flip is a buy
 * or sell signal.
 */
export function supertrend(
  candles: Candle[],
  period: number,
  factor: number,
): { up: PlotPoint[]; down: PlotPoint[]; signals: TrendSignal[] } {
  const ranges = atr(candles, period);
  const first = candles.length - ranges.length;
  const up: PlotPoint[] = [];
  const down: PlotPoint[] = [];
  const signals: TrendSignal[] = [];
  let lower = 0;
  let upper = 0;
  let line = NaN;
  let direction = 1;
  ranges.forEach((range, j) => {
    const i = first + j;
    const c = candles[i];
    const middle = (c.high + c.low) / 2;
    const previousClose = candles[i - 1]?.close ?? 0;
    let newLower = middle - factor * range.value;
    let newUpper = middle + factor * range.value;
    newLower = newLower > lower || previousClose < lower ? newLower : lower;
    newUpper = newUpper < upper || previousClose > upper ? newUpper : upper;
    let next: number;
    if (j === 0) {
      next = 1;
    } else if (line === upper) {
      next = c.close > newUpper ? -1 : 1;
    } else {
      next = c.close < newLower ? 1 : -1;
    }
    if (j > 0 && next !== direction) {
      signals.push({ time: c.time, kind: next === -1 ? 'buy' : 'sell' });
    }
    direction = next;
    lower = newLower;
    upper = newUpper;
    line = direction === -1 ? lower : upper;
    up.push(direction === -1 ? { time: c.time, value: line } : { time: c.time });
    down.push(direction === 1 ? { time: c.time, value: line } : { time: c.time });
  });
  return { up, down, signals };
}

/**
 * Volume weighted average price of the day (UTC, as Binance's sessions): the average of each
 * bar's typical price (high + low + close) / 3 weighed by its volume, from the day's first bar.
 * Nothing while the day has no volume.
 */
export function vwap(candles: Candle[]): IndicatorPoint[] {
  const points: IndicatorPoint[] = [];
  let day = NaN;
  let priceVolume = 0;
  let total = 0;
  for (const c of candles) {
    const today = Math.floor(c.time / 86_400);
    if (today !== day) {
      day = today;
      priceVolume = 0;
      total = 0;
    }
    const v = c.volume ?? 0;
    priceVolume += ((c.high + c.low + c.close) / 3) * v;
    total += v;
    if (total > 0) {
      points.push({ time: c.time, value: priceVolume / total });
    }
  }
  return points;
}

/** What an indicator draws: a list of points per plot, and SuperTrend's flips. */
export interface IndicatorResult {
  plots: Record<string, PlotPoint[]>;
  signals: TrendSignal[];
}

/** Computes `indicator` with `config` over the candles shown, so it never peeks ahead. */
export function computeIndicator(
  indicator: Indicator,
  candles: Candle[],
  config = defaultConfig(indicator),
): IndicatorResult {
  const n = (key: string) => num(config, key);
  const result = (plots: Record<string, PlotPoint[]>, signals: TrendSignal[] = []) => ({
    plots,
    signals,
  });
  switch (indicator.kind) {
    case 'ema':
      return result({ ema: ema(candles, n('length')) });
    case 'rsi': {
      const line = rsi(candles, n('length'));
      return result({ rsi: line, smoothing: sma(line, n('smoothing')) });
    }
    case 'volume':
      return result({ volume: volume(candles) });
    case 'bollinger':
      return result(bollinger(candles, n('length'), n('mult')));
    case 'macd': {
      const colors = { rising: config.colors['rising'], falling: config.colors['falling'] };
      const {
        macd: line,
        signal,
        histogram,
      } = macd(candles, n('fast'), n('slow'), n('signal'), colors);
      return result({ macd: line, signal, histogram });
    }
    case 'stochastic':
      return result(stochastic(candles, n('kLength'), n('kSmoothing'), n('dSmoothing')));
    case 'atr':
      return result({ atr: atr(candles, n('length')) });
    case 'supertrend': {
      const { up, down, signals } = supertrend(candles, n('atrLength'), n('factor'));
      return result({ up, down }, config.inputs['signals'] ? signals : []);
    }
    case 'vwap':
      return result({ vwap: vwap(candles) });
    case 'adx':
      return result(adx(candles, n('length'), n('adxSmoothing')));
    case 'prism': {
      // The trail as SuperTrend's two plots; only the flips that pass the grading are signals.
      const { bars, flips } = prism(candles, prismOptions(config));
      const side = (direction: 1 | -1): PlotPoint[] =>
        bars.map((b) =>
          b.direction === direction ? { time: b.time, value: b.trail } : { time: b.time },
        );
      const signals = flips.filter((f) => f.signal).map((f) => ({ time: f.time, kind: f.kind }));
      return result({ bull: side(1), bear: side(-1) }, signals);
    }
    case 'sessions':
    case 'pivots':
    case 'fvg':
    case 'structure':
    case 'levels':
    case 'orderblocks':
    case 'liquidity':
    case 'premium':
    case 'smc':
      // Boxes and levels, not plots: see `overlayShapes`.
      return result({});
  }
}

/** A divergence between the price and the RSI, from one RSI pivot to the next. */
export interface Divergence {
  kind: 'bull' | 'bear';
  from: IndicatorPoint;
  to: IndicatorPoint;
}

/** Bars left and right of an RSI pivot, and the bars allowed between two pivots. */
export const PIVOT_BARS = 5;
const RANGE_MIN = 5;
const RANGE_MAX = 60;

/**
 * Regular divergences exactly as TradingView's built-in RSI "Calculate divergence" draws them
 * (lookback left and right 5, range 5 to 60): an RSI pivot low (below the 5 bars before it, not
 * above the 5 after it) higher than the previous RSI pivot low, while the low of the price at
 * that bar is lower than at the previous one, is bullish; pivot highs mirror it for bearish ones.
 * Only regular divergences, as TradingView, since hidden ones are mostly noise. TradingView's
 * range counts the bars since the bar before (`barssince(plFound[1])`), so pivots 6 to 61 bars
 * apart. A pivot is only known 5 bars later, so nothing peeks ahead.
 */
export function rsiDivergences(candles: Candle[], rsiPoints: IndicatorPoint[]): Divergence[] {
  const index = new Map(candles.map((c, i) => [c.time, i]));
  const values = rsiPoints.map((p) => p.value);
  const pivot = (i: number, low: boolean) => {
    if (i < PIVOT_BARS || i + PIVOT_BARS >= values.length) {
      return false;
    }
    for (let k = 1; k <= PIVOT_BARS; k++) {
      const left = values[i - k];
      const right = values[i + k];
      if (
        low ? !(values[i] < left && values[i] <= right) : !(values[i] > left && values[i] >= right)
      ) {
        return false;
      }
    }
    return true;
  };
  const result: Divergence[] = [];
  let lastLow: number | null = null;
  let lastHigh: number | null = null;
  for (let i = 0; i < values.length; i++) {
    for (const low of [true, false]) {
      if (!pivot(i, low)) {
        continue;
      }
      const previous = low ? lastLow : lastHigh;
      const bar = candles[index.get(rsiPoints[i].time)!];
      const apart = previous === null ? 0 : i - previous - 1;
      if (previous !== null && apart >= RANGE_MIN && apart <= RANGE_MAX) {
        const before = candles[index.get(rsiPoints[previous].time)!];
        const bull = low && values[i] > values[previous] && bar.low < before.low;
        const bear = !low && values[i] < values[previous] && bar.high > before.high;
        if (bull || bear) {
          result.push({
            kind: bull ? 'bull' : 'bear',
            from: rsiPoints[previous],
            to: rsiPoints[i],
          });
        }
      }
      if (low) {
        lastLow = i;
      } else {
        lastHigh = i;
      }
    }
  }
  return result;
}
