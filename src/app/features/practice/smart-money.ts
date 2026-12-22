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
  const shown = (max > 0 ? open.slice(-max) : []).map((gap) => ({ ...gap, to: last }));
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

/** Highs and lows of the day, week or month before the current one. */
export type PeriodKind = 'day' | 'week' | 'month';

/** A previous period's high and low, drawn over the current period's bars. */
export interface PeriodLevels {
  kind: PeriodKind;
  from: number;
  to: number;
  high: number;
  low: number;
}

/** The key of a trading day's week (Monday to Friday, from Sunday 17:00 New York) or month. */
function periodKey(day: number, kind: PeriodKind): number {
  if (kind === 'day') return day;
  // Day 0 (1970-01-01) was a Thursday: day 4 was the first Monday.
  if (kind === 'week') return Math.floor((day + 3) / 7);
  const date = new Date(day * 86_400_000);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

/**
 * The high and low of the previous day, week and month (PDH/PDL, PWH/PWL, PMH/PML) over the
 * current one, by trading days (17:00 New York). Only when the bars loaded hold the whole
 * previous period: the first period counts only if it starts near its open.
 */
export function previousLevels(candles: Candle[], kinds: PeriodKind[]): PeriodLevels[] {
  const result: PeriodLevels[] = [];
  if (!candles.length) return result;
  const days = candles.map((c) => tradingDay(c.time));
  for (const kind of kinds) {
    const keys = days.map((day) => periodKey(day, kind));
    const current = keys.at(-1)!;
    const start = keys.indexOf(current);
    const previous = keys[start - 1];
    if (previous === undefined) continue;
    const first = keys.indexOf(previous);
    if (first === 0) {
      // Whole only if it opens on the period's first trading day, near 17:00 New York.
      const opened = (newYorkMinute(candles[0].time) - ROLLOVER + DAY) % DAY;
      const firstDay = days[0];
      const periodStart =
        kind === 'day'
          ? firstDay
          : (() => {
              let d = firstDay;
              while (periodKey(d - 1, kind) === previous) d--;
              return d;
            })();
      // A week's first trading day is Monday (opening Sunday evening).
      if (opened > 90 || firstDay !== periodStart) continue;
    }
    const bars = candles.slice(first, start);
    result.push({
      kind,
      from: candles[start].time,
      to: candles.at(-1)!.time,
      high: Math.max(...bars.map((c) => c.high)),
      low: Math.min(...bars.map((c) => c.low)),
    });
  }
  return result;
}

/** An order block: the last opposite candle before a move that broke structure. */
export interface OrderBlock {
  kind: 'bull' | 'bear';
  /** The order block's candle. */
  from: number;
  /** The bar that closed through it, or the last bar while it holds. */
  to: number;
  top: number;
  bottom: number;
  broken: boolean;
}

/**
 * Order blocks (ICT): for each break of structure (see `marketStructure`), the move's origin
 * (the lowest low between the swing and the break, for a break up) and the last down candle at
 * or before it (up to 10 bars back; the origin bar itself if there is none) is a bullish block,
 * from its low to its high. Breaks down mirror it with the last up candle. A close beyond the
 * block's far side breaks it. The latest `max` holding blocks, broken ones if `showBroken`.
 */
export function orderBlocks(
  candles: Candle[],
  length: number,
  showBroken: boolean,
  max: number,
): OrderBlock[] {
  const index = new Map(candles.map((c, i) => [c.time, i]));
  const seen = new Set<string>();
  const holding: OrderBlock[] = [];
  const broken: OrderBlock[] = [];
  for (const b of marketStructure(candles, length).breaks) {
    const s = index.get(b.from)!;
    const j = index.get(b.to)!;
    const bull = b.direction === 'bull';
    let origin = s;
    for (let i = s; i <= j; i++) {
      if (bull ? candles[i].low < candles[origin].low : candles[i].high > candles[origin].high) {
        origin = i;
      }
    }
    let block = origin;
    for (let i = origin; i >= Math.max(0, origin - 10); i--) {
      const c = candles[i];
      if (bull ? c.close < c.open : c.close > c.open) {
        block = i;
        break;
      }
    }
    const key = `${b.direction}${block}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const c = candles[block];
    const ob: OrderBlock = {
      kind: b.direction,
      from: c.time,
      to: candles.at(-1)!.time,
      top: c.high,
      bottom: c.low,
      broken: false,
    };
    for (let i = j + 1; i < candles.length; i++) {
      if (bull ? candles[i].close < ob.bottom : candles[i].close > ob.top) {
        ob.broken = true;
        ob.to = candles[i].time;
        break;
      }
    }
    (ob.broken ? broken : holding).push(ob);
  }
  const shown = max > 0 ? holding.sort((a, b) => a.from - b.from).slice(-max) : [];
  return [...(showBroken ? broken : []), ...shown].sort((a, b) => a.from - b.from);
}

/** Equal highs or lows: two swings at about the same price, liquidity resting beyond them. */
export interface EqualLevel {
  kind: 'high' | 'low';
  /** The first of the two swings. */
  from: number;
  /** The bar that took the level, or the last bar while it rests. */
  to: number;
  price: number;
  /** Taken by a wick that closed back inside (a sweep); null while it rests. */
  swept: boolean | null;
}

/** A sweep: a wick beyond a swing that closed back inside, taking the liquidity there. */
export interface Sweep {
  kind: 'high' | 'low';
  /** The swing swept. */
  from: number;
  /** The bar that swept it. */
  to: number;
  price: number;
}

/**
 * Liquidity (ICT): every swing high or low (`length` bars each side, known `length` bars later)
 * holds stops beyond it. Two swings of a kind closer than `tolerance` times the ATR 14 are equal
 * highs or lows (EQH/EQL). The first bar that trades beyond a level takes it: a sweep when it
 * closes back inside.
 */
export function liquidity(
  candles: Candle[],
  length: number,
  tolerance: number,
): { equals: EqualLevel[]; sweeps: Sweep[] } {
  const atr = trueRanges(candles, 14);
  const equals: EqualLevel[] = [];
  const sweeps: Sweep[] = [];
  type Pool = { kind: 'high' | 'low'; time: number; price: number; equal?: EqualLevel };
  let pools: Pool[] = [];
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
  candles.forEach((c, j) => {
    // Levels taken by this bar.
    pools = pools.filter((pool) => {
      const high = pool.kind === 'high';
      if (high ? c.high <= pool.price : c.low >= pool.price) return true;
      const back = high ? c.close < pool.price : c.close > pool.price;
      if (pool.equal) {
        pool.equal.to = c.time;
        pool.equal.swept = back;
      } else if (back) {
        sweeps.push({ kind: pool.kind, from: pool.time, to: c.time, price: pool.price });
      }
      return false;
    });
    const i = j - length;
    if (i < length) return;
    for (const high of [true, false]) {
      if (!isPivot(i, high)) continue;
      const kind = high ? 'high' : 'low';
      const price = high ? candles[i].high : candles[i].low;
      // Before the ATR has its 14 bars, nothing counts as equal.
      const near = atr[j] === undefined ? -1 : atr[j]! * tolerance;
      const match = [...pools]
        .reverse()
        .find((p) => p.kind === kind && !p.equal && Math.abs(p.price - price) <= near);
      if (match) {
        const level = high ? Math.max(match.price, price) : Math.min(match.price, price);
        const equal: EqualLevel = {
          kind,
          from: match.time,
          to: candles.at(-1)!.time,
          price: level,
          swept: null,
        };
        equals.push(equal);
        pools = pools.filter((p) => p !== match);
        pools.push({ kind, time: match.time, price: level, equal });
      } else {
        pools.push({ kind, time: candles[i].time, price });
      }
    }
  });
  return { equals, sweeps };
}

/**
 * The dealing range of the last leg (Cris, 2026-12-15: premium/discount with the OTE, ICT): from
 * the last confirmed swing to the opposite one before it, stretched to the extreme the price made
 * since. `up` when the leg ran from a low to a high (the price retraces down into its discount),
 * `down` the other way. Null until a swing of each kind is known.
 */
export interface DealingRange {
  direction: 'up' | 'down';
  /** The leg's first bar. */
  from: number;
  high: number;
  low: number;
}

/** Retracements of the optimal trade entry (OTE): 62% to 79% of the leg, 70.5% its sweet spot. */
export const OTE_LEVELS = { start: 0.62, sweet: 0.705, end: 0.79 };

export function dealingRange(candles: Candle[], length: number): DealingRange | null {
  const { swings } = marketStructure(candles, length);
  const last = (kind: Swing['kind']) => [...swings].reverse().find((s) => s.kind === kind);
  const high = last('high');
  const low = last('low');
  if (!high || !low) {
    return null;
  }
  const up = high.time > low.time;
  const end = up ? high : low;
  // The leg keeps running while the price goes past its end.
  const after = candles.filter((c) => c.time > end.time);
  return {
    direction: up ? 'up' : 'down',
    from: up ? low.time : high.time,
    high: up ? after.reduce((max, c) => Math.max(max, c.high), high.price) : high.price,
    low: up ? low.price : after.reduce((min, c) => Math.min(min, c.low), low.price),
  };
}

/**
 * The OTE zone of a leg: 62% to 79% of it back from its end (in the discount after an up leg,
 * in the premium after a down leg), and its 70.5% sweet spot.
 */
export function oteZone(range: DealingRange): { top: number; bottom: number; sweet: number } {
  const size = range.high - range.low;
  const back = (ratio: number) =>
    range.direction === 'up' ? range.high - size * ratio : range.low + size * ratio;
  const [a, b] = [back(OTE_LEVELS.start), back(OTE_LEVELS.end)];
  return { top: Math.max(a, b), bottom: Math.min(a, b), sweet: back(OTE_LEVELS.sweet) };
}

/** Whether bar `i` is a swing high (or low): beyond the `length` bars on each side. */
function pivotAt(candles: Candle[], i: number, length: number, high: boolean): boolean {
  if (i - length < 0 || i + length >= candles.length) return false;
  const value = high ? candles[i].high : candles[i].low;
  for (let k = 1; k <= length; k++) {
    const left = high ? candles[i - k].high : candles[i - k].low;
    const right = high ? candles[i + k].high : candles[i + k].low;
    if (high ? !(value > left && value >= right) : !(value < left && value <= right)) {
      return false;
    }
  }
  return true;
}

/** The structure in force: from its protected low (or high) to the extreme the price made since. */
export interface StructureRange {
  /** `up` after a bullish break (the low is protected), `down` after a bearish one. */
  direction: 'up' | 'down';
  /** The protected level's bar, where the structure starts. */
  from: number;
  high: number;
  low: number;
}

/**
 * Market structure as TradingView's "SMC Structures and FVG" shows it (Cris, 2026-12-16), written
 * from its public description and the usual SMC teaching, not from its code. Once a first swing
 * (`length` bars each side) is broken, the structure has a direction and a protected level: in an
 * up structure, the lowest low of the move that made the last break. A break of the structure's
 * high after a pullback (a swing high confirmed since the last break) is a BOS; a break of the
 * protected low is a CHoCH and turns the structure down, protecting the move's highest high. A
 * break is a close beyond the level (`body`), or any trade beyond it.
 */
export function smcStructure(
  candles: Candle[],
  length: number,
  body = true,
): { breaks: StructureBreak[]; range: StructureRange | null } {
  const breaks: StructureBreak[] = [];
  let trend: 0 | 1 | -1 = 0;
  /** The protected low (up) or high (down). */
  let guard = -1;
  /** The highest high (up) or lowest low (down) since the last break. */
  let extreme = -1;
  /** The bar of the last break. */
  let since = 0;
  /** A pullback was confirmed since the last break: the extreme can be broken. */
  let armed = false;
  let swingHigh = -1;
  let swingLow = -1;
  const above = (c: Candle, price: number) => (body ? c.close : c.high) > price;
  const below = (c: Candle, price: number) => (body ? c.close : c.low) < price;
  /** The bar with the highest high (or lowest low) from `from` to `to`. */
  const extremeIn = (from: number, to: number, high: boolean) => {
    let best = from;
    for (let k = from; k <= to; k++) {
      if (high ? candles[k].high > candles[best].high : candles[k].low < candles[best].low) {
        best = k;
      }
    }
    return best;
  };
  const record = (kind: StructureBreak['kind'], bull: boolean, level: number, j: number) =>
    breaks.push({
      kind,
      direction: bull ? 'bull' : 'bear',
      from: candles[level].time,
      to: candles[j].time,
      price: bull ? candles[level].high : candles[level].low,
    });
  candles.forEach((c, j) => {
    // Swings are known `length` bars later, as on a live chart.
    const i = j - length;
    if (i >= length) {
      const high = pivotAt(candles, i, length, true);
      const low = pivotAt(candles, i, length, false);
      if (trend === 0) {
        if (high) swingHigh = i;
        if (low) swingLow = i;
      } else if (i >= since && (trend === 1 ? high : low)) {
        armed = true;
      }
    }
    if (trend === 0) {
      // The first break sets the direction and counts as a BOS.
      if (swingHigh >= 0 && above(c, candles[swingHigh].high)) {
        record('bos', true, swingHigh, j);
        trend = 1;
        guard = extremeIn(swingHigh, j, false);
      } else if (swingLow >= 0 && below(c, candles[swingLow].low)) {
        record('bos', false, swingLow, j);
        trend = -1;
        guard = extremeIn(swingLow, j, true);
      } else {
        return;
      }
      since = extreme = j;
      armed = false;
      return;
    }
    const up = trend === 1;
    if (up ? below(c, candles[guard].low) : above(c, candles[guard].high)) {
      // The protected level gives way: a change of character.
      record('choch', !up, guard, j);
      guard = extremeIn(guard, j, up);
      trend = up ? -1 : 1;
      since = extreme = j;
      armed = false;
      return;
    }
    if (armed && (up ? above(c, candles[extreme].high) : below(c, candles[extreme].low))) {
      record('bos', up, extreme, j);
      // The move's origin, from the level broken to the break, is protected now.
      guard = extremeIn(extreme, j, !up);
      since = extreme = j;
      armed = false;
      return;
    }
    if (up ? c.high > candles[extreme].high : c.low < candles[extreme].low) {
      extreme = j;
    }
  });
  if (trend === 0) {
    return { breaks, range: null };
  }
  const up = trend === 1;
  const end = extremeIn(guard, candles.length - 1, up);
  return {
    breaks,
    range: {
      direction: up ? 'up' : 'down',
      from: candles[guard].time,
      high: candles[up ? end : guard].high,
      low: candles[up ? guard : end].low,
    },
  };
}

/** A fair value gap as the SMC structures tool keeps it: whole, and the part still untouched. */
export interface SmcGap {
  kind: 'bull' | 'bear';
  /** The first bar of the three. */
  from: number;
  /** The last bar: only gaps still open are kept. */
  to: number;
  /** The whole gap. */
  top: number;
  bottom: number;
  /** What price has not traded into yet (the whole gap until it is mitigated). */
  openTop: number;
  openBottom: number;
  /** Price came back into it. */
  mitigated: boolean;
}

/**
 * Fair value gaps that are still open: a gap is mitigated once price trades into it and gone once
 * price has gone all the way through. The latest `max` are kept.
 */
export function smcGaps(candles: Candle[], max: number): SmcGap[] {
  const open: SmcGap[] = [];
  candles.forEach((c, i) => {
    for (let k = open.length - 1; k >= 0; k--) {
      const gap = open[k];
      if (gap.kind === 'bull' && c.low < gap.openTop) {
        gap.openTop = Math.max(c.low, gap.openBottom);
        gap.mitigated = true;
      } else if (gap.kind === 'bear' && c.high > gap.openBottom) {
        gap.openBottom = Math.min(c.high, gap.openTop);
        gap.mitigated = true;
      }
      if (gap.openTop <= gap.openBottom) {
        open.splice(k, 1);
      }
    }
    const first = candles[i - 2];
    if (!first) return;
    const add = (kind: SmcGap['kind'], top: number, bottom: number) =>
      open.push({
        kind,
        from: first.time,
        to: c.time,
        top,
        bottom,
        openTop: top,
        openBottom: bottom,
        mitigated: false,
      });
    if (c.low > first.high) {
      add('bull', c.low, first.high);
    } else if (c.high < first.low) {
      add('bear', first.low, c.high);
    }
  });
  const last = candles.at(-1)?.time ?? 0;
  return (max > 0 ? open.slice(-max) : []).map((gap) => ({ ...gap, to: last }));
}
