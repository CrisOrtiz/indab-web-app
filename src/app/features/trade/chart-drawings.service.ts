import { Injectable, inject } from '@angular/core';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import type { Drawing } from '../practice/replay-chart';

/** Changes wait this long for more before they are written (one write per burst of edits). */
export const DRAWINGS_SAVE_MS = 2_000;
/** Most drawings kept per symbol (the rules refuse more). */
export const MAX_DRAWINGS = 200;

/** The document id of a symbol's drawings: its name, with what a path can't hold escaped. */
export function drawingsId(symbol: string): string {
  return encodeURIComponent(symbol).replace(/\./g, '%2E');
}

/** Keeps only what looks like a drawing the chart can put back. */
export function readDrawings(value: unknown): Drawing[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (d): d is Drawing =>
        !!d &&
        typeof d === 'object' &&
        typeof (d as Drawing).id === 'number' &&
        typeof (d as Drawing).kind === 'string' &&
        ((d as Drawing).kind === 'hline'
          ? typeof (d as { price?: unknown }).price === 'number'
          : Array.isArray((d as { points?: unknown }).points)),
    )
    .slice(0, MAX_DRAWINGS);
}

/**
 * The drawings each user leaves on Operar's chart, per symbol, like TradingView
 * (`users/{uid}/chartDrawings/{symbol}`; Cris, 2026-12-11: leaving the chart lost them). They
 * follow the symbol on every timeframe and account. Writes wait for a pause in the editing, so
 * a drag is one write, not one per frame; leaving the page or the symbol writes at once.
 */
@Injectable({ providedIn: 'root' })
export class ChartDrawingsService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  /** What was read or written per symbol, so going back to a symbol reads nothing again. */
  private readonly cache = new Map<string, Drawing[]>();
  private cachedFor: string | null = null;
  /** Drawings waiting to be written, by symbol. */
  private readonly pending = new Map<string, Drawing[]>();
  private timer?: ReturnType<typeof setTimeout>;

  private ref(uid: string, symbol: string) {
    return doc(this.firestore, 'users', uid, 'chartDrawings', drawingsId(symbol));
  }

  private uid(): string | null {
    const uid = this.auth.user()?.uid ?? null;
    if (uid !== this.cachedFor) {
      this.cache.clear();
      this.pending.clear();
      this.cachedFor = uid;
    }
    return uid;
  }

  /** The symbol's drawings; none when there are none or they can't be read. */
  async load(symbol: string): Promise<Drawing[]> {
    const uid = this.uid();
    if (!uid || !symbol) return [];
    const known = this.pending.get(symbol) ?? this.cache.get(symbol);
    if (known) return known;
    try {
      const drawings = readDrawings((await getDoc(this.ref(uid, symbol))).data()?.['drawings']);
      if (!this.pending.has(symbol)) this.cache.set(symbol, drawings);
      return this.pending.get(symbol) ?? drawings;
    } catch {
      return [];
    }
  }

  /** Keeps the symbol's drawings after a pause in the editing. */
  save(symbol: string, drawings: readonly Drawing[]): void {
    if (!this.uid() || !symbol) return;
    this.pending.set(symbol, drawings.slice(0, MAX_DRAWINGS));
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), DRAWINGS_SAVE_MS);
  }

  /** Writes what is waiting now (leaving the page or the symbol). */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    const uid = this.uid();
    const batch = [...this.pending];
    this.pending.clear();
    if (!uid) return;
    await Promise.all(
      batch.map(async ([symbol, drawings]) => {
        if (sameDrawings(this.cache.get(symbol), drawings)) return;
        this.cache.set(symbol, drawings);
        try {
          // No drawings left: the document goes, so it takes no room.
          await (drawings.length
            ? setDoc(this.ref(uid, symbol), {
                symbol,
                drawings: JSON.parse(JSON.stringify(drawings)) as Drawing[],
                updatedAt: serverTimestamp(),
              })
            : deleteDoc(this.ref(uid, symbol)));
        } catch {
          // Not kept: the next change tries again.
          this.cache.delete(symbol);
        }
      }),
    );
  }
}

function sameDrawings(a: readonly Drawing[] | undefined, b: readonly Drawing[]): boolean {
  return !!a && JSON.stringify(a) === JSON.stringify(b);
}
