import { Injectable, inject } from '@angular/core';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { CLOUD_FUNCTIONS, FIRESTORE } from '../../core/firebase/firebase.providers';
import { ALERT_LABEL_MAX, PriceAlert } from '../../core/models/price-alert';

export type NewPriceAlert = Pick<
  PriceAlert,
  'ctid' | 'symbolId' | 'symbolName' | 'price' | 'direction' | 'label' | 'source'
>;

/**
 * The price alerts of "Operar": the user's own, read live from Firestore, made and removed through
 * the `trade` function, which keeps the limits (Cris wants the alerts to cost nothing).
 */
@Injectable({ providedIn: 'root' })
export class PriceAlertsService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly functions = inject(CLOUD_FUNCTIONS);

  /** The signed-in user's alerts, newest first, as they change. Returns the stop function. */
  watch(next: (alerts: PriceAlert[]) => void, failed: () => void): () => void {
    const uid = this.auth.user()?.uid;
    if (!uid) {
      next([]);
      return () => undefined;
    }
    return onSnapshot(
      query(collection(this.firestore, 'priceAlerts'), where('ownerId', '==', uid)),
      (snapshot) =>
        next(
          snapshot.docs
            .map((d) => ({ ...(d.data({ serverTimestamps: 'estimate' }) as PriceAlert), id: d.id }))
            .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)),
        ),
      () => failed(),
    );
  }

  /** Makes it; the server refuses past the limits ('resource-exhausted'). Returns its id. */
  async add(alert: NewPriceAlert): Promise<string> {
    const res = await this.functions.call<Record<string, unknown>, { id: string }>('trade', {
      action: 'alertAdd',
      ctid: alert.ctid,
      symbolId: alert.symbolId,
      symbolName: alert.symbolName.slice(0, ALERT_LABEL_MAX),
      price: alert.price,
      direction: alert.direction,
      label: alert.label.trim().slice(0, ALERT_LABEL_MAX),
      source: alert.source,
    });
    return res.id;
  }

  /**
   * Changes a waiting alert: a new price (with the direction from the price now), a new note, or
   * both. The server refuses alerts that already went off ('failed-precondition').
   */
  async edit(
    id: string,
    change: { price?: number; direction?: PriceAlert['direction']; label?: string },
  ): Promise<void> {
    const label =
      change.label === undefined ? {} : { label: change.label.trim().slice(0, ALERT_LABEL_MAX) };
    await this.functions.call('trade', {
      action: 'alertEdit',
      id,
      ...(change.price === undefined ? {} : { price: change.price, direction: change.direction }),
      ...label,
    });
  }

  async remove(id: string): Promise<void> {
    await this.functions.call('trade', { action: 'alertRemove', id });
  }
}
