import { Injectable, inject } from '@angular/core';
import {
  type QueryDocumentSnapshot,
  type Unsubscribe,
  addDoc,
  collection,
  deleteDoc,
  doc,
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

/**
 * Reads and writes the INDAB Bot's documents (firestore.rules: the superadmin only). The page
 * never talks to cTrader for the bot: the always-on server follows these documents live.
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
      doc(this.firestore, 'copier/settings'),
      (snap) => next(snap.exists() ? (snap.data() as CopierSettings) : null),
      failed,
    );
  }

  watchStatus(next: (status: CopierStatus | null) => void, failed: () => void): Unsubscribe {
    return onSnapshot(
      doc(this.firestore, 'copier/status'),
      (snap) => next(snap.exists() ? (snap.data() as CopierStatus) : null),
      failed,
    );
  }

  watchAccounts(next: (accounts: CopyAccount[]) => void, failed: () => void): Unsubscribe {
    return onSnapshot(
      collection(this.firestore, 'copierAccounts'),
      (snap) =>
        next(
          snap.docs
            .map((d) => d.data() as CopyAccount)
            .sort((a, b) => a.label.localeCompare(b.label)),
        ),
      failed,
    );
  }

  /** Saves the settings; the owner of the tokens the bot uses is whoever saves (the superadmin). */
  async saveSettings(settings: Omit<CopierSettings, 'ownerUid' | 'updatedAt' | 'updatedBy'>) {
    const uid = this.uid();
    await setDoc(doc(this.firestore, 'copier/settings'), {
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
    await setDoc(doc(this.firestore, `copierAccounts/${account.accountId}`), {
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
    await deleteDoc(doc(this.firestore, `copierAccounts/${accountId}`));
  }

  /** Panic buttons; the server carries them out within a second while it runs. */
  async command(kind: CopierCommandKind): Promise<void> {
    await addDoc(collection(this.firestore, 'copierCommands'), {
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
          collection(this.firestore, 'copierLog'),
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
