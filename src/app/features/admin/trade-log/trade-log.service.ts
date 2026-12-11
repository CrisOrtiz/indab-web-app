import { Injectable, inject } from '@angular/core';
import {
  QueryDocumentSnapshot,
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
} from 'firebase/firestore';
import { FIRESTORE } from '../../../core/firebase/firebase.providers';
import { LoadingService } from '../../../core/loading/loading.service';
import { CursorPage } from '../../../shared/pager/cursor-pages';

export type TradeLogAction = 'order' | 'close' | 'amend' | 'amendOrder' | 'cancel';

/**
 * `tradeLog/{id}`: one trading action from "Operar", written by the `trade` Cloud Function (see
 * `functions/src/trading/service.ts`). Refused attempts are kept too (`ok` false, `error` code).
 * Prices are in the symbol's units; `volume` is in cTrader's cents of a unit.
 */
export interface TradeLogEntry {
  id: string;
  uid: string;
  action: TradeLogAction;
  ctid: number | null;
  live: boolean | null;
  ok: boolean;
  /** Milliseconds since the epoch. */
  at: number;
  error?: string;
  /** cTrader's own text of a refusal. */
  detail?: string;
  symbolId?: number;
  symbolName?: string;
  lotSize?: number;
  side?: 'buy' | 'sell';
  kind?: 'market' | 'limit' | 'stop';
  volume?: number | null;
  price?: number | null;
  stopLoss?: number | null;
  takeProfit?: number | null;
  positionId?: number | null;
  orderId?: number | null;
  status?: 'filled' | 'accepted';
}

export type TradeLogCursor = QueryDocumentSnapshot;

/** Reads the admin-only order log, newest first (`firestore.rules`: admins read, nobody writes). */
@Injectable({ providedIn: 'root' })
export class TradeLogService {
  private readonly firestore = inject(FIRESTORE);
  private readonly loading = inject(LoadingService);

  /** One page, optionally of one user (index `tradeLog` uid + at). */
  async page(
    uid: string,
    pageSize: number,
    after?: TradeLogCursor,
  ): Promise<CursorPage<TradeLogEntry, TradeLogCursor>> {
    const snapshot = await this.loading.track(
      getDocs(
        query(
          collection(this.firestore, 'tradeLog'),
          ...(uid ? [where('uid', '==', uid)] : []),
          orderBy('at', 'desc'),
          ...(after ? [startAfter(after)] : []),
          // One extra tells whether another page follows.
          limit(pageSize + 1),
        ),
      ),
    );
    const docs = snapshot.docs.slice(0, pageSize);
    return {
      items: docs.map((d) => ({ ...(d.data() as Omit<TradeLogEntry, 'id'>), id: d.id })),
      last: docs.at(-1),
      hasMore: snapshot.docs.length > pageSize,
    };
  }
}

/** Lots of an entry when its lot size is known (orders), else null. */
export function entryLots(entry: TradeLogEntry): number | null {
  return entry.volume && entry.lotSize ? entry.volume / entry.lotSize : null;
}

/**
 * The symbol of each position or order on the page, learned from the order that opened it, so a
 * close or a change of that position can show it too.
 */
export function symbolsByTrade(entries: readonly TradeLogEntry[]): Map<string, TradeLogEntry> {
  const map = new Map<string, TradeLogEntry>();
  for (const e of entries) {
    if (e.action !== 'order' || !e.ok || !e.symbolName) continue;
    if (e.positionId) map.set(`${e.ctid}:p${e.positionId}`, e);
    if (e.orderId) map.set(`${e.ctid}:o${e.orderId}`, e);
  }
  return map;
}
