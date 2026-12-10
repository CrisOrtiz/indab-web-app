import { defineSecret } from 'firebase-functions/params';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { LiveAgencyData } from './news/agencies.js';
import { BACKFILL_FROM, fillActuals } from './news/fill.js';
import { AdminNewsStore } from './news/store.js';
import { SCHEDULER_REGION, SECURE_CALLABLE } from './options.js';

/**
 * Free keys of the agencies' APIs, in Secret Manager: BLS (data.bls.gov/registrationEngine) and
 * BEA (apps.bea.gov/API/signup). Both must exist before this function deploys.
 */
const BLS_KEY = defineSecret('BLS_API_KEY');
const BEA_KEY = defineSecret('BEA_API_KEY');

/**
 * Every 15 minutes during US release hours (8:00 to 15:45 New York, weekdays): official releases
 * of the last three days that still have no actual figure get it from BLS or BEA once published.
 */
export const newsActuals = onSchedule(
  {
    schedule: '*/15 8-15 * * 1-5',
    timeZone: 'America/New_York',
    region: SCHEDULER_REGION,
    secrets: [BLS_KEY, BEA_KEY],
    maxInstances: 1,
    timeoutSeconds: 120,
    memory: '256MiB',
  },
  async () => {
    const data = new LiveAgencyData(() => ({ bls: BLS_KEY.value(), bea: BEA_KEY.value() }));
    const result = await fillActuals(new AdminNewsStore(), data);
    if (result.filled.length || result.waiting.length) console.info('news figures', result);
  },
);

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
