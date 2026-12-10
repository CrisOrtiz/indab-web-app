/**
 * How the user wants the chart to look (Cris, 2026-12-10): candle and wick colours, background
 * and grid. Kept in `users/{uid}/settings/chart` as `appearance`; a colour left out follows the
 * site's light or dark theme.
 */
export interface ChartAppearance {
  candleUp?: string;
  candleDown?: string;
  wickUp?: string;
  wickDown?: string;
  background?: string;
  /** Grid lines; shown when missing. */
  grid?: boolean;
}

export const APPEARANCE_COLORS = [
  'candleUp',
  'candleDown',
  'wickUp',
  'wickDown',
  'background',
] as const;
export type AppearanceColor = (typeof APPEARANCE_COLORS)[number];

const HEX = /^#[0-9a-f]{6}$/i;

/** Ready-made looks; the first is how the chart comes. */
export type AppearancePreset = 'default' | 'classic' | 'mono' | 'night' | 'meta';

export const APPEARANCE_PRESETS: readonly { id: AppearancePreset; look: ChartAppearance }[] = [
  { id: 'default', look: {} },
  {
    id: 'classic',
    look: { candleUp: '#26a69a', candleDown: '#ef5350', wickUp: '#26a69a', wickDown: '#ef5350' },
  },
  {
    id: 'mono',
    look: {
      candleUp: '#ffffff',
      candleDown: '#000000',
      wickUp: '#555555',
      wickDown: '#555555',
      background: '#d9d9d9',
    },
  },
  {
    id: 'night',
    look: {
      candleUp: '#2962ff',
      candleDown: '#ff6d00',
      wickUp: '#2962ff',
      wickDown: '#ff6d00',
      background: '#131722',
    },
  },
  {
    id: 'meta',
    look: {
      candleUp: '#000000',
      candleDown: '#000000',
      wickUp: '#00e676',
      wickDown: '#00e676',
      background: '#000000',
      grid: false,
    },
  },
];

/** A saved appearance, keeping only well-formed values (anything else follows the theme). */
export function readAppearance(raw: unknown): ChartAppearance {
  if (!raw || typeof raw !== 'object') return {};
  const data = raw as Record<string, unknown>;
  const look: ChartAppearance = {};
  for (const key of APPEARANCE_COLORS) {
    const value = data[key];
    if (typeof value === 'string' && HEX.test(value)) look[key] = value.toLowerCase();
  }
  if (typeof data['grid'] === 'boolean') look.grid = data['grid'];
  return look;
}

/** Whether a colour is dark, so text and lines on it can be light. */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}
