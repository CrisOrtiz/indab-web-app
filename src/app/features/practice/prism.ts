import { Candle } from '../../core/models/practice';
import { atr } from './indicators';

/**
 * INDAB's PRISM (Cris, 2026-12-16, after TradingView's "PRISM [JOAT]", written from what it
 * shows, not from its code): an ATR trailing stop on the close whose distance widens when the
 * market is more volatile than usual and tightens when it is calm, flips of that trail graded by
 * three checks (momentum, volume, candle) into BUY/SELL signals, and a stop loss and three
 * targets for each signal.
 */
export interface PrismOptions {
  atrLength: number;
  /** ATRs between the close and the trail at an average volatility. */
  baseMult: number;
  /** How much the volatility rank bends that distance: 0 never, 1 from 0x to 2x. */
  refraction: number;
  /** Bars the current ATR is ranked against. */
  rankWindow: number;
  /** Only flips that pass `checksRequired` of the three checks are signals. */
  grading: boolean;
  momentumLength: number;
  volumeLength: number;
  checksRequired: number;
  /** Stop loss `slAtrMult` ATRs (`slAtrLength`) from the entry, or `slPercent` % of it. */
  slAtr: boolean;
  slAtrLength: number;
  slAtrMult: number;
  slPercent: number;
  /** Risk/reward of each target. */
  targets: [number, number, number];
}

export const PRISM_DEFAULTS: PrismOptions = {
  atrLength: 12,
  baseMult: 3,
  refraction: 0.35,
  rankWindow: 200,
  grading: true,
  momentumLength: 12,
  volumeLength: 20,
  checksRequired: 2,
  slAtr: true,
  slAtrLength: 14,
  slAtrMult: 1.5,
  slPercent: 1,
  targets: [1, 2, 3],
};

/** What the trail did at a bar: its level, the trend it guards and the distance it used. */
export interface PrismBar {
  time: number;
  /** Below the close in an uptrend (support), above it in a downtrend (resistance). */
  trail: number;
  direction: 1 | -1;
  atr: number;
  /** Where this bar's ATR ranks among the last `rankWindow` (0 calmest to 1 wildest). */
  rank: number;
  /** ATRs between the close and a new trail at this bar. */
  mult: number;
}

/** The three checks of a flip. */
export interface PrismChecks {
  /** The close moved the new way over `momentumLength` bars. */
  momentum: boolean;
  /** Volume above its average of `volumeLength` bars. */
  volume: boolean;
  /** A full candle the new way: body at least half its range, closing the new way. */
  candle: boolean;
}

/** A change of trend; a signal when it passes the grading. */
export interface PrismFlip {
  time: number;
  kind: 'buy' | 'sell';
  price: number;
  checks: PrismChecks;
  /** How many checks it passed, 0 to 3. */
  grade: number;
  signal: boolean;
}

/** The stop loss and targets of a signal and how it ended. */
export interface PrismTrade {
  flip: PrismFlip;
  entry: number;
  sl: number;
  tp: [number, number, number];
  /** Targets reached so far (0 to 3). */
  hits: number;
  /** The bar it ended at, or null while it is open. */
  end: number | null;
  outcome: 'open' | 'sl' | 'tp' | 'flip';
}

export interface PrismResult {
  bars: PrismBar[];
  flips: PrismFlip[];
  trades: PrismTrade[];
}

/** The volatility regimes of the dashboard, by rank. */
export type PrismRegime = 'calm' | 'normal' | 'active' | 'violent';
export function prismRegime(rank: number): PrismRegime {
  return rank < 0.25 ? 'calm' : rank < 0.6 ? 'normal' : rank < 0.85 ? 'active' : 'violent';
}

/** Share of the last `window` values (this one included) at or below the current one. */
function percentRank(values: number[], i: number, window: number): number {
  const start = Math.max(0, i - window + 1);
  const count = i - start + 1;
  if (count < 2) return 0.5;
  let below = 0;
  for (let k = start; k <= i; k++) {
    if (values[k] <= values[i]) below++;
  }
  return (below - 1) / (count - 1);
}

/** The checks a flip the `direction` way passes at bar `i`. */
function checksAt(candles: Candle[], i: number, direction: 1 | -1, o: PrismOptions): PrismChecks {
  const c = candles[i];
  const before = candles[i - o.momentumLength];
  const momentum = !!before && (c.close - before.close) * direction > 0;
  let volume = false;
  if (c.volume && i >= o.volumeLength) {
    let sum = 0;
    for (let k = i - o.volumeLength; k < i; k++) sum += candles[k].volume ?? 0;
    volume = sum > 0 && c.volume > sum / o.volumeLength;
  }
  const body = (c.close - c.open) * direction;
  const range = c.high - c.low;
  const candle = body > 0 && range > 0 && body >= range / 2;
  return { momentum, volume, candle };
}

/**
 * The PRISM over `candles`, bar by bar so it never peeks ahead. The trail starts one ATR
 * distance under the first close it can (an uptrend), only moves the trend's way, and flips
 * when a close crosses it, restarting on the other side of that close.
 */
export function prism(candles: Candle[], options: Partial<PrismOptions> = {}): PrismResult {
  const o = { ...PRISM_DEFAULTS, ...options };
  const ranges = atr(candles, Math.max(1, Math.round(o.atrLength)));
  const first = candles.length - ranges.length;
  const relative = ranges.map((r, j) => r.value / (candles[first + j].close || 1));
  const stops = atr(candles, Math.max(1, Math.round(o.slAtrLength)));
  const stopAtr = new Map(stops.map((p) => [p.time, p.value]));
  const bars: PrismBar[] = [];
  const flips: PrismFlip[] = [];
  const trades: PrismTrade[] = [];
  let trade: PrismTrade | null = null;
  let trail = NaN;
  let direction: 1 | -1 = 1;
  ranges.forEach((range, j) => {
    const i = first + j;
    const c = candles[i];
    const rank = percentRank(relative, j, Math.max(2, Math.round(o.rankWindow)));
    const mult = Math.max(0.1, o.baseMult * (1 + o.refraction * (2 * rank - 1)));
    const distance = mult * range.value;
    // The open trade meets this bar before the trail moves.
    if (trade) {
      const t = trade;
      const long = t.flip.kind === 'buy';
      // A bar that reaches both counts the stop: the candle doesn't say which came first.
      if (long ? c.low <= t.sl : c.high >= t.sl) {
        t.outcome = 'sl';
        t.end = c.time;
      }
      while (
        t.end === null &&
        t.hits < 3 &&
        (long ? c.high >= t.tp[t.hits] : c.low <= t.tp[t.hits])
      ) {
        t.hits++;
      }
      if (t.end === null && t.hits === 3) {
        t.outcome = 'tp';
        t.end = c.time;
      }
      if (t.end !== null) trade = null;
    }
    if (j === 0) {
      trail = c.close - distance;
    } else if (direction === 1 ? c.close < trail : c.close > trail) {
      direction = direction === 1 ? -1 : 1;
      trail = c.close - direction * distance;
      const checks = checksAt(candles, i, direction, o);
      const grade = Number(checks.momentum) + Number(checks.volume) + Number(checks.candle);
      const flip: PrismFlip = {
        time: c.time,
        kind: direction === 1 ? 'buy' : 'sell',
        price: c.close,
        checks,
        grade,
        signal: !o.grading || grade >= o.checksRequired,
      };
      flips.push(flip);
      if (trade) {
        trade.outcome = 'flip';
        trade.end = c.time;
        trade = null;
      }
      if (flip.signal) {
        const risk = o.slAtr
          ? (stopAtr.get(c.time) ?? range.value) * o.slAtrMult
          : (c.close * o.slPercent) / 100;
        const entry = c.close;
        trade = {
          flip,
          entry,
          sl: entry - direction * risk,
          tp: o.targets.map((rr) => entry + direction * rr * risk) as [number, number, number],
          hits: 0,
          end: null,
          outcome: 'open',
        };
        trades.push(trade);
      }
    } else {
      const next = c.close - direction * distance;
      trail = direction === 1 ? Math.max(trail, next) : Math.min(trail, next);
    }
    bars.push({ time: c.time, trail, direction, atr: range.value, rank, mult });
  });
  return { bars, flips, trades };
}

/** What the dashboard shows at the last bar. */
export interface PrismState {
  direction: 1 | -1;
  /** Bars since the trend began (the flip bar counts as 0). */
  age: number;
  checks: PrismChecks | null;
  grade: number | null;
  /** Checks a flip needs to be a signal. */
  needed: number;
  rank: number;
  regime: PrismRegime;
  mult: number;
  trail: number;
  /** Close to trail, in ATRs. */
  distance: number;
  lastSignal: { kind: 'buy' | 'sell'; barsAgo: number } | null;
  position: 'long' | 'short' | 'flat';
}

export function prismState(
  candles: Candle[],
  result: PrismResult,
  needed: number,
): PrismState | null {
  const bar = result.bars.at(-1);
  if (!bar) return null;
  const index = new Map(candles.map((c, i) => [c.time, i]));
  const last = candles.length - 1;
  const flip = result.flips.at(-1);
  const signal = result.flips.filter((f) => f.signal).at(-1);
  const trade = result.trades.at(-1);
  const close = candles[last].close;
  return {
    direction: bar.direction,
    age: last - (flip ? index.get(flip.time)! : index.get(result.bars[0].time)!),
    checks: flip?.checks ?? null,
    grade: flip?.grade ?? null,
    needed,
    rank: bar.rank,
    regime: prismRegime(bar.rank),
    mult: bar.mult,
    trail: bar.trail,
    distance: bar.atr > 0 ? Math.abs(close - bar.trail) / bar.atr : 0,
    lastSignal: signal ? { kind: signal.kind, barsAgo: last - index.get(signal.time)! } : null,
    position:
      trade && trade.outcome === 'open' ? (trade.flip.kind === 'buy' ? 'long' : 'short') : 'flat',
  };
}

/** The PRISM's options from an indicator setup (`IndicatorConfig.inputs`). */
export function prismOptions(config: { inputs: Record<string, number | boolean> }): PrismOptions {
  const input = config.inputs;
  const n = (key: keyof PrismOptions | 'tp1' | 'tp2' | 'tp3', fallback: number) => {
    const value = Number(input[key]);
    return Number.isFinite(value) ? value : fallback;
  };
  const d = PRISM_DEFAULTS;
  return {
    atrLength: n('atrLength', d.atrLength),
    baseMult: n('baseMult', d.baseMult),
    refraction: n('refraction', d.refraction),
    rankWindow: n('rankWindow', d.rankWindow),
    grading: input['grading'] !== false,
    momentumLength: n('momentumLength', d.momentumLength),
    volumeLength: n('volumeLength', d.volumeLength),
    checksRequired: n('checksRequired', d.checksRequired),
    slAtr: input['slAtr'] !== false,
    slAtrLength: n('slAtrLength', d.slAtrLength),
    slAtrMult: n('slAtrMult', d.slAtrMult),
    slPercent: n('slPercent', d.slPercent),
    targets: [n('tp1', d.targets[0]), n('tp2', d.targets[1]), n('tp3', d.targets[2])],
  };
}
