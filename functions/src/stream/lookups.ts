import type { Store } from '../broker/store.js';
import { type Keys, open } from '../crypto.js';
import { CTraderError } from '../ctrader/protocol.js';
import type { TradingTokenDoc } from '../trading/service.js';
import { tradeLinkPath } from '../trading/service.js';
import { streamAllowed } from './access.js';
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
): Pick<SessionDeps, 'verify' | 'allowed' | 'account' | 'token'> {
  const cache = new Map<string, { value: unknown; at: number }>();
  const cached = async <T>(path: string, read: () => Promise<T>): Promise<T> => {
    const hit = cache.get(path);
    if (hit && now() - hit.at < LOOKUP_TTL_MS) return hit.value as T;
    const value = await read();
    cache.set(path, { value, at: now() });
    if (cache.size > 5000) cache.clear();
    return value;
  };

  return {
    async verify(idToken, appCheck) {
      await verifiers.appCheck(appCheck);
      return verifiers.idToken(idToken);
    },
    async allowed(uid) {
      const [user, enrollment, features] = await Promise.all([
        cached(`users/${uid}`, () => store.get<{ role?: string }>(`users/${uid}`)),
        cached(`enrollments/${uid}`, () => store.get<{ trading?: boolean }>(`enrollments/${uid}`)),
        // One document for everyone, so it costs one read a minute however many connect.
        cached('config/features', () =>
          store.get<{ flags?: Record<string, unknown>; testers?: Record<string, unknown> }>(
            'config/features',
          ),
        ),
      ]);
      return streamAllowed(uid, user, enrollment, features);
    },
    async account(uid, ctid): Promise<HubAccount | null> {
      const link = await cached(tradeLinkPath(uid), () =>
        store.get<{ accounts?: { ctidTraderAccountId: number; isLive: boolean }[] }>(
          tradeLinkPath(uid),
        ),
      );
      const found = (link?.accounts ?? []).find((a) => a.ctidTraderAccountId === ctid);
      return found
        ? { ctidTraderAccountId: found.ctidTraderAccountId, isLive: found.isLive === true }
        : null;
    },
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
