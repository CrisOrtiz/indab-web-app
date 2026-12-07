import { FirebaseApp } from 'firebase/app';
import { ReCaptchaEnterpriseProvider, initializeAppCheck } from 'firebase/app-check';

/**
 * Starts Firebase App Check with Google Cloud Fraud Defense (reCAPTCHA Enterprise; reCAPTCHA
 * Classic v3 is deprecated), so Firestore and Cloud Functions can tell requests from this site
 * apart from scripts that copied its public API key. Loaded with the Firestore SDK, and only when
 * `appCheckSiteKey` is set. Free up to 10,000 assessments a month; a token lasts an hour by
 * default. Requests are refused without a token only once enforcement is on in the console
 * (always for functions using `SECURE_CALLABLE`).
 */
export function startAppCheck(app: FirebaseApp, siteKey: string): void {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey),
    isTokenAutoRefreshEnabled: true,
  });
}
