// Entry point for Cloud Functions: every exported function is deployed.
// Each function passes its options (region, instance cap, App Check) from ./options.ts.
export { health } from './health.js';
