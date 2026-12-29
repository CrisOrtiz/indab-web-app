import type { Store } from '../broker/store.js';
import { type Keys, open } from '../crypto.js';
import { CTraderError } from '../ctrader/protocol.js';
import type { TradingTokenDoc } from '../trading/service.js';
import { tradeLinkPath } from '../trading/service.js';
import { fundingStreamAllowed, streamAllowed } from './access.js';
import type { FundingLink } from './funding.js';
import type { HubAccount } from './hub.js';
import type { SessionDeps } from './session.js';

/** Reads are kept this long, so a reconnecting browser costs no Firestore reads. */
export const LOOKUP_TTL_MS = 60_000;

export interface Verifiers {
  /** Firebase Auth: the uid of a valid ID token, or throws. */
  idToken(token: string): Promise<{ uid: string }>;
  /** Firebase App Check: throws for a token that is not valid. */
  appCheck(token: string): Promise<void>;
}

/**
 * What the stream server reads from Firestore: the user's role, their linked Operar accounts and
 * their cTrader token (`tradingTokens/{uid}`, sealed with BROKER_TOKEN_KEY). The token is never
 * refreshed here: the `trade` Cloud Function refreshes it, and two refreshes at once would make
 * cTrader drop the refresh token. An expired one asks the user to open Operar again.
 */
export function streamLookups(
  store: Store,
  keys: () => Keys,
  verifiers: Verifiers,
  now: () => number = Date.now,
): Pick<SessionDeps, 'verify' | 'allowed' | 'fundingAllowed' | 'account' | 'token'> & {
  fundingLink(uid: string, accountId: string): Promise<FundingLink | null>;
} {
  const cache = new Map<string, { value: unknown; at: number }>();
  const cached = async <T>(path: string, read: () => Promise<T>): Promise<T> => {
    const hit = cache.get(path);
    if (hit && now() - hit.at < LOOKUP_TTL_MS) return hit.value as T;
    const value = await read();
    cache.set(path, { value, at: now() });
    if (cache.size > 5000) cache.clear();
    return value;
  };

  const people = (uid: string) =>
    Promise.all([
      cached(`users/${uid}`, () => store.get<{ role?: string }>(`users/${uid}`)),
      cached(`enrollments/${uid}`, () =>
        store.get<{ trading?: boolean; funding?: boolean }>(`enrollments/${uid}`),
      ),
      // One document for everyone, so it costs one read a minute however many connect.
      cached('config/features', () =>
        store.get<{ flags?: Record<string, unknown>; testers?: Record<string, unknown> }>(
          'config/features',
        ),
      ),
    ]);
  const tradeAccount = async (uid: string, ctid: number): Promise<HubAccount | null> => {
    const link = await cached(tradeLinkPath(uid), () =>
      store.get<{ accounts?: { ctidTraderAccountId: number; isLive: boolean }[] }>(
        tradeLinkPath(uid),
      ),
    );
    const found = (link?.accounts ?? []).find((a) => a.ctidTraderAccountId === ctid);
    return found
      ? { ctidTraderAccountId: found.ctidTraderAccountId, isLive: found.isLive === true }
      : null;
  };
  /** A sealed token that has not expired, opened; null otherwise. */
  const usable = (doc: { access?: string; expiresAt?: number } | null) =>
    doc?.access && (doc.expiresAt ?? 0) > now() ? open(doc.access, keys()).plain : null;

  return {
    async verify(idToken, appCheck) {
      await verifiers.appCheck(appCheck);
      return verifiers.idToken(idToken);
    },
    async allowed(uid) {
      const [user, enrollment, features] = await people(uid);
      return streamAllowed(uid, user, enrollment, features);
    },
    async fundingAllowed(uid) {
      const [user, enrollment, features] = await people(uid);
      return fundingStreamAllowed(uid, user, enrollment, features);
    },
    /**
     * A funded account of the user connected to cTrader (`broker` on the account), with a token
     * to read it: the Operar token when the same cTrader account is linked there (one sign-in per
     * account on the shared connection), else the Fondeos one (`brokerTokens/{uid}`, `accounts`
     * scope). Neither is refreshed here: the Cloud Functions do (see `token` below).
     */
    async fundingLink(uid, accountId) {
      if (!/^[A-Za-z0-9]{1,40}$/.test(accountId)) return null;
      const path = `users/${uid}/fundingAccounts/${accountId}`;
      const funding = await cached(path, () =>
        store.get<{ broker?: { ctidTraderAccountId?: number; isLive?: boolean } }>(path),
      );
      const ctid = Number(funding?.broker?.ctidTraderAccountId);
      if (!Number.isSafeInteger(ctid) || ctid <= 0) return null;
      const account = { ctidTraderAccountId: ctid, isLive: funding?.broker?.isLive === true };
      if (await tradeAccount(uid, ctid)) {
        const trading = await cached(`tradingTokens/${uid}`, () =>
          store.get<TradingTokenDoc>(`tradingTokens/${uid}`),
        );
        const token = usable(trading);
        if (token) return { account, token };
      }
      const fondeos = await cached(`brokerTokens/${uid}`, () =>
        store.get<{ access?: string; expiresAt?: number }>(`brokerTokens/${uid}`),
      );
      const token = usable(fondeos);
      if (!token) {
        cache.delete(`brokerTokens/${uid}`);
        throw new CTraderError('NOT_LINKED', 'Sync the account once to renew the cTrader link.');
      }
      return { account, token };
    },
    account: tradeAccount,
    async token(uid) {
      const doc = await cached(`tradingTokens/${uid}`, () =>
        store.get<TradingTokenDoc>(`tradingTokens/${uid}`),
      );
      if (!doc?.access || (doc.expiresAt ?? 0) <= now()) {
        cache.delete(`tradingTokens/${uid}`);
        throw new CTraderError('NOT_LINKED', 'Open Operar to renew the cTrader link.');
      }
      return open(doc.access, keys()).plain;
    },
  };
}
