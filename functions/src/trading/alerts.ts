import type { Bar } from './types.js';

/**
 * Price alerts on the Operar chart (Cris, 2026-12-15): the user, or the AI with the user's OK,
 * puts a price on a symbol; when the market reaches it, a notification goes out once. Stored in
 * `priceAlerts/{id}` for the owner to read, and the waiting ones also in one server-only summary
 * (`serverIndex/priceAlerts`), so the check each minute reads one document, not one per alert
 * (Cris wants it to cost nothing). Only the server writes either, through the `trade` function.
 */
export interface PriceAlert {
  id: string;
  ownerId: string;
  ctid: number;
  symbolId: number;
  symbolName: string;
  price: number;
  direction: 'above' | 'below';
  label?: string;
  source?: 'manual' | 'ai';
  /** When it was made (ms). Bars that ended before it don't count; it expires from here. */
  createdAt: number;
  /** When its price last changed (ms), if ever; bars before it don't count. */
  movedAt?: number;
}

export interface AlertDeps {
  /** Alerts still waiting. */
  active(): Promise<PriceAlert[]>;
  /** Drops an alert that waited too long (its document and its summary entry). */
  expire(alert: PriceAlert): Promise<void>;
  /** The latest one-minute bars of the symbol in that user's account. */
  bars(uid: string, ctid: number, symbolId: number): Promise<Bar[]>;
  /** Marks it triggered unless it was deleted or triggered meanwhile; true when this call did. */
  trigger(alert: PriceAlert, price: number, at: number): Promise<boolean>;
  notify(alert: PriceAlert): Promise<void>;
}

/** Waiting alerts in the whole academy, so the summary and each run stay small. */
export const MAX_ACTIVE = 200;
/** Waiting alerts one user can have. */
export const MAX_ALERTS_PER_USER = 10;
/** Symbols read from cTrader per run, so one run stays short. */
export const MAX_SYMBOLS_PER_RUN = 200;
/** An alert still waiting after this long is dropped. */
export const ALERT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Longest note and symbol name (the screens cut them the same). */
export const ALERT_LABEL_MAX = 40;

export type NewAlert = Omit<PriceAlert, 'id' | 'ownerId' | 'createdAt'> & {
  label: string;
  source: 'manual' | 'ai';
};

/** What the app sent for a new alert, checked; null when anything is off. */
export function parseNewAlert(d: Record<string, unknown>): NewAlert | null {
  const { ctid, symbolId, symbolName, price, direction, label, source } = d;
  if (!Number.isSafeInteger(ctid) || (ctid as number) <= 0) return null;
  if (!Number.isSafeInteger(symbolId) || (symbolId as number) <= 0) return null;
  if (typeof symbolName !== 'string' || !symbolName.trim()) return null;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price >= 1e9) {
    return null;
  }
  if (direction !== 'above' && direction !== 'below') return null;
  if (label !== undefined && typeof label !== 'string') return null;
  return {
    ctid: ctid as number,
    symbolId: symbolId as number,
    symbolName: symbolName.trim().slice(0, ALERT_LABEL_MAX),
    price,
    direction,
    label: (label ?? '').trim().slice(0, ALERT_LABEL_MAX),
    source: source === 'ai' ? 'ai' : 'manual',
  };
}

/** A change to a waiting alert: dragged to another price on the chart, or edited in the list. */
export interface AlertEdit {
  id: string;
  /** The new price, with the direction from the price now; both or neither. */
  price?: number;
  direction?: 'above' | 'below';
  label?: string;
}

/** What the app sent to change an alert, checked; null when anything is off or nothing changes. */
export function parseAlertEdit(d: Record<string, unknown>): AlertEdit | null {
  const { id, price, direction, label } = d;
  if (typeof id !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(id)) return null;
  const edit: AlertEdit = { id };
  if (price !== undefined || direction !== undefined) {
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price >= 1e9) {
      return null;
    }
    if (direction !== 'above' && direction !== 'below') return null;
    edit.price = price;
    edit.direction = direction;
  }
  if (label !== undefined) {
    if (typeof label !== 'string') return null;
    edit.label = label.trim().slice(0, ALERT_LABEL_MAX);
  }
  return edit.price === undefined && edit.label === undefined ? null : edit;
}

/** Why a new alert can't wait with the others, or null when it can. */
export function alertRoom(waiting: PriceAlert[], uid: string): 'user' | 'total' | null {
  if (waiting.filter((a) => a.ownerId === uid).length >= MAX_ALERTS_PER_USER) return 'user';
  return waiting.length >= MAX_ACTIVE ? 'total' : null;
}

/** The bar's price that reached the alert, or null. Bar.time is the bar's start in seconds. */
export function reached(alert: PriceAlert, bars: Bar[]): number | null {
  const since = Math.max(alert.createdAt, alert.movedAt ?? 0);
  const from = Math.floor(since / 60_000) * 60_000;
  for (const bar of bars) {
    if (bar.time * 1000 < from) continue;
    if (alert.direction === 'above' && bar.high >= alert.price) return bar.high;
    if (alert.direction === 'below' && bar.low <= alert.price) return bar.low;
  }
  return null;
}

/**
 * One run of the check: reads each symbol once for all the alerts on it, triggers those the
 * price reached and notifies their owners. A symbol that can't be read (the user lost the tool,
 * unlinked cTrader, the market is closed) is skipped; its alerts wait.
 */
export async function checkPriceAlerts(
  deps: AlertDeps,
  now: number,
): Promise<{ checked: number; triggered: number; failed: number; expired: number }> {
  const alerts = await deps.active();
  const perUser = new Map<string, number>();
  const groups = new Map<string, PriceAlert[]>();
  let expired = 0;
  for (const alert of alerts) {
    if (now - alert.createdAt > ALERT_TTL_MS) {
      await deps.expire(alert).catch(() => undefined);
      expired++;
      continue;
    }
    const count = perUser.get(alert.ownerId) ?? 0;
    if (count >= MAX_ALERTS_PER_USER) continue;
    perUser.set(alert.ownerId, count + 1);
    const key = `${alert.ownerId}|${alert.ctid}|${alert.symbolId}`;
    const group = groups.get(key);
    if (group) group.push(alert);
    else if (groups.size < MAX_SYMBOLS_PER_RUN) groups.set(key, [alert]);
  }
  let checked = 0;
  let triggered = 0;
  let failed = 0;
  for (const group of groups.values()) {
    const [first] = group;
    let bars: Bar[];
    try {
      bars = await deps.bars(first.ownerId, first.ctid, first.symbolId);
    } catch {
      failed++;
      continue;
    }
    for (const alert of group) {
      checked++;
      const price = reached(alert, bars);
      if (price == null) continue;
      try {
        if (!(await deps.trigger(alert, price, now))) continue;
        triggered++;
        await deps.notify(alert).catch(() => undefined);
      } catch {
        failed++;
      }
    }
  }
  return { checked, triggered, failed, expired };
}
