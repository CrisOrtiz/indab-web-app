/**
 * How the user wants the chart to look (Cris, 2026-12-10): candle, border and wick colours,
 * background, grid, the price alerts' lines (Cris, 2026-12-15), the bar's countdown, the order's
 * TP and SL bands and what the labels show of a P/L (Cris, 2026-12-22). Kept in `users/{uid}/settings/chart` as `appearance`; a colour left out follows the
 * site's light or dark theme.
 */
export interface ChartAppearance {
  candleUp?: string;
  candleDown?: string;
  /**
   * Outline of the candles' bodies (asked by a student, 2026-12-16); the body's own colour when
   * missing, so no border shows until one is picked.
   */
  borderUp?: string;
  borderDown?: string;
  wickUp?: string;
  wickDown?: string;
  background?: string;
  /** Price alert lines (Operar); white when missing, black on a light background. */
  alert?: string;
  /** Grid lines; shown when missing. */
  grid?: boolean;
  /**
   * The time left until the forming bar closes, under the last price on the price scale (Operar,
   * Cris 2026-12-16); shown when missing.
   */
  countdown?: boolean;
  /**
   * The red and green bands between the entry of the order being set up and its SL and TP (Cris,
   * 2026-12-17); shown when missing.
   */
  zones?: boolean;
  /**
   * What the SL and TP labels (TP1 to TP4 too) show of their P/L (Cris, 2026-12-22): the % and the
   * amount alike, one of them big with the other small beside it, or only one. `equal` when missing,
   * "+1.25% (+125.00 USD)" as before.
   */
  levelLabel?: LabelMode;
  /**
   * The same for the label of an open position's entry, its P/L now (Cris, 2026-12-22); `money`
   * when missing, as before. The % is of the account's balance, as for the SL and TP.
   */
  entryLabel?: LabelMode;
  /**
   * Where the crosshair's price line goes (asked by Alejandro, 2026-12-23): `free` exactly where the
   * pointer or finger is, `close` stuck to the bar's close, `ohlc` stuck to the nearest of its
   * open, high, low and close. `free` when missing; the chart library stuck it to the close before.
   */
  crosshair?: CrosshairSnap;
  /**
   * How Operar marks its closed trades on the chart (Cris, 2026-12-28): the Compra/Venta arrows,
   * the P/L amounts, the dashed entry-to-exit line (all shown when missing), the trade drawn as a
   * long/short position box (hidden when missing), and which trades show (`all` when missing).
   */
  tradeArrows?: boolean;
  tradeAmounts?: boolean;
  tradePath?: boolean;
  tradeBoxes?: boolean;
  tradeFilter?: TradeFilter;
}

/** Which closed trades Operar marks: every one, only the ones won, or only the ones lost. */
export const TRADE_FILTERS = ['all', 'wins', 'losses'] as const;
export type TradeFilter = (typeof TRADE_FILTERS)[number];

/** The parts of a closed trade's marks that can be turned on or off. */
export const TRADE_MARK_SWITCHES = [
  'tradeArrows',
  'tradeAmounts',
  'tradePath',
  'tradeBoxes',
] as const;
export type TradeMarkSwitch = (typeof TRADE_MARK_SWITCHES)[number];

/** What Operar draws of each closed trade, with the defaults filled in. */
export interface TradeMarks {
  arrows: boolean;
  amounts: boolean;
  path: boolean;
  boxes: boolean;
  filter: TradeFilter;
}

/** How the marks come: arrows, amounts and line, as before; no box; every trade. */
export const TRADE_MARKS_DEFAULT: TradeMarks = {
  arrows: true,
  amounts: true,
  path: true,
  boxes: false,
  filter: 'all',
};

/** The user's trade marks, defaults for what they left as it comes. */
export function tradeMarks(look: ChartAppearance): TradeMarks {
  return {
    arrows: look.tradeArrows ?? TRADE_MARKS_DEFAULT.arrows,
    amounts: look.tradeAmounts ?? TRADE_MARKS_DEFAULT.amounts,
    path: look.tradePath ?? TRADE_MARKS_DEFAULT.path,
    boxes: look.tradeBoxes ?? TRADE_MARKS_DEFAULT.boxes,
    filter: look.tradeFilter ?? TRADE_MARKS_DEFAULT.filter,
  };
}

/** Whether a closed trade with this P/L passes the filter (a trade at 0 shows only with all). */
export function passesTradeFilter(pnl: number | null | undefined, filter: TradeFilter): boolean {
  if (filter === 'wins') return (pnl ?? 0) > 0;
  if (filter === 'losses') return (pnl ?? 0) < 0;
  return true;
}

/** Where the crosshair's price line goes: free, on the bar's close, or on its nearest OHLC price. */
export const CROSSHAIR_SNAPS = ['free', 'close', 'ohlc'] as const;
export type CrosshairSnap = (typeof CROSSHAIR_SNAPS)[number];
export const CROSSHAIR_DEFAULT: CrosshairSnap = 'free';

/**
 * How a label shows a P/L: `equal` "+1.25% (+125.00 USD)", `moneyFirst` the amount big and the %
 * small beside it, `percentFirst` the other way round, `money` or `percent` alone.
 */
export const LABEL_MODES = ['equal', 'moneyFirst', 'percentFirst', 'money', 'percent'] as const;
export type LabelMode = (typeof LABEL_MODES)[number];

/** The label settings and how each comes. */
export const LABEL_DEFAULTS = {
  levelLabel: 'equal',
  entryLabel: 'money',
} as const satisfies Record<string, LabelMode>;
export type LabelSetting = keyof typeof LABEL_DEFAULTS;

/** The look's switches, true when missing. */
export type AppearanceSwitch = 'grid' | 'countdown' | 'zones';

export const APPEARANCE_COLORS = [
  'candleUp',
  'candleDown',
  'borderUp',
  'borderDown',
  'wickUp',
  'wickDown',
  'background',
  'alert',
] as const;
export type AppearanceColor = (typeof APPEARANCE_COLORS)[number];

const HEX = /^#[0-9a-f]{6}$/i;

/** The alert lines' colour when the user has not picked one: white, or black where white is lost. */
export const ALERT_COLORS = { dark: '#ffffff', light: '#000000' } as const;

/** The alert lines' colour on a background (`#rrggbb`); white unless the background is light. */
export function defaultAlertColor(background: string): string {
  const hex = background.trim();
  return HEX.test(hex) && !isDark(hex) ? ALERT_COLORS.light : ALERT_COLORS.dark;
}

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
      alert: '#000000',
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
      alert: '#ffffff',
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
      alert: '#ffffff',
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
  for (const key of ['grid', 'countdown', 'zones', ...TRADE_MARK_SWITCHES] as const) {
    const on = data[key];
    if (typeof on === 'boolean') look[key] = on;
  }
  for (const key of ['levelLabel', 'entryLabel'] as const) {
    const mode = data[key];
    if ((LABEL_MODES as readonly unknown[]).includes(mode)) look[key] = mode as LabelMode;
  }
  const snap = data['crosshair'];
  if ((CROSSHAIR_SNAPS as readonly unknown[]).includes(snap))
    look.crosshair = snap as CrosshairSnap;
  const filter = data['tradeFilter'];
  if ((TRADE_FILTERS as readonly unknown[]).includes(filter))
    look.tradeFilter = filter as TradeFilter;
  return look;
}

/** Whether a colour is dark, so text and lines on it can be light. */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}
