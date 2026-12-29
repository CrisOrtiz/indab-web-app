import type { Timestamp } from 'firebase/firestore';

/**
 * Where an error happened: in the browser (`app`), in a server function call (`server`), a
 * Content-Security-Policy violation the browser reported (`csp`), or a sign-in or sign-up that
 * failed with an error the form doesn't recognise (`signin`, also from visitors: `uid` '').
 */
export type AppErrorSource = 'app' | 'server' | 'csp' | 'signin';

/**
 * `appErrors/{id}`: an error a signed-in person ran into, written from their browser and read
 * only by the superadmin at `/superadmin/errors` (Cris, 2026-12-11). Server errors are the
 * failed Cloud Function calls as the browser saw them (`fn`, `code`); the full server logs stay
 * in Google Cloud Logging.
 */
export interface AppErrorDoc {
  /** The author, or '' for a visitor's failed sign-in (`signin`). */
  uid: string;
  source: AppErrorSource;
  /** First line of the error, at most 500 characters. */
  message: string;
  /** Stack trace or extra detail, at most 2000 characters. */
  detail: string;
  /** Page path (no query string), at most 300 characters. */
  url: string;
  /** The Cloud Function that failed (`server` only). */
  fn?: string;
  /** The Functions error code, e.g. `internal` (`server` only). */
  code?: string;
  /** App version (`APP_VERSION`). */
  version: string;
  /** The browser's user agent, at most 300 characters. */
  agent: string;
  at: Timestamp;
}

/** Limits the rules also check. */
export const APP_ERROR_LIMITS = {
  message: 500,
  detail: 2000,
  url: 300,
  agent: 300,
  fn: 60,
  code: 60,
};
