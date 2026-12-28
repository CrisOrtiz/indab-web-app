import type {
  TradeBar,
  TradeClosedTrade,
  TradePeriod,
  TradeSide,
  TradeSymbol,
} from '../../core/models/broker-trading';
import { TRADE_PERIODS } from '../../core/models/broker-trading';

/**
 * The picture of a closed trade that the history tab shares (Cris, 2026-12-22: like cTrader's
 * share button on a trade's detail). Always dark, with the INDAB mark, 1080 x 1350 (portrait for
 * WhatsApp and stories). It never shows the account number or its balance.
 */
export const SHARE_WIDTH = 1080;
export const SHARE_HEIGHT = 1350;

/** A closed trade, with the broker's charges once the server sends them. */
export type ShareableTrade = TradeClosedTrade & { commission?: number; swap?: number };

/**
 * How the picture shows money (Cris, 2026-12-28): the amount, the share of the balance, or both.
 * Percent alone hides the amounts.
 */
export const SHARE_MODES = ['money', 'percent', 'both'] as const;
export type ShareMode = (typeof SHARE_MODES)[number];

/** What the picture shows, already worked out. */
export interface ShareCard {
  symbol: string;
  description: string;
  side: TradeSide;
  net: number;
  currency: string;
  pips: number | null;
  durationMs: number | null;
  /** Commission plus swap, when cTrader gave them. */
  fees: number | null;
  /** The balance just before the trade closed, for percentages; null when unknown. */
  balance: number | null;
  mode: ShareMode;
  lots: number | null;
  entry: number;
  exit: number;
  digits: number;
  openedAt: number | null;
  closedAt: number;
  /** Bars around the trade (times in seconds), and their size's label (M10, H1…). */
  bars: TradeBar[];
  barLabel: string;
}

/** The picture's words, in the user's language, and its times in the user's zone. */
export interface ShareTexts {
  net: string;
  pips: string;
  duration: string;
  fees: string;
  lots: string;
  entry: string;
  exit: string;
  closedAt: string;
  side: string;
  footer: string;
  /** The closing day, e.g. "22 dic 2026". */
  date: string;
  /** Entry and exit times under the chart ("14:16"), and the closing time for the grid. */
  openedTime: string | null;
  closedTime: string;
}

/** Pips won (positive) or lost, by the symbol's pip size. */
export function sharePips(
  trade: Pick<TradeClosedTrade, 'side' | 'entry' | 'exit'>,
  symbol: Pick<TradeSymbol, 'pipPosition'> | null | undefined,
): number | null {
  if (!symbol) return null;
  const move = (trade.exit - trade.entry) * (trade.side === 'buy' ? 1 : -1);
  return Math.round((move / 10 ** -symbol.pipPosition) * 10) / 10;
}

/** "3 h 24 m", "45 m", "2 d 5 h"; under a minute is "< 1 m". */
export function shareDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '< 1 m';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return mins ? `${hours} h ${mins} m` : `${hours} h`;
  return `${mins} m`;
}

/** The commission and swap together, or null when cTrader sent neither. */
export function shareFees(trade: ShareableTrade): number | null {
  if (trade.commission == null && trade.swap == null) return null;
  return (trade.commission ?? 0) + (trade.swap ?? 0);
}

/**
 * The balance just before `trade` closed: today's balance less what this trade and every later
 * closed trade in the history added. Deposits and withdrawals since are not counted.
 */
export function balanceBefore(
  trade: Pick<TradeClosedTrade, 'id' | 'closedAt'>,
  balance: number | null | undefined,
  history: readonly Pick<TradeClosedTrade, 'id' | 'closedAt' | 'pnl'>[],
): number | null {
  if (balance == null || !(balance > 0)) return null;
  const since = history
    .filter((h) => h.closedAt > trade.closedAt || h.id === trade.id)
    .reduce((sum, h) => sum + h.pnl, 0);
  const before = balance - since;
  return before > 0 ? before : null;
}

/** A share of the balance, "+0.21%", "−1.05%"; null when the balance is unknown. */
export function sharePercent(value: number, balance: number | null): string | null {
  if (balance == null || !(balance > 0)) return null;
  const pct = (value / balance) * 100;
  const text = Math.abs(pct).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${text}%`;
}

/** The mode the picture can really show: percent needs the balance. */
export function shownMode(card: Pick<ShareCard, 'mode' | 'balance'>): ShareMode {
  return card.balance != null && card.balance > 0 ? card.mode : 'money';
}

/** Bar sizes the picture's chart can use, smallest first. */
const CHART_PERIODS: readonly TradePeriod[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
/** About this many bars across the chart. */
const CHART_BARS = 32;

/**
 * The bar size and window for the trade's chart: the trade fills about two thirds of it, with
 * room before the entry and after the exit. A trade whose opening is unknown shows the bars
 * before its exit.
 */
export function shareWindow(trade: Pick<TradeClosedTrade, 'openedAt' | 'closedAt'>): {
  period: TradePeriod;
  seconds: number;
  from: number;
  to: number;
  count: number;
} {
  const span = trade.openedAt != null ? Math.max(trade.closedAt - trade.openedAt, 60_000) : null;
  const wanted = span != null ? span * 1.5 : 0;
  let period: TradePeriod = 'M15';
  if (span != null) {
    period =
      CHART_PERIODS.find((p) => wanted / 1000 / secondsOf(p) <= CHART_BARS) ??
      CHART_PERIODS[CHART_PERIODS.length - 1];
  }
  const seconds = secondsOf(period);
  const step = seconds * 1000;
  const before = span != null ? Math.max(span * 0.25, step * 3) : step * (CHART_BARS - 6);
  const after = span != null ? Math.max(span * 0.25, step * 3) : step * 5;
  const from = (trade.openedAt ?? trade.closedAt) - before;
  const to = trade.closedAt + after;
  return { period, seconds, from, to, count: Math.min(Math.ceil((to - from) / step) + 2, 80) };
}

const secondsOf = (period: TradePeriod) =>
  TRADE_PERIODS.find((p) => p.period === period)?.seconds ?? 900;

/** The bars inside the window (bar times are seconds, the window milliseconds). */
export function windowBars(bars: readonly TradeBar[], from: number, to: number): TradeBar[] {
  return bars.filter((b) => b.time * 1000 >= from && b.time * 1000 <= to);
}

/** "indab-XAUUSD-20261222-1740.png", from the closing time in UTC. */
export function shareFileName(symbol: string, closedAt: number): string {
  const iso = new Date(closedAt).toISOString();
  const stamp = `${iso.slice(0, 10).replaceAll('-', '')}-${iso.slice(11, 16).replace(':', '')}`;
  const safe = symbol.replace(/[^A-Za-z0-9._-]/g, '') || 'trade';
  return `indab-${safe}-${stamp}.png`;
}

/** "+8.84", "−3.08", "0.00" with thousands separators. */
export function signedMoney(value: number): string {
  const text = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`;
}

// The picture is always dark, in the app's dark-mode colors (styles.scss `dark-tokens`), and
// candles in the chart's TradingView colors.
const COLORS = {
  bg: '#121212',
  surface: '#1e1e1e',
  text: '#f2f2f2',
  muted: '#a3a3a3',
  border: '#333333',
  up: '#3fbf86',
  down: '#f2726a',
  upSoft: '#1a3a2c',
  downSoft: '#3d1f1d',
  candleUp: '#089981',
  candleDown: '#f23645',
};
const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const font = (weight: number, size: number) => `${weight} ${size}px ${FONT}`;

/** Draws the picture on a 1080 x 1350 canvas context. `mark` is the white INDAB mark. */
export function drawShareCard(
  ctx: CanvasRenderingContext2D,
  card: ShareCard,
  texts: ShareTexts,
  mark: CanvasImageSource | null,
): void {
  const W = SHARE_WIDTH;
  const H = SHARE_HEIGHT;
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // Brand and day.
  if (mark) ctx.drawImage(mark, 64, 58, 70, 74);
  text(ctx, 'INDAB', 150, 104, font(700, 40), COLORS.text);
  text(ctx, 'Academy', 151, 135, font(500, 22), COLORS.muted);
  text(ctx, texts.date, W - 64, 106, font(500, 26), COLORS.muted, 'right');

  // Card.
  const x0 = 48;
  const y0 = 170;
  const x1 = W - 48;
  const y1 = H - 120;
  roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 28);
  ctx.fillStyle = COLORS.surface;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.border;
  ctx.stroke();

  const left = 88;
  const right = x1 - 40;
  text(ctx, card.symbol, left, 262, font(700, 52), COLORS.text);
  const description = ellipsis(ctx, card.description, font(400, 28), 560);
  text(ctx, description, left, 304, font(400, 28), COLORS.muted);

  // Side badge.
  const buy = card.side === 'buy';
  const sideColor = buy ? COLORS.up : COLORS.down;
  ctx.font = font(600, 28);
  const badge = `${buy ? '▲' : '▼'} ${texts.side}`;
  const bw = ctx.measureText(badge).width + 48;
  roundRect(ctx, right - bw, 222, bw, 58, 29);
  ctx.fillStyle = buy ? COLORS.upSoft : COLORS.downSoft;
  ctx.fill();
  ctx.strokeStyle = sideColor;
  ctx.stroke();
  text(ctx, badge, right - bw / 2, 261, font(600, 28), sideColor, 'center');

  // Net result.
  const netColor = card.net > 0 ? COLORS.up : card.net < 0 ? COLORS.down : COLORS.text;
  text(ctx, texts.net, left, 372, font(500, 28), COLORS.muted);
  const mode = shownMode(card);
  const netPercent = sharePercent(card.net, card.balance);
  const net = mode === 'percent' && netPercent ? netPercent : signedMoney(card.net);
  text(ctx, net, left - 2, 480, font(700, 104), netColor);
  ctx.font = font(700, 104);
  const netWidth = ctx.measureText(net).width;
  if (mode !== 'percent' && card.currency) {
    text(ctx, card.currency, left + netWidth + 16, 478, font(600, 40), netColor);
  }
  if (mode === 'both' && netPercent) {
    // The share of the balance at the right of the amount, or by the label when they would touch.
    ctx.font = font(600, 40);
    const end = left + netWidth + 16 + ctx.measureText(card.currency).width;
    const fits = end + 32 + ctx.measureText(netPercent).width <= right;
    if (fits) text(ctx, netPercent, right, 478, font(600, 40), netColor, 'right');
    else text(ctx, netPercent, right, 372, font(600, 32), netColor, 'right');
  }

  // Six figures.
  const priceText = (p: number) => p.toFixed(card.digits);
  const pips = card.pips ?? 0;
  const pipsColor = pips > 0 ? COLORS.up : pips < 0 ? COLORS.down : COLORS.text;
  const cells: [string, string, string][] = [
    [texts.pips, card.pips == null ? '—' : signedPips(card.pips), pipsColor],
    [texts.duration, card.durationMs == null ? '—' : shareDuration(card.durationMs), COLORS.text],
    card.fees != null
      ? [texts.fees, feesText(card, mode), COLORS.text]
      : [texts.closedAt, texts.closedTime, COLORS.text],
    [texts.lots, card.lots == null ? '—' : String(Number(card.lots.toFixed(2))), COLORS.text],
    [texts.entry, priceText(card.entry), COLORS.text],
    [texts.exit, priceText(card.exit), COLORS.text],
  ];
  const cellWidth = (x1 - x0 - 80) / 3;
  cells.forEach(([label, value, color], i) => {
    const cx = left + (i % 3) * cellWidth;
    const cy = 552 + Math.floor(i / 3) * 112;
    text(ctx, label, cx, cy, font(500, 24), COLORS.muted);
    const fitted = ellipsis(ctx, value, font(600, 38), cellWidth - 16);
    text(ctx, fitted, cx, cy + 46, font(600, 38), color);
  });

  ctx.fillStyle = COLORS.border;
  ctx.fillRect(left, 769, right - left, 2);

  drawChart(ctx, card, texts, { left, top: 860, right, bottom: 1110 });

  text(ctx, texts.footer, W / 2, H - 62, font(500, 24), COLORS.muted, 'center');
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function drawChart(ctx: CanvasRenderingContext2D, card: ShareCard, texts: ShareTexts, box: Box) {
  // The bar size, in a small frame at the chart's top left.
  roundRect(ctx, box.left, 792, 72, 36, 10);
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, card.barLabel, box.left + 36, 817, font(500, 20), COLORS.muted, 'center');

  const bars = card.bars;
  if (!bars.length) return;
  const prices = bars.flatMap((b) => [b.high, b.low]).concat(card.entry, card.exit);
  const pad = (Math.max(...prices) - Math.min(...prices)) * 0.06 || 1;
  const lo = Math.min(...prices) - pad;
  const hi = Math.max(...prices) + pad;
  const y = (p: number) => box.bottom - ((p - lo) / (hi - lo)) * (box.bottom - box.top);
  const step = (box.right - box.left) / bars.length;
  const xAt = (i: number) => box.left + step * (i + 0.5);
  bars.forEach((b, i) => {
    const color = b.close >= b.open ? COLORS.candleUp : COLORS.candleDown;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(xAt(i), y(b.high));
    ctx.lineTo(xAt(i), y(b.low));
    ctx.stroke();
    const top = Math.min(y(b.open), y(b.close));
    const height = Math.max(Math.abs(y(b.open) - y(b.close)), 3);
    ctx.fillRect(xAt(i) - step * 0.32, top, step * 0.64, height);
  });

  // Entry and exit at the bars they happened in.
  const indexAt = (ms: number) => {
    let index = 0;
    bars.forEach((b, i) => {
      if (b.time * 1000 <= ms) index = i;
    });
    return index;
  };
  const exitX = xAt(indexAt(card.closedAt));
  const exitY = y(card.exit);
  const entryX = card.openedAt != null ? xAt(indexAt(card.openedAt)) : null;
  const entryY = y(card.entry);
  const sideColor = card.side === 'buy' ? COLORS.up : COLORS.down;
  if (entryX != null) {
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(entryX, entryY);
    ctx.lineTo(exitX, exitY);
    ctx.stroke();
    ctx.restore();
  }
  const priceText = (p: number) => p.toFixed(card.digits);
  // The tag of the higher point goes above it, the other one below.
  const exitAbove = card.exit >= card.entry;
  if (entryX != null) {
    dot(ctx, box, entryX, entryY, sideColor, `${texts.entry} ${priceText(card.entry)}`, !exitAbove);
  }
  dot(ctx, box, exitX, exitY, COLORS.text, `${texts.exit} ${priceText(card.exit)}`, exitAbove);

  if (entryX != null && texts.openedTime) {
    text(ctx, texts.openedTime, entryX, box.bottom + 40, font(500, 22), COLORS.muted, 'center');
  }
  if (entryX == null || Math.abs(exitX - entryX) > 80) {
    text(ctx, texts.closedTime, exitX, box.bottom + 40, font(500, 22), COLORS.muted, 'center');
  }
}

function dot(
  ctx: CanvasRenderingContext2D,
  box: Box,
  x: number,
  y: number,
  color: string,
  label: string,
  above: boolean,
) {
  ctx.beginPath();
  ctx.arc(x, y, 11, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.bg;
  ctx.stroke();
  ctx.font = font(600, 22);
  const width = ctx.measureText(label).width + 28;
  const bx = Math.min(Math.max(x - width / 2, box.left), box.right - width);
  // A tag below its point that would reach the times under the chart goes above it instead.
  const by = above || y + 58 > box.bottom + 14 ? y - 58 : y + 22;
  roundRect(ctx, bx, by, width, 36, 18);
  ctx.fillStyle = COLORS.bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.stroke();
  text(ctx, label, bx + 14, by + 26, font(600, 22), color);
}

/** Commission and swap as money, or as a share of the balance when amounts are hidden. */
function feesText(card: ShareCard, mode: ShareMode): string {
  const fees = card.fees ?? 0;
  const pct = sharePercent(fees, card.balance);
  if (mode === 'percent' && pct) return pct;
  return `${signedMoney(fees)} ${card.currency}`.trim();
}

const signedPips = (pips: number) =>
  `${pips > 0 ? '+' : pips < 0 ? '−' : ''}${Math.abs(pips).toFixed(1)}`;

function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  style: string,
  color: string,
  align: CanvasTextAlign = 'left',
) {
  ctx.font = style;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(value, x, y);
  ctx.textAlign = 'left';
}

/** Cuts a text that is wider than `max` and ends it with "…". */
function ellipsis(ctx: CanvasRenderingContext2D, value: string, style: string, max: number) {
  ctx.font = style;
  if (ctx.measureText(value).width <= max) return value;
  let cut = value;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > max) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** A rounded rectangle path (`ctx.roundRect` is missing on older Safari). */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}
