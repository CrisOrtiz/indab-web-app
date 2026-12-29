import type { Firestore } from 'firebase-admin/firestore';
import type { Store } from '../broker/store.js';
import type { Keys } from '../crypto.js';
import type { AppCredentials } from '../ctrader/oauth.js';
import { tradeLinkPath } from '../trading/service.js';
import { botAllowed } from './access.js';
import { type CopierHub, HubCopier } from './ctrader.js';
import { startCopier } from './run.js';
import { COPIERS } from './store.js';
import { TokenKeeper } from './tokens.js';

export interface CopierServerDeps {
  db: Firestore;
  hub: CopierHub;
  store: Store;
  keys: () => Keys;
  app: () => AppCredentials;
  log: (message: string, detail?: Record<string, unknown>) => void;
}

export type BotState = 'starting' | 'running' | 'failed';

export interface ServedCopier {
  /** For the health page: how many bots run, start or could not start. */
  state(): { running: number; starting: number; failed: number };
  stop(): Promise<void>;
}

/** Firestore's answer when the server's account may only read (roles/datastore.viewer). */
const DENIED = /PERMISSION_DENIED|permission/i;
/** Who may run a bot is checked again this often (a tester taken off, a role changed). */
export const ACCESS_CHECK_MS = 5 * 60_000;

/**
 * The INDAB Bots on the stream server (functions/src/stream/main.ts, Cris 2026-12-29): one engine
 * per person whose `copiers/{uid}` is on (Simulación or Real) and who may use the bot
 * (`botAllowed`). Each bot signs in to cTrader with its owner's own Operar token (renewed by
 * `TokenKeeper`) and only ever touches its owner's accounts. Nothing is written to Firestore while
 * no bot is on. Turning one off, or losing access, stops it.
 */
export function serveCopier(deps: CopierServerDeps): ServedCopier {
  const tokens = new TokenKeeper({ store: deps.store, keys: deps.keys, app: deps.app });
  const bots = new Map<string, { state: BotState; stop: Promise<() => Promise<void>> }>();
  /** Owners whose bot is on in Firestore. */
  let wanted = new Set<string>();
  let chain = Promise.resolve();

  const stopBot = async (uid: string) => {
    const bot = bots.get(uid);
    if (!bot) return;
    bots.delete(uid);
    try {
      await (
        await bot.stop
      )();
    } catch {
      // It never started.
    }
    deps.log('copier stopped', { uid });
  };

  const allowed = async (uid: string) => {
    const [user, features] = await Promise.all([
      deps.store.get<{ role?: string }>(`users/${uid}`),
      deps.store.get<{ flags?: Record<string, unknown>; testers?: Record<string, unknown> }>(
        'config/features',
      ),
    ]).catch(() => [null, null] as const);
    return botAllowed(uid, user, features);
  };

  const startBot = (uid: string) => {
    const broker = new HubCopier({
      hub: deps.hub,
      token: () => tokens.token(uid),
      forgetToken: () => tokens.forget(uid),
      isLive: async (accountId) => {
        const link = await deps.store.get<{
          accounts?: { ctidTraderAccountId: number; isLive?: boolean }[];
        }>(tradeLinkPath(uid));
        const found = (link?.accounts ?? []).find((a) => a.ctidTraderAccountId === accountId);
        return found ? found.isLive === true : null;
      },
      log: (message, detail) => deps.log(message, { uid, ...detail }),
    });
    const stop = startCopier({ db: deps.db, uid, broker, feed: broker });
    const bot = { state: 'starting' as BotState, stop };
    bots.set(uid, bot);
    stop.then(
      () => {
        bot.state = 'running';
        deps.log('copier started', { uid });
      },
      (error) => {
        bot.state = 'failed';
        deps.log(
          DENIED.test(String(error))
            ? 'copier needs roles/datastore.user on the server account (deploy/stream/README.md)'
            : 'copier start failed',
          { uid, error: String(error) },
        );
      },
    );
  };

  /** Starts the bots that are on and allowed, stops the rest. One pass at a time. */
  const sync = (recheck: boolean) => {
    chain = chain.then(async () => {
      for (const uid of [...bots.keys()]) {
        const bot = bots.get(uid)!;
        // A failed start is tried again on the next pass.
        if (!wanted.has(uid) || bot.state === 'failed' || (recheck && !(await allowed(uid)))) {
          await stopBot(uid);
        }
      }
      for (const uid of wanted) {
        if (bots.has(uid)) continue;
        if (await allowed(uid)) startBot(uid);
        else deps.log('copier owner may not use the bot', { uid });
      }
    });
  };

  const unsubscribe = deps.db
    .collection(COPIERS)
    .where('mode', 'in', ['dryRun', 'live'])
    .onSnapshot(
      (snap) => {
        wanted = new Set(snap.docs.map((d) => d.id));
        sync(false);
      },
      (error) => deps.log('copier settings unreadable', { error: String(error) }),
    );
  const recheck = setInterval(() => sync(true), ACCESS_CHECK_MS);

  return {
    state() {
      const list = [...bots.values()];
      return {
        running: list.filter((b) => b.state === 'running').length,
        starting: list.filter((b) => b.state === 'starting').length,
        failed: list.filter((b) => b.state === 'failed').length,
      };
    },
    async stop() {
      clearInterval(recheck);
      unsubscribe();
      wanted = new Set();
      await chain;
      for (const uid of [...bots.keys()]) await stopBot(uid);
    },
  };
}
