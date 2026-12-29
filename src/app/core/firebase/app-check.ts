import { FirebaseApp } from 'firebase/app';
import {
  type AppCheck,
  ReCaptchaEnterpriseProvider,
  getToken,
  initializeAppCheck,
} from 'firebase/app-check';

let started: AppCheck | null = null;

/**
 * Starts Firebase App Check with Google Cloud Fraud Defense (reCAPTCHA Enterprise; reCAPTCHA
 * Classic v3 is deprecated), so Firestore and Cloud Functions can tell requests from this site
 * apart from scripts that copied its public API key. Loaded with the Firestore SDK, and only when
 * `appCheckSiteKey` is set. Free up to 10,000 assessments a month; a token lasts an hour by
 * default. Requests are refused without a token only once enforcement is on in the console
 * (always for functions using `SECURE_CALLABLE`).
 */
export function startAppCheck(app: FirebaseApp, siteKey: string): void {
  started = initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

/**
 * A current App Check token for servers outside Firebase (the stream server checks it with
 * firebase-admin), or '' while App Check is off (emulators, no site key).
 */
export async function appCheckToken(): Promise<string> {
  if (!started) return '';
  return (await getToken(started)).token;
}
