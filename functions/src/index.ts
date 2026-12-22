// Entry point for Cloud Functions: every exported function is deployed.
// Each function passes its options from ./options.ts (region, instance cap, App Check).
import { initializeApp } from 'firebase-admin/app';

initializeApp();

export { health } from './health.js';
export { fundingMentors } from './funding.js';
export {
  brokerAttach,
  brokerPreview,
  brokerComplete,
  brokerDailySync,
  brokerDetach,
  brokerEquity,
  brokerStart,
  brokerSync,
  brokerUnlink,
} from './broker.js';
export { priceAlertsCheck, trade } from './trading.js';
export { newsBackfill } from './news.js';
export { bellPushSend } from './notifications.js';
export { chartAsk, strategyDigest } from './ai.js';
