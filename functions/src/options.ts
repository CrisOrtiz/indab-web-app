import type { CallableOptions } from 'firebase-functions/v2/https';

/**
 * Same region as Firestore (Santiago), so reads and writes from a function stay close to the
 * data and to the students in South America.
 */
export const REGION = 'southamerica-west1';

/**
 * Options for every callable function. The instance cap keeps a flood of requests from turning
 * into a bill: past it, extra calls wait or fail instead of starting more servers.
 */
export const CALLABLE: CallableOptions = {
  region: REGION,
  memory: '256MiB',
  timeoutSeconds: 30,
  maxInstances: 3,
};

/**
 * For functions that do real work (broker calls, writes): calls without a valid App Check
 * token are refused before the code runs, so only the INDAB site can reach them. The local
 * emulator has no App Check (the site skips it there), so it is only enforced when deployed.
 */
export const SECURE_CALLABLE: CallableOptions = {
  ...CALLABLE,
  enforceAppCheck: process.env['FUNCTIONS_EMULATOR'] !== 'true',
};
