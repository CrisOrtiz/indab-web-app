/**
 * The INDAB Bot's watchdog, run by the every-minute `priceAlertsCheck` job (no new Cloud
 * Scheduler job, which the free tier counts): when the bot is on but the server stopped beating,
 * the superadmin gets one bell notification and push per outage.
 */

/** Checked every this many minutes (2 Firestore reads each time). */
export const WATCH_EVERY_MIN = 5;
/** The server beats every 30 s; this long without a beat is an outage. */
export const DOWN_AFTER_MS = 5 * 60_000;

export interface WatchInput {
  /** `copier/settings`: mode, owner and when it was last saved (ms), or null. */
  settings: { mode: string; ownerUid: string; updatedAt: number | null } | null;
  /** `copier/status`: the server's last heartbeat (ms), or null if it never beat. */
  status: { state: string; beatAt: number } | null;
  now: number;
}

/**
 * Who to tell and the outage's id (the last beat, so one notification per outage), or null when
 * the bot is off, beating, or was turned on only a moment ago.
 */
export function copierOutage(input: WatchInput): { ownerUid: string; since: number } | null {
  const { settings, status, now } = input;
  if (!settings || settings.mode === 'off' || !settings.ownerUid) return null;
  const since = Math.max(status?.beatAt ?? 0, settings.updatedAt ?? 0);
  if (!since || now - since < DOWN_AFTER_MS) return null;
  return { ownerUid: settings.ownerUid, since };
}

export const watchDue = (now: number) => Math.floor(now / 60_000) % WATCH_EVERY_MIN === 0;
