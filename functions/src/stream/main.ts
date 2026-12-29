import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { AdminStore } from '../broker/store.js';
import { serveCopier } from '../copier/server.js';
import { CTraderHub } from './hub.js';
import { streamLookups } from './lookups.js';
import { readSecrets } from './secrets.js';
import { startServer } from './server.js';

/**
 * Entry of the stream server on the Google Compute Engine VM (deploy/stream/README.md):
 * `node lib/stream/main.js`, run by systemd behind Caddy. Not a Cloud Function: index.ts does not
 * export it, so `firebase deploy` never ships it.
 *
 * Environment: PORT (default 8080), GOOGLE_CLOUD_PROJECT (default indab-academy),
 * STREAM_EXTRA_ORIGINS (comma list, e.g. http://localhost:4200 for a local test).
 */
const project = process.env['GOOGLE_CLOUD_PROJECT'] || 'indab-academy';
const port = Number(process.env['PORT'] || 8080);

const log = (message: string, detail: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ severity: 'INFO', message, ...detail }));

async function main(): Promise<void> {
  const secrets = await readSecrets(project, [
    'CTRADER_CLIENT_ID',
    'CTRADER_CLIENT_SECRET',
    'BROKER_TOKEN_KEY',
  ]);
  initializeApp({ projectId: project });
  const hub = new CTraderHub({
    app: () => ({
      clientId: secrets['CTRADER_CLIENT_ID'],
      clientSecret: secrets['CTRADER_CLIENT_SECRET'],
    }),
    log,
  });
  const store = new AdminStore();
  // Older Fondeos tokens were sealed with the client secret (see broker.ts).
  const keys = () => ({
    current: secrets['BROKER_TOKEN_KEY'],
    previous: [secrets['CTRADER_CLIENT_SECRET']],
  });
  const lookups = streamLookups(store, keys, {
    idToken: async (token) => ({ uid: (await getAuth().verifyIdToken(token)).uid }),
    appCheck: async (token) => {
      await getAppCheck().verifyToken(token);
    },
  });
  let version: string | undefined;
  try {
    version = (
      JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
        version?: string;
      }
    ).version;
  } catch {
    version = undefined;
  }
  const extraOrigins = (process.env['STREAM_EXTRA_ORIGINS'] ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  // INDAB Bot (functions/src/copier), sharing `hub`: one cTrader connection per host. It sleeps
  // until the superadmin turns it on at /tools/bot.
  const copier = serveCopier({
    db: getFirestore(),
    hub,
    store,
    keys,
    app: () => ({
      clientId: secrets['CTRADER_CLIENT_ID'],
      clientSecret: secrets['CTRADER_CLIENT_SECRET'],
    }),
    log,
  });
  const server = startServer(
    { hub, lookups, extraOrigins, version, log, copier: () => copier.state() },
    port,
  );
  const stop = () => {
    log('stream server stopping');
    void copier
      .stop()
      .catch(() => undefined)
      .finally(() => {
        hub.stop();
        server.close(() => process.exit(0));
      });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((error) => {
  console.error(
    JSON.stringify({ severity: 'ERROR', message: 'stream server failed', error: String(error) }),
  );
  process.exit(1);
});
