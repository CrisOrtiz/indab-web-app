import { Injectable, inject } from '@angular/core';
import {
  type QueryDocumentSnapshot,
  type Unsubscribe,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
} from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import { LoadingService } from '../../core/loading/loading.service';
import {
  CLOSE_ALL_WORD,
  type CopierCommandKind,
  type CopierLogEntry,
  type CopierSettings,
  type CopierStatus,
  type CopyAccount,
} from '../../core/models/copier';
import type { CursorPage } from '../../shared/pager/cursor-pages';

export type CopierLogCursor = QueryDocumentSnapshot;

/** One person's bot, for the superadmin's status list. */
export interface BotSummary {
  uid: string;
  name: string;
  settings: CopierSettings;
  status: CopierStatus | null;
}

/**
 * Reads and writes the signed-in person's INDAB Bot (`copiers/{uid}`; firestore.rules: the owner,
 * if the `bot` flag lets them in). The page never talks to cTrader for the bot: the always-on server
 * follows these documents live.
 */
@Injectable({ providedIn: 'root' })
export class CopierService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly loading = inject(LoadingService);

  private uid(): string {
    const uid = this.auth.user()?.uid;
    if (!uid) throw new Error('Not signed in');
    return uid;
  }

  watchSettings(next: (settings: CopierSettings | null) => void, failed: () => void): Unsubscribe {
    return onSnapshot(
      doc(this.firestore, `copiers/${this.uid()}`),
      (snap) => next(snap.exists() ? (snap.data() as CopierSettings) : null),
      failed,
    );
  }

  watchStatus(next: (status: CopierStatus | null) => void, failed: () => void): Unsubscribe {
    return onSnapshot(
      doc(this.firestore, `copiers/${this.uid()}/copierState/status`),
      (snap) => next(snap.exists() ? (snap.data() as CopierStatus) : null),
      failed,
    );
  }

  /**
   * The superadmin only (the rules let them read every bot): each person's bot with its
   * heartbeat, live, for the /superadmin status list.
   */
  watchAll(next: (bots: BotSummary[]) => void, failed: () => void): Unsubscribe {
    const entries = new Map<string, BotSummary>();
    const statusStops = new Map<string, Unsubscribe>();
    const names = new Map<string, string>();
    const emit = () => next([...entries.values()].sort((a, b) => a.name.localeCompare(b.name)));
    const stop = onSnapshot(
      collection(this.firestore, 'copiers'),
      (snap) => {
        const seen = new Set<string>();
        for (const d of snap.docs) {
          const uid = d.id;
          seen.add(uid);
          const prior = entries.get(uid);
          entries.set(uid, {
            uid,
            name: names.get(uid) ?? prior?.name ?? uid,
            settings: d.data() as CopierSettings,
            status: prior?.status ?? null,
          });
          if (!names.has(uid)) {
            names.set(uid, uid);
            void getDoc(doc(this.firestore, `users/${uid}`))
              .then((user) => {
                const name = (user.data()?.['displayName'] as string | undefined) || uid;
                names.set(uid, name);
                const entry = entries.get(uid);
                if (entry) entries.set(uid, { ...entry, name });
                emit();
              })
              .catch(() => undefined);
          }
          if (!statusStops.has(uid)) {
            statusStops.set(
              uid,
              onSnapshot(doc(this.firestore, `copiers/${uid}/copierState/status`), (s) => {
                const entry = entries.get(uid);
                if (!entry) return;
                entries.set(uid, {
                  ...entry,
                  status: s.exists() ? (s.data() as CopierStatus) : null,
                });
                emit();
              }),
            );
          }
        }
        for (const uid of [...entries.keys()]) {
          if (seen.has(uid)) continue;
          entries.delete(uid);
          statusStops.get(uid)?.();
          statusStops.delete(uid);
        }
        emit();
      },
      failed,
    );
    return () => {
      stop();
      for (const s of statusStops.values()) s();
    };
  }

  watchAccounts(next: (accounts: CopyAccount[]) => void, failed: () => void): Unsubscribe {
    return onSnapshot(
      collection(this.firestore, `copiers/${this.uid()}/copierAccounts`),
      (snap) =>
        next(
          snap.docs
            .map((d) => d.data() as CopyAccount)
            .sort((a, b) => a.label.localeCompare(b.label)),
        ),
      failed,
    );
  }

  /** Saves the signed-in person's bot settings; their own Operar tokens reach the accounts. */
  async saveSettings(settings: Omit<CopierSettings, 'ownerUid' | 'updatedAt' | 'updatedBy'>) {
    const uid = this.uid();
    await setDoc(doc(this.firestore, `copiers/${this.uid()}`), {
      mode: settings.mode,
      paused: settings.paused,
      masterAccountId: settings.masterAccountId,
      stops: settings.stops,
      maxEntryDelaySec: settings.maxEntryDelaySec,
      ownerUid: uid,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  }

  /**
   * Saves a copy account. `checkRules` signs "the firm allows copying" now; otherwise the stored
   * check is kept as it was (or cleared when `clearRules`).
   */
  async saveAccount(
    account: CopyAccount,
    options: { checkRules?: boolean; clearRules?: boolean } = {},
  ): Promise<void> {
    const uid = this.uid();
    const rules = options.checkRules
      ? { rulesCheckedAt: serverTimestamp(), rulesCheckedBy: uid }
      : options.clearRules
        ? { rulesCheckedAt: null, rulesCheckedBy: null }
        : { rulesCheckedAt: account.rulesCheckedAt, rulesCheckedBy: account.rulesCheckedBy };
    await setDoc(doc(this.firestore, `copiers/${uid}/copierAccounts/${account.accountId}`), {
      accountId: account.accountId,
      label: account.label.trim().slice(0, 60),
      isLive: account.isLive,
      active: account.active,
      rule: account.rule,
      maxLots: account.maxLots,
      maxPositions: account.maxPositions,
      dailyLossPercent: account.dailyLossPercent,
      ...rules,
      symbols: account.symbols,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    });
  }

  async removeAccount(accountId: number): Promise<void> {
    await deleteDoc(doc(this.firestore, `copiers/${this.uid()}/copierAccounts/${accountId}`));
  }

  /** Panic buttons; the server carries them out within a second while it runs. */
  async command(kind: CopierCommandKind): Promise<void> {
    await addDoc(collection(this.firestore, `copiers/${this.uid()}/copierCommands`), {
      kind,
      ...(kind === 'closeAll' ? { confirm: CLOSE_ALL_WORD } : {}),
      by: this.uid(),
      at: serverTimestamp(),
    });
  }

  /** One page of the audit log, newest first. */
  async logPage(
    pageSize: number,
    after?: CopierLogCursor,
  ): Promise<CursorPage<CopierLogEntry, CopierLogCursor>> {
    const snapshot = await this.loading.track(
      getDocs(
        query(
          collection(this.firestore, `copiers/${this.uid()}/copierLog`),
          orderBy('at', 'desc'),
          ...(after ? [startAfter(after)] : []),
          limit(pageSize + 1),
        ),
      ),
    );
    const docs = snapshot.docs.slice(0, pageSize);
    return {
      items: docs.map((d) => ({ ...(d.data() as Omit<CopierLogEntry, 'id'>), id: d.id })),
      last: docs.at(-1),
      hasMore: snapshot.docs.length > pageSize,
    };
  }
}
