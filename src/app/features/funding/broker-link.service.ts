import { Injectable, inject } from '@angular/core';
import { doc, getDoc } from 'firebase/firestore';
import { CLOUD_FUNCTIONS, FIRESTORE } from '../../core/firebase/firebase.providers';
import {
  BrokerPreview,
  FundingBroker,
  LinkedBrokerAccount,
  LiveEquity,
} from '../../core/models/funding';

/** Path cTrader sends the user back to; must be in REDIRECT_URIS (functions/src/broker). */
export const BROKER_CALLBACK_PATH = '/academy/funding/broker';
/** Where the callback page returns to: the funded account that started the link. */
export const BROKER_RETURN_KEY = 'indab.broker.return';
/** The funding list with the new-account form open on "From cTrader". */
export const BROKER_NEW_ACCOUNT_PATH = '/academy/funding?new=ctrader';

export type BrokerErrorKind = 'tooSoon' | 'expired' | 'unavailable' | 'failed';

/** Turns a callable error into what the user is told. */
export function brokerErrorKind(error: unknown): BrokerErrorKind {
  switch ((error as { code?: string }).code) {
    case 'functions/resource-exhausted':
      return 'tooSoon';
    case 'functions/failed-precondition':
      return 'expired';
    case 'functions/unavailable':
    case 'functions/deadline-exceeded':
      return 'unavailable';
    default:
      return 'failed';
  }
}

/** The server's gap between syncs asked by hand (functions/src/broker/service.ts). */
export const AUTO_SYNC_GAP_MS = 5 * 60_000;

/** Why the last sync failed, as the server stores it (functions/src/broker/service.ts). */
export type StoredBrokerError = 'unreachable' | 'access' | 'failed';

const STORED: readonly string[] = ['unreachable', 'access', 'failed'];

/**
 * The kind of a stored sync error. Older syncs stored cTrader's own text ("CODE: message");
 * those are read into a kind too, so no technical text reaches the page.
 */
export function storedBrokerError(error: string): StoredBrokerError {
  if (STORED.includes(error)) return error as StoredBrokerError;
  if (/^(CANT_ROUTE_REQUEST|TIMEOUT|CONNECTION|CLOSED)\b/.test(error)) return 'unreachable';
  if (/^(NOT_LINKED|[A-Z_]*TOKEN[A-Z_]*|ACCESS_DENIED)\b/.test(error)) return 'access';
  return 'failed';
}

/** The stored kind a failed sync answered with, if the server said it (else null). */
export function syncFailure(error: unknown): StoredBrokerError | null {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code !== 'functions/unavailable' || !message || !STORED.includes(message)) return null;
  return message as StoredBrokerError;
}

/**
 * Read-only cTrader link of funded accounts. Everything goes through the broker
 * Cloud Functions (functions/src/broker.ts): the tokens never reach the browser, which only
 * reads the list of linked cTrader accounts.
 */
@Injectable({ providedIn: 'root' })
export class BrokerLinkService {
  private readonly firestore = inject(FIRESTORE);
  private readonly functions = inject(CLOUD_FUNCTIONS);

  /** The cTrader accounts the user linked, or null if they never linked cTrader. */
  async linked(uid: string): Promise<LinkedBrokerAccount[] | null> {
    const snapshot = await getDoc(doc(this.firestore, `users/${uid}/brokerLinks/ctrader`));
    if (!snapshot.exists()) return null;
    return (snapshot.data()['accounts'] as LinkedBrokerAccount[] | undefined) ?? [];
  }

  /** The cTrader page where the user grants read-only access. */
  async start(redirectUri: string): Promise<string> {
    const result = await this.functions.call<{ redirectUri: string }, { url: string }>(
      'brokerStart',
      { redirectUri },
    );
    return result.url;
  }

  /** Back from cTrader: keeps the access server-side and lists the user's cTrader accounts. */
  async complete(code: string, state: string): Promise<LinkedBrokerAccount[]> {
    const result = await this.functions.call<
      { code: string; state: string },
      { accounts: LinkedBrokerAccount[] }
    >('brokerComplete', { code, state });
    return result.accounts;
  }

  /** Balance and opening day of a linked cTrader account, to fill in a new funded account. */
  async preview(ctidTraderAccountId: number, zone: string): Promise<BrokerPreview> {
    const result = await this.functions.call<
      { ctidTraderAccountId: number; zone: string },
      { preview: BrokerPreview }
    >('brokerPreview', { ctidTraderAccountId, zone });
    return result.preview;
  }

  /**
   * Connects a cTrader account to a funded account and brings in its history. With `setup`, a
   * brand-new account also takes its size and start date from cTrader.
   */
  async attach(
    accountId: string,
    ctidTraderAccountId: number,
    zone: string,
    setup = false,
  ): Promise<FundingBroker> {
    const result = await this.functions.call<
      { accountId: string; ctidTraderAccountId: number; zone: string; setup?: boolean },
      { broker: FundingBroker }
    >('brokerAttach', {
      accountId,
      ctidTraderAccountId,
      zone,
      ...(setup ? { setup: true } : {}),
    });
    return result.broker;
  }

  async sync(accountId: string): Promise<FundingBroker> {
    const result = await this.functions.call<{ accountId: string }, { broker: FundingBroker }>(
      'brokerSync',
      { accountId },
    );
    return result.broker;
  }

  /** Open positions and their floating result right now (read-only, nothing is stored). */
  async equity(accountId: string): Promise<LiveEquity> {
    const result = await this.functions.call<{ accountId: string }, { equity: LiveEquity }>(
      'brokerEquity',
      { accountId },
    );
    return result.equity;
  }

  async detach(accountId: string): Promise<void> {
    await this.functions.call('brokerDetach', { accountId });
  }

  /** Forgets the user's cTrader access; every funded account stops syncing. */
  async unlink(): Promise<void> {
    await this.functions.call('brokerUnlink');
  }
}
