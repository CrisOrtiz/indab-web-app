import { Candle } from '../../core/models/practice';
import { OverlayShape } from './chart-overlay';
import { Indicator, IndicatorConfig, fade } from './indicators';
import {
  KILLZONES,
  PIVOT_LEVELS,
  fairValueGaps,
  marketStructure,
  pivotPoints,
  sessionBoxes,
} from './smart-money';

/** Translated words the shapes carry: session names. */
export interface OverlayTexts {
  sessions: Record<string, string>;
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
    default:
      return [];
  }
}
