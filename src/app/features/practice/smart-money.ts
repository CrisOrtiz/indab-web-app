import { Candle } from '../../core/models/practice';

/**
 * INDAB's own versions of the ICT ("smart money") tools Cris asked for on 2026-12-11: session
 * killzones, daily pivot points, fair value gaps and market structure (swings, BOS, CHoCH).
 * Written from the public definitions of each concept, not from anyone's script (LuxAlgo's are
 * CC BY-NC-SA and must not be copied). Pure functions over the candles shown, so nothing peeks
 * ahead of the replay.
 */

const NEW_YORK = 'America/New_York';
const DAY = 1440;
const offsets = new Map<number, number>();
let formatter: Intl.DateTimeFormat | null = null;

/** Minutes New York's clock is off UTC at `time` (seconds): -300 in winter, -240 in summer. */
export function newYorkOffset(time: number): number {
  const hour = Math.floor(time / 3600);
  let offset = offsets.get(hour);
  if (offset === undefined) {
    formatter ??= new Intl.DateTimeFormat('en-US', {
      timeZone: NEW_YORK,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
    const parts = Object.fromEntries(
      formatter.formatToParts(new Date(hour * 3_600_000)).map((p) => [p.type, Number(p.value)]),
    );
    const asUtc = Date.UTC(
      parts['year'],
      parts['month'] - 1,
      parts['day'],
      parts['hour'] % 24,
      parts['minute'],
    );
    offset = Math.round((asUtc - hour * 3_600_000) / 60_000);
    offsets.set(hour, offset);
  }
  return offset;
}

/** The minute of the day in New York (0 to 1439) at `time` (seconds). */
export function newYorkMinute(time: number): number {
  const local = Math.floor(time / 60) + newYorkOffset(time);
  return ((local % DAY) + DAY) % DAY;
}

/** Whether `minute` of the day is inside a window that may wrap past midnight (20:00-00:00). */
export function inWindow(minute: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

/** Whether a bar starting at `minute` and lasting `length` minutes touches the window. */
function touches(minute: number, length: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (length >= DAY || inWindow(minute, start, end)) return true;
  // The window opens while the bar is running.
  return (start - minute + DAY) % DAY < length;
}

/** Seconds of one bar: the smallest step between the first candles. */
export function barSecondsOf(candles: Candle[]): number {
  let step = Infinity;
  for (let i = 1; i < Math.min(candles.length, 30); i++) {
    const diff = candles[i].time - candles[i - 1].time;
    if (diff > 0) step = Math.min(step, diff);
  }
  return Number.isFinite(step) ? step : 60;
}

/** A trading session in New York time, as ICT teaches the killzones. */
export interface SessionWindow {
  key: string;
  /** Minutes of the day in New York. */
  start: number;
  end: number;
}

/**
 * ICT's killzones in New York time (the usual teaching, editable per user): Asia 20:00-00:00,
 * London 02:00-05:00 and New York 07:00-10:00. New York's own clock, so they follow its summer
 * time as the markets do.
 */
export const KILLZONES: SessionWindow[] = [
  { key: 'asia', start: 20 * 60, end: 0 },
  { key: 'london', start: 2 * 60, end: 5 * 60 },
  { key: 'newYork', start: 7 * 60, end: 10 * 60 },
];

/** One session on the chart: its first and last bars and its range. */
export interface SessionBox {
  key: string;
  from: number;
  to: number;
  high: number;
  low: number;
}

/** The boxes of each session: its bars in a row, from the highest high to the lowest low. */
export function sessionBoxes(candles: Candle[], windows: SessionWindow[]): SessionBox[] {
  const length = barSecondsOf(candles) / 60;
  const boxes: SessionBox[] = [];
  for (const w of windows) {
    let box: SessionBox | null = null;
    let last = -1;
    candles.forEach((c, i) => {
      if (!touches(newYorkMinute(c.time), length, w.start, w.end)) return;
      // Bars in a row belong to the same session; a gap of half a day starts the next one.
      if (box && last === i - 1 && c.time - box.to < 12 * 3600) {
        box.to = c.time;
        box.high = Math.max(box.high, c.high);
        box.low = Math.min(box.low, c.low);
      } else {
        box = { key: w.key, from: c.time, to: c.time, high: c.high, low: c.low };
        boxes.push(box);
      }
      last = i;
    });
  }
  return boxes.sort((a, b) => a.from - b.from);
}

/** Levels of the classic (floor) pivot points, from the top. */
export const PIVOT_LEVELS = ['r3', 'r2', 'r1', 'p', 's1', 's2', 's3'] as const;
export type PivotLevel = (typeof PIVOT_LEVELS)[number];

/** One trading day's pivots, from the day before, drawn over that day's bars. */
export interface PivotDay {
  from: number;
  to: number;
  levels: Record<PivotLevel, number>;
}

/** The forex day starts at 17:00 in New York, as brokers roll it (gold opens at 18:00). */
const ROLLOVER = 17 * 60;

/** The trading day of `time`: days counted from the epoch, starting at 17:00 New York. */
export function tradingDay(time: number): number {
  const local = Math.floor(time / 60) + newYorkOffset(time) + (DAY - ROLLOVER);
  return Math.floor(local / DAY);
}

/**
 * Classic pivot points per trading day, from the high, low and close of the day before:
 * P = (H + L + C) / 3, R1 = 2P - L, S1 = 2P - H, R2 = P + (H - L), S2 = P - (H - L),
 * R3 = H + 2 (P - L), S3 = L - 2 (H - P). A day is only a base once its bars are all there
 * (the first one loaded counts only if it starts near the day's open). The last `days` days.
 */
export function pivotPoints(candles: Candle[], days: number): PivotDay[] {
  const groups: Candle[][] = [];
  let key = NaN;
  for (const c of candles) {
    const day = tradingDay(c.time);
    if (day !== key) {
      groups.push([]);
      key = day;
    }
    groups.at(-1)!.push(c);
  }
  const result: PivotDay[] = [];
  groups.forEach((group, i) => {
    const base = groups[i - 1];
    if (!base) return;
    if (i === 1) {
      const opened = (newYorkMinute(base[0].time) - ROLLOVER + DAY) % DAY;
      if (opened > 90) return;
    }
    const high = Math.max(...base.map((c) => c.high));
    const low = Math.min(...base.map((c) => c.low));
    const close = base.at(-1)!.close;
    const p = (high + low + close) / 3;
    result.push({
      from: group[0].time,
      to: group.at(-1)!.time,
      levels: {
        r3: high + 2 * (p - low),
        r2: p + (high - low),
        r1: 2 * p - low,
        p,
        s1: 2 * p - high,
        s2: p - (high - low),
        s3: low - 2 * (high - p),
      },
    });
  });
  return result.slice(-Math.max(1, days));
}

/** A fair value gap: three bars where the first and the third leave a price range untouched. */
export interface FairValueGap {
  kind: 'bull' | 'bear';
  /** The first bar of the three. */
  from: number;
  /** The bar that filled it, or the last bar while it is open. */
  to: number;
  top: number;
  bottom: number;
  filled: boolean;
}

/** Wilder's average true range at each bar (none for the first `period - 1`). */
function trueRanges(candles: Candle[], period: number): (number | undefined)[] {
  const result: (number | undefined)[] = [];
  let value = 0;
  candles.forEach((c, i) => {
    const close = candles[i - 1]?.close;
    const range =
      close === undefined
        ? c.high - c.low
        : Math.max(c.high - c.low, Math.abs(c.high - close), Math.abs(c.low - close));
    if (i < period) {
      value += range / period;
      result.push(i === period - 1 ? value : undefined);
    } else {
      value = (value * (period - 1) + range) / period;
      result.push(value);
    }
  });
  return result;
}

/**
 * Fair value gaps (ICT): bullish where a bar's low stays above the high of the bar two before,
 * bearish where its high stays below that bar's low; the middle bar is the impulse. A gap
 * smaller than `minSize` times the ATR 14 is left out. Price coming back into a gap fills it
 * from its edge (the box shrinks), and going through it fills it completely. Open gaps reach
 * the last bar; only the latest `max` open ones are kept, and filled ones only if `showFilled`.
 */
export function fairValueGaps(
  candles: Candle[],
  minSize: number,
  showFilled: boolean,
  max: number,
): FairValueGap[] {
  const atr = trueRanges(candles, 14);
  const open: FairValueGap[] = [];
  const filled: FairValueGap[] = [];
  candles.forEach((c, i) => {
    for (const gap of [...open]) {
      if (gap.kind === 'bull' && c.low < gap.top) {
        gap.top = Math.max(c.low, gap.bottom);
      } else if (gap.kind === 'bear' && c.high > gap.bottom) {
        gap.bottom = Math.min(c.high, gap.top);
      }
      if (gap.top <= gap.bottom) {
        gap.filled = true;
        gap.to = c.time;
        open.splice(open.indexOf(gap), 1);
        filled.push(gap);
      }
    }
    const first = candles[i - 2];
    if (!first) return;
    const least = minSize > 0 ? minSize * (atr[i] ?? Infinity) : 0;
    if (c.low > first.high && c.low - first.high >= least) {
      open.push({
        kind: 'bull',
        from: first.time,
        to: c.time,
        top: c.low,
        bottom: first.high,
        filled: false,
      });
    } else if (c.high < first.low && first.low - c.high >= least) {
      open.push({
        kind: 'bear',
        from: first.time,
        to: c.time,
        top: first.low,
        bottom: c.high,
        filled: false,
      });
    }
  });
  const last = candles.at(-1)?.time ?? 0;
  const shown = open.slice(-Math.max(0, max)).map((gap) => ({ ...gap, to: last }));
  return [...(showFilled ? filled : []), ...shown].sort((a, b) => a.from - b.from);
}

/** A swing high or low, labelled against the previous one of its kind. */
export interface Swing {
  kind: 'high' | 'low';
  time: number;
  price: number;
  /** Higher high, lower high, higher low or lower low; none for the first of its kind. */
  label: 'HH' | 'LH' | 'HL' | 'LL' | null;
}

/** A break of structure: the close beyond the last swing, with the trend (BOS) or against it (CHoCH). */
export interface StructureBreak {
  kind: 'bos' | 'choch';
  direction: 'bull' | 'bear';
  /** The swing broken. */
  from: number;
  /** The bar that closed beyond it. */
  to: number;
  price: number;
}

/**
 * Market structure: swing highs (a high above the `length` bars on each side) and lows, known
 * only `length` bars later as on a live chart, labelled HH/LH/HL/LL. A close above the last
 * unbroken swing high breaks it upwards: a BOS while the structure was already bullish, a CHoCH
 * (change of character) when it was bearish; lows mirror it. The first break sets the trend
 * and counts as a BOS.
 */
export function marketStructure(
  candles: Candle[],
  length: number,
): { swings: Swing[]; breaks: StructureBreak[] } {
  const swings: Swing[] = [];
  const breaks: StructureBreak[] = [];
  const isPivot = (i: number, high: boolean) => {
    const value = high ? candles[i].high : candles[i].low;
    for (let k = 1; k <= length; k++) {
      const left = high ? candles[i - k].high : candles[i - k].low;
      const right = high ? candles[i + k].high : candles[i + k].low;
      if (high ? !(value > left && value >= right) : !(value < left && value <= right)) {
        return false;
      }
    }
    return true;
  };
  let lastHigh: { swing: Swing; broken: boolean } | null = null;
  let lastLow: { swing: Swing; broken: boolean } | null = null;
  let trend = 0;
  candles.forEach((c, j) => {
    const i = j - length;
    if (i >= length) {
      if (isPivot(i, true)) {
        const price = candles[i].high;
        const before = lastHigh?.swing.price;
        const label = before === undefined ? null : price > before ? 'HH' : 'LH';
        const swing: Swing = { kind: 'high', time: candles[i].time, price, label };
        swings.push(swing);
        lastHigh = { swing, broken: false };
      }
      if (isPivot(i, false)) {
        const price = candles[i].low;
        const before = lastLow?.swing.price;
        const label = before === undefined ? null : price < before ? 'LL' : 'HL';
        const swing: Swing = { kind: 'low', time: candles[i].time, price, label };
        swings.push(swing);
        lastLow = { swing, broken: false };
      }
    }
    if (lastHigh && !lastHigh.broken && c.close > lastHigh.swing.price) {
      lastHigh.broken = true;
      breaks.push({
        kind: trend === -1 ? 'choch' : 'bos',
        direction: 'bull',
        from: lastHigh.swing.time,
        to: c.time,
        price: lastHigh.swing.price,
      });
      trend = 1;
    }
    if (lastLow && !lastLow.broken && c.close < lastLow.swing.price) {
      lastLow.broken = true;
      breaks.push({
        kind: trend === 1 ? 'choch' : 'bos',
        direction: 'bear',
        from: lastLow.swing.time,
        to: c.time,
        price: lastLow.swing.price,
      });
      trend = -1;
    }
  });
  return { swings, breaks };
}
