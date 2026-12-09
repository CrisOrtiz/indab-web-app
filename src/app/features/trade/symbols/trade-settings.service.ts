import { Injectable, inject, signal } from '@angular/core';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AuthService } from '../../../core/auth/auth.service';
import { FIRESTORE } from '../../../core/firebase/firebase.providers';

export const MAX_FAVORITES = 30;
export const MAX_RECENTS = 5;

/**
 * The user's favourite and recent symbols in "Operar" (`users/{uid}/settings/trade`), by name so
 * they follow the user across accounts and devices (Cris, 2026-12-09).
 */
@Injectable({ providedIn: 'root' })
export class TradeSettingsService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly _favorites = signal<readonly string[]>([]);
  private readonly _recents = signal<readonly string[]>([]);
  readonly favorites = this._favorites.asReadonly();
  readonly recents = this._recents.asReadonly();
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
    if (!uid) return;
    try {
      const data = (await getDoc(this.ref(uid))).data();
      if (this.loaded !== uid) return;
      this._favorites.set(names(data?.['favorites'], MAX_FAVORITES));
      this._recents.set(names(data?.['recents'], MAX_RECENTS));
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

  private async save(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) return;
    try {
      await setDoc(this.ref(uid), {
        favorites: [...this._favorites()],
        recents: [...this._recents()],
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
