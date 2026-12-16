import { Candle } from '../../core/models/practice';
import { OverlayShape } from './chart-overlay';
import type { PrismTexts } from './prism-primitive';
import { Indicator, IndicatorConfig, fade } from './indicators';
import {
  KILLZONES,
  PIVOT_LEVELS,
  PeriodKind,
  fairValueGaps,
  liquidity,
  marketStructure,
  orderBlocks,
  pivotPoints,
  previousLevels,
  dealingRange,
  oteZone,
  sessionBoxes,
} from './smart-money';

/** Labels of the previous periods' highs and lows, as traders write them. */
const PERIOD_LABELS: Record<PeriodKind, [string, string]> = {
  day: ['PDH', 'PDL'],
  week: ['PWH', 'PWL'],
  month: ['PMH', 'PML'],
};

/** Translated words the shapes carry: session names. */
export interface OverlayTexts {
  sessions: Record<string, string>;
  /** The PRISM's dashboard; without it the dashboard is left out. */
  prism?: PrismTexts;
}

/**
 * What an overlay indicator (sessions, pivots, fair value gaps, market structure) draws over
 * the candles shown, with the user's setup.
 */
export function overlayShapes(
  indicator: Indicator,
  candles: Candle[],
  config: IndicatorConfig,
  texts: OverlayTexts,
): OverlayShape[] {
  const input = config.inputs;
  const color = config.colors;
  switch (indicator.kind) {
    case 'sessions': {
      const windows = KILLZONES.filter((w) => input[w.key] !== false).map((w) => ({
        key: w.key,
        start: Number(input[`${w.key}Start`] ?? w.start),
        end: Number(input[`${w.key}End`] ?? w.end),
      }));
      return sessionBoxes(candles, windows).map((box) => ({
        kind: 'box',
        from: box.from,
        to: box.to,
        top: box.high,
        bottom: box.low,
        fill: fade(color[box.key], 0.1),
        border: fade(color[box.key], 0.7),
        dashed: true,
        label: texts.sessions[box.key] ?? box.key,
        labelColor: color[box.key],
      }));
    }
    case 'pivots': {
      const prices = input['prices'] !== false;
      const width = (key: string) => config.widths[key] ?? 1;
      return pivotPoints(candles, Number(input['days'])).flatMap((day) =>
        PIVOT_LEVELS.map((level): OverlayShape => {
          const key = level === 'p' ? 'pivot' : level.startsWith('r') ? 'resistance' : 'support';
          return {
            kind: 'segment',
            from: day.from,
            to: day.to,
            price: day.levels[level],
            color: color[key],
            width: width(key),
            label: level.toUpperCase(),
            labelAt: 'start',
            withPrice: prices,
          };
        }),
      );
    }
    case 'fvg':
      return fairValueGaps(
        candles,
        Number(input['minSize']),
        input['showFilled'] === true,
        Number(input['maxGaps']),
      ).map((gap) => ({
        kind: 'box',
        from: gap.from,
        to: gap.to,
        top: gap.top,
        bottom: gap.bottom,
        fill: fade(color[gap.kind], gap.filled ? 0.08 : 0.22),
        border: gap.filled ? undefined : fade(color[gap.kind], 0.5),
        label: 'FVG',
        labelColor: color[gap.kind],
      }));
    case 'structure': {
      const { swings, breaks } = marketStructure(candles, Number(input['swingLength']));
      const shapes: OverlayShape[] = [];
      if (input['breaks'] !== false) {
        for (const b of breaks) {
          shapes.push({
            kind: 'segment',
            from: b.from,
            to: b.to,
            price: b.price,
            color: color[b.direction],
            width: config.widths[b.direction] ?? 1,
            dashed: b.kind === 'bos',
            label: b.kind === 'bos' ? 'BOS' : 'CHoCH',
            labelAt: 'middle',
            below: b.direction === 'bear',
          });
        }
      }
      if (input['swings'] !== false) {
        for (const s of swings) {
          if (!s.label) continue;
          const up = s.label === 'HH' || s.label === 'HL';
          shapes.push({
            kind: 'text',
            time: s.time,
            price: s.price,
            text: s.label,
            color: color[up ? 'bull' : 'bear'],
            below: s.kind === 'low',
          });
        }
      }
      return shapes;
    }
    case 'levels': {
      const kinds = (['day', 'week', 'month'] as const).filter((k) => input[k] !== false);
      const prices = input['prices'] !== false;
      return previousLevels(candles, kinds).flatMap((period) =>
        (['high', 'low'] as const).map((side, i): OverlayShape => ({
          kind: 'segment',
          from: period.from,
          to: period.to,
          price: period[side],
          color: color[period.kind],
          width: config.widths[period.kind] ?? 1,
          dashed: period.kind !== 'day',
          label: PERIOD_LABELS[period.kind][i],
          labelAt: 'start',
          withPrice: prices,
          below: side === 'low',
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
        kind: 'box',
        from: block.from,
        to: block.to,
        top: block.top,
        bottom: block.bottom,
        fill: fade(color[block.kind], block.broken ? 0.06 : 0.18),
        border: block.broken ? undefined : fade(color[block.kind], 0.6),
        label: 'OB',
        labelColor: color[block.kind],
      }));
    case 'liquidity': {
      const { equals, sweeps } = liquidity(
        candles,
        Number(input['swingLength']),
        Number(input['tolerance']),
      );
      const plot = (kind: 'high' | 'low') => (kind === 'high' ? 'highs' : 'lows');
      const shapes: OverlayShape[] = [];
      if (input['equals'] !== false) {
        for (const level of equals) {
          shapes.push({
            kind: 'segment',
            from: level.from,
            to: level.to,
            price: level.price,
            color: color[plot(level.kind)],
            width: config.widths[plot(level.kind)] ?? 1,
            dashed: true,
            label: level.kind === 'high' ? 'EQH' : 'EQL',
            labelAt: 'middle',
            below: level.kind === 'low',
          });
        }
      }
      if (input['sweeps'] !== false) {
        for (const sweep of sweeps) {
          shapes.push({
            kind: 'segment',
            from: sweep.from,
            to: sweep.to,
            price: sweep.price,
            color: color[plot(sweep.kind)],
            width: 1,
            dotted: true,
            label: 'Sweep',
            labelAt: 'middle',
            below: sweep.kind === 'low',
          });
        }
      }
      return shapes;
    }
    case 'premium': {
      // The last leg split at its 50%: premium above (sell there), discount below (buy there),
      // and the OTE where ICT waits for the retracement, all running to the last bar.
      const range = dealingRange(candles, Number(input['swingLength']));
      const last = candles.at(-1)?.time;
      if (!range || last === undefined) return [];
      const middle = (range.high + range.low) / 2;
      const span = { from: range.from, to: last };
      const shapes: OverlayShape[] = [
        {
          kind: 'box',
          ...span,
          top: range.high,
          bottom: middle,
          fill: fade(color['premium'], 0.08),
          label: 'Premium',
          labelColor: color['premium'],
        },
        {
          kind: 'box',
          ...span,
          top: middle,
          bottom: range.low,
          fill: fade(color['discount'], 0.08),
        },
        {
          kind: 'segment',
          ...span,
          price: middle,
          color: color['equilibrium'],
          width: config.widths['equilibrium'] ?? 1,
          dashed: true,
          label: 'EQ',
          labelAt: 'start',
          withPrice: input['prices'] !== false,
        },
        // The range's low, named under it: the discount's word can't sit on the 50%'s.
        {
          kind: 'segment',
          ...span,
          price: range.low,
          color: color['discount'],
          width: 1,
          label: 'Discount',
          labelAt: 'start',
          below: true,
        },
      ];
      if (input['ote'] !== false) {
        const ote = oteZone(range);
        shapes.push({
          kind: 'box',
          ...span,
          top: ote.top,
          bottom: ote.bottom,
          fill: fade(color['ote'], 0.18),
          border: fade(color['ote'], 0.7),
          dashed: true,
          label: 'OTE',
          labelColor: color['ote'],
        });
      }
      return shapes;
    }
    default:
      return [];
  }
}
