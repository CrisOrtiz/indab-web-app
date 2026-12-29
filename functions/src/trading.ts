import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { AdminStore } from './broker/store.js';
import { COPIERS, copierPaths } from './copier/store.js';
import { copierOutage, watchDue } from './copier/watchdog.js';
import { LiveCTraderApi } from './ctrader/api.js';
import { FakeCTraderApi, fakeFetch } from './ctrader/fake.js';
import { SCHEDULER_REGION, TRADING_CALLABLE } from './options.js';
import { adminPushDeps, notify } from './push/send.js';
import { PUSH_TEXTS } from './push/texts.js';
import { laPaz, seasonDue } from './season/dates.js';
import { sendSeasonNotices } from './season/notices.js';
import {
  type PriceAlert,
  alertRoom,
  checkPriceAlerts,
  parseAlertEdit,
  parseNewAlert,
} from './trading/alerts.js';
import { LiveAgencyData } from './news/agencies.js';
import { fillActuals } from './news/fill.js';
import { AdminNewsStore } from './news/store.js';
import { BEA_KEY, BLS_KEY, newsDue } from './news.js';
import { FakeTradingApi, sharedFakeBooksFile } from './trading/fake.js';
import { LiveTradingApi } from './trading/live.js';
import { TradingService } from './trading/service.js';

/**
 * "Operar": trading the user's own cTrader accounts from INDAB. Same cTrader app and token key as
 * the Fondeos link, separate tokens (`tradingTokens/{uid}`, scope `trading`) and consent.
 */
const CLIENT_ID = defineSecret('CTRADER_CLIENT_ID');
const CLIENT_SECRET = defineSecret('CTRADER_CLIENT_SECRET');
const TOKEN_KEY = defineSecret('BROKER_TOKEN_KEY');

const fake = () => process.env.FUNCTIONS_EMULATOR === 'true' && process.env.CTRADER_FAKE === '1';

let service: TradingService | undefined;
function trading(): TradingService {
  if (service) return service;
  const app = () =>
    fake()
      ? { clientId: 'fake-client', clientSecret: 'fake-secret' }
      : { clientId: CLIENT_ID.value(), clientSecret: CLIENT_SECRET.value() };
  const accounts = fake() ? new FakeCTraderApi() : new LiveCTraderApi(app());
  service = new TradingService({
    store: new AdminStore(),
    // The emulator may run several workers: they share the pretend books through a file.
    api: fake() ? new FakeTradingApi(Date.now, sharedFakeBooksFile()) : new LiveTradingApi(app),
    accounts: (token) => accounts.accounts(token),
    app,
    keys: () => (fake() ? { current: 'fake-token-key' } : { current: TOKEN_KEY.value() }),
    fetcher: fake() ? fakeFetch : undefined,
    allowEmulatorRedirect: process.env.FUNCTIONS_EMULATOR === 'true',
  });
  return service;
}

const options = { ...TRADING_CALLABLE, secrets: [CLIENT_ID, CLIENT_SECRET, TOKEN_KEY] };

type Data = Record<string, unknown>;

/** Every action of the tool, by name. One function keeps one warm server, one cTrader connection
 * per host and one price cache for all of them, instead of one per action. */
const actions: Record<
  string,
  (uid: string, admin: boolean, d: Data) => Promise<Record<string, unknown>>
> = {
  start: async (uid, _admin, d) => ({
    url: await trading().start(uid, d['redirectUri'], d['consentVersion']),
  }),
  complete: async (uid, admin, d) => ({
    accounts: await trading().complete(uid, d['code'], d['state'], admin),
  }),
  accounts: async (uid, admin) => ({ accounts: await trading().accounts(uid, admin, true) }),
  symbols: async (uid, admin, d) => ({
    symbols: await trading().symbols(uid, admin, d['account']),
  }),
  symbol: async (uid, admin, d) => ({
    symbol: await trading().symbol(uid, admin, d['account'], d['symbolId']),
  }),
  bars: async (uid, admin, d) => ({
    bars: await trading().bars(
      uid,
      admin,
      d['account'],
      d['symbolId'],
      d['period'],
      d['count'],
      d['before'],
    ),
  }),
  // The history tab: trades closed in the last 1, 7 or 30 days.
  history: async (uid, admin, d) => ({
    trades: await trading().history(uid, admin, d['account'], d['days']),
  }),
  // Polled every few seconds by the open page: balance, positions, orders and the price.
  state: async (uid, admin, d) => ({
    state: await trading().state(uid, admin, d['account'], d['symbolId']),
  }),
  // Polled every second: only the streamed price, kept in this server's memory.
  quote: async (uid, admin, d) => ({
    quote: await trading().quote(uid, admin, d['account'], d['symbolId'], d['period']),
  }),
  order: async (uid, admin, d) => ({
    result: await trading().order(uid, admin, d['account'], d['order']),
  }),
  close: async (uid, admin, d) => {
    await trading().close(uid, admin, d['account'], d['positionId'], d['volume']);
    return { ok: true };
  },
  amend: async (uid, admin, d) => {
    await trading().amend(
      uid,
      admin,
      d['account'],
      d['positionId'],
      d['stopLoss'],
      d['takeProfit'],
    );
    return { ok: true };
  },
  amendOrder: async (uid, admin, d) => {
    await trading().amendOrder(
      uid,
      admin,
      d['account'],
      d['orderId'],
      d['price'],
      d['stopLoss'],
      d['takeProfit'],
      d['volume'],
    );
    return { ok: true };
  },
  cancel: async (uid, admin, d) => {
    await trading().cancel(uid, admin, d['account'], d['orderId']);
    return { ok: true };
  },
  // Price alerts (Cris, 2026-12-15): written only here, so the summary the check reads each
  // minute always matches the alerts.
  alertAdd: async (uid, _admin, d) => ({ id: await addAlert(uid, d) }),
  alertRemove: async (uid, _admin, d) => {
    await removeAlert(uid, d['id']);
    return { ok: true };
  },
  alertEdit: async (uid, _admin, d) => {
    await editAlert(uid, d);
    return { ok: true };
  },
};

/** The waiting alerts, in one server-only document: the check reads it, not every alert. */
const ALERT_INDEX = 'serverIndex/priceAlerts';

function readIndex(data: Record<string, unknown> | undefined): PriceAlert[] {
  const alerts = (data?.['alerts'] ?? {}) as Record<string, Record<string, unknown>>;
  return Object.entries(alerts).map(([id, a]): PriceAlert => ({
    id,
    ownerId: String(a['ownerId'] ?? ''),
    ctid: Number(a['ctid']),
    symbolId: Number(a['symbolId']),
    symbolName: String(a['symbolName'] ?? ''),
    price: Number(a['price']),
    direction: a['direction'] === 'below' ? 'below' : 'above',
    label: typeof a['label'] === 'string' ? a['label'] : '',
    source: a['source'] === 'ai' ? 'ai' : 'manual',
    createdAt: Number(a['createdAt']) || 0,
    ...(Number(a['movedAt']) > 0 ? { movedAt: Number(a['movedAt']) } : {}),
  }));
}

async function addAlert(uid: string, d: Data): Promise<string> {
  const alert = parseNewAlert(d);
  if (!alert) throw new HttpsError('invalid-argument', 'Bad alert.');
  const db = getFirestore();
  const index = db.doc(ALERT_INDEX);
  const ref = db.collection('priceAlerts').doc();
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const room = alertRoom(readIndex((await tx.get(index)).data()), uid);
    if (room) throw new HttpsError('resource-exhausted', room === 'user' ? 'USER_LIMIT' : 'FULL');
    tx.create(ref, {
      ...alert,
      ownerId: uid,
      status: 'active',
      createdAt: Timestamp.fromMillis(now),
    });
    tx.set(
      index,
      { alerts: { [ref.id]: { ...alert, ownerId: uid, createdAt: now } } },
      { merge: true },
    );
  });
  return ref.id;
}

async function removeAlert(uid: string, id: unknown): Promise<void> {
  if (typeof id !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(id)) {
    throw new HttpsError('invalid-argument', 'Unknown alert.');
  }
  const db = getFirestore();
  const ref = db.doc(`priceAlerts/${id}`);
  await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists || doc.get('ownerId') !== uid) {
      throw new HttpsError('not-found', 'Unknown alert.');
    }
    tx.delete(ref);
    tx.set(db.doc(ALERT_INDEX), { alerts: { [id]: FieldValue.delete() } }, { merge: true });
  });
}

/**
 * A waiting alert changed (Cris, 2026-12-15): dragged to another price on the chart, or its price
 * or note edited in the list. The alert and its summary entry change together; after a new price,
 * bars before the change no longer count.
 */
async function editAlert(uid: string, d: Data): Promise<void> {
  const edit = parseAlertEdit(d);
  if (!edit) throw new HttpsError('invalid-argument', 'Bad alert.');
  const db = getFirestore();
  const ref = db.doc(`priceAlerts/${edit.id}`);
  const index = db.doc(ALERT_INDEX);
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const [doc, summary] = await Promise.all([tx.get(ref), tx.get(index)]);
    if (!doc.exists || doc.get('ownerId') !== uid) {
      throw new HttpsError('not-found', 'Unknown alert.');
    }
    const waiting = readIndex(summary.data()).some((a) => a.id === edit.id);
    if (doc.get('status') !== 'active' || !waiting) {
      throw new HttpsError('failed-precondition', 'Alert no longer waiting.');
    }
    const change: Record<string, unknown> = {};
    if (edit.price !== undefined) {
      Object.assign(change, { price: edit.price, direction: edit.direction, movedAt: now });
    }
    if (edit.label !== undefined) change['label'] = edit.label;
    tx.update(ref, {
      ...change,
      ...(edit.price !== undefined ? { movedAt: Timestamp.fromMillis(now) } : {}),
    });
    tx.set(index, { alerts: { [edit.id]: change } }, { merge: true });
  });
}

/** The "Operar" tool: `{ action, ...data }`, for users with the tool (admins always). */
export const trade = onCall(options, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const data = (request.data ?? {}) as Data;
  const action = typeof data['action'] === 'string' ? data['action'] : '';
  const uid = request.auth.uid;
  // Unlinking works even after the tool is turned off, so a user can always revoke.
  if (action === 'unlink') {
    await trading().unlink(uid);
    return { ok: true };
  }
  const run = Object.hasOwn(actions, action) ? actions[action] : undefined;
  if (!run) throw new HttpsError('invalid-argument', 'Unknown action.');
  const { admin } = await trading().assertTrading(uid, request.auth.token.email_verified === true);
  return run(uid, admin, data);
});

/**
 * Every minute (Cris, 2026-12-15, at no cost): the Operar price alerts the market reached go off,
 * once each, in the bell and by push. Reads the one summary of waiting alerts and one-minute bars,
 * so a touch between two runs still counts; writes only when an alert goes off or expires. The same
 * job fills the news figures every 15 minutes of US release hours, so the project keeps two
 * Cloud Scheduler jobs, inside the free ones.
 */
export const priceAlertsCheck = onSchedule(
  {
    schedule: 'every 1 minutes',
    region: SCHEDULER_REGION,
    secrets: [CLIENT_ID, CLIENT_SECRET, TOKEN_KEY, BLS_KEY, BEA_KEY],
    maxInstances: 1,
    timeoutSeconds: 55,
    memory: '256MiB',
    retryCount: 0,
  },
  async () => {
    const now = Date.now();
    if (newsDue(now)) {
      try {
        const data = new LiveAgencyData(() => ({ bls: BLS_KEY.value(), bea: BEA_KEY.value() }));
        const result = await fillActuals(new AdminNewsStore(), data, now);
        if (result.filled.length || result.waiting.length) logger.info('news figures', result);
      } catch (error) {
        logger.warn('news figures failed', error);
      }
    }
    const db = getFirestore();
    if (seasonDue(now)) {
      try {
        // Festive dates and birthdays, at midnight in La Paz (Cris, 2026-12-29).
        const users = await db.collection('users').select('birthDate', 'displayName').get();
        const sent = await sendSeasonNotices(
          adminPushDeps(),
          users.docs.map((d) => ({
            uid: d.id,
            birthDate: typeof d.get('birthDate') === 'string' ? d.get('birthDate') : undefined,
            displayName:
              typeof d.get('displayName') === 'string' ? d.get('displayName') : undefined,
          })),
          laPaz(now).date,
        );
        if (sent) logger.info('season notices', { sent });
      } catch (error) {
        logger.warn('season notices failed', error);
      }
    }
    if (watchDue(now)) {
      try {
        await watchCopier(db, now);
      } catch (error) {
        logger.warn('copier watchdog failed', error);
      }
    }
    const index = db.doc(ALERT_INDEX);
    const dropEntry = (id: string) => ({ alerts: { [id]: FieldValue.delete() } });
    const push = adminPushDeps();
    const result = await checkPriceAlerts(
      {
        active: async () => readIndex((await index.get()).data()),
        expire: async (alert) => {
          const batch = db.batch();
          batch.delete(db.doc(`priceAlerts/${alert.id}`));
          batch.set(index, dropEntry(alert.id), { merge: true });
          await batch.commit();
        },
        bars: (uid, ctid, symbolId) => trading().recentBars(uid, ctid, symbolId),
        trigger: (alert, price, at) =>
          db.runTransaction(async (tx) => {
            const ref = db.doc(`priceAlerts/${alert.id}`);
            const doc = await tx.get(ref);
            // Dragged to another price since this run read it: it waits there instead.
            if (doc.get('status') === 'active' && doc.get('price') !== alert.price) return false;
            tx.set(index, dropEntry(alert.id), { merge: true });
            if (doc.get('status') !== 'active') return false;
            tx.update(ref, {
              status: 'triggered',
              triggeredPrice: price,
              triggeredAt: Timestamp.fromMillis(at),
              updatedAt: FieldValue.serverTimestamp(),
            });
            return true;
          }),
        notify: async (alert) => {
          await notify(
            push,
            alert.ownerId,
            'trade',
            (lang) => {
              const t = PUSH_TEXTS[lang];
              const why = alert.direction === 'above' ? t.alertAbove : t.alertBelow;
              return {
                title: t.alertTitle(alert.symbolName, String(alert.price)),
                body: alert.label ? `${alert.label}. ${why}` : why,
                url: '/academy/trade',
                tag: `alert-${alert.id}`,
              };
            },
            {
              urgent: true,
              bell: {
                id: `priceAlert_${alert.id}`,
                type: 'priceAlert',
                kind: 'trade',
                refId: alert.id,
                title: alert.symbolName,
                detail: String(alert.price),
              },
            },
          );
        },
      },
      now,
    );
    if (result.triggered || result.failed || result.expired)
      logger.info('priceAlertsCheck', result);
  },
);

/**
 * An INDAB Bot is on but its server stopped beating (copier/watchdog.ts): one bell entry and push
 * for that bot's owner per outage, every fifth minute of this job. Reads only the bots that are on.
 */
async function watchCopier(db: ReturnType<typeof getFirestore>, now: number): Promise<void> {
  const on = await db.collection(COPIERS).where('mode', 'in', ['dryRun', 'live']).get();
  const millis = (value: unknown) => (value instanceof Timestamp ? value.toMillis() : null);
  const push = on.empty ? null : adminPushDeps();
  for (const doc of on.docs) {
    const statusSnap = await db.doc(copierPaths(doc.id).status).get();
    const beatAt = millis(statusSnap.get('beatAt'));
    const outage = copierOutage({
      settings: {
        mode: String(doc.get('mode') ?? 'off'),
        ownerUid: doc.id,
        updatedAt: millis(doc.get('updatedAt')),
      },
      status:
        statusSnap.exists && beatAt != null
          ? { state: String(statusSnap.get('state') ?? ''), beatAt }
          : null,
      now,
    });
    if (!outage) continue;
    await notify(
      push!,
      outage.ownerUid,
      'trade',
      (lang) => ({
        title: PUSH_TEXTS[lang].copierDown,
        body: PUSH_TEXTS[lang].copierDownBody,
        url: '/tools/bot',
        tag: `copier-${outage.since}`,
      }),
      {
        urgent: true,
        bell: {
          id: `copierDown_${outage.since}`,
          type: 'copierDown',
          kind: 'trade',
          refId: String(outage.since),
          title: 'INDAB Bot',
          detail: '',
        },
      },
    );
    logger.warn('copier down', { uid: outage.ownerUid, since: outage.since });
  }
}
