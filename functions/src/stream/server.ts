import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { ALLOWED_ORIGINS } from '../options.js';
import { TickBuffer } from './candles.js';
import { FundingDesk } from './funding.js';
import type { CTraderHub } from './hub.js';
import { type SessionDeps, StreamSession } from './session.js';

/**
 * The stream server's web side: a plain HTTP server (Caddy in front adds TLS) with `/health` and
 * the WebSocket at `/stream`. Wires each browser's StreamSession to the shared CTraderHub.
 */

/** Open sockets at most, overall and per user (tabs, phone + computer). */
export const MAX_SOCKETS = 300;
export const MAX_PER_USER = 4;

export interface ServerOptions {
  hub: CTraderHub;
  /** Everything a session needs but the hub's own parts. */
  lookups: Pick<SessionDeps, 'verify' | 'allowed' | 'account' | 'token'> &
    Partial<Pick<SessionDeps, 'fundingAllowed'>> & {
      /** Fondeos in real time: the funded account's cTrader link (see lookups.ts). */
      fundingLink?: ConstructorParameters<typeof FundingDesk>[0]['link'];
    };
  /** Extra page origins (the dev server), on top of the live site. */
  extraOrigins?: string[];
  version?: string;
  /** The INDAB Bots on this server, for the health page: how many run, start or failed. */
  copier?: () => { running: number; starting: number; failed: number };
  log?: (message: string, detail?: Record<string, unknown>) => void;
}

export function originAllowed(origin: string | undefined, extra: readonly string[] = []): boolean {
  return !!origin && [...ALLOWED_ORIGINS, ...extra].includes(origin);
}

export function startServer(options: ServerOptions, port: number): Server {
  const { hub, lookups } = options;
  const started = Date.now();
  const sessions = new Set<StreamSession>();
  const buffers = new Map<string, TickBuffer>();

  // Every price heard is kept a few minutes per account and symbol, for the seconds history.
  hub.onSpot((account, symbolId, quote) => {
    const k = `${account}:${symbolId}`;
    let buffer = buffers.get(k);
    if (!buffer) buffers.set(k, (buffer = new TickBuffer()));
    buffer.push({ at: quote.at, bid: quote.bid });
    for (const session of sessions) session.spot(account, symbolId, quote);
  });
  // Fondeos in real time (Cris, 2026-12-29): one tracker per cTrader account on screen.
  const funding = lookups.fundingLink
    ? new FundingDesk({
        // Funded accounts by id; Operar accounts (the "Volver al gráfico" list) as `op:<ctid>`,
        // with the Operar token. Trackers are kept by cTrader account, so both share one.
        link: async (uid, key) => {
          if (!key.startsWith('op:')) return lookups.fundingLink!(uid, key);
          const account = await lookups.account(uid, Number(key.slice(3)));
          return account ? { account, token: await lookups.token(uid) } : null;
        },
        authorize: (account, token) => hub.authorize(account, token),
        request: (isLive, type, payload, expect) => hub.request(isLive, type, payload, expect),
      })
    : null;
  hub.onSignedOut((account) => {
    for (const session of sessions) session.signedOut(account);
    funding?.signedOut(account);
  });
  hub.onExecution((account) => funding?.execution(account));

  const deps: SessionDeps = {
    verify: lookups.verify,
    allowed: lookups.allowed,
    fundingAllowed: lookups.fundingAllowed,
    account: lookups.account,
    token: lookups.token,
    watchFunding: funding
      ? (uid, accountId, listener) => funding.watch(uid, accountId, listener)
      : undefined,
    watchTrades: funding
      ? (uid, account, listener) => funding.watch(uid, `op:${account}`, listener)
      : undefined,
    authorize: (account, token) => hub.authorize(account, token),
    subscribe: async (account, symbolId) => {
      const sub = await hub.subscribe(account, symbolId);
      const k = `${account.ctidTraderAccountId}:${symbolId}`;
      return {
        last: sub.last,
        stop: () => {
          sub.stop();
          // The buffer goes when nobody watches the symbol any more.
          if (!hub.watched(account.ctidTraderAccountId, symbolId)) buffers.delete(k);
        },
      };
    },
    ticks: (account, symbolId, from, to) => hub.ticks(account, symbolId, from, to),
    heard: (account, symbolId, from) => buffers.get(`${account}:${symbolId}`)?.since(from) ?? [],
  };

  const server = createServer((req, res) => {
    if (req.url === '/health') {
      // The superadmin panel reads it from the site (CORS), nobody else's page can.
      const origin = req.headers.origin;
      const cors = originAllowed(origin, options.extraOrigins)
        ? { 'access-control-allow-origin': origin!, vary: 'Origin' }
        : {};
      res.writeHead(200, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        ...cors,
      });
      res.end(
        JSON.stringify({
          ok: true,
          version: options.version ?? null,
          uptimeSeconds: Math.round((Date.now() - started) / 1000),
          sockets: sessions.size,
          ctrader: hub.status(),
          funding: funding?.size ?? 0,
          copier: options.copier?.() ?? null,
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const perUser = new Map<string, number>();

  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    const origin = req.headers.origin;
    if (req.url !== '/stream' || !originAllowed(origin, options.extraOrigins)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    if (sessions.size >= MAX_SOCKETS) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws));
  });

  function connect(ws: WebSocket): void {
    let counted: string | null = null;
    const send = (message: Record<string, unknown>) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    };
    const session = new StreamSession(deps, send, () => ws.close(4001));
    sessions.add(session);
    // Browsers that stop answering (a phone that lost signal) are closed after a minute.
    let alive = true;
    ws.on('pong', () => (alive = true));
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 30_000);
    ws.on('message', (data) => {
      void session.handle(String(data)).then(() => {
        if (counted || !session.uid) return;
        const n = (perUser.get(session.uid) ?? 0) + 1;
        if (n > MAX_PER_USER) {
          send({ t: 'error', code: 'TOO_MANY' });
          ws.close(4002);
          return;
        }
        counted = session.uid;
        perUser.set(counted, n);
      });
    });
    ws.on('close', () => {
      clearInterval(ping);
      session.close();
      sessions.delete(session);
      if (counted) {
        const n = (perUser.get(counted) ?? 1) - 1;
        if (n > 0) perUser.set(counted, n);
        else perUser.delete(counted);
      }
    });
    ws.on('error', () => ws.terminate());
  }

  server.listen(port, '127.0.0.1');
  options.log?.('stream server listening', { port });
  return server;
}
