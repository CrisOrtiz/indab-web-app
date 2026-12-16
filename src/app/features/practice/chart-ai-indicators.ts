import type { Candle } from '../../core/models/practice';
import type { ShownIndicator } from './chart-indicators';
import { OVERLAY_KINDS, computeIndicator, indicatorLabel } from './indicators';
import {
  KILLZONES,
  PIVOT_LEVELS,
  fairValueGaps,
  liquidity,
  marketStructure,
  orderBlocks,
  pivotPoints,
  previousLevels,
  dealingRange,
  oteZone,
  sessionBoxes,
  smcGaps,
  smcStructure,
  type PeriodKind,
} from './smart-money';

/**
 * The indicators on the chart as the AI reads them (Cris, 2026-12-12: "que a la IA le lleguen no
 * solo el gráfico con los dibujos sino los indicadores tal cual están en el rango"): each one the
 * student has on, with their own settings, as the chart draws it over the range. Lines give one
 * value per bar of the range; boxes, levels and labels (fair value gaps, structure, order
 * blocks...) come as marks with their bars and prices. functions/src/ai/indicators.ts reads them.
 */
export interface AiIndicator {
  kind: string;
  /** As the chart names it, with its settings: "EMA 100", "BB 20 2", "BOS/CHoCH 5". */
  name: string;
  /** On the candles (prices) or in a pane of its own (an oscillator). */
  pane: 'price' | 'own';
  /** Its lines, one value per bar of the range (null where it draws none). */
  lines: AiLine[];
  /** What it draws over the candles in the range: zones, levels and labels. */
  marks: AiMark[];
}

export interface AiLine {
  name: string;
  values: (number | null)[];
}

/** A zone (top and bottom), a level (price from one bar to another) or a label at one bar. */
export interface AiMark {
  label: string;
  from: number;
  to?: number;
  price?: number;
  top?: number;
  bottom?: number;
}

/** Marks sent per indicator: the latest ones in the range (functions/src/ai/indicators.ts). */
export const AI_MARKS_MAX = 40;

/** Names of a line where the plot's key alone would not say what it is. */
const LINE_NAMES: Record<string, string> = {
  up: 'uptrend line',
  down: 'downtrend line',
  smoothing: 'smoothing (SMA)',
  plus: '+DI',
  minus: '-DI',
};

const PERIOD_LABELS: Record<PeriodKind, [string, string]> = {
  day: ['PDH (previous day high)', 'PDL (previous day low)'],
  week: ['PWH (previous week high)', 'PWL (previous week low)'],
  month: ['PMH (previous month high)', 'PML (previous month low)'],
};

const SESSION_NAMES: Record<string, string> = {
  asia: 'Asia killzone',
  london: 'London killzone',
  newYork: 'New York killzone',
};

/**
 * The indicators shown on the chart, computed over the chart's candles with the user's setup
 * (as the chart draws them), cut to the range `from`..`to`. Volume is left out: the bars carry it.
 */
export function aiIndicators(
  shown: readonly ShownIndicator[],
  candles: Candle[],
  from: number,
  to: number,
): AiIndicator[] {
  const range = candles.filter((c) => c.time >= from && c.time <= to);
  const inRange = (m: AiMark) => (m.to ?? m.from) >= from && m.from <= to;
  return shown
    .filter(({ indicator }) => indicator.kind !== 'volume')
    .map(({ indicator, config }): AiIndicator => {
      const name = indicatorLabel(indicator, config) ?? indicator.id;
      const overlay = OVERLAY_KINDS.includes(indicator.kind);
      const lines: AiLine[] = [];
      let marks: AiMark[] = [];
      if (overlay) {
        marks = overlayMarks(indicator.kind, candles, config.inputs);
      } else {
        const { plots, signals } = computeIndicator(indicator, candles, config);
        const keys = Object.keys(plots);
        for (const key of keys) {
          const byTime = new Map(plots[key].map((p) => [p.time, p.value]));
          lines.push({
            name: keys.length === 1 ? name : `${name} ${LINE_NAMES[key] ?? key}`,
            values: range.map((c) => {
              const value = byTime.get(c.time);
              return value === undefined || !Number.isFinite(value) ? null : value;
            }),
          });
        }
        marks = signals.map((s) => ({
          label: `${name} ${s.kind} signal`,
          from: s.time,
          price: candles.find((c) => c.time === s.time)?.close,
        }));
      }
      return {
        kind: indicator.kind,
        name,
        pane: indicator.pane,
        lines,
        marks: marks.filter(inRange).slice(-AI_MARKS_MAX),
      };
    });
}

/** What an overlay indicator draws, with the same inputs as `overlayShapes`, in words. */
function overlayMarks(
  kind: string,
  candles: Candle[],
  input: Record<string, number | boolean>,
): AiMark[] {
  switch (kind) {
    case 'sessions': {
      const windows = KILLZONES.filter((w) => input[w.key] !== false).map((w) => ({
        key: w.key,
        start: Number(input[`${w.key}Start`] ?? w.start),
        end: Number(input[`${w.key}End`] ?? w.end),
      }));
      return sessionBoxes(candles, windows).map((box) => ({
        label: SESSION_NAMES[box.key] ?? box.key,
        from: box.from,
        to: box.to,
        top: box.high,
        bottom: box.low,
      }));
    }
    case 'pivots':
      return pivotPoints(candles, Number(input['days'])).flatMap((day) =>
        PIVOT_LEVELS.map((level) => ({
          label: `Pivot ${level.toUpperCase()}`,
          from: day.from,
          to: day.to,
          price: day.levels[level],
        })),
      );
    case 'fvg':
      return fairValueGaps(
        candles,
        Number(input['minSize']),
        input['showFilled'] === true,
        Number(input['maxGaps']),
      ).map((gap) => ({
        label: `${gap.kind === 'bull' ? 'Bullish' : 'Bearish'} fair value gap${
          gap.filled ? ' (filled)' : ''
        }`,
        from: gap.from,
        to: gap.to,
        top: gap.top,
        bottom: gap.bottom,
      }));
    case 'structure': {
      const { swings, breaks } = marketStructure(candles, Number(input['swingLength']));
      const marks: AiMark[] = [];
      if (input['breaks'] !== false) {
        for (const b of breaks) {
          const name = b.kind === 'bos' ? 'BOS' : 'CHoCH';
          marks.push({
            label: `${name} ${b.direction === 'bull' ? 'up' : 'down'}`,
            from: b.from,
            to: b.to,
            price: b.price,
          });
        }
      }
      if (input['swings'] !== false) {
        for (const s of swings) {
          if (!s.label) continue;
          marks.push({ label: `${s.label} (swing ${s.kind})`, from: s.time, price: s.price });
        }
      }
      return marks.sort((a, b) => (a.to ?? a.from) - (b.to ?? b.from));
    }
    case 'levels': {
      const kinds = (['day', 'week', 'month'] as const).filter((k) => input[k] !== false);
      return previousLevels(candles, kinds).flatMap((period) =>
        (['high', 'low'] as const).map((side, i) => ({
          label: PERIOD_LABELS[period.kind][i],
          from: period.from,
          to: period.to,
          price: period[side],
        })),
      );
    }
    case 'orderblocks':
      return orderBlocks(
        candles,
        Number(input['swingLength']),
        input['showBroken'] === true,
        Number(input['maxBlocks']),
      ).map((block) => ({
        label: `${block.kind === 'bull' ? 'Bullish' : 'Bearish'} order block${
          block.broken ? ' (broken)' : ''
        }`,
        from: block.from,
        to: block.to,
        top: block.top,
        bottom: block.bottom,
      }));
    case 'liquidity': {
      const { equals, sweeps } = liquidity(
        candles,
        Number(input['swingLength']),
        Number(input['tolerance']),
      );
      const marks: AiMark[] = [];
      if (input['equals'] !== false) {
        for (const level of equals) {
          const state = level.swept === true ? ' (swept)' : level.swept === false ? ' (taken)' : '';
          marks.push({
            label: `${level.kind === 'high' ? 'EQH (equal highs)' : 'EQL (equal lows)'}${state}`,
            from: level.from,
            to: level.to,
            price: level.price,
          });
        }
      }
      if (input['sweeps'] !== false) {
        for (const sweep of sweeps) {
          marks.push({
            label: `Sweep of a swing ${sweep.kind}`,
            from: sweep.from,
            to: sweep.to,
            price: sweep.price,
          });
        }
      }
      return marks.sort((a, b) => (a.to ?? a.from) - (b.to ?? b.from));
    }
    case 'premium': {
      const range = dealingRange(candles, Number(input['swingLength']));
      const last = candles.at(-1)?.time;
      if (!range || last === undefined) return [];
      const middle = (range.high + range.low) / 2;
      const leg = range.direction === 'up' ? 'up leg' : 'down leg';
      const marks: AiMark[] = [
        {
          label: `Premium (upper half of the last ${leg})`,
          from: range.from,
          to: last,
          top: range.high,
          bottom: middle,
        },
        {
          label: `Discount (lower half of the last ${leg})`,
          from: range.from,
          to: last,
          top: middle,
          bottom: range.low,
        },
        { label: 'Equilibrium (50%)', from: range.from, to: last, price: middle },
      ];
      if (input['ote'] !== false) {
        const ote = oteZone(range);
        marks.push({
          label: `OTE (62%-79% retracement of the ${leg}, 70.5% at ${ote.sweet.toFixed(2)})`,
          from: range.from,
          to: last,
          top: ote.top,
          bottom: ote.bottom,
        });
      }
      return marks;
    }
    case 'smc': {
      const marks: AiMark[] = [];
      const last = candles.at(-1)?.time;
      if (input['gaps'] !== false) {
        for (const gap of smcGaps(candles, Number(input['maxGaps']))) {
          marks.push({
            label: `${gap.kind === 'bull' ? 'Bullish' : 'Bearish'} fair value gap${
              gap.mitigated ? ` (mitigated, open part ${gap.openBottom}-${gap.openTop})` : ''
            }`,
            from: gap.from,
            to: gap.to,
            top: gap.top,
            bottom: gap.bottom,
          });
        }
      }
      const { breaks, range } = smcStructure(
        candles,
        Number(input['swingLength']),
        input['body'] !== false,
      );
      if (input['breaks'] !== false) {
        const count = Number(input['maxBreaks']);
        for (const b of count > 0 ? breaks.slice(-count) : []) {
          marks.push({
            label: `${b.kind === 'bos' ? 'BOS' : 'CHoCH'} ${b.direction === 'bull' ? 'up' : 'down'}`,
            from: b.from,
            to: b.to,
            price: b.price,
          });
        }
      }
      if (range && last !== undefined) {
        const trend = range.direction === 'up' ? 'bullish' : 'bearish';
        if (input['structureRange'] !== false) {
          const guarded = range.direction === 'up' ? 'low' : 'high';
          marks.push({
            label: `Current ${trend} structure (protected ${guarded} to its extreme)`,
            from: range.from,
            to: last,
            top: range.high,
            bottom: range.low,
          });
        }
        const size = range.high - range.low;
        for (const n of [1, 2, 3, 4, 5]) {
          if (input[`fib${n}`] === false) continue;
          const ratio = Number(input[`fib${n}Level`]);
          marks.push({
            label: `Fibonacci ${ratio} retracement of the current structure`,
            from: range.from,
            to: last,
            price: range.direction === 'up' ? range.high - size * ratio : range.low + size * ratio,
          });
        }
      }
      return marks;
    }
    default:
      return [];
  }
}
