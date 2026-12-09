import type { CallableOptions } from 'firebase-functions/v2/https';

/**
 * Same region as Firestore (Santiago), so reads and writes from a function stay close to the
 * data and to the students in South America.
 */
export const REGION = 'southamerica-west1';

/**
 * Scheduled functions run in São Paulo: Cloud Scheduler has no job location in Santiago
 * (southamerica-west1), and the deploy fails there. They still read Firestore in Santiago.
 */
export const SCHEDULER_REGION = 'southamerica-east1';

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

/**
 * The "Operar" tool: the open page polls every few seconds, so one instance answers many calls at
 * once over its pooled cTrader connections (concurrency needs a whole CPU). Two instances at most.
 */
export const TRADING_CALLABLE: CallableOptions = {
  ...SECURE_CALLABLE,
  memory: '512MiB',
  cpu: 1,
  concurrency: 40,
  maxInstances: 2,
  timeoutSeconds: 30,
};
