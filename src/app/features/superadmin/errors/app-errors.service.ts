import { Injectable, inject } from '@angular/core';
import {
  QueryDocumentSnapshot,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  writeBatch,
} from 'firebase/firestore';
import { FIRESTORE } from '../../../core/firebase/firebase.providers';
import { LoadingService } from '../../../core/loading/loading.service';
import { AppErrorDoc, AppErrorSource } from '../../../core/models/app-error';
import { CursorPage } from '../../../shared/pager/cursor-pages';

/** One logged error as the page shows it (`at` in milliseconds; 0 while the server sets it). */
export interface AppErrorEntry extends Omit<AppErrorDoc, 'at'> {
  id: string;
  at: number;
}

export type AppErrorCursor = QueryDocumentSnapshot;

/**
 * Reads and clears the superadmin's error log (`appErrors`, see `ErrorReporter`). Only the
 * superadmin may read it (`firestore.rules`); pages load on request, never by themselves.
 */
@Injectable({ providedIn: 'root' })
export class AppErrorsService {
  private readonly firestore = inject(FIRESTORE);
  private readonly loading = inject(LoadingService);

  /** One page, newest first, optionally of one source (index `appErrors` source + at). */
  async page(
    source: AppErrorSource | '',
    pageSize: number,
    after?: AppErrorCursor,
  ): Promise<CursorPage<AppErrorEntry, AppErrorCursor>> {
    const snapshot = await this.loading.track(
      getDocs(
        query(
          collection(this.firestore, 'appErrors'),
          ...(source ? [where('source', '==', source)] : []),
          orderBy('at', 'desc'),
          ...(after ? [startAfter(after)] : []),
          limit(pageSize + 1),
        ),
      ),
    );
    const docs = snapshot.docs.slice(0, pageSize);
    return {
      items: docs.map((d) => toEntry(d.id, d.data() as AppErrorDoc)),
      last: docs.at(-1),
      hasMore: snapshot.docs.length > pageSize,
    };
  }

  remove(id: string): Promise<void> {
    return deleteDoc(doc(this.firestore, 'appErrors', id));
  }

  /** Deletes the given entries in one batch (a page holds at most 50). */
  async removeAll(ids: readonly string[]): Promise<void> {
    const batch = writeBatch(this.firestore);
    for (const id of ids) {
      batch.delete(doc(this.firestore, 'appErrors', id));
    }
    await batch.commit();
  }
}

function toEntry(id: string, data: AppErrorDoc): AppErrorEntry {
  const at = (data.at as { toMillis?: () => number } | null)?.toMillis?.() ?? 0;
  return { ...data, id, at };
}
