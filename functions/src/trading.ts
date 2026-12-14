import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { AdminStore } from './broker/store.js';
import { LiveCTraderApi } from './ctrader/api.js';
import { FakeCTraderApi, fakeFetch } from './ctrader/fake.js';
import { TRADING_CALLABLE } from './options.js';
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
    );
    return { ok: true };
  },
  cancel: async (uid, admin, d) => {
    await trading().cancel(uid, admin, d['account'], d['orderId']);
    return { ok: true };
  },
};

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
