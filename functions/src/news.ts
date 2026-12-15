import { defineSecret } from 'firebase-functions/params';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { LiveAgencyData } from './news/agencies.js';
import { BACKFILL_FROM, fillActuals } from './news/fill.js';
import { AdminNewsStore } from './news/store.js';
import { SECURE_CALLABLE } from './options.js';

/**
 * Free keys of the agencies' APIs, in Secret Manager: BLS (data.bls.gov/registrationEngine) and
 * BEA (apps.bea.gov/API/signup). Both must exist before this function deploys.
 */
export const BLS_KEY = defineSecret('BLS_API_KEY');
export const BEA_KEY = defineSecret('BEA_API_KEY');

/**
 * Whether the news figures are filled at this minute: every 15 minutes during US release hours
 * (8:00 to 15:45 New York, weekdays). Official releases of the last three days that still have no
 * actual figure get it from BLS or BEA once published. The every-minute job in trading.ts runs it
 * (it had a Cloud Scheduler job of its own until 2026-12-15, merged to stay within the free ones).
 */
export function newsDue(now: number): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = Number(get('hour'));
  const minute = Number(get('minute'));
  return !['Sat', 'Sun'].includes(get('weekday')) && hour >= 8 && hour <= 15 && minute % 15 === 0;
}

const STAFF = ['trainer', 'admin', 'superadmin'];

/**
 * "Traer datos de fechas pasadas" in /admin/news (trainers and admins): the same fill for every
 * official release since BACKFILL_FROM that still has no actual figure.
 */
export const newsBackfill = onCall(
  { ...SECURE_CALLABLE, secrets: [BLS_KEY, BEA_KEY], timeoutSeconds: 120, maxInstances: 1 },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
    const profile = await getFirestore().doc(`users/${request.auth.uid}`).get();
    if (!STAFF.includes(profile.get('role') as string)) {
      throw new HttpsError('permission-denied', 'Staff only.');
    }
    const data = new LiveAgencyData(() => ({ bls: BLS_KEY.value(), bea: BEA_KEY.value() }));
    const result = await fillActuals(new AdminNewsStore(), data, Date.now(), BACKFILL_FROM);
    return { filled: result.filled.length, waiting: result.waiting.length };
  },
);
