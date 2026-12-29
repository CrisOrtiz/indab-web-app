// Production environment. Web app config from Firebase console > Project settings > Your apps.
// These values are public identifiers, not secrets: access is enforced by security rules.
export const environment = {
  production: true,
  // Fraud Defense (reCAPTCHA Enterprise) key ID for Firebase App Check (public, like the apiKey).
  // Empty: App Check off.
  appCheckSiteKey: '6LfhKkEuAAAAALrbMkQU_zSMaQs02We-H9X6N15m',
  // Stream server for real-time prices in Operar (deploy/stream, superadmin only), e.g.
  // 'wss://34-1-2-3.sslip.io/stream'. Empty: off, Operar polls the trade function as before. Its
  // host must also be in the CSP connect-src of firebase.json.
  streamUrl: 'wss://35-185-61-146.sslip.io/stream',
  useEmulators: false,
  firebase: {
    apiKey: 'AIzaSyDic-cDvEjuUbdh7KZcHIH6LrHyIIiruGs',
    authDomain: 'indab-academy.firebaseapp.com',
    projectId: 'indab-academy',
    storageBucket: 'indab-academy.firebasestorage.app',
    messagingSenderId: '633819116863',
    appId: '1:633819116863:web:279ee1b9121e9cc9b90f8a',
    measurementId: 'G-7SY3VPH1ZM',
  },
};
