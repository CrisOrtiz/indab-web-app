import type { Timestamp } from 'firebase/firestore';

/**
 * Funded trading accounts ("fondeos") a trader follows in /academy/funding: a prop-firm
 * evaluation, a funded account or their own broker account, with the closing balance of each
 * day and a monthly goal. Stored in `users/{uid}/fundingAccounts/{id}`; the days live in the
 * account document itself (one read per account, Spark plan).
 */
export type FundingKind = 'evaluation' | 'funded' | 'personal';
export const FUNDING_KINDS: readonly FundingKind[] = ['evaluation', 'funded', 'personal'];

export type FundingStatus = 'active' | 'passed' | 'failed' | 'closed';
export const FUNDING_STATUSES: readonly FundingStatus[] = ['active', 'passed', 'failed', 'closed'];

/** Static: the floor stays at size minus the limit. Trailing: it follows the highest balance. */
export type DrawdownMode = 'static' | 'trailing';

/** One day of an account, keyed by its date (YYYY-MM-DD) in `FundingAccount.days`. */
export interface FundingDay {
  /** Balance when the day closed. */
  balance: number;
  /** Money added that day (not profit). */
  deposit?: number;
  /** Money taken out that day, e.g. a payout (not a loss). */
  withdrawal?: number;
  note?: string;
  /**
   * What the day's deposit and withdrawal were for. Their sums match `deposit` and `withdrawal`
   * when typed by hand; a broker sync can change the totals, and any part left without a move
   * counts as an own deposit or another withdrawal.
   */
  moves?: FundingMove[];
  /** The day's closed trades; only the cTrader sync writes it (functions/src/ctrader/balances). */
  trades?: DayTrades;
  /**
   * Each deposit and withdrawal cTrader recorded that day; only the sync writes it. The owner of a
   * connected account only says what each one was for (`moves`), never its amount.
   */
  flows?: CashFlow[];
}

/** A deposit or withdrawal as cTrader recorded it (`FundingDay.flows`). */
export interface CashFlow {
  kind: 'deposit' | 'withdrawal';
  /** USD, positive. */
  amount: number;
  /** When cTrader recorded it, in milliseconds. */
  time: number;
  /**
   * The deposit that opened the account: it is the account size, so it is neither profit nor a
   * deposit of the day; its move only says whose capital it was.
   */
  opening?: true;
  /** The note the broker wrote on it in cTrader, when it wrote one. */
  note?: string;
}

/** One closed trade in a day summary; `side` is the position's. */
export interface TradeLine {
  symbol: string;
  side: 'buy' | 'sell';
  /** USD after swap and commission. */
  net: number;
  /** When it closed, in milliseconds. */
  time: number;
}

/** What a day's closed trades came to (each closing deal counts as one trade). */
export interface DayTrades {
  count: number;
  wins: number;
  losses: number;
  /** gross + swap + costs. */
  net: number;
  gross: number;
  swap: number;
  /** Commission and fees (0 or less). */
  costs: number;
  best: TradeLine | null;
  worst: TradeLine | null;
  /** The most traded symbols (up to 5). */
  symbols: { symbol: string; trades: number; net: number }[];
  /** Symbols left out of `symbols`. */
  moreSymbols: number;
  /** First and last close, in milliseconds. */
  first: number;
  last: number;
}

/**
 * Why money went in or out. Deposits: `own` (the trader's), `contribution` (an investor's
 * capital) or `broker` (an adjustment or credit from the broker, e.g. a refund of a few cents,
 * which counts like an own deposit). Withdrawals: `payout` (an investor's return paid), `cashout` (an investor takes
 * capital back), `profit` (the trader takes profit) or `other`.
 */
export type MoveType =
  'own' | 'contribution' | 'broker' | 'payout' | 'cashout' | 'profit' | 'other';
export const DEPOSIT_MOVES: readonly MoveType[] = ['own', 'contribution', 'broker'];
/**
 * A deposit from cTrader below this (USD) starts as a broker adjustment, not an own deposit:
 * nobody sends a few cents to their account, but brokers credit them (refunds, corrections).
 */
export const BROKER_ADJUSTMENT_MAX = 1;
export const WITHDRAWAL_MOVES: readonly MoveType[] = ['payout', 'cashout', 'profit', 'other'];
export const MOVE_TYPES: readonly MoveType[] = [...DEPOSIT_MOVES, ...WITHDRAWAL_MOVES];
/** Moves that belong to one investor (`sourceId`). */
export const INVESTOR_MOVES: readonly MoveType[] = ['contribution', 'payout', 'cashout'];
export const MAX_DAY_MOVES = 10;

export interface FundingMove {
  type: MoveType;
  /** USD, positive. */
  amount: number;
  /** The investor (`FundingSource.id`) of a contribution, payout or cash out. */
  sourceId?: string;
  /**
   * Says what the deposit that opened a connected account was for (`CashFlow.opening`). It is
   * part of the size, so it never adds to the day's deposit or to anyone's capital again.
   */
  opening?: true;
}

export interface FundingAccount {
  id: string;
  ownerId: string;
  /** Owner's name when saved, for the staff list. */
  ownerName: string;
  /** Alias or account number. */
  name: string;
  /** Prop firm or broker (free text). */
  firm: string;
  kind: FundingKind;
  status: FundingStatus;
  /** Starting balance (account size), in USD. */
  size: number;
  /** YYYY-MM-DD. */
  startDate: string;
  /** Monthly goal in percent of the balance on the first day of the month (10 by default). */
  monthlyGoalPct: number;
  /** Evaluation profit target in percent of size, or null. */
  profitTargetPct: number | null;
  /** Daily loss limit in percent of size, or null. */
  dailyLossPct: number | null;
  /** Maximum drawdown in percent of size, or null. */
  maxDrawdownPct: number | null;
  drawdownMode: DrawdownMode;
  /** Mentors and admins (uids) the owner shares it with; nobody else on staff sees it. */
  sharedWith?: string[];
  /** Their names when shared, by uid, to show who sees it. */
  sharedNames?: Record<string, string>;
  /** Before 2026-12-07 sharing was all-or-nothing; no longer grants access. */
  visibleToMentors?: boolean;
  days: Record<string, FundingDay>;
  /** Who put the capital in, besides the trader, and what each one is owed (none = all own). */
  sources?: FundingSource[];
  /** Target lines the owner draws on the balance chart, e.g. investors' returns. */
  goalLines?: FundingGoalLine[];
  /**
   * False leaves the account out of the month's goal summed on /academy/funding (e.g. a demo);
   * missing or true counts it.
   */
  inMonthGoal?: boolean;
  /**
   * False hides the account from the "live accounts" card on /academy/funding and its total
   * (Cris, 2026-12-29); missing or true shows it.
   */
  inLiveTotal?: boolean;
  /** Where the owner dragged its card on /academy/funding (0 first); missing goes last. */
  position?: number;
  /**
   * The cushion (Cris, 2026-12-26): what the trader made beyond the investors' returns and did not
   * take out carries into the next month, first covering what the investors are owed, the rest
   * counting toward the monthly goal. False turns it off; missing or true keeps it on.
   */
  carryCushion?: boolean;
  /** First month ('YYYY-MM') whose close carries a cushion; missing is `DEFAULT_CARRY_FROM`. */
  carryFrom?: string;
  /** Read-only broker sync (Pepperstone via cTrader); only the Cloud Functions write it. */
  broker?: FundingBroker | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

/** How an investor's return is worked out: a fixed % of their capital or a % of the profit. */
export type SourceMode = 'fixed' | 'profit';
export const SOURCE_MODES: readonly SourceMode[] = ['fixed', 'profit'];

/** Capital someone else put in the account and the return agreed with them. */
export interface FundingSource {
  id: string;
  /** Investor's name or alias. */
  name: string;
  /** USD they put in; part of the account size. */
  amount: number;
  mode: SourceMode;
  /** Fixed: % of `amount` owed each month. Profit: % of their share of the month's profit. */
  pct: number;
  /**
   * What is left unpaid when a month closes joins their capital (compound interest, Cris,
   * 2026-12-26) instead of staying owed. False turns it off; missing or true keeps it on.
   */
  reinvest?: boolean;
  /** First month ('YYYY-MM') that reinvests; missing is `DEFAULT_CARRY_FROM`. */
  reinvestFrom?: string;
}

/**
 * The month the cushion and the reinvested returns start from when an account or investor has no
 * month of its own: December 2026, when they were added, so the months closed before stay as
 * they were.
 */
export const DEFAULT_CARRY_FROM = '2026-12';

/** Kept in step with `firestore.rules`. */
export const MAX_FUNDING_SOURCES = 10;

/**
 * How a goal line on the balance chart is placed. `pct`: a monthly return, in % of the month's
 * starting balance. `balance`: a fixed balance, in USD. `investor`: the month's profit the account
 * needs so one investor (`sourceId`) earns `value` USD (a fixed return needs exactly that; a %
 * of the profit needs `value` over their part of it).
 */
export type GoalLineKind = 'pct' | 'balance' | 'investor';
export const GOAL_LINE_KINDS: readonly GoalLineKind[] = ['investor', 'pct', 'balance'];

/** A target line on an account's balance chart (Cris, 2026-12-08). */
export interface FundingGoalLine {
  id: string;
  label: string;
  kind: GoalLineKind;
  /** % for `pct`, USD for `balance` and `investor`. */
  value: number;
  /** The investor (`FundingSource.id`) of an `investor` line. */
  sourceId?: string;
}

/** Kept in step with `firestore.rules`. */
export const MAX_GOAL_LINES = 8;
export const MAX_GOAL_LABEL = 40;
/** Kept in step with `firestore.rules`. */
export const MAX_FUNDING_SHARES = 10;

/** Someone a funded account can be shared with (from the `fundingMentors` function). */
export interface MentorChoice {
  uid: string;
  name: string;
  role: 'trainer' | 'admin';
  /** A mentor of one of the owner's mentorships. */
  mine: boolean;
}

/** The cTrader account a funded account takes its daily closes from (functions/src/broker). */
export interface FundingBroker {
  provider: 'ctrader';
  ctidTraderAccountId: number;
  traderLogin: number | null;
  isLive: boolean;
  brokerName: string;
  /** Time zone the days are cut in. */
  zone: string;
  /** Last successful sync, in milliseconds. */
  syncedAt: number | null;
  /** cTrader's last error, if the last sync failed. */
  error: string | null;
  /** First day with trade summaries; missing until the first sync after they existed. */
  tradesSince?: string;
  /**
   * First day whose deposits and withdrawals are kept one by one (`days.<date>.flows`). Missing on
   * accounts synced before that: their next sync adds them to the days they already have.
   */
  flowsSince?: string;
}

/**
 * A funded account's open positions right now, read from cTrader while its page is open
 * (`brokerEquity`; nothing is stored).
 */
export interface LiveEquity {
  balance: number;
  /** Net floating result of the open positions. */
  floating: number;
  positions: number;
  /** When cTrader was read, in milliseconds. */
  time: number;
}

/** An open position of a funded account, live from the stream server (Cris, 2026-12-29). */
export interface LivePosition {
  id: number;
  /** cTrader's symbol id (0 when the server didn't say). */
  symbolId: number;
  symbol: string;
  side: 'buy' | 'sell';
  lots: number;
  /** Floating result in the account's money (swaps and commissions included). */
  pnl: number;
}

/** A funded account in real time: cTrader's balance, the floating result and the positions. */
export interface LiveFunding {
  balance: number;
  floating: number;
  positions: LivePosition[];
  /** When cTrader answered, in milliseconds. */
  at: number;
}

/** A cTrader account the user linked (`users/{uid}/brokerLinks/ctrader`). */
export interface LinkedBrokerAccount {
  ctidTraderAccountId: number;
  isLive: boolean;
  traderLogin: number | null;
  brokerName: string;
}

/** A cTrader account before it is followed (from the `brokerPreview` function). */
export interface BrokerPreview {
  balance: number;
  /** YYYY-MM-DD the cTrader account was opened, if cTrader says. */
  openedOn: string | null;
}

/** An account created from cTrader brings up to this many days of history. */
export const BROKER_HISTORY_DAYS = 365;

/** What the account form edits. */
export type FundingAccountInput = Omit<
  FundingAccount,
  | 'id'
  | 'ownerId'
  | 'ownerName'
  | 'days'
  | 'broker'
  | 'goalLines'
  | 'sharedWith'
  | 'sharedNames'
  | 'visibleToMentors'
  | 'createdAt'
  | 'updatedAt'
>;

export const DEFAULT_MONTHLY_GOAL_PCT = 10;
/** Kept in step with `firestore.rules`. */
export const MAX_FUNDING_ACCOUNTS = 30;
export const MAX_FUNDING_DAYS = 2000;
export const MAX_FUNDING_NOTE = 280;
