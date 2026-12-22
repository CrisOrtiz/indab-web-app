import { Timestamp } from 'firebase/firestore';
import type { IndicatorConfig } from '../../features/practice/indicators';

/** One OHLC bar. `time` is the bar's open time in seconds (UTC), as lightweight-charts expects. */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Traded volume (base asset), when the source gives it. */
  volume?: number;
}

/** `users/{uid}/settings/chart`: what the user keeps on the practice chart. */
export interface ChartSettings {
  /** Ids of the indicators switched on (`INDICATORS`). */
  indicators: string[];
  /** Whether the chart shows the economic news; true when missing. */
  news?: boolean;
  /** How the user set up indicators in their settings dialogs, by id; others as they come. */
  configs?: Record<string, IndicatorConfig>;
  /** Candle, wick and background colours and grid (`chart-appearance.ts`); missing = theme. */
  appearance?: Record<string, unknown>;
  /** How Operar draws the price (`CHART_TYPES` in chart-types.ts); candles when missing. */
  chartType?: string;
  /** Indicators starred in the indicators window, in the order starred. */
  favoriteIndicators?: string[];
  /** Drawing tools starred in the drawings window, shown in a bar on the chart. */
  favoriteTools?: string[];
  /** Indicator panes' heights the user left, as shares (0.05-0.8) of the chart, by id. */
  paneSizes?: Record<string, number>;
  /** How the user left each kind of drawing in its settings, for the next ones of the kind. */
  drawingStyles?: Record<string, Record<string, unknown>>;
  /**
   * Looks saved under a name, by kind of drawing (`drawing-templates.ts`): `{ id, name, look,
   * isDefault? }`, at most one default per kind.
   */
  drawingTemplates?: Record<string, Record<string, unknown>[]>;
  updatedAt: Timestamp;
}

export type TradeSide = 'long' | 'short';
/** `market` fills at once; `limit` and `stop` wait in the book until a candle reaches `orderPrice`. */
export type OrderType = 'market' | 'limit' | 'stop';
export type TradeStatus = 'pending' | 'open' | 'closed' | 'cancelled';
export type TradeExitReason = 'manual' | 'stopLoss' | 'takeProfit' | 'stopOut' | 'sessionEnd';

/**
 * Stored at `practiceSessions/{id}`: one chart replay by one student. Created by the student
 * when the replay starts; the summary fields (`balance`, `pnl`, `tradeCount`) are refreshed as
 * trades close, until the session is `finished`. Admins read every session.
 */
export interface PracticeSession {
  id: string;
  uid: string;
  /** Display name or email at the time, so the admin list needs no user lookup. */
  userName: string;
  symbol: string;
  interval: string;
  /** Open time (ms) of the first candle the student had to trade blind. */
  replayStart: number;
  startingBalance: number;
  balance: number;
  pnl: number;
  tradeCount: number;
  status: 'active' | 'finished';
  startedAt: Timestamp;
  endedAt?: Timestamp;
  /**
   * The evaluation this session is an attempt at (its id is `{evaluationId}_{uid}`), or null
   * for free practice. Sessions logged before evaluations existed have no value.
   */
  evaluationId?: string | null;
  /** An evaluation attempt's time limit, copied from the evaluation. */
  durationMinutes?: number;
  /** Minutes staff added to an attempt's time limit (after a problem during it). */
  extraMinutes?: number;
  /** Where the replay was left while active. */
  resume?: SessionResume;
  /**
   * Live trading (Cris, 2026-11-11): the session runs on the market's candles as they form
   * (Binance's stream), not on a replay. `replayStart` is then the minute it started. Missing
   * on replays.
   */
  live?: boolean;
}

/**
 * Where an active session was left, so a reload (or another device) picks it up there. Saved
 * on the session as `resume` every few seconds while it runs; the browser also keeps a copy.
 */
export interface SessionResume {
  /** Open time (seconds) of the last one-minute candle shown. */
  time: number;
  /** Timeframe on the chart. */
  interval: string;
  hideDates: boolean;
  /** Replay speed, bars per second. */
  speed: number;
  /** The chart's drawings, as `ReplayChart` keeps them. */
  drawings: unknown[];
}

/**
 * Stored at `practiceSessions/{sessionId}/trades/{id}`. A market order starts `open`; a limit
 * or stop order starts `pending` and becomes `open` when a candle reaches its price, or
 * `cancelled`. While pending or open only the stop loss, take profit (and a pending order's
 * price) can move. An open trade is closed once (by hand, stop loss, take profit or the end
 * of the replay) and never edited again.
 */
export interface PracticeTrade {
  id: string;
  uid: string;
  side: TradeSide;
  orderType: OrderType;
  /** Limit or stop price; null for market orders. */
  orderPrice: number | null;
  /** Candle time (seconds) the order was placed at. */
  placedTime: number;
  quantity: number;
  /** Fill price; for a pending order, its order price. */
  entryPrice: number;
  /** Candle time (seconds) the trade was filled at; for a pending order, `placedTime`. */
  entryTime: number;
  stopLoss: number | null;
  takeProfit: number | null;
  /** The stop loss the order was placed with (never changes), to measure its risk. */
  initialStopLoss?: number | null;
  /**
   * The trade journal: why the student entered (setup, zone, confirmation), written or
   * corrected at any time until the session ends (Cris, 2026-11-11).
   */
  journal?: string;
  status: TradeStatus;
  openedAt?: Timestamp;
  filledAt?: Timestamp;
  exitPrice?: number;
  exitTime?: number;
  exitReason?: TradeExitReason;
  pnl?: number;
  closedAt?: Timestamp;
  /**
   * Operar only, never stored: one part of an order with partial take profits (Cris,
   * 2026-12-21). The lead part (the lowest TP still open) draws the entry and the stop loss with
   * the size of every part left (`quantity`); the others draw only their own TP.
   */
  tpPart?: TpPart;
  /**
   * Operar only, never stored: the operation the trade belongs to, the same for every part of an
   * order with partial take profits and kept when a pending order fills, so the chart marks all
   * its labels with one color (Cris, 2026-12-21). The trade's own id when absent.
   */
  operation?: string;
}

export interface TpPart {
  /** Which TP this is (1 to 4) and of how many. */
  n: number;
  of: number;
  /** Draws the entry and the stop loss for the whole order. */
  lead: boolean;
  /** Units of this part alone, for its TP line's size and P/L. */
  quantity: number;
}
