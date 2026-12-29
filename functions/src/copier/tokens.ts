import type { Store } from '../broker/store.js';
import { type Keys, encrypt, open } from '../crypto.js';
import type { AppCredentials, Tokens } from '../ctrader/oauth.js';
import { refreshTokens } from '../ctrader/oauth.js';
import { CTraderError } from '../ctrader/protocol.js';
import type { TradingTokenDoc } from '../trading/service.js';

/**
 * The bot renews its owner's Operar token this long before it runs out. The `trade` Cloud
 * Function renews it only in its last day, so while the bot runs it renews first and the two never
 * renew at once (two renewals at once make cTrader drop the refresh token, and Operar would have to
 * be connected again). With the bot off, Operar renews it as before.
 */
export const RENEW_AHEAD_MS = 3 * 24 * 60 * 60 * 1000;
/** The last day is left to the `trade` function, which may be renewing it right then. */
export const TRADE_RENEWS_MS = 24 * 60 * 60 * 1000;
/** The token in memory is read again from Firestore this often (Operar may have renewed it). */
export const TOKEN_READ_MS = 10 * 60 * 1000;

export interface TokenKeeperDeps {
  store: Store;
  keys: () => Keys;
  app: () => AppCredentials;
  /** cTrader's token endpoint call (tests pass a fake). */
  renew?: (refreshToken: string, app: AppCredentials, now: number) => Promise<Tokens>;
  now?: () => number;
}

/**
 * The cTrader access token of each bot's owner (`tradingTokens/{uid}`, their Operar
 * link, sealed with BROKER_TOKEN_KEY). Renewed by the bot between 3 days and 1 day before it runs
 * out, or once it ran out while the server was off.
 */
export class TokenKeeper {
  /** Per owner (one bot per person). */
  private readonly cached = new Map<string, { token: string; expiresAt: number; at: number }>();
  private readonly renewing = new Map<string, Promise<string>>();
  private readonly now: () => number;

  constructor(private readonly deps: TokenKeeperDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** A working token for the owner; renews it when it is in the bot's window. */
  async token(uid: string): Promise<string> {
    const now = this.now();
    const hit = this.cached.get(uid);
    if (hit && now - hit.at < TOKEN_READ_MS && hit.expiresAt - now > RENEW_AHEAD_MS) {
      return hit.token;
    }
    const pending = this.renewing.get(uid);
    if (pending) return pending;
    const read = this.read(uid).finally(() => this.renewing.delete(uid));
    this.renewing.set(uid, read);
    return read;
  }

  /** Forgets the token in memory, e.g. after cTrader signed the accounts out. */
  forget(uid: string): void {
    this.cached.delete(uid);
  }

  private async read(uid: string): Promise<string> {
    const path = `tradingTokens/${uid}`;
    const doc = await this.deps.store.get<TradingTokenDoc>(path);
    const now = this.now();
    if (!doc?.access) throw new CTraderError('NOT_LINKED', 'Open Operar to link cTrader.');
    const keys = this.deps.keys();
    const expiresAt = doc.expiresAt ?? 0;
    const left = expiresAt - now;
    // Kept as is: plenty left, or its last day, which the `trade` function renews.
    if (left > RENEW_AHEAD_MS || (left > 0 && left <= TRADE_RENEWS_MS)) {
      const token = open(doc.access, keys).plain;
      this.cached.set(uid, { token, expiresAt, at: now });
      return token;
    }
    // In the bot's window, or already run out (the server was off): renew it.
    if (!doc.refresh)
      throw new CTraderError('NOT_LINKED', 'Open Operar to renew the cTrader link.');
    const renew = this.deps.renew ?? ((r, app, at) => refreshTokens(r, app, fetch, at));
    const tokens = await renew(open(doc.refresh, keys).plain, this.deps.app(), now);
    await this.deps.store.update(path, {
      access: encrypt(tokens.accessToken, keys.current),
      refresh: encrypt(tokens.refreshToken, keys.current),
      expiresAt: tokens.expiresAt,
    });
    this.cached.set(uid, { token: tokens.accessToken, expiresAt: tokens.expiresAt, at: now });
    return tokens.accessToken;
  }
}
