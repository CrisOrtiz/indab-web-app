import type { Bar, ChartAiLang } from './prompt.js';
import { drawJson, type PatternDrawing } from './patterns.js';
import type { Swing } from './swings.js';

/**
 * Smart money concepts found by code on the range's bars (Cris, 2026-12-15): market structure
 * breaks (BOS, CHoCH), order blocks, fair value gaps, liquidity sweeps, supply and demand zones,
 * AMD (ICT's "Power of 3") and Wyckoff trading ranges. Each comes with its exact prices and
 * ready drawings, so the model explains them instead of guessing them.
 */

type Dir = 'bullish' | 'bearish';

export interface StructureBreak {
  kind: 'BOS' | 'CHoCH';
  dir: Dir;
  /** The swing whose level was closed beyond. */
  swing: Swing;
  /** The bar that closed beyond it. */
  index: number;
}

export interface Zone {
  dir: Dir;
  /** First bar of the zone (the candle or base), and the last one it is drawn to. */
  start: number;
  end: number;
  top: number;
  bottom: number;
  /** Price came back into it after it formed (OB: mitigated; FVG: filled; zone: tested). */
  touched: boolean;
  /** For an FVG: price closed the whole gap. */
  filled?: boolean;
}

export interface Sweep {
  /** Buy-side liquidity (above a high) or sell-side (below a low). */
  side: 'buy-side' | 'sell-side';
  swing: Swing;
  /** The bar that wicked beyond the level and closed back. */
  index: number;
  /** Wick beyond the level. */
  extreme: number;
}

export interface Amd {
  /** The accumulation box. */
  start: number;
  end: number;
  high: number;
  low: number;
  /** The false move out of the box that came back in, if any. */
  manipulation: { index: number; side: 'above' | 'below'; extreme: number } | null;
  /** The close beyond the opposite side of the box, if any. */
  distribution: { index: number; dir: Dir } | null;
}

export interface Wyckoff {
  schematic: 'accumulation' | 'distribution';
  start: number;
  end: number;
  high: number;
  low: number;
  /** Spring (accumulation) or upthrust after distribution (UTAD), if any. */
  test: { index: number; extreme: number } | null;
  /** Sign of strength (close above the range) or of weakness (below), if any. */
  breakout: { index: number } | null;
  /** The schematic's phase: B (range), C (spring or UTAD seen), D/E (broke out). */
  phase: 'B' | 'C' | 'D/E';
}

export interface SmcFindings {
  structure: StructureBreak[];
  /** Trend after the last break: the direction the structure points to. */
  trend: Dir | null;
  orderBlocks: Zone[];
  fvgs: Zone[];
  sweeps: Sweep[];
  /** Equal highs or lows still unswept: resting liquidity. */
  pools: { side: 'buy-side' | 'sell-side'; price: number; swings: Swing[] }[];
  zones: Zone[];
  amd: Amd[];
  wyckoff: Wyckoff[];
}

/** Items of each kind kept (the most recent). */
const KEEP = { structure: 6, orderBlocks: 3, fvgs: 4, sweeps: 4, pools: 3, zones: 4, amd: 2 };
/** A gap smaller than this many ATRs is noise. */
const FVG_MIN_ATR = 0.3;

const LABELS: Record<ChartAiLang, Record<string, string>> = {
  es: {
    BOS: 'BOS',
    CHoCH: 'CHoCH',
    obBull: 'Order block alcista',
    obBear: 'Order block bajista',
    fvgBull: 'FVG alcista',
    fvgBear: 'FVG bajista',
    sweep: 'Barrido de liquidez',
    demand: 'Zona de demanda',
    supply: 'Zona de oferta',
    accumulation: 'AMD: acumulación',
    amdMove: 'AMD: manipulación y distribución',
    wyckoffAcc: 'Wyckoff: acumulación',
    wyckoffDist: 'Wyckoff: distribución',
  },
  en: {
    BOS: 'BOS',
    CHoCH: 'CHoCH',
    obBull: 'Bullish order block',
    obBear: 'Bearish order block',
    fvgBull: 'Bullish FVG',
    fvgBear: 'Bearish FVG',
    sweep: 'Liquidity sweep',
    demand: 'Demand zone',
    supply: 'Supply zone',
    accumulation: 'AMD: accumulation',
    amdMove: 'AMD: manipulation and distribution',
    wyckoffAcc: 'Wyckoff accumulation',
    wyckoffDist: 'Wyckoff distribution',
  },
  pt: {
    BOS: 'BOS',
    CHoCH: 'CHoCH',
    obBull: 'Order block de alta',
    obBear: 'Order block de baixa',
    fvgBull: 'FVG de alta',
    fvgBear: 'FVG de baixa',
    sweep: 'Varredura de liquidez',
    demand: 'Zona de demanda',
    supply: 'Zona de oferta',
    accumulation: 'AMD: acumulação',
    amdMove: 'AMD: manipulação e distribuição',
    wyckoffAcc: 'Wyckoff: acumulação',
    wyckoffDist: 'Wyckoff: distribuição',
  },
};

interface Context {
  bars: readonly Bar[];
  first: number;
  last: number;
  atr: number;
}

const bullish = (b: Bar) => b[4] > b[1];
const bearish = (b: Bar) => b[4] < b[1];
const body = (b: Bar) => Math.abs(b[4] - b[1]);

/**
 * BOS and CHoCH: a close beyond the last swing high (or low) not yet broken. A break against the
 * trend the previous break set is a CHoCH (change of character), one with it a BOS.
 */
function structureBreaks(ctx: Context, swings: readonly Swing[]): StructureBreak[] {
  const out: StructureBreak[] = [];
  let trend: Dir | null = null;
  const broken = new Set<Swing>();
  for (let i = ctx.first; i <= ctx.last; i++) {
    const close = ctx.bars[i][4];
    // The latest swing of each kind confirmed before this bar (2 bars to its right).
    const known = swings.filter((s) => s.index + 2 < i && !broken.has(s));
    const high = [...known].reverse().find((s) => s.kind === 'high');
    const low = [...known].reverse().find((s) => s.kind === 'low');
    for (const [swing, dir] of [
      [high, 'bullish'],
      [low, 'bearish'],
    ] as const) {
      if (!swing) continue;
      const beyond = dir === 'bullish' ? close > swing.price : close < swing.price;
      if (!beyond) continue;
      out.push({ kind: trend && trend !== dir ? 'CHoCH' : 'BOS', dir, swing, index: i });
      trend = dir;
      // A break also uses up the older swings of that side it closed beyond.
      for (const s of swings) {
        if (s.kind === swing.kind && s.index <= swing.index) {
          if (dir === 'bullish' ? close > s.price : close < s.price) broken.add(s);
        }
      }
    }
  }
  return out;
}

/**
 * The order block of a structure break: the last opposite candle before the impulse that broke
 * it (the impulse starts at the most extreme bar between the swing and the break).
 */
function orderBlock(ctx: Context, brk: StructureBreak): Zone | null {
  const up = brk.dir === 'bullish';
  let origin = brk.swing.index;
  for (let i = brk.swing.index; i < brk.index; i++) {
    if (up ? ctx.bars[i][3] < ctx.bars[origin][3] : ctx.bars[i][2] > ctx.bars[origin][2]) {
      origin = i;
    }
  }
  for (let i = origin; i >= Math.max(0, origin - 5); i--) {
    const b = ctx.bars[i];
    if (up ? !bearish(b) : !bullish(b)) continue;
    let touched = false;
    for (let j = brk.index + 1; j <= ctx.last && !touched; j++) {
      touched = up ? ctx.bars[j][3] <= b[2] : ctx.bars[j][2] >= b[3];
    }
    return { dir: brk.dir, start: i, end: ctx.last, top: b[2], bottom: b[3], touched };
  }
  return null;
}

/** Fair value gaps: candle 1's high below candle 3's low (bullish), or the reverse. */
function fairValueGaps(ctx: Context): Zone[] {
  const out: Zone[] = [];
  for (let i = Math.max(ctx.first, 2); i <= ctx.last; i++) {
    const [a, c] = [ctx.bars[i - 2], ctx.bars[i]];
    for (const dir of ['bullish', 'bearish'] as const) {
      const [bottom, top] = dir === 'bullish' ? [a[2], c[3]] : [c[2], a[3]];
      if (top - bottom < FVG_MIN_ATR * ctx.atr) continue;
      let touched = false;
      let filled = false;
      let end = ctx.last;
      for (let j = i + 1; j <= ctx.last; j++) {
        const [high, low] = [ctx.bars[j][2], ctx.bars[j][3]];
        if (dir === 'bullish' ? low < top : high > bottom) touched = true;
        if (dir === 'bullish' ? low <= bottom : high >= top) {
          filled = true;
          end = j;
          break;
        }
      }
      out.push({ dir, start: i - 2, end, top, bottom, touched, filled });
    }
  }
  return out;
}

/**
 * Liquidity sweeps: the first bar past a swing's level that wicks beyond it and closes back
 * (the stops above a high or below a low taken, then rejected).
 */
function sweeps(ctx: Context, swings: readonly Swing[]): Sweep[] {
  const out: Sweep[] = [];
  for (const s of swings) {
    const high = s.kind === 'high';
    for (let i = s.index + 3; i <= ctx.last; i++) {
      const b = ctx.bars[i];
      const wick = high ? b[2] > s.price : b[3] < s.price;
      if (!wick) continue;
      const back = high ? b[4] < s.price : b[4] > s.price;
      if (back) {
        out.push({
          side: high ? 'buy-side' : 'sell-side',
          swing: s,
          index: i,
          extreme: high ? b[2] : b[3],
        });
      }
      break;
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Equal highs or lows (within a tenth of an ATR) that no bar has traded beyond since. */
function liquidityPools(ctx: Context, swings: readonly Swing[]) {
  const out: SmcFindings['pools'] = [];
  for (const kind of ['high', 'low'] as const) {
    const list = swings.filter((s) => s.kind === kind);
    for (let i = list.length - 1; i > 0; i--) {
      const group = list.filter((s) => Math.abs(s.price - list[i].price) <= 0.1 * ctx.atr);
      if (group.length < 2 || group[group.length - 1] !== list[i]) continue;
      const price = kind === 'high' ? Math.max(...group.map((s) => s.price)) : Math.min(...group.map((s) => s.price));
      let taken = false;
      for (let j = list[i].index + 1; j <= ctx.last && !taken; j++) {
        taken = kind === 'high' ? ctx.bars[j][2] > price : ctx.bars[j][3] < price;
      }
      if (taken || out.some((p) => p.price === price)) continue;
      out.push({ side: kind === 'high' ? 'buy-side' : 'sell-side', price, swings: group });
    }
  }
  return out;
}

/**
 * Supply and demand zones: a base of 1 to 3 small candles followed by an explosive candle (body
 * of 1.5 ATR or more) leaving it. The zone spans the base's wicks.
 */
function supplyDemand(ctx: Context): Zone[] {
  const out: Zone[] = [];
  for (let i = Math.max(ctx.first + 1, 1); i <= ctx.last; i++) {
    const leg = ctx.bars[i];
    if (body(leg) < 1.5 * ctx.atr) continue;
    const dir: Dir = bullish(leg) ? 'bullish' : 'bearish';
    let start = i;
    while (start - 1 >= ctx.first && i - start < 3 && body(ctx.bars[start - 1]) <= 0.5 * ctx.atr) {
      start--;
    }
    if (start === i) continue;
    const base = ctx.bars.slice(start, i);
    const top = Math.max(...base.map((b) => b[2]));
    const bottom = Math.min(...base.map((b) => b[3]));
    let touched = false;
    for (let j = i + 1; j <= ctx.last && !touched; j++) {
      touched = dir === 'bullish' ? ctx.bars[j][3] <= top : ctx.bars[j][2] >= bottom;
    }
    out.push({ dir, start, end: ctx.last, top, bottom, touched });
  }
  return out;
}

/**
 * Tight trading ranges: the longest runs of at least `minBars` bars whose high and low stay
 * within `width`, not overlapping.
 */
function ranges(ctx: Context, width: number, minBars: number) {
  const out: { start: number; end: number; high: number; low: number }[] = [];
  let i = ctx.first;
  while (i <= ctx.last) {
    let [high, low] = [ctx.bars[i][2], ctx.bars[i][3]];
    let end = i;
    while (end + 1 <= ctx.last) {
      const b = ctx.bars[end + 1];
      if (Math.max(high, b[2]) - Math.min(low, b[3]) > width) break;
      [high, low] = [Math.max(high, b[2]), Math.min(low, b[3])];
      end++;
    }
    if (end - i + 1 >= minBars) {
      out.push({ start: i, end, high, low });
      i = end + 1;
    } else {
      i++;
    }
  }
  return out;
}

/**
 * After a box, a false move out of one side that closes back in within `back` bars
 * (manipulation, a spring or an upthrust), then a close beyond the other side.
 */
function afterBox(
  ctx: Context,
  box: { end: number; high: number; low: number },
  look: number,
  back: number,
) {
  let fake: { index: number; side: 'above' | 'below'; extreme: number } | null = null;
  let breakout: { index: number; dir: Dir } | null = null;
  for (let i = box.end + 1; i <= Math.min(ctx.last, box.end + look); i++) {
    const b = ctx.bars[i];
    if (!fake) {
      const side = b[2] > box.high ? 'above' : b[3] < box.low ? 'below' : null;
      if (!side) continue;
      // Back inside within `back` bars: a false move. A close beyond that stays out is a breakout.
      for (let j = i; j <= Math.min(ctx.last, i + back); j++) {
        const c = ctx.bars[j][4];
        if (c <= box.high && c >= box.low) {
          const wicks = ctx.bars.slice(i, j + 1);
          const extreme =
            side === 'above' ? Math.max(...wicks.map((w) => w[2])) : Math.min(...wicks.map((w) => w[3]));
          fake = { index: i, side, extreme };
          i = j;
          break;
        }
      }
      if (!fake) {
        breakout = { index: i, dir: side === 'above' ? 'bullish' : 'bearish' };
        break;
      }
      continue;
    }
    const close = b[4];
    if (fake.side === 'below' ? close > box.high : close < box.low) {
      breakout = { index: i, dir: fake.side === 'below' ? 'bullish' : 'bearish' };
      break;
    }
  }
  return { fake, breakout };
}

/** AMD (Power of 3): accumulation box, false move out of it, real move the other way. */
function amd(ctx: Context): Amd[] {
  return ranges(ctx, 2.5 * ctx.atr, 8).map((box) => {
    const length = box.end - box.start + 1;
    const { fake, breakout } = afterBox(ctx, box, 3 * length, 5);
    return {
      ...box,
      manipulation: fake,
      // A real move without a false one first is a breakout, not AMD's distribution.
      distribution: fake ? breakout : null,
    };
  });
}

/** Wyckoff trading ranges: a long range after a trend, with a spring or UTAD and a breakout. */
function wyckoff(ctx: Context): Wyckoff[] {
  const out: Wyckoff[] = [];
  for (const box of ranges(ctx, 6 * ctx.atr, 20)) {
    const width = box.high - box.low;
    const length = box.end - box.start + 1;
    const before = ctx.bars[Math.max(0, box.start - length)][4];
    const schematic =
      before > box.high + width ? 'accumulation' : before < box.low - width ? 'distribution' : null;
    if (!schematic) continue;
    const { fake, breakout } = afterBox(ctx, box, 2 * length, 3);
    const wanted = schematic === 'accumulation' ? 'below' : 'above';
    const test = fake && fake.side === wanted ? { index: fake.index, extreme: fake.extreme } : null;
    out.push({
      schematic,
      ...box,
      test,
      breakout: breakout ? { index: breakout.index } : null,
      phase: breakout ? 'D/E' : test ? 'C' : 'B',
    });
  }
  return out;
}

/** All smart money concepts of the range, the most recent of each kind. */
export function detectSmc(
  bars: readonly Bar[],
  swings: readonly Swing[],
  opts: { first: number; last: number; atr: number },
): SmcFindings {
  const ctx: Context = { bars, first: opts.first, last: opts.last, atr: opts.atr };
  const empty: SmcFindings = {
    structure: [],
    trend: null,
    orderBlocks: [],
    fvgs: [],
    sweeps: [],
    pools: [],
    zones: [],
    amd: [],
    wyckoff: [],
  };
  if (!(opts.atr > 0) || opts.last - opts.first < 5) return empty;
  const breaks = structureBreaks(ctx, swings);
  const blocks = breaks
    .map((b) => orderBlock(ctx, b))
    .filter((z): z is Zone => !!z)
    // Two breaks can share their order block: it is listed once.
    .filter((z, i, list) => list.findIndex((x) => x.start === z.start) === i)
    // Unmitigated blocks first, then the most recent.
    .sort((a, b) => Number(a.touched) - Number(b.touched) || b.start - a.start);
  const fvgs = fairValueGaps(ctx).sort(
    (a, b) => Number(a.filled) - Number(b.filled) || b.start - a.start,
  );
  const zones = supplyDemand(ctx).sort(
    (a, b) => Number(a.touched) - Number(b.touched) || b.start - a.start,
  );
  return {
    structure: breaks.slice(-KEEP.structure),
    trend: breaks.length ? breaks[breaks.length - 1].dir : null,
    orderBlocks: blocks.slice(0, KEEP.orderBlocks),
    fvgs: fvgs.slice(0, KEEP.fvgs),
    sweeps: sweeps(ctx, swings).slice(-KEEP.sweeps),
    pools: liquidityPools(ctx, swings).slice(0, KEEP.pools),
    zones: zones.slice(0, KEEP.zones),
    amd: amd(ctx).slice(-KEEP.amd),
    wyckoff: wyckoff(ctx).slice(-1),
  };
}

/** Trading session of a bar's open (UTC): Asia, London or New York. */
export function sessionOf(time: number): string {
  const hour = new Date(time * 1000).getUTCHours();
  if (hour < 7) return 'Asia';
  if (hour < 12) return 'London';
  if (hour < 21) return 'New York';
  return 'late New York';
}

/** The prompt block of the findings, and their ready drawings keyed by tag ("OB1", "FVG2"…). */
export function smcBlock(
  f: SmcFindings,
  bars: readonly Bar[],
  barSeconds: number,
  p: (n: number) => string,
  when: (t: number) => string,
  lang: ChartAiLang,
): string[] {
  const L = LABELS[lang];
  const t = (i: number) => bars[i][0];
  const intraday = barSeconds < 86400;
  const session = (i: number) => (intraday ? ` (${sessionOf(t(i))} session)` : '');
  const json = (d: PatternDrawing[]) => drawJson(d, p);
  const rect = (z: Zone, label: string): PatternDrawing => ({
    kind: 'rect',
    label,
    points: [
      { time: t(z.start), price: z.top },
      { time: t(z.end), price: z.bottom },
    ],
    stop: null,
  });
  const lines: string[] = [
    'SMART MONEY CONCEPTS FOUND BY CODE (fixed rules on these bars; each item has its ready ' +
      '"draw" objects, copy them exactly when you draw it):',
    `- Structure after the last break: ${f.trend ?? 'no break in the range'}.`,
  ];
  lines.push('Market structure breaks (a close beyond the last unbroken swing; CHoCH = against ' + 'the previous break):');
  if (!f.structure.length) lines.push('  - none');
  f.structure.forEach((b, i) => {
    const d: PatternDrawing = {
      kind: 'trend',
      label: L[b.kind],
      points: [
        { time: b.swing.time, price: b.swing.price },
        { time: t(b.index), price: b.swing.price },
      ],
      stop: null,
    };
    lines.push(
      `  - S${i + 1} ${b.kind} ${b.dir}: close ${p(bars[b.index][4])} at ${when(t(b.index))} ` +
        `beyond the swing ${b.swing.kind} ${p(b.swing.price)} of ${when(b.swing.time)}. ` +
        `Draw: ${json([d])}`,
    );
  });
  const zoneLine = (z: Zone, tag: string, label: string, state: string) =>
    `  - ${tag} ${z.dir} ${p(z.bottom)} to ${p(z.top)}, from ${when(t(z.start))}${session(z.start)}, ` +
    `${state}. Draw: ${json([rect(z, label)])}`;
  lines.push('Order blocks (last opposite candle before the impulse that broke structure):');
  if (!f.orderBlocks.length) lines.push('  - none');
  f.orderBlocks.forEach((z, i) =>
    lines.push(
      zoneLine(
        z,
        `OB${i + 1}`,
        z.dir === 'bullish' ? L['obBull'] : L['obBear'],
        z.touched ? 'mitigated (price came back into it)' : 'unmitigated',
      ),
    ),
  );
  lines.push(`Fair value gaps (gap between candle 1 and candle 3, at least ${FVG_MIN_ATR} ATR):`);
  if (!f.fvgs.length) lines.push('  - none');
  f.fvgs.forEach((z, i) =>
    lines.push(
      zoneLine(
        z,
        `FVG${i + 1}`,
        z.dir === 'bullish' ? L['fvgBull'] : L['fvgBear'],
        z.filled ? `filled at ${when(t(z.end))}` : z.touched ? 'partly filled' : 'open',
      ),
    ),
  );
  lines.push('Liquidity sweeps (a wick beyond a swing that closed back):');
  if (!f.sweeps.length) lines.push('  - none');
  f.sweeps.forEach((s, i) => {
    const d: PatternDrawing = {
      kind: 'trend',
      label: L['sweep'],
      points: [
        { time: s.swing.time, price: s.swing.price },
        { time: t(s.index), price: s.swing.price },
      ],
      stop: null,
    };
    lines.push(
      `  - L${i + 1} ${s.side} liquidity at ${p(s.swing.price)} (swing of ${when(s.swing.time)}) ` +
        `swept at ${when(t(s.index))}${session(s.index)}: wick to ${p(s.extreme)}, close ` +
        `${p(bars[s.index][4])}. Draw: ${json([d])}`,
    );
  });
  lines.push('Resting liquidity (equal highs or lows not taken yet):');
  if (!f.pools.length) lines.push('  - none');
  f.pools.forEach((pool) =>
    lines.push(
      `  - ${pool.side} at ${p(pool.price)} (${pool.swings.length} swings: ` +
        `${pool.swings.map((s) => when(s.time)).join(', ')})`,
    ),
  );
  lines.push('Supply and demand zones (a base of small candles left by an explosive candle):');
  if (!f.zones.length) lines.push('  - none');
  f.zones.forEach((z, i) =>
    lines.push(
      zoneLine(
        z,
        `Z${i + 1}`,
        z.dir === 'bullish' ? L['demand'] : L['supply'],
        `${z.dir === 'bullish' ? 'demand' : 'supply'}, ${z.touched ? 'tested since' : 'fresh'}`,
      ),
    ),
  );
  lines.push(
    'AMD / Power of 3 (accumulation: a tight box; manipulation: a false move out of it that ' +
      'closes back in; distribution: the real move beyond the other side):',
  );
  if (!f.amd.length) lines.push('  - none');
  f.amd.forEach((a, i) => {
    const box: Zone = { dir: 'bullish', start: a.start, end: a.end, top: a.high, bottom: a.low, touched: false };
    const draw: PatternDrawing[] = [rect(box, L['accumulation'])];
    let text =
      `  - A${i + 1} accumulation ${p(a.low)} to ${p(a.high)}, ${when(t(a.start))}` +
      `${session(a.start)} to ${when(t(a.end))}`;
    if (a.manipulation) {
      const m = a.manipulation;
      text += `; manipulation ${m.side} the box at ${when(t(m.index))}${session(m.index)} to ${p(m.extreme)}`;
      if (a.distribution) {
        const d = a.distribution;
        text += `; distribution ${d.dir}, close beyond the box at ${when(t(d.index))}${session(d.index)}`;
        draw.push({
          kind: 'arrow',
          label: L['amdMove'],
          points: [
            { time: t(m.index), price: m.extreme },
            { time: t(d.index), price: bars[d.index][4] },
          ],
          stop: null,
        });
      } else {
        text += '; no distribution yet (price has not closed beyond the other side)';
      }
    } else {
      text += '; no manipulation yet';
    }
    lines.push(`${text}. Draw: ${json(draw)}`);
  });
  lines.push(
    'Wyckoff trading range (a long range after a trend; spring/UTAD: a false break that closes ' +
      'back in; SOS/SOW: the close out of the range):',
  );
  if (!f.wyckoff.length) lines.push('  - none');
  f.wyckoff.forEach((w) => {
    const box: Zone = { dir: 'bullish', start: w.start, end: w.end, top: w.high, bottom: w.low, touched: false };
    const label = w.schematic === 'accumulation' ? L['wyckoffAcc'] : L['wyckoffDist'];
    const test = w.test
      ? `; ${w.schematic === 'accumulation' ? 'spring' : 'UTAD'} at ${when(t(w.test.index))} to ${p(w.test.extreme)}`
      : '';
    const out = w.breakout
      ? `; ${w.schematic === 'accumulation' ? 'SOS' : 'SOW'} close at ${when(t(w.breakout.index))}`
      : '';
    lines.push(
      `  - ${w.schematic} schematic, range ${p(w.low)} to ${p(w.high)}, ${when(t(w.start))} to ` +
        `${when(t(w.end))}${test}${out}; phase ${w.phase}. Draw: ${json([rect(box, label)])}`,
    );
  });
  return lines;
}
