import { Timestamp } from 'firebase/firestore';

/**
 * A price alert of "Operar" (Cris, 2026-12-15), stored at `priceAlerts/{id}`: the owner reads it, the
 * `trade` function makes and removes it, and the priceAlertsCheck Cloud Function marks it triggered when a minute bar touches
 * the price, then tells the owner in the bell and by push.
 */
export interface PriceAlert {
  id: string;
  ownerId: string;
  /** The cTrader account whose prices are watched. */
  ctid: number;
  symbolId: number;
  symbolName: string;
  price: number;
  /** Whether the price has to rise or fall to it, from where it was when the alert was made. */
  direction: 'above' | 'below';
  label: string;
  source: 'manual' | 'ai';
  status: 'active' | 'triggered';
  triggeredPrice?: number;
  createdAt: Timestamp | null;
  triggeredAt?: Timestamp | null;
}

/** Alerts waiting per user (the server refuses more: functions/src/trading/alerts.ts). */
export const MAX_ACTIVE_ALERTS = 10;

/** Days an alert waits before it is dropped (ALERT_TTL_MS in functions/src/trading/alerts.ts). */
export const ALERT_TTL_DAYS = 30;

/** Longest note of an alert (firestore.rules). */
export const ALERT_LABEL_MAX = 40;

/** Up or down to `price` from `current`; null when the price is already there. */
export function alertDirection(price: number, current: number): 'above' | 'below' | null {
  if (!(price > 0) || !Number.isFinite(current)) return null;
  return price > current ? 'above' : price < current ? 'below' : null;
}
