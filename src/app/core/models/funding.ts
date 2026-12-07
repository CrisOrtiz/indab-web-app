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
}

/** Kept in step with `firestore.rules`. */
export const MAX_FUNDING_SOURCES = 10;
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
}

/** A cTrader account the user linked (`users/{uid}/brokerLinks/ctrader`). */
export interface LinkedBrokerAccount {
  ctidTraderAccountId: number;
  isLive: boolean;
  traderLogin: number | null;
  brokerName: string;
}

/** What the account form edits. */
export type FundingAccountInput = Omit<
  FundingAccount,
  | 'id'
  | 'ownerId'
  | 'ownerName'
  | 'days'
  | 'broker'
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
