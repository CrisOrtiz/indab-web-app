// Runs after `ng build` (part of `npm run build`): appends a marker comment to the built service
// worker so its bytes differ from the one phones already have.
//
// Why: a browser keeps the Content-Security-Policy that came with the worker script when it
// installed it, and only installs a new worker when the script's bytes change, never because its
// headers changed. On 2026-12-28 phones installed Angular's new ngsw-worker.js with the page's
// strict CSP, whose connect-src blocked the worker's own fetches of the reCAPTCHA script and of
// profile photos: App Check failed, Firestore never answered and nobody could sign in. firebase.json
// now serves the worker with its own short CSP; bump WORKER_MARK whenever the worker's headers
// change, so every installed worker is replaced and picks them up.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

export const WORKER_MARK = 'indab-worker-headers: 2';
const WORKER = 'dist/indab-web-app/browser/ngsw-worker.js';

if (!existsSync(WORKER)) {
  console.error(`${WORKER} not found: run ng build first.`);
  process.exit(1);
}
if (!readFileSync(WORKER, 'utf8').includes(WORKER_MARK)) {
  appendFileSync(WORKER, `\n// ${WORKER_MARK}\n`);
}
console.log(`Service worker marked (${WORKER_MARK}).`);
