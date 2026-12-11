import { Injectable, inject, signal } from '@angular/core';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AuthService } from '../../../core/auth/auth.service';
import { FIRESTORE } from '../../../core/firebase/firebase.providers';
import { TRADE_PERIODS, TradePeriod } from '../../../core/models/broker-trading';

export const MAX_FAVORITES = 30;
export const MAX_RECENTS = 5;

/** The timeframe Operar opens on until the user picks another. */
export const DEFAULT_PERIOD: TradePeriod = 'M15';

/**
 * The user's favourite and recent symbols in "Operar" (`users/{uid}/settings/trade`), by name so
 * they follow the user across accounts and devices (Cris, 2026-12-09), and the timeframe they
 * left the chart on (Cris, 2026-12-11).
 */
@Injectable({ providedIn: 'root' })
export class TradeSettingsService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly _favorites = signal<readonly string[]>([]);
  private readonly _recents = signal<readonly string[]>([]);
  readonly favorites = this._favorites.asReadonly();
  readonly recents = this._recents.asReadonly();
  private readonly _period = signal<TradePeriod>(DEFAULT_PERIOD);
  /** The chart's timeframe the user left Operar on. */
  readonly period = this._period.asReadonly();
  private loaded: string | null = null;

  private ref(uid: string) {
    return doc(this.firestore, 'users', uid, 'settings', 'trade');
  }

  /** Reads the signed-in user's lists once; a failed read leaves them empty. */
  async load(): Promise<void> {
    const uid = this.auth.user()?.uid ?? null;
    if (uid === this.loaded) return;
    this.loaded = uid;
    this._favorites.set([]);
    this._recents.set([]);
    this._period.set(DEFAULT_PERIOD);
    if (!uid) return;
    try {
      const data = (await getDoc(this.ref(uid))).data();
      if (this.loaded !== uid) return;
      this._favorites.set(names(data?.['favorites'], MAX_FAVORITES));
      this._recents.set(names(data?.['recents'], MAX_RECENTS));
      const period = TRADE_PERIODS.find((p) => p.period === data?.['period'])?.period;
      if (period) this._period.set(period);
    } catch {
      // Empty lists: the tool works without them.
    }
  }

  toggleFavorite(name: string): Promise<void> {
    const list = this._favorites();
    this._favorites.set(
      list.includes(name) ? list.filter((n) => n !== name) : [...list, name].slice(-MAX_FAVORITES),
    );
    return this.save();
  }

  /** Puts a symbol first in the recents (when it changed, to save writes). */
  addRecent(name: string): Promise<void> {
    if (this._recents()[0] === name) return Promise.resolve();
    this._recents.set([name, ...this._recents().filter((n) => n !== name)].slice(0, MAX_RECENTS));
    return this.save();
  }

  /** Keeps the timeframe picked (when it changed, to save writes). */
  setPeriod(period: TradePeriod): Promise<void> {
    if (this._period() === period) return Promise.resolve();
    this._period.set(period);
    return this.save();
  }

  private async save(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) return;
    try {
      await setDoc(this.ref(uid), {
        favorites: [...this._favorites()],
        recents: [...this._recents()],
        period: this._period(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Kept for this visit; the next change tries again.
    }
  }
}

function names(value: unknown, max: number): string[] {
  return Array.isArray(value)
    ? value.filter((n): n is string => typeof n === 'string' && n.length <= 40).slice(0, max)
    : [];
}
