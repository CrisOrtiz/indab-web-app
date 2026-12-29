import type { Firestore } from 'firebase-admin/firestore';
import type { Store } from '../broker/store.js';
import type { Keys } from '../crypto.js';
import type { AppCredentials } from '../ctrader/oauth.js';
import { streamAllowed } from '../stream/access.js';
import { tradeLinkPath } from '../trading/service.js';
import { type CopierHub, HubCopier } from './ctrader.js';
import { startCopier } from './run.js';
import { COPIER_PATHS, readSettings } from './store.js';
import { TokenKeeper } from './tokens.js';

export interface CopierServerDeps {
  db: Firestore;
  hub: CopierHub;
  store: Store;
  keys: () => Keys;
  app: () => AppCredentials;
  log: (message: string, detail?: Record<string, unknown>) => void;
}

/** Firestore's answer when the server's account may only read (roles/datastore.viewer). */
const DENIED = /PERMISSION_DENIED|permission/i;

/**
 * The INDAB Bot on the stream server (functions/src/stream/main.ts). It sleeps while
 * `copier/settings` is missing or its mode is "off", so the server writes nothing to Firestore
 * until the superadmin turns the bot on; then it runs the engine on the hub's cTrader connection,
 * signed in with the superadmin's Operar token (renewed by `TokenKeeper`). Turning it off again,
 * or another owner, stops it. Returns a function that stops everything.
 */
export interface ServedCopier {
  /** For the health page: `sleeping` (off), `starting`, `running` or `failed`. */
  state(): 'sleeping' | 'starting' | 'running' | 'failed';
  stop(): Promise<void>;
}

export function serveCopier(deps: CopierServerDeps): ServedCopier {
  const tokens = new TokenKeeper({ store: deps.store, keys: deps.keys, app: deps.app });
  let running: { owner: string; stop: Promise<() => Promise<void>> } | null = null;
  let chain = Promise.resolve();
  let state: ReturnType<ServedCopier['state']> = 'sleeping';

  const stopRunning = async () => {
    const was = running;
    running = null;
    state = 'sleeping';
    if (!was) return;
    try {
      await (
        await was.stop
      )();
    } catch (error) {
      deps.log('copier stop failed', { error: String(error) });
    }
    deps.log('copier stopped');
  };

  const start = (owner: string) => {
    const broker = new HubCopier({
      hub: deps.hub,
      token: () => tokens.token(owner),
      forgetToken: () => tokens.forget(),
      isLive: async (accountId) => {
        const link = await deps.store.get<{
          accounts?: { ctidTraderAccountId: number; isLive?: boolean }[];
        }>(tradeLinkPath(owner));
        const found = (link?.accounts ?? []).find((a) => a.ctidTraderAccountId === accountId);
        return found ? found.isLive === true : null;
      },
      log: deps.log,
    });
    const stop = startCopier({ db: deps.db, broker, feed: broker });
    state = 'starting';
    stop.then(
      () => {
        if (running?.stop === stop) state = 'running';
        deps.log('copier started', { owner });
      },
      (error) => {
        if (running?.stop === stop) {
          running = null; // The next settings change tries again.
          state = 'failed';
        }
        deps.log(
          DENIED.test(String(error))
            ? 'copier needs roles/datastore.user on the server account (deploy/stream/README.md)'
            : 'copier start failed',
          { error: String(error) },
        );
      },
    );
    running = { owner, stop };
  };

  const unsubscribe = deps.db.doc(COPIER_PATHS.settings).onSnapshot(
    (snap) => {
      const settings = snap.exists ? readSettings(snap.data()) : null;
      const owner = settings && settings.mode !== 'off' ? settings.ownerUid : null;
      chain = chain.then(async () => {
        if (running && running.owner === owner) return;
        await stopRunning();
        if (!owner) return;
        // The rules already let only the superadmin write the settings; checked again here.
        const user = await deps.store.get<{ role?: string }>(`users/${owner}`).catch(() => null);
        if (streamAllowed(user)) start(owner);
        else deps.log('copier owner is not the superadmin', { owner });
      });
    },
    (error) => deps.log('copier settings unreadable', { error: String(error) }),
  );

  return {
    state: () => state,
    async stop() {
      unsubscribe();
      await chain;
      await stopRunning();
    },
  };
}
