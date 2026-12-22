import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { type CallableRequest, HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { BrokerService } from './broker/service.js';
import { AdminStore } from './broker/store.js';
import { LiveCTraderApi } from './ctrader/api.js';
import { dateIn } from './ctrader/balances.js';
import { FakeCTraderApi, fakeFetch } from './ctrader/fake.js';
import { SCHEDULER_REGION, SECURE_CALLABLE } from './options.js';
import { type FundingForPush, fundingNotices } from './push/funding.js';
import { adminPushDeps, notify } from './push/send.js';

/**
 * Pepperstone (cTrader) read-only link for funded accounts. The app's client id and secret live
 * in Secret Manager (`firebase functions:secrets:set CTRADER_CLIENT_ID` / `..._SECRET`); the
 * students' tokens are encrypted in brokerTokens/{uid}, which no client can read, with a key of
 * their own (`BROKER_TOKEN_KEY`), so the cTrader secret can change without unlinking anyone.
 */
const CLIENT_ID = defineSecret('CTRADER_CLIENT_ID');
const CLIENT_SECRET = defineSecret('CTRADER_CLIENT_SECRET');
const TOKEN_KEY = defineSecret('BROKER_TOKEN_KEY');
const secrets = [CLIENT_ID, CLIENT_SECRET, TOKEN_KEY];

/** In the emulator with CTRADER_FAKE=1 nothing reaches cTrader. */
const fake = () => process.env.FUNCTIONS_EMULATOR === 'true' && process.env.CTRADER_FAKE === '1';

let service: BrokerService | undefined;
function broker(): BrokerService {
  if (service) return service;
  const app = () =>
    fake()
      ? { clientId: 'fake-client', clientSecret: 'fake-secret' }
      : { clientId: CLIENT_ID.value(), clientSecret: CLIENT_SECRET.value() };
  service = new BrokerService({
    store: new AdminStore(),
    api: fake() ? new FakeCTraderApi() : new LiveCTraderApi(app()),
    app,
    // Tokens sealed before BROKER_TOKEN_KEY existed used the cTrader secret; they open with it
    // and are sealed again with the new key the next time they are used.
    keys: () =>
      fake()
        ? { current: 'fake-token-key', previous: ['fake-secret'] }
        : { current: TOKEN_KEY.value(), previous: [CLIENT_SECRET.value()] },
    fetcher: fake() ? fakeFetch : undefined,
    allowEmulatorRedirect: process.env.FUNCTIONS_EMULATOR === 'true',
  });
  return service;
}

const options = { ...SECURE_CALLABLE, secrets, timeoutSeconds: 120 };

/** The signed-in user, once their funding access is checked. */
async function caller(request: CallableRequest): Promise<string> {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  await broker().assertFunding(request.auth.uid, request.auth.token.email_verified === true);
  return request.auth.uid;
}

type Data = Record<string, unknown>;
const data = (request: CallableRequest) => (request.data ?? {}) as Data;

export const brokerStart = onCall(options, async (request) => ({
  url: await broker().start(await caller(request), data(request)['redirectUri']),
}));

export const brokerComplete = onCall(options, async (request) => ({
  accounts: await broker().complete(
    await caller(request),
    data(request)['code'],
    data(request)['state'],
  ),
}));

export const brokerAttach = onCall(options, async (request) => {
  const d = data(request);
  return {
    broker: await broker().attach(
      await caller(request),
      d['accountId'],
      d['ctidTraderAccountId'],
      d['zone'],
      d['setup'],
    ),
  };
});

/** Balance and opening day of a linked cTrader account, for the new funded account form. */
export const brokerPreview = onCall(options, async (request) => {
  const d = data(request);
  return {
    preview: await broker().preview(await caller(request), d['ctidTraderAccountId'], d['zone']),
  };
});

/**
 * Tells the owner of a funded account what its last sync showed (Cris, 2026-12-15): a goal reached
 * or a limit passed, up to `daysAgo` days back in the account's zone, and with `daily` how that
 * day closed. Only on a sync, never in between. Never throws.
 */
async function tellFunding(uid: string, accountId: string, daysAgo: number, daily: boolean) {
  try {
    const snap = await getFirestore().doc(`users/${uid}/fundingAccounts/${accountId}`).get();
    const account = snap.data() as (FundingForPush & { broker?: { zone?: string } }) | undefined;
    if (!account) return;
    const zone = account.broker?.zone || 'America/La_Paz';
    const day = dateIn(zone, Date.now() - daysAgo * 24 * 60 * 60 * 1000);
    const push = adminPushDeps();
    for (const notice of fundingNotices(account, { uid, accountId }, day)) {
      if (notice.topic === 'fundingDaily' && !daily) continue;
      await notify(push, uid, notice.topic, notice.message, { bell: notice.bell });
    }
  } catch {
    // A notice that can't go out never fails the sync.
  }
}

export const brokerSync = onCall(options, async (request) => {
  const accountId = data(request)['accountId'];
  if (typeof accountId !== 'string') throw new HttpsError('invalid-argument', 'Unknown account.');
  const uid = await caller(request);
  const result = await broker().sync(uid, accountId, { manual: true });
  // A sync by hand counts today: the goals and limits it reached are told now, not next morning.
  await tellFunding(uid, accountId, 0, false);
  return { broker: result };
});

/**
 * Open positions and their floating result, polled about once a minute while a funded account's
 * page is open with live equity on (Cris, 2026-12-15). Read-only; nothing is written.
 */
export const brokerEquity = onCall(options, async (request) => ({
  equity: await broker().equity(await caller(request), data(request)['accountId']),
}));

export const brokerDetach = onCall(options, async (request) => {
  await broker().detach(await caller(request), data(request)['accountId']);
  return { ok: true };
});

/** Unlinking works even after funding access is removed, so a student can always revoke. */
export const brokerUnlink = onCall(options, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  await broker().unlink(request.auth.uid);
  return { ok: true };
});

/** Every morning in La Paz: yesterday's closes for every connected account. */
export const brokerDailySync = onSchedule(
  {
    schedule: '0 6 * * *',
    timeZone: 'America/La_Paz',
    region: SCHEDULER_REGION,
    secrets,
    maxInstances: 1,
    timeoutSeconds: 540,
    memory: '256MiB',
  },
  async () => {
    await broker().syncAll((uid, accountId) => tellFunding(uid, accountId, 1, true));
  },
);
