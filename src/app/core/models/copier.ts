import type { Timestamp } from 'firebase/firestore';

/**
 * "INDAB Bot" (`/tools/bot`, Cris 2026-12-28; 2026-12-29 one bot per person the `bot` flag lets
 * in): copies the trades of one of the owner's cTrader accounts (the master) into the owner's other
 * accounts, never into other people's. The always-on server runs it (functions/src/copier); the page
 * only reads and writes these documents. Mirrors functions/src/copier/types.ts.
 */
export const COPIER_MODES = ['off', 'dryRun', 'live'] as const;
export type CopierMode = (typeof COPIER_MODES)[number];

export const STOPS_MODES = ['distance', 'price'] as const;
export type StopsMode = (typeof STOPS_MODES)[number];

export const LOT_RULE_KINDS = ['balance', 'multiplier', 'fixed', 'risk'] as const;
export type LotRuleKind = (typeof LOT_RULE_KINDS)[number];
export type LotRule =
  | { kind: 'balance' }
  | { kind: 'multiplier'; factor: number }
  | { kind: 'fixed'; lots: number }
  | { kind: 'risk'; percent: number };

/** `copiers/{uid}`: that person's bot. */
export interface CopierSettings {
  mode: CopierMode;
  paused: boolean;
  masterAccountId: number | null;
  ownerUid: string;
  stops: StopsMode;
  maxEntryDelaySec: number;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export const DEFAULT_COPIER_SETTINGS: Omit<CopierSettings, 'ownerUid'> = {
  mode: 'off',
  paused: false,
  masterAccountId: null,
  stops: 'distance',
  maxEntryDelaySec: 30,
};

/** `copierAccounts/{ctidTraderAccountId}`. */
export interface CopyAccount {
  accountId: number;
  label: string;
  isLive: boolean;
  active: boolean;
  rule: LotRule;
  maxLots: number;
  maxPositions: number;
  dailyLossPercent: number;
  rulesCheckedAt: Timestamp | null;
  rulesCheckedBy: string | null;
  symbols: Record<string, string>;
}

/** A new copy account starts off, with the plan's brakes (Cris can change them). */
export const newCopyAccount = (accountId: number, label: string, isLive: boolean): CopyAccount => ({
  accountId,
  label,
  isLive,
  active: false,
  rule: { kind: 'balance' },
  maxLots: 1,
  maxPositions: 3,
  dailyLossPercent: 4,
  rulesCheckedAt: null,
  rulesCheckedBy: null,
  symbols: {},
});

/** Limits the rules keep (firestore.rules `copierAccounts`). */
export const COPIER_LIMITS = {
  factor: 10,
  fixedLots: 100,
  riskPercent: 10,
  maxLots: 100,
  maxPositions: 50,
  dailyLossPercent: 50,
  minDelay: 5,
  maxDelay: 300,
  symbols: 50,
} as const;

/** The server's heartbeat, `copiers/{uid}/copierState/status`. */
export interface CopierStatus {
  state: 'online' | 'stopped';
  beatAt: Timestamp;
  detail: string | null;
}

/** A heartbeat older than this means the server is down (it beats every 30 s). */
export const STATUS_STALE_MS = 2 * 60_000;

/** What the page shows: running, stopped on purpose, down, or never started yet. */
export type EngineState = 'online' | 'stopped' | 'down' | 'never';
export function engineState(status: CopierStatus | null, now: number): EngineState {
  if (!status) return 'never';
  if (status.state === 'stopped') return 'stopped';
  return now - status.beatAt.toMillis() > STATUS_STALE_MS ? 'down' : 'online';
}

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

export type CopierLogAction = 'open' | 'amend' | 'close' | 'closeAll' | 'reconcile' | 'engine';
export type CopierLogOutcome = 'done' | 'dryRun' | 'skipped' | 'failed';

/** `copierLog/{id}`, written by the server only. Volumes in cTrader's unit (0.01 of a unit). */
export interface CopierLogEntry {
  id: string;
  at: number;
  action: CopierLogAction;
  outcome: CopierLogOutcome;
  masterPositionId: number | null;
  accountId: number | null;
  symbol: string | null;
  side: 'buy' | 'sell' | null;
  volume: number | null;
  lotSize: number | null;
  price: number | null;
  priceGap: number | null;
  latencyMs: number | null;
  reason: SkipReason | null;
  detail: string | null;
}

/** Panic buttons (`copierCommands`): "Cerrar todo" needs this word typed. */
export const CLOSE_ALL_WORD = 'CERRAR';
export type CopierCommandKind = 'closeAll' | 'unlinkAll';

/**
 * The symbol names a broker uses where they differ from the master's, typed one per line as
 * `XAUUSD = GOLD`. Bad lines are left out; at most `COPIER_LIMITS.symbols`.
 */
export function parseSymbolMap(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z0-9._#-]{1,30})\s*=\s*([A-Za-z0-9._#-]{1,30})\s*$/.exec(line);
    if (match && Object.keys(map).length < COPIER_LIMITS.symbols) {
      map[match[1].toUpperCase()] = match[2];
    }
  }
  return map;
}

export const symbolMapText = (map: Record<string, string>) =>
  Object.entries(map)
    .map(([from, to]) => `${from} = ${to}`)
    .join('\n');

/** Lots of a log line, when its lot size is known. */
export const entryLots = (entry: Pick<CopierLogEntry, 'volume' | 'lotSize'>) =>
  entry.volume != null && entry.lotSize ? entry.volume / entry.lotSize : null;
