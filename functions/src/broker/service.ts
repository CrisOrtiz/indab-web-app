import { randomBytes } from 'node:crypto';
import { logger } from 'firebase-functions';
import { HttpsError } from 'firebase-functions/v2/https';
import { type Keys, encrypt, open } from '../crypto.js';
import type { CTraderApi, OpenEquity } from '../ctrader/api.js';
import {
  type Opening,
  type SyncedDay,
  dailyCloses,
  dateIn,
  dayTrades,
  dropOpening,
  fitMoves,
  keepEarlierFlows,
  opening,
  toEvents,
} from '../ctrader/balances.js';
import {
  type AppCredentials,
  type Tokens,
  authorizeUrl,
  exchangeCode,
  refreshTokens,
} from '../ctrader/oauth.js';
import { CTraderError, type CtidTraderAccount, money } from '../ctrader/protocol.js';
import { DELETE, type Store } from './store.js';

/** Pages cTrader may send the student back to (they must also be registered in its portal). */
export const REDIRECT_URIS = [
  'https://indab-academy.web.app/academy/funding/broker',
  'https://indab-academy.firebaseapp.com/academy/funding/broker',
];
export const EMULATOR_REDIRECT_URI = 'http://localhost:4200/academy/funding/broker';

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back the first sync of an account reads. */
export const FIRST_SYNC_DAYS = 92;
/** An account created from cTrader brings up to a year of history. */
export const SETUP_SYNC_DAYS = 366;
/** Later syncs re-read a few days, in case a deal was booked late. */
const RESYNC_DAYS = 3;
/** A student can sync an account by hand once every few minutes. */
export const MANUAL_SYNC_GAP_MS = 5 * 60 * 1000;
/**
 * Live equity is read from cTrader at most this often per account; calls in between get the
 * last reading (the page asks about once a minute while it is open).
 */
export const EQUITY_GAP_MS = 30 * 1000;
const MAX_EQUITY_CACHE = 500;
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_DAYS = 2000;

/** Server-only document with a student's cTrader tokens (rules deny every client). */
export interface TokenDoc {
  provider: 'ctrader';
  access?: string;
  refresh?: string;
  expiresAt?: number;
  pending?: { state: string; redirectUri: string; expiresAt: number } | null;
  /** fundingAccountId -> ctidTraderAccountId */
  attached?: Record<string, number>;
}

/** What the student sees about their link (owner-readable, server-written). */
export interface LinkedAccount {
  ctidTraderAccountId: number;
  isLive: boolean;
  traderLogin: number | null;
  brokerName: string;
}

export interface BrokerField {
  provider: 'ctrader';
  ctidTraderAccountId: number;
  traderLogin: number | null;
  isLive: boolean;
  brokerName: string;
  zone: string;
  syncedAt: number | null;
  error: string | null;
  /**
   * First day with trade summaries (`days.<date>.trades`). Missing on accounts synced before the
   * summaries existed: their next sync reads back up to a year to add them.
   */
  tradesSince?: string;
  /**
   * First day whose deposits and withdrawals are kept one by one (`days.<date>.flows`). Missing on
   * accounts synced before that: their next sync reads back up to a year to add them.
   */
  flowsSince?: string;
}

/** A funded account's open positions right now, as cTrader reads them (nothing is stored). */
export interface LiveEquity extends OpenEquity {
  /** When cTrader was read, in milliseconds. */
  time: number;
}

/** What the new-account form shows about a cTrader account before following it. */
export interface BrokerPreview {
  balance: number;
  /** The day the cTrader account was opened, in the user's zone, if cTrader says. */
  openedOn: string | null;
}

type StoredDay = SyncedDay & {
  note?: string;
  moves?: { type?: string; amount?: number; sourceId?: string }[];
};

interface FundingDoc {
  ownerId: string;
  startDate: string;
  size?: number;
  days?: Record<string, StoredDay>;
  broker?: BrokerField;
}

export interface BrokerDeps {
  store: Store;
  api: CTraderApi;
  app: () => AppCredentials;
  /** Keys for the tokens at rest: the current one seals, older ones still open old values. */
  keys: () => Keys;
  fetcher?: typeof fetch;
  now?: () => number;
  allowEmulatorRedirect?: boolean;
}

const tokensPath = (uid: string) => `brokerTokens/${uid}`;
const linkPath = (uid: string) => `users/${uid}/brokerLinks/ctrader`;
const accountPath = (uid: string, id: string) => `users/${uid}/fundingAccounts/${id}`;

function toLinked(a: CtidTraderAccount): LinkedAccount {
  return {
    ctidTraderAccountId: Number(a.ctidTraderAccountId),
    isLive: a.isLive === true,
    traderLogin: a.traderLogin == null ? null : Number(a.traderLogin),
    brokerName: (a.brokerTitleShort ?? '').slice(0, 60),
  };
}

function validZone(zone: unknown): string {
  if (typeof zone !== 'string' || zone.length > 64) return 'America/La_Paz';
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return zone;
  } catch {
    return 'America/La_Paz';
  }
}

/**
 * The days of an account once cTrader is its source: cTrader's closes from the start on. A day the
 * user wrote a note or typed moves on stays, with cTrader's balance for it (the last close before,
 * or the size); days with only a typed balance go. The deposit that opened the account is its
 * size, so it leaves that day's deposit, and typed moves keep only what cTrader's totals hold.
 */
export function replaceDays(
  existing: Record<string, StoredDay>,
  synced: Record<string, SyncedDay>,
  start: Opening,
): Record<string, StoredDay> {
  const days: Record<string, StoredDay> = {};
  for (const [date, day] of Object.entries(synced)) {
    if (date >= start.startDate) days[date] = { ...day };
  }
  const first = days[start.startDate];
  if (first) dropOpening(first, start.openingDeposit);
  const syncedDates = Object.keys(days).sort();
  const balanceOn = (date: string) => {
    let balance = start.size;
    for (const d of syncedDates) {
      if (d > date) break;
      balance = days[d].balance;
    }
    return balance;
  };
  for (const [date, day] of Object.entries(existing)) {
    if (date < start.startDate || days[date]) continue;
    if (day.note || day.moves?.length) days[date] = { balance: balanceOn(date) };
  }
  for (const [date, day] of Object.entries(existing)) {
    const target = days[date];
    if (!target) continue;
    // Only what cTrader's totals hold: the opening deposit is the size, never a deposit move.
    const moves = fitMoves(day.moves, target);
    if (day.note) target.note = day.note;
    if (moves.length) target.moves = moves;
  }
  const kept = Object.keys(days).sort().slice(-MAX_DAYS);
  return Object.fromEntries(kept.map((date) => [date, days[date]]));
}

/**
 * What went wrong, as a kind the page translates: `unreachable` (cTrader or the broker didn't
 * answer), `access` (INDAB's access to cTrader no longer works) or `failed`. cTrader's own text
 * goes only to the server log (Cris, #153: no technical text for users).
 */
export type BrokerErrorKind = 'unreachable' | 'access' | 'failed';

const UNREACHABLE = new Set(['CANT_ROUTE_REQUEST', 'TIMEOUT', 'CONNECTION', 'CLOSED']);

export function brokerErrorKind(error: unknown): BrokerErrorKind {
  if (!(error instanceof CTraderError)) return 'failed';
  if (UNREACHABLE.has(error.code)) return 'unreachable';
  if (
    error.code === 'NOT_LINKED' ||
    /TOKEN|ACCESS_DENIED|NOT_AUTHORIZED|INVALID_GRANT|^HTTP_4/.test(error.code)
  ) {
    return 'access';
  }
  return 'failed';
}

/** Logs cTrader's own answer (never tokens) and gives the kind to store for the page. */
function brokerFailure(error: unknown, context: Record<string, unknown>): BrokerErrorKind {
  const kind = brokerErrorKind(error);
  logger.warn('cTrader read failed', {
    ...context,
    kind,
    code: error instanceof CTraderError ? error.code : undefined,
    message: error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200),
  });
  return kind;
}

/** Funding is on for this user: admins always, others when an admin enabled it. */
export async function assertFunding(
  store: Store,
  uid: string,
  emailVerified: boolean,
): Promise<void> {
  const user = await store.get<{ role?: string }>(`users/${uid}`);
  if (user?.role === 'admin' || user?.role === 'superadmin') return;
  const enrollment = await store.get<{ funding?: boolean }>(`enrollments/${uid}`);
  if (!emailVerified || enrollment?.funding !== true) {
    throw new HttpsError('permission-denied', 'Funded accounts are not enabled for this user.');
  }
}

export class BrokerService {
  private readonly now: () => number;
  private readonly equityCache = new Map<string, LiveEquity>();

  constructor(private readonly deps: BrokerDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Funding is on for this user: admins always, others when an admin enabled it. */
  assertFunding(uid: string, emailVerified: boolean): Promise<void> {
    return assertFunding(this.deps.store, uid, emailVerified);
  }

  private checkRedirect(uri: unknown): string {
    const allowed = this.deps.allowEmulatorRedirect
      ? [...REDIRECT_URIS, EMULATOR_REDIRECT_URI]
      : REDIRECT_URIS;
    if (typeof uri !== 'string' || !allowed.includes(uri)) {
      throw new HttpsError('invalid-argument', 'Unknown redirect page.');
    }
    return uri;
  }

  /** Step 1: the cTrader page where the student grants read access, tied to a one-time state. */
  async start(uid: string, redirectUri: unknown): Promise<string> {
    const uri = this.checkRedirect(redirectUri);
    const state = randomBytes(24).toString('hex');
    const existing = await this.deps.store.get<TokenDoc>(tokensPath(uid));
    const pending = { state, redirectUri: uri, expiresAt: this.now() + STATE_TTL_MS };
    if (existing) await this.deps.store.update(tokensPath(uid), { pending });
    else await this.deps.store.set(tokensPath(uid), { provider: 'ctrader', pending, attached: {} });
    return authorizeUrl(this.deps.app().clientId, uri, state);
  }

  /** Step 2: back from cTrader with a code; keep the tokens and list the student's accounts. */
  async complete(uid: string, code: unknown, state: unknown): Promise<LinkedAccount[]> {
    const doc = await this.deps.store.get<TokenDoc>(tokensPath(uid));
    const pending = doc?.pending;
    if (
      !pending ||
      typeof state !== 'string' ||
      state !== pending.state ||
      pending.expiresAt < this.now()
    ) {
      throw new HttpsError('failed-precondition', 'The link request expired. Start again.');
    }
    if (typeof code !== 'string' || !code || code.length > 2000) {
      throw new HttpsError('invalid-argument', 'Missing authorization code.');
    }
    await this.deps.store.update(tokensPath(uid), { pending: null });
    let tokens: Tokens;
    let accounts: LinkedAccount[];
    try {
      tokens = await exchangeCode(
        code,
        pending.redirectUri,
        this.deps.app(),
        this.deps.fetcher,
        this.now(),
      );
      accounts = (await this.deps.api.accounts(tokens.accessToken)).map(toLinked);
    } catch (error) {
      throw new HttpsError('unavailable', brokerFailure(error, { uid, step: 'preview' }));
    }
    await this.saveTokens(uid, tokens);
    await this.deps.store.set(linkPath(uid), {
      provider: 'ctrader',
      accounts,
      linkedAt: this.now(),
    });
    return accounts;
  }

  /** Connects one of the student's cTrader accounts to one of their funded accounts, then syncs. */
  async attach(
    uid: string,
    accountId: unknown,
    ctid: unknown,
    zone: unknown,
    /** Older clients send it for new accounts; the first connection always replaces now. */
    _setup?: unknown,
  ): Promise<BrokerField> {
    if (typeof accountId !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(accountId)) {
      throw new HttpsError('invalid-argument', 'Unknown account.');
    }
    const funding = await this.deps.store.get<FundingDoc>(accountPath(uid, accountId));
    if (!funding) throw new HttpsError('not-found', 'Unknown account.');
    const target = await this.target(uid, ctid);
    // The first connection makes cTrader the source of truth: size, start and every day's balance
    // come from it, whether the account is brand new or was typed by hand (Cris, 2026-12-08: a
    // manual account connected later looked wrong, with typed and synced figures mixed).
    const replace = !funding.broker;
    const broker: BrokerField = {
      provider: 'ctrader',
      ...target,
      zone: validZone(zone),
      syncedAt: null,
      error: null,
    };
    await this.deps.store.update(accountPath(uid, accountId), { broker });
    await this.deps.store.update(tokensPath(uid), {
      [`attached.${accountId}`]: target.ctidTraderAccountId,
    });
    return this.sync(uid, accountId, { manual: false, replace });
  }

  /** One of the user's linked cTrader accounts; demo ones only for admins. */
  private async target(uid: string, ctid: unknown): Promise<LinkedAccount> {
    const link = await this.deps.store.get<{ accounts: LinkedAccount[] }>(linkPath(uid));
    const target = link?.accounts.find((a) => a.ctidTraderAccountId === Number(ctid));
    if (!target) throw new HttpsError('failed-precondition', 'That cTrader account is not linked.');
    if (!target.isLive) {
      // Demo accounts are for admins only (Cris, 2026-12-07): students follow real money.
      const user = await this.deps.store.get<{ role?: string }>(`users/${uid}`);
      if (user?.role !== 'admin' && user?.role !== 'superadmin') {
        throw new HttpsError('permission-denied', 'Only admins can connect demo accounts.');
      }
    }
    return target;
  }

  /** The balance and opening day of a linked cTrader account, to fill in a new funded account. */
  async preview(uid: string, ctid: unknown, zone: unknown): Promise<BrokerPreview> {
    const target = await this.target(uid, ctid);
    try {
      const trader = await this.deps.api.trader(await this.accessToken(uid), target);
      const opened = Number(trader.registrationTimestamp);
      return {
        balance: Math.round(money(trader.balance, trader.moneyDigits) * 100) / 100,
        openedOn: opened > 0 ? dateIn(validZone(zone), opened) : null,
      };
    } catch (error) {
      throw new HttpsError('unavailable', brokerFailure(error, { uid, step: 'preview' }));
    }
  }

  /**
   * Reads the balance history from cTrader and writes each day's close into the account's days
   * (notes the student wrote stay). Manual syncs are spaced out; scheduled ones are not.
   */
  async sync(
    uid: string,
    accountId: string,
    options: { manual: boolean; replace?: boolean },
  ): Promise<BrokerField> {
    const path = accountPath(uid, accountId);
    const funding = await this.deps.store.get<FundingDoc>(path);
    const broker = funding?.broker;
    if (!funding || !broker)
      throw new HttpsError('failed-precondition', 'This account is not connected to cTrader.');
    const now = this.now();
    if (options.manual && broker.syncedAt && now - broker.syncedAt < MANUAL_SYNC_GAP_MS) {
      throw new HttpsError(
        'resource-exhausted',
        'Synced a moment ago. Try again in a few minutes.',
      );
    }
    try {
      const accessToken = await this.accessToken(uid);
      const startMs = Date.parse(`${funding.startDate}T00:00:00Z`) - DAY_MS;
      const firstDays = options.replace ? SETUP_SYNC_DAYS : FIRST_SYNC_DAYS;
      const from = broker.syncedAt
        ? Math.max(startMs, broker.syncedAt - RESYNC_DAYS * DAY_MS)
        : Math.max(startMs, now - firstDays * DAY_MS);
      // An account synced before the day summaries existed reads back further once, only to add
      // the summaries to the days it already has (balances there stay as they are).
      const backfill = !options.replace && !!broker.syncedAt && !broker.tradesSince;
      // The same, once, for each deposit and withdrawal (Cris, 2026-12-15).
      const flowsBackfill = !options.replace && !!broker.syncedAt && !broker.flowsSince;
      const readFrom =
        backfill || flowsBackfill ? Math.max(startMs, now - SETUP_SYNC_DAYS * DAY_MS) : from;
      const { trader, deals, cashFlows, symbols } = await this.deps.api.history(
        accessToken,
        { ctidTraderAccountId: broker.ctidTraderAccountId, isLive: broker.isLive },
        readFrom,
        now,
      );
      const trades = dayTrades(deals, broker.zone, symbols);
      const fromDate = dateIn(broker.zone, from);
      const events = toEvents(deals, cashFlows).filter((e) => e.time >= from);
      const current = money(trader.balance, trader.moneyDigits);
      const days = dailyCloses(events, broker.zone, {
        date: dateIn(broker.zone, now),
        balance: current,
      });
      for (const [date, day] of Object.entries(days)) {
        // The read starts partway through its first day: keep that day's earlier summary.
        const summary =
          date === fromDate && !backfill
            ? (funding.days?.[date]?.trades ?? trades[date])
            : trades[date];
        if (summary && date >= fromDate) day.trades = summary;
      }
      const update: Record<string, unknown> = {};
      const existing = funding.days ?? {};
      if (options.replace) {
        // A year back at most: what the first read covers.
        const earliest = dateIn(broker.zone, now - (SETUP_SYNC_DAYS - 1) * DAY_MS);
        const start: Opening = opening(
          events,
          broker.zone,
          funding.startDate < earliest ? earliest : funding.startDate,
          current,
        );
        update['size'] = start.size;
        update['startDate'] = start.startDate;
        update['days'] = replaceDays(existing, days, start);
      } else {
        // A re-read that reaches the first day finds the opening deposit again: it is the size.
        const start = opening(events, broker.zone, funding.startDate, current);
        const first = days[funding.startDate];
        if (first && start.startDate === funding.startDate)
          dropOpening(first, start.openingDeposit);
        let count = Object.keys(existing).length;
        for (const [date, day] of Object.entries(days)) {
          if (date < funding.startDate) continue;
          if (date === fromDate) keepEarlierFlows(day, existing[date], from);
          if (!existing[date] && count >= MAX_DAYS) continue;
          if (!existing[date]) count++;
          // The user's note and what they said cTrader's money was for stay; balances, deposits
          // and withdrawals come from cTrader.
          const { note } = existing[date] ?? {};
          const moves = fitMoves(existing[date]?.moves, day);
          update[`days.${date}`] = {
            ...day,
            ...(note ? { note } : {}),
            ...(moves.length ? { moves } : {}),
          };
        }
      }
      if (backfill) {
        for (const [date, summary] of Object.entries(trades)) {
          if (date >= fromDate || date < funding.startDate || !existing[date]) continue;
          update[`days.${date}.trades`] = summary;
        }
      }
      if (flowsBackfill) {
        // Only the movements, on the days already kept: balances and totals stay as they are.
        const all = toEvents(deals, cashFlows);
        const read = dailyCloses(all, broker.zone, {
          date: dateIn(broker.zone, now),
          balance: current,
        });
        const start = opening(all, broker.zone, funding.startDate, current);
        if (read[funding.startDate] && start.startDate === funding.startDate) {
          dropOpening(read[funding.startDate], start.openingDeposit);
        }
        for (const [date, day] of Object.entries(read)) {
          const kept = existing[date];
          if (date >= fromDate || date < funding.startDate || !kept || !day.flows) continue;
          const flows = day.flows;
          update[`days.${date}.flows`] = flows;
          const moves = fitMoves(kept.moves, { ...kept, flows });
          if (moves.length) update[`days.${date}.moves`] = moves;
          else if (kept.moves?.length) update[`days.${date}.moves`] = DELETE;
        }
      }
      const readDate = dateIn(broker.zone, readFrom);
      const startDate = (update['startDate'] as string | undefined) ?? funding.startDate;
      const next: BrokerField = {
        ...broker,
        syncedAt: now,
        error: null,
        tradesSince:
          broker.tradesSince && !options.replace
            ? broker.tradesSince
            : readDate > startDate
              ? readDate
              : startDate,
        flowsSince:
          broker.flowsSince && !options.replace
            ? broker.flowsSince
            : readDate > startDate
              ? readDate
              : startDate,
      };
      await this.deps.store.update(path, { ...update, broker: next });
      return next;
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      const kind = brokerFailure(error, {
        uid,
        accountId,
        ctid: broker.ctidTraderAccountId,
        isLive: broker.isLive,
        step: 'sync',
      });
      const next: BrokerField = { ...broker, error: kind };
      await this.deps.store.update(path, { broker: next });
      throw new HttpsError('unavailable', kind);
    }
  }

  /**
   * The open positions of a funded account and their floating result (Cris, 2026-12-15), for the
   * risk meters while the page is open. Only reads cTrader and stores nothing.
   */
  async equity(uid: string, accountId: unknown): Promise<LiveEquity> {
    if (typeof accountId !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(accountId)) {
      throw new HttpsError('invalid-argument', 'Unknown account.');
    }
    const key = `${uid}/${accountId}`;
    const now = this.now();
    const cached = this.equityCache.get(key);
    if (cached && now - cached.time < EQUITY_GAP_MS) return cached;
    const funding = await this.deps.store.get<FundingDoc>(accountPath(uid, accountId));
    const broker = funding?.broker;
    if (!funding || !broker)
      throw new HttpsError('failed-precondition', 'This account is not connected to cTrader.');
    try {
      const open = await this.deps.api.equity(await this.accessToken(uid), {
        ctidTraderAccountId: broker.ctidTraderAccountId,
        isLive: broker.isLive,
      });
      const live: LiveEquity = { ...open, time: now };
      this.equityCache.delete(key);
      this.equityCache.set(key, live);
      if (this.equityCache.size > MAX_EQUITY_CACHE) {
        this.equityCache.delete(this.equityCache.keys().next().value!);
      }
      return live;
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      const kind = brokerFailure(error, {
        uid,
        accountId,
        ctid: broker.ctidTraderAccountId,
        isLive: broker.isLive,
        step: 'equity',
      });
      throw new HttpsError('unavailable', kind);
    }
  }

  /** Stops syncing one funded account; its days stay. */
  async detach(uid: string, accountId: unknown): Promise<void> {
    if (typeof accountId !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(accountId)) {
      throw new HttpsError('invalid-argument', 'Unknown account.');
    }
    if (await this.deps.store.get(accountPath(uid, accountId))) {
      await this.deps.store.update(accountPath(uid, accountId), { broker: DELETE });
    }
    if (await this.deps.store.get(tokensPath(uid))) {
      await this.deps.store.update(tokensPath(uid), { [`attached.${accountId}`]: DELETE });
    }
  }

  /** Forgets the student's cTrader tokens and stops syncing all their accounts. */
  async unlink(uid: string): Promise<void> {
    const doc = await this.deps.store.get<TokenDoc>(tokensPath(uid));
    for (const accountId of Object.keys(doc?.attached ?? {})) {
      if (await this.deps.store.get(accountPath(uid, accountId))) {
        await this.deps.store.update(accountPath(uid, accountId), { broker: DELETE });
      }
    }
    await this.deps.store.delete(tokensPath(uid));
    await this.deps.store.delete(linkPath(uid));
  }

  /**
   * The daily job: syncs every connected account; one failure doesn't stop the rest. `onSynced` runs after each one that synced (the morning
   * notification); it can't make a sync count as failed.
   */
  async syncAll(
    onSynced?: (uid: string, accountId: string) => Promise<void>,
  ): Promise<{ synced: number; failed: number }> {
    let synced = 0;
    let failed = 0;
    for (const uid of await this.deps.store.ids('brokerTokens')) {
      const doc = await this.deps.store.get<TokenDoc>(tokensPath(uid));
      // Every link moves to the current key, also those that follow no funded account yet.
      await this.reseal(uid, doc).catch(() => undefined);
      for (const accountId of Object.keys(doc?.attached ?? {})) {
        try {
          await this.assertFunding(uid, true);
          await this.sync(uid, accountId, { manual: false });
          synced++;
        } catch {
          failed++;
          continue;
        }
        await onSynced?.(uid, accountId).catch(() => undefined);
      }
    }
    return { synced, failed };
  }

  private async saveTokens(uid: string, tokens: Tokens): Promise<void> {
    const secret = this.deps.keys().current;
    await this.deps.store.update(tokensPath(uid), {
      access: encrypt(tokens.accessToken, secret),
      refresh: encrypt(tokens.refreshToken, secret),
      expiresAt: tokens.expiresAt,
    });
  }

  /** Seals tokens sealed with an older key again with the current one; nothing else changes. */
  private async reseal(uid: string, doc: TokenDoc | null | undefined): Promise<void> {
    if (!doc?.access || !doc.refresh) return;
    const keys = this.deps.keys();
    const access = open(doc.access, keys);
    const refresh = open(doc.refresh, keys);
    if (!access.stale && !refresh.stale) return;
    await this.saveTokens(uid, {
      accessToken: access.plain,
      refreshToken: refresh.plain,
      expiresAt: doc.expiresAt ?? 0,
    });
  }

  /** A working access token, refreshed when it has less than a day left. */
  private async accessToken(uid: string): Promise<string> {
    const doc = await this.deps.store.get<TokenDoc>(tokensPath(uid));
    if (!doc?.access || !doc.refresh)
      throw new CTraderError('NOT_LINKED', 'Connect cTrader again.');
    const keys = this.deps.keys();
    const access = open(doc.access, keys);
    const refresh = open(doc.refresh, keys);
    if ((doc.expiresAt ?? 0) - this.now() > DAY_MS) {
      await this.reseal(uid, doc);
      return access.plain;
    }
    const tokens = await refreshTokens(
      refresh.plain,
      this.deps.app(),
      this.deps.fetcher,
      this.now(),
    );
    await this.saveTokens(uid, tokens);
    return tokens.accessToken;
  }
}
