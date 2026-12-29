/**
 * "INDAB Bot" (Cris, 2026-12-28, v1.6; 2026-12-29 one bot per person allowed by the `bot` flag): copies the trades of one cTrader account
 * (the master) into other cTrader accounts of INDAB or Cris. Never students' or investors'
 * accounts (Pepperstone cl. 1.20, ASFI). This file holds the shapes the engine works with; the
 * always-on server feeds it the master's executions and carries out what it decides.
 *
 * Volumes are in cTrader's unit (0.01 of a unit: XAUUSD 1 lot = 100 oz = volume 10000), so the
 * same volume means the same exposure on every broker, whatever its lot size.
 */
export type Side = 'buy' | 'sell';

/**
 * What the bot does with the master's trades: nothing (`off`), only write in the log what it
 * would have done (`dryRun`, the first step of the pilot) or send real orders (`live`).
 */
export const COPIER_MODES = ['off', 'dryRun', 'live'] as const;
export type CopierMode = (typeof COPIER_MODES)[number];

/** How a copy's SL/TP follow the master: the same distance from each entry, or the same price. */
export const STOPS_MODES = ['distance', 'price'] as const;
export type StopsMode = (typeof STOPS_MODES)[number];

/** Stored at `copiers/{uid}`; only its owner writes it. */
export interface CopierSettings {
  mode: CopierMode;
  /** Paused: no new entries, but SL/TP changes and closes of open copies still follow. */
  paused: boolean;
  /** The master account (ctidTraderAccountId), one of the owner's Operar accounts. */
  masterAccountId: number | null;
  /** The owner (`copiers/{uid}`), whose Operar tokens (`tradingTokens/{uid}`) reach the accounts. */
  ownerUid: string;
  stops: StopsMode;
  /** An entry heard later than this after the master filled is skipped (reconnects). */
  maxEntryDelaySec: number;
}

export const DEFAULT_SETTINGS: Omit<CopierSettings, 'ownerUid'> = {
  mode: 'off',
  paused: false,
  masterAccountId: null,
  stops: 'distance',
  maxEntryDelaySec: 10,
};

/**
 * How big each copy is. `balance` (default, same risk in % on accounts of any size): master
 * volume × copy balance ÷ master balance. `multiplier`: master volume × factor. `fixed`: always
 * `lots`. `risk`: the volume that loses `percent` of the balance at the SL (needs an SL).
 */
export type LotRule =
  | { kind: 'balance' }
  | { kind: 'multiplier'; factor: number }
  | { kind: 'fixed'; lots: number }
  | { kind: 'risk'; percent: number };
export const LOT_RULE_KINDS = ['balance', 'multiplier', 'fixed', 'risk'] as const;

/** A copy account, `copiers/{uid}/copierAccounts/{ctidTraderAccountId}`; only the owner writes it. */
export interface CopyAccountConfig {
  accountId: number;
  label: string;
  isLive: boolean;
  /** Off: nothing new opens there; what is open keeps following the master. */
  active: boolean;
  rule: LotRule;
  /** Never more than this many lots in one copy. */
  maxLots: number;
  /** Open bot positions at most; more entries are skipped. */
  maxPositions: number;
  /** Loss of the day (vs the day's first balance) that pauses the account, in %; 0 = none. */
  dailyLossPercent: number;
  /**
   * Who confirmed this account's firm allows copying, and when (ms). The engine never opens on an
   * account without it (prop firms often ban copiers, see the plan).
   */
  rulesCheckedAt: number | null;
  rulesCheckedBy: string | null;
  /** Master symbol name → this broker's name, where they differ (XAUUSD → GOLD). */
  symbols: Record<string, string>;
}

/** What the engine needs to know about a symbol on one account (from cTrader's symbol list). */
export interface SymbolSpec {
  name: string;
  symbolId: number;
  digits: number;
  /** Volume of one lot. */
  lotSize: number;
  minVolume: number;
  maxVolume: number;
  stepVolume: number;
}

/** A position on the master, as the server reads it from cTrader. */
export interface MasterPosition {
  positionId: number;
  symbol: string;
  side: Side;
  volume: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  /** When it filled (ms). */
  openedAt: number;
}

/** What happened on the master, worked out from cTrader's ProtoOAExecutionEvent. */
export type MasterEvent =
  | { kind: 'opened'; position: MasterPosition }
  | {
      kind: 'amended';
      positionId: number;
      stopLoss: number | null;
      takeProfit: number | null;
    }
  | {
      kind: 'closed';
      positionId: number;
      /** Volume closed now, and what was open before (a partial close keeps the rest). */
      closedVolume: number;
      volumeBefore: number;
    };

/** A bot position on a copy account (found by its label `INDAB:<master position>`). */
export interface CopyPosition {
  accountId: number;
  positionId: number;
  masterPositionId: number;
  symbol: string;
  side: Side;
  volume: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
}

/** A copy account's money now and at the start of the day, for sizing and the loss brake. */
export interface AccountMoney {
  balance: number;
  equity: number;
  dayStartBalance: number;
}

/** `copierLinks/{masterPositionId}`: which copies belong to a master position (server only). */
export interface CopyLink {
  masterPositionId: number;
  symbol: string;
  side: Side;
  /** The master's volume still open. */
  volume: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: number;
  /** Opened in dry-run mode: its copies are only in the log. */
  dryRun: boolean;
  /** Each copy with its own fill price (SL/TP distances are measured from it). */
  copies: { accountId: number; positionId: number; volume: number; entryPrice: number }[];
}

/** Why a copy was not opened, or why something failed; the page translates these. */
export const SKIP_REASONS = [
  'paused',
  'inactive',
  'rulesNotChecked',
  'late',
  'noSymbol',
  'belowMinimum',
  'needsStopLoss',
  'maxPositions',
  'dailyLoss',
  'rejected',
  'brokerError',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** One line of the bot's audit log (`copierLog/{id}`, deleted after 90 days by a TTL policy). */
export interface CopierLogEntry {
  at: number;
  /** What it is about: an entry, an SL/TP change, a close, a command or the engine itself. */
  action: 'open' | 'amend' | 'close' | 'closeAll' | 'reconcile' | 'engine';
  /** `dryRun` lines show what would have been done. */
  outcome: 'done' | 'dryRun' | 'skipped' | 'failed';
  masterPositionId: number | null;
  accountId: number | null;
  symbol: string | null;
  side: Side | null;
  volume: number | null;
  /** Volume of one lot of the symbol, so the page shows lots. */
  lotSize: number | null;
  price: number | null;
  /** Copy fill vs master entry, in price units (slippage between brokers). */
  priceGap: number | null;
  /** Master fill to copy fill (ms). */
  latencyMs: number | null;
  reason: SkipReason | null;
  /** cTrader's own text, for the owner only (never shown to anyone else). */
  detail: string | null;
}

/** Days the audit log is kept (Firestore TTL on `expireAt`). */
export const LOG_DAYS = 90;
