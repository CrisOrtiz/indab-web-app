import { type Firestore, Timestamp } from 'firebase-admin/firestore';
import { type CopierBroker, CopierEngine } from './engine.js';
import { masterEvent, type RawExecution } from './events.js';
import { FirestoreCopierStore, copierPaths } from './store.js';
import type { MasterPosition } from './types.js';

/**
 * What the bot needs from the always-on server's cTrader connection (functions/src/stream, built
 * in the "real-time candles" work): the master's executions, its open positions after a
 * reconnect, and symbol names by id.
 */
export interface CopierFeed {
  /** Raw ProtoOAExecutionEvent payloads of an account; returns a function that stops them. */
  onExecution(accountId: number, listener: (raw: RawExecution) => void): () => void;
  /** Called after every reconnect, so missed closes and SL/TP changes are caught up. */
  onReconnect(listener: () => void): () => void;
  masterPositions(accountId: number): Promise<MasterPosition[]>;
  symbolName(accountId: number, symbolId: number): string | null;
}

/** A panic command older than this when the server sees it is not carried out. */
export const COMMAND_TTL_MS = 10 * 60_000;

export interface CopierDeps {
  db: Firestore;
  /** Whose bot this is (`copiers/{uid}`). */
  uid: string;
  broker: CopierBroker;
  feed: CopierFeed;
  now?: () => number;
  /** Heartbeat interval (ms). */
  beatMs?: number;
}

/**
 * Starts the INDAB Bot on the server: follows its settings, listens to the master account, runs
 * one event at a time (in the order cTrader sent them), writes a heartbeat every 30 s and carries
 * out the owner's panic commands. Returns a function that stops it.
 */
export async function startCopier(deps: CopierDeps): Promise<() => Promise<void>> {
  const now = deps.now ?? Date.now;
  const store = new FirestoreCopierStore(deps.db, deps.uid, now);
  await store.listen();
  const engine = new CopierEngine(deps.broker, store, now);
  await engine.start();

  // One thing at a time: an SL change must never overtake the entry it belongs to.
  let queue = Promise.resolve();
  const run = (job: () => Promise<void>) => {
    queue = queue.then(job).catch((error) =>
      store.log({
        at: now(),
        action: 'engine',
        outcome: 'failed',
        masterPositionId: null,
        accountId: null,
        symbol: null,
        side: null,
        volume: null,
        lotSize: null,
        price: null,
        priceGap: null,
        latencyMs: null,
        reason: 'brokerError',
        detail: String(error instanceof Error ? error.message : error).slice(0, 300),
      }),
    );
    return queue;
  };

  const reconcile = () =>
    run(async () => {
      const master = store.settings()?.masterAccountId;
      if (master == null) return;
      await engine.reconcile(await deps.feed.masterPositions(master));
    });

  // Follow whichever account is the master now.
  let following: number | null = null;
  let unfollow: (() => void) | null = null;
  const follow = () => {
    const master = store.settings()?.masterAccountId ?? null;
    if (master === following) return;
    unfollow?.();
    unfollow = null;
    following = master;
    if (master == null) return;
    unfollow = deps.feed.onExecution(master, (raw) =>
      run(async () => {
        const event = masterEvent(
          raw,
          engine.master,
          (id) => deps.feed.symbolName(master, id),
          now(),
        );
        if (event) await engine.handle(event);
      }),
    );
    void reconcile();
  };
  follow();
  const settingsCheck = setInterval(follow, 1_000);
  const stopReconnect = deps.feed.onReconnect(() => void reconcile());

  const beat = () => void store.beat('online').catch(() => undefined);
  beat();
  const beats = setInterval(beat, deps.beatMs ?? 30_000);

  // Panic buttons from the page, carried out once each. One asked while the server was down
  // for more than COMMAND_TTL_MS is marked expired instead: closing everything much later than
  // asked could surprise.
  const stopCommands = deps.db
    .collection(copierPaths(deps.uid).commands)
    .orderBy('at', 'desc')
    .limit(20)
    .onSnapshot((snap) => {
      for (const change of snap.docChanges()) {
        if (change.type !== 'added') continue;
        const data = change.doc.data() as { kind?: string; by?: string; at?: Timestamp };
        if ((data as { doneAt?: unknown }).doneAt) continue;
        void run(async () => {
          const askedAt = data.at instanceof Timestamp ? data.at.toMillis() : 0;
          const expired = now() - askedAt > COMMAND_TTL_MS;
          if (!expired && data.kind === 'closeAll') await engine.closeAll(data.by ?? '');
          else if (!expired && data.kind === 'unlinkAll') await engine.unlinkAll(data.by ?? '');
          await change.doc.ref.update({
            doneAt: Timestamp.fromMillis(now()),
            result: expired ? 'expired' : 'done',
          });
        });
      }
    });

  return async () => {
    clearInterval(settingsCheck);
    clearInterval(beats);
    unfollow?.();
    stopReconnect();
    stopCommands();
    store.stop();
    await queue;
    await store.beat('stopped').catch(() => undefined);
  };
}
