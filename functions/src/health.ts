import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { CALLABLE, REGION } from './options.js';

export interface HealthResult {
  ok: true;
  uid: string;
  /** Whether the call came with a valid App Check token. */
  appCheck: boolean;
  region: string;
  time: string;
}

/**
 * Answers a signed-in caller with what the server sees: who called and whether App Check
 * verified the request. Admins use it to check the setup before App Check is enforced.
 */
export function checkHealth(
  request: Pick<CallableRequest, 'auth' | 'app'>,
  now = new Date(),
): HealthResult {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in first.');
  }
  return {
    ok: true,
    uid: request.auth.uid,
    appCheck: !!request.app,
    region: REGION,
    time: now.toISOString(),
  };
}

/**
 * Not enforcing App Check on purpose: it has to answer while App Check is still being set up,
 * to report whether tokens arrive. It does nothing but answer, and one instance is enough.
 */
export const health = onCall({ ...CALLABLE, maxInstances: 1 }, (request) => checkHealth(request));
