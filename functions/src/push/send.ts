import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

/**
 * What a notification is about: each is a checkbox of the profile's notifications section (Cris,
 * 2026-12-15). `trade`: Operar price alerts; `fundingGoals`: a funded account reached a goal or
 * passed a limit (these two also leave the bell when unchecked); `fundingDaily`: how its day closed
 * (push only). The rest are the bell's other entries, whose checkbox is for push only: a mentor's
 * note, a new evaluation or form, results, and a student's activity for those who follow it.
 */
export type PushTopic =
  | 'trade'
  | 'fundingGoals'
  | 'fundingDaily'
  | 'note'
  | 'assigned'
  | 'results'
  | 'practiceFinished'
  | 'evaluationFinished'
  | 'examSubmitted'
  | 'seasons';

/**
 * What the user wants of a kind: nothing (unchecked), the bell only (checked, but push turned off
 * in general: the checkboxes stay as they were for when it is turned on again), or bell and push.
 */
export type Want = 'none' | 'bell' | 'all';
export type PushLang = 'es' | 'en' | 'pt';

/** A notification, in one language. `url` is a page of the site (a path). */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  /** A newer notification with the same tag replaces the older one on the device. */
  tag: string;
}

export interface PushDevice {
  token: string;
  lang: PushLang;
}

/** Firebase's answer for one device: delivered, gone for good (drop it), or failed this time. */
export type Delivery = 'sent' | 'gone' | 'failed';

/** An entry of the bell in the header, stored at `users/{uid}/notifications/{id}`. */
export interface BellEntry {
  /** Names the event, so it is told once: a second notice of it sends nothing. */
  id: string;
  type:
    | 'priceAlert'
    | 'fundingTarget'
    | 'fundingMonth'
    | 'fundingDailyLoss'
    | 'fundingDrawdown'
    | 'copierDown'
    | 'season';
  kind: 'trade' | 'funding' | 'season';
  /** The alert, or the funded account. */
  refId: string;
  /** The symbol, or the account's name. */
  title: string;
  /** What to show beside the title: the price, the day. */
  detail: string;
}

/** Reading the user's devices and choices, and sending (Firestore and FCM, or fakes in tests). */
export interface PushDeps {
  wants(uid: string, topic: PushTopic): Promise<Want>;
  /** Adds the entry unless one with its id exists; true when it was added now. */
  bell(uid: string, entry: BellEntry): Promise<boolean>;
  devices(uid: string): Promise<PushDevice[]>;
  drop(uid: string, token: string): Promise<void>;
  send(items: { token: string; message: PushMessage; urgent: boolean }[]): Promise<Delivery[]>;
}

/** Devices per user that get a notification, newest first (a user rarely has more). */
export const MAX_DEVICES = 10;

const langOf = (value: unknown): PushLang =>
  value === 'en' || value === 'pt' ? value : 'es';

/**
 * Sends a notification to every device of the user that has push on, unless they turned that
 * kind off in their profile. Devices Firebase no longer knows are dropped. Never throws: a
 * notification that can't go out must not stop the work that caused it. Returns how many went.
 */
export async function sendPush(
  deps: PushDeps,
  uid: string,
  topic: PushTopic,
  message: (lang: PushLang) => PushMessage,
  options: { urgent?: boolean } = {},
): Promise<number> {
  try {
    if ((await deps.wants(uid, topic)) !== 'all') return 0;
    const devices = (await deps.devices(uid)).slice(0, MAX_DEVICES);
    if (!devices.length) return 0;
    const results = await deps.send(
      devices.map((d) => ({ token: d.token, message: message(d.lang), urgent: !!options.urgent })),
    );
    await Promise.all(
      results.map((r, i) =>
        r === 'gone' ? deps.drop(uid, devices[i].token).catch(() => undefined) : undefined,
      ),
    );
    return results.filter((r) => r === 'sent').length;
  } catch {
    return 0;
  }
}

/**
 * Tells the user of an event, unless they unchecked its kind: in the bell (once per event id)
 * and as push. Never throws. Returns how many devices got it.
 */
export async function notify(
  deps: PushDeps,
  uid: string,
  topic: PushTopic,
  message: (lang: PushLang) => PushMessage,
  options: { urgent?: boolean; bell?: BellEntry } = {},
): Promise<number> {
  try {
    const want = await deps.wants(uid, topic);
    if (want === 'none') return 0;
    if (options.bell && !(await deps.bell(uid, options.bell))) return 0;
    if (want !== 'all') return 0;
  } catch {
    return 0;
  }
  return sendPush({ ...deps, wants: async () => 'all' }, uid, topic, message, options);
}

/** FCM's codes for a token that will never work again. */
const GONE = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

/** The real thing: settings and devices in Firestore, delivery through FCM (web push). */
export function adminPushDeps(): PushDeps {
  const db = getFirestore();
  return {
    async wants(uid, topic) {
      const snap = await db.doc(`users/${uid}/settings/push`).get();
      if (snap.get(topic) === false) return 'none';
      return snap.get('enabled') === false ? 'bell' : 'all';
    },
    async bell(uid, entry) {
      const { id, ...fields } = entry;
      try {
        await db.doc(`users/${uid}/notifications/${id}`).create({
          ...fields,
          contextId: null,
          actorId: '',
          actorName: '',
          studentId: uid,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        });
        return true;
      } catch (error) {
        // ALREADY_EXISTS: this event was told before.
        if ((error as { code?: unknown }).code === 6) return false;
        throw error;
      }
    },
    async devices(uid) {
      const snap = await db
        .collection(`users/${uid}/pushTokens`)
        .orderBy('updatedAt', 'desc')
        .limit(MAX_DEVICES)
        .get();
      return snap.docs
        .map((d) => ({ token: String(d.get('token') ?? d.id), lang: langOf(d.get('lang')) }))
        .filter((d) => d.token);
    },
    async drop(uid, token) {
      await db.doc(`users/${uid}/pushTokens/${token}`).delete();
    },
    async send(items) {
      if (!items.length) return [];
      const response = await getMessaging().sendEach(
        items.map(({ token, message, urgent }) => ({
          token,
          // Only data: the site's own worker (public/push-worker.js) shows it, the same way
          // everywhere.
          webpush: {
            headers: { Urgency: urgent ? 'high' : 'normal', TTL: urgent ? '3600' : '86400' },
            data: {
              title: message.title.slice(0, 120),
              body: message.body.slice(0, 300),
              url: message.url,
              tag: message.tag,
            },
          },
        })),
      );
      return response.responses.map((r) =>
        r.success ? 'sent' : GONE.has(r.error?.code ?? '') ? 'gone' : 'failed',
      );
    },
  };
}
