import type { Candle } from '../../core/models/practice';

/**
 * The fixed range volume profile (FRVP) drawing: its maths and its settings (Cris, 2026-12-16,
 * asked by Alejandro Peredo: TradingView's inputs and style, and more precision from bars of a
 * lower timeframe, as TradingView reads them).
 */

/** Rows of a profile (TradingView's default) and the share of volume in its value area (%). */
export const PROFILE_ROWS = 24;
export const VALUE_AREA = 70;
/** Widest a profile's bars get: this share of its range (%), but at least `PROFILE_MIN_WIDTH` px. */
export const PROFILE_WIDTH = 30;
export const PROFILE_MIN_WIDTH = 40;
/** Limits of the settings, as TradingView's dialog. */
export const PROFILE_ROWS_MIN = 4;
export const PROFILE_ROWS_MAX = 200;
export const VALUE_AREA_MIN = 10;
export const VALUE_AREA_MAX = 100;
export const PROFILE_WIDTH_MIN = 5;
export const PROFILE_WIDTH_MAX = 100;
/** Most lower-timeframe bars read for one profile: one request to cTrader. */
export const FINE_BARS_MAX = 500;

export type ProfileSide = 'left' | 'right';

/** What the user changed of a profile, kept on the drawing (`ShapeDrawing.profile`). */
export interface ProfileSettings {
  /** Number of price rows. */
  rows?: number;
  /** Share of the volume in the value area, in percent. */
  valueArea?: number;
  /** Widest row, in percent of the range's width. */
  width?: number;
  /** Which side of the range the rows grow from. */
  side?: ProfileSide;
  /** Buying and selling volume colors. */
  up?: string;
  down?: string;
  /** The point of control: shown, its color, and drawn to the chart's right edge. */
  poc?: boolean;
  pocColor?: string;
  extend?: boolean;
  /** Lines at the value area's high and low (VAH, VAL). */
  vaLines?: boolean;
  vaColor?: string;
}

/** Every setting, with TradingView's defaults where the user left one. */
export type FullProfileSettings = Required<ProfileSettings>;

export const PROFILE_DEFAULTS: FullProfileSettings = {
  rows: PROFILE_ROWS,
  valueArea: VALUE_AREA,
  width: PROFILE_WIDTH,
  side: 'left',
  up: '#2962ff',
  down: '#fbc02d',
  poc: true,
  pocColor: '#f23645',
  extend: false,
  vaLines: false,
  vaColor: '#2962ff',
};

const HEX = /^#[0-9a-f]{6}$/i;
const color = (value: unknown, fallback: string): string =>
  typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback;
const whole = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Math.round(Number(value));
  return value != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const flag = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

/** A drawing's profile settings, safe to draw with (saved ones may come from anywhere). */
export function profileOf(saved: unknown): FullProfileSettings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const d = PROFILE_DEFAULTS;
  return {
    rows: whole(s['rows'], PROFILE_ROWS_MIN, PROFILE_ROWS_MAX, d.rows),
    valueArea: whole(s['valueArea'], VALUE_AREA_MIN, VALUE_AREA_MAX, d.valueArea),
    width: whole(s['width'], PROFILE_WIDTH_MIN, PROFILE_WIDTH_MAX, d.width),
    side: s['side'] === 'right' ? 'right' : 'left',
    up: color(s['up'], d.up),
    down: color(s['down'], d.down),
    poc: flag(s['poc'], d.poc),
    pocColor: color(s['pocColor'], d.pocColor),
    extend: flag(s['extend'], d.extend),
    vaLines: flag(s['vaLines'], d.vaLines),
    vaColor: color(s['vaColor'], d.vaColor),
  };
}

/** Only the settings that differ from the defaults; null when none do. */
export function cleanProfile(saved: unknown): ProfileSettings | null {
  const full = profileOf(saved);
  const out: ProfileSettings = {};
  for (const key of Object.keys(PROFILE_DEFAULTS) as (keyof FullProfileSettings)[]) {
    if (full[key] !== PROFILE_DEFAULTS[key]) (out as Record<string, unknown>)[key] = full[key];
  }
  return Object.keys(out).length ? out : null;
}

export interface ProfileBin {
  low: number;
  high: number;
  up: number;
  down: number;
  value: boolean;
}

export interface VolumeProfile {
  low: number;
  high: number;
  rows: ProfileBin[];
  /** Row with the most volume, the point of control. */
  poc: number;
  /** First and last rows of the value area. */
  valueLow: number;
  valueHigh: number;
}

/**
 * TradingView's fixed range volume profile of `candles` in `rows` price rows, from the lowest
 * low to the highest high. Each bar's volume is spread evenly over its range (the closest the
 * bars allow; lower-timeframe bars make it closer) and counts as buying when it closed up; `poc`
 * is the row with the most volume and the value area grows from it, row by row towards the side
 * with more volume, to `valueArea` percent of it. Null when there are no bars or no volume.
 */
export function volumeProfile(
  candles: readonly Candle[],
  rows: number,
  valueArea = VALUE_AREA,
): VolumeProfile | null {
  if (!candles.length) {
    return null;
  }
  const low = Math.min(...candles.map((c) => c.low));
  const high = Math.max(...candles.map((c) => c.high));
  const step = (high - low) / rows || 1;
  const bins: ProfileBin[] = Array.from({ length: rows }, (_, i) => ({
    low: low + i * step,
    high: low + (i + 1) * step,
    up: 0,
    down: 0,
    value: false,
  }));
  let total = 0;
  for (const c of candles) {
    const volume = c.volume ?? 0;
    if (!volume) {
      continue;
    }
    total += volume;
    const side = c.close >= c.open ? 'up' : 'down';
    const span = c.high - c.low;
    const from = Math.min(rows - 1, Math.floor((c.low - low) / step));
    const to = Math.min(rows - 1, Math.floor((c.high - low) / step));
    for (let i = from; i <= to; i++) {
      const overlap = span
        ? (Math.min(c.high, bins[i].high) - Math.max(c.low, bins[i].low)) / span
        : 1;
      bins[i][side] += volume * (span ? Math.max(0, overlap) : 1 / (to - from + 1));
    }
  }
  if (!total) {
    return null;
  }
  const size = (i: number) => (i >= 0 && i < rows ? bins[i].up + bins[i].down : -1);
  let poc = 0;
  for (let i = 1; i < rows; i++) {
    if (size(i) > size(poc)) {
      poc = i;
    }
  }
  let below = poc - 1;
  let above = poc + 1;
  let inside = size(poc);
  bins[poc].value = true;
  let valueLow = poc;
  let valueHigh = poc;
  // A float sum can fall a hair short of 100% of the total.
  const goal = total * (valueArea / 100) - total * 1e-9;
  while (inside < goal && (below >= 0 || above < rows)) {
    const next = size(above) >= size(below) ? above++ : below--;
    inside += size(next);
    bins[next].value = true;
    valueLow = Math.min(valueLow, next);
    valueHigh = Math.max(valueHigh, next);
  }
  return { low, high, rows: bins, poc, valueLow, valueHigh };
}

/**
 * The bars to profile: the chart's bars `first` to `last` of `candles`, each replaced by the
 * lower-timeframe bars `fine` holds inside it (from its start to the next bar's), when it holds
 * any with volume. The bar still forming (the chart's last) keeps the chart's own, which is
 * up to date while the lower bars were read a moment ago.
 */
export function profileCandles(
  candles: readonly Candle[],
  first: number,
  last: number,
  fine: readonly Candle[] | null,
  barSeconds: number,
): Candle[] {
  const bars = candles.slice(first, last + 1);
  if (!fine?.length || barSeconds <= 0) return bars;
  const out: Candle[] = [];
  let j = 0;
  for (let i = first; i <= last; i++) {
    const bar = candles[i];
    if (i === candles.length - 1) {
      out.push(bar);
      continue;
    }
    const end = candles[i + 1]?.time ?? bar.time + barSeconds;
    while (j < fine.length && fine[j].time < bar.time) j++;
    const inside: Candle[] = [];
    let k = j;
    while (k < fine.length && fine[k].time < end) inside.push(fine[k++]);
    j = k;
    if (inside.some((c) => (c.volume ?? 0) > 0)) out.push(...inside);
    else out.push(bar);
  }
  return out;
}

/**
 * The lower timeframe to read a profile's bars in: the shortest of `periods` (seconds) shorter
 * than the chart's bars whose bars over `rangeSeconds` fit in `max`; null when none gains
 * anything (the chart is already on the shortest, or the range is too long).
 */
export function finerSeconds(
  rangeSeconds: number,
  barSeconds: number,
  periods: readonly number[],
  max = FINE_BARS_MAX,
): number | null {
  const fit = [...periods]
    .sort((a, b) => a - b)
    .find((s) => s < barSeconds && Math.ceil(rangeSeconds / s) <= max);
  return fit ?? null;
}

/** The bars of `candles` (sorted by time) from `from` to before `to`, by binary search. */
export function barsBetween(candles: readonly Candle[], from: number, to: number): Candle[] {
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (candles[mid].time < from) low = mid + 1;
    else high = mid;
  }
  const out: Candle[] = [];
  for (let i = low; i < candles.length && candles[i].time < to; i++) out.push(candles[i]);
  return out;
}

/**
 * Reads a profile's lower-timeframe bars, from `from` to before `to` (seconds), for a chart of
 * `barSeconds` bars: Operar asks cTrader, Práctica takes the replay's minutes. Null (or a
 * failed promise) when there are none, and the profile uses the chart's own bars. The chart
 * keeps what it got per range, and asks only once a profile stops moving.
 */
export type ProfileBarsLoader = (
  from: number,
  to: number,
  barSeconds: number,
) => Promise<Candle[] | null>;
