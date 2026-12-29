import { CTraderError, PayloadType } from '../ctrader/protocol.js';
import { PRICE_SCALE, type RawDeal, type RawPosition, sideOf } from '../trading/convert.js';
import { conversionPair } from '../trading/live.js';
import type { HubAccount, HubQuote } from '../stream/hub.js';
import { BrokerRefusal, type CopierBroker } from './engine.js';
import type { RawExecution } from './events.js';
import type { CopierFeed } from './run.js';
import { labelMaster } from './sizing.js';
import type { AccountMoney, CopyPosition, MasterPosition, Side, SymbolSpec } from './types.js';

/** The part of the stream server's `CTraderHub` the bot uses (a fake in tests). */
export interface CopierHub {
  keep(account: HubAccount, token: string): Promise<void>;
  request<T = Record<string, unknown>>(
    isLive: boolean,
    payloadType: number,
    payload: Record<string, unknown>,
    expect: number,
    done?: (payload: T) => boolean,
  ): Promise<T>;
  onExecution(listener: (account: number, payload: Record<string, unknown>) => void): () => void;
  onRestored(listener: (live: boolean) => void): () => void;
  onSignedOut(listener: (account: number) => void): () => void;
  subscribe(
    account: HubAccount,
    symbolId: number,
  ): Promise<{ stop: () => void; last: HubQuote | null }>;
  onSpot(listener: (account: number, symbolId: number, quote: HubQuote) => void): () => void;
}

export interface HubCopierDeps {
  hub: CopierHub;
  /** The owner's cTrader access token (TokenKeeper). */
  token: () => Promise<string>;
  /** Forgets the token in memory, so the next call reads (or renews) it. */
  forgetToken?: () => void;
  /** Whether the account is live, from the owner's Operar link; null if it is not there. */
  isLive: (accountId: number) => Promise<boolean | null>;
  now?: () => number;
  /** The trading day starts at midnight of this offset from UTC (La Paz, UTC-4). */
  dayOffsetMinutes?: number;
  log?: (message: string, detail?: Record<string, unknown>) => void;
}

interface ListedSymbol {
  id: number;
  name: string;
  baseAssetId: number | null;
  quoteAssetId: number | null;
}

/** Execution types that end a market order: filled, partly filled, cancelled, expired, rejected. */
const FINAL = new Set(['3', '5', '6', '7', '11']);
const FINAL_NAMES = new Set([
  'ORDER_FILLED',
  'ORDER_CANCELLED',
  'ORDER_EXPIRED',
  'ORDER_REJECTED',
  'ORDER_PARTIAL_FILL',
]);
const isFinal = (type: unknown) => FINAL.has(String(type)) || FINAL_NAMES.has(String(type));
const REFUSED = new Set(['7', '8', 'ORDER_REJECTED', 'ORDER_CANCEL_REJECTED']);

const SYMBOL_TTL_MS = 60 * 60 * 1000;
const MONEY_TTL_MS = 5 * 1000;
const DAY_TTL_MS = 60 * 1000;
const FIRST_QUOTE_MS = 3000;

type Execution = {
  executionType?: number | string;
  errorCode?: string;
  description?: string;
  position?: { positionId?: number | string; price?: number | string };
  deal?: { executionPrice?: number | string; executionTimestamp?: number | string };
};

const num = (value: unknown, fallback = 0) => {
  const n = Number(value);
  return value == null || !Number.isFinite(n) ? fallback : n;
};
const level = (value: unknown) => {
  const n = Number(value);
  return value == null || !Number.isFinite(n) || n <= 0 ? null : n;
};
const money = (value: unknown, digits: number) =>
  Math.round((num(value) / 10 ** digits) * 100) / 100;

/**
 * The INDAB Bot on the stream server's cTrader connection: what the engine asks (`CopierBroker`)
 * and what the runner listens to (`CopierFeed`). Every account is one of the owner's Operar
 * accounts, signed in with the owner's token and kept signed in after drops (`hub.keep`).
 */
export class HubCopier implements CopierBroker, CopierFeed {
  private readonly now: () => number;
  private readonly lists = new Map<number, { list: ListedSymbol[]; at: number }>();
  private readonly listLoads = new Map<number, Promise<ListedSymbol[]>>();
  private readonly specs = new Map<string, { spec: SymbolSpec; at: number }>();
  private readonly hosts = new Map<number, boolean>();
  private readonly moneyCache = new Map<number, { value: AccountMoney; at: number }>();
  private readonly dayCache = new Map<number, { day: number; net: number; at: number }>();
  private readonly deposit = new Map<number, number | null>();

  constructor(private readonly deps: HubCopierDeps) {
    this.now = deps.now ?? Date.now;
    // cTrader signed an account out (token renewed or revoked): sign it in again on next use.
    deps.hub.onSignedOut((account) => {
      if (!this.hosts.has(account)) return;
      this.hosts.delete(account);
      deps.forgetToken?.();
      void this.ready(account).catch((error) =>
        deps.log?.('copier sign-in failed', { account, error: String(error) }),
      );
    });
  }

  // ---- CopierFeed -------------------------------------------------------------------------

  onExecution(accountId: number, listener: (raw: RawExecution) => void): () => void {
    // Events wait for the symbol list, so the first one already has its symbol's name; they
    // stay in cTrader's order (one promise, handlers in the order they were added).
    let ready: Promise<unknown> = this.ready(accountId)
      .then(() => this.symbolList(accountId))
      .catch((error) => {
        this.deps.log?.('copier master sign-in failed', { accountId, error: String(error) });
      });
    const stop = this.deps.hub.onExecution((account, payload) => {
      if (account !== accountId) return;
      ready = ready.then(() => listener(payload as RawExecution));
    });
    return stop;
  }

  onReconnect(listener: () => void): () => void {
    return this.deps.hub.onRestored(() => listener());
  }

  async masterPositions(accountId: number): Promise<MasterPosition[]> {
    const raw = await this.reconcileRaw(accountId);
    const list = await this.symbolList(accountId);
    const names = new Map(list.map((s) => [s.id, s.name]));
    return raw.flatMap((p) => {
      const name = names.get(num(p.tradeData.symbolId));
      if (!name) return [];
      return [
        {
          positionId: num(p.positionId),
          symbol: name,
          side: sideOf(p.tradeData.tradeSide) as Side,
          volume: num(p.tradeData.volume),
          entryPrice: num(p.price),
          stopLoss: level(p.stopLoss),
          takeProfit: level(p.takeProfit),
          openedAt: num(p.tradeData.openTimestamp),
        },
      ];
    });
  }

  symbolName(accountId: number, symbolId: number): string | null {
    const cached = this.lists.get(accountId);
    if (!cached || this.now() - cached.at >= SYMBOL_TTL_MS)
      void this.symbolList(accountId).catch(() => undefined);
    return cached?.list.find((s) => s.id === symbolId)?.name ?? null;
  }

  // ---- CopierBroker -----------------------------------------------------------------------

  async money(accountId: number): Promise<AccountMoney> {
    const hit = this.moneyCache.get(accountId);
    if (hit && this.now() - hit.at < MONEY_TTL_MS) return hit.value;
    const live = await this.ready(accountId);
    const [trader, pnl] = await Promise.all([
      this.ask<{
        trader: { balance: number; moneyDigits?: number; depositAssetId?: number | string };
      }>(live, PayloadType.TraderReq, { ctidTraderAccountId: accountId }, PayloadType.TraderRes),
      this.ask<{ positionUnrealizedPnL?: { netUnrealizedPnL: number }[]; moneyDigits?: number }>(
        live,
        PayloadType.GetPositionUnrealizedPnlReq,
        { ctidTraderAccountId: accountId },
        PayloadType.GetPositionUnrealizedPnlRes,
      ),
    ]);
    const t = trader.trader;
    this.deposit.set(accountId, t.depositAssetId == null ? null : Number(t.depositAssetId));
    const balance = money(t.balance, t.moneyDigits ?? 2);
    const open = (pnl.positionUnrealizedPnL ?? []).reduce(
      (sum, p) => sum + money(p.netUnrealizedPnL, pnl.moneyDigits ?? 2),
      0,
    );
    const today = await this.closedToday(accountId, live);
    const value: AccountMoney = {
      balance,
      equity: Math.round((balance + open) * 100) / 100,
      dayStartBalance: Math.round((balance - today) * 100) / 100,
    };
    this.moneyCache.set(accountId, { value, at: this.now() });
    return value;
  }

  async symbol(accountId: number, name: string): Promise<SymbolSpec | null> {
    const k = `${accountId}:${name.toUpperCase()}`;
    const hit = this.specs.get(k);
    if (hit && this.now() - hit.at < SYMBOL_TTL_MS) return hit.spec;
    const list = await this.symbolList(accountId);
    const listed = list.find((s) => s.name.toUpperCase() === name.toUpperCase());
    if (!listed) return null;
    const live = await this.ready(accountId);
    const res = await this.ask<{ symbol?: Record<string, unknown>[] }>(
      live,
      PayloadType.SymbolByIdReq,
      { ctidTraderAccountId: accountId, symbolId: [listed.id] },
      PayloadType.SymbolByIdRes,
    );
    const raw = res.symbol?.[0];
    if (!raw) return null;
    const spec: SymbolSpec = {
      name: listed.name,
      symbolId: listed.id,
      digits: num(raw['digits'], 5),
      lotSize: num(raw['lotSize'], 10_000_000),
      minVolume: num(raw['minVolume'], 100),
      maxVolume: num(raw['maxVolume'], 1e12),
      stepVolume: num(raw['stepVolume'], 100),
    };
    this.specs.set(k, { spec, at: this.now() });
    return spec;
  }

  /**
   * Account money of a 1.0 move for volume 100 (one unit): one unit of the quote currency,
   * turned into the account's currency with the mid price of a pair that links them.
   */
  async unitValue(accountId: number, symbol: SymbolSpec): Promise<number> {
    if (!this.deposit.has(accountId)) await this.money(accountId);
    const to = this.deposit.get(accountId);
    const list = await this.symbolList(accountId);
    const from = list.find((s) => s.id === symbol.symbolId)?.quoteAssetId;
    if (to == null || from == null) return 0;
    if (from === to) return 1;
    const pair = conversionPair(list, from, to);
    if (!pair) return 0;
    const mid = await this.mid(accountId, pair.symbolId);
    if (!mid) return 0;
    return pair.invert ? 1 / mid : mid;
  }

  async positions(accountId: number): Promise<CopyPosition[]> {
    const raw = await this.reconcileRaw(accountId);
    const list = await this.symbolList(accountId);
    const names = new Map(list.map((s) => [s.id, s.name]));
    return raw.flatMap((p) => {
      const master = labelMaster(p.tradeData.label);
      if (master == null) return [];
      return [
        {
          accountId,
          positionId: num(p.positionId),
          masterPositionId: master,
          symbol: names.get(num(p.tradeData.symbolId)) ?? '',
          side: sideOf(p.tradeData.tradeSide) as Side,
          volume: num(p.tradeData.volume),
          entryPrice: num(p.price),
          stopLoss: level(p.stopLoss),
          takeProfit: level(p.takeProfit),
        },
      ];
    });
  }

  async open(
    accountId: number,
    order: Parameters<CopierBroker['open']>[1],
  ): Promise<{ positionId: number; price: number; at: number }> {
    const live = await this.ready(accountId);
    const payload: Record<string, unknown> = {
      ctidTraderAccountId: accountId,
      symbolId: order.symbol.symbolId,
      orderType: 1,
      tradeSide: order.side === 'buy' ? 1 : 2,
      volume: order.volume,
      label: order.label,
      clientOrderId: order.clientOrderId.slice(0, 50),
    };
    const relative = (distance: number | null) => relativeDistance(distance, order.symbol.digits);
    const sl = relative(order.stopLossDistance);
    const tp = relative(order.takeProfitDistance);
    if (sl) payload['relativeStopLoss'] = sl;
    if (tp) payload['relativeTakeProfit'] = tp;
    const event = await this.ask<Execution>(
      live,
      PayloadType.NewOrderReq,
      payload,
      PayloadType.ExecutionEvent,
      (e) => isFinal(e.executionType),
    );
    refuseIf(event);
    const type = String(event.executionType);
    const filled =
      type === '3' || type === '11' || type === 'ORDER_FILLED' || type === 'ORDER_PARTIAL_FILL';
    const positionId = num(event.position?.positionId, NaN);
    if (!filled || !Number.isSafeInteger(positionId)) {
      throw new BrokerRefusal(type || 'NOT_FILLED', 'The order did not fill.');
    }
    this.moneyCache.delete(accountId);
    return {
      positionId,
      price: num(event.deal?.executionPrice ?? event.position?.price),
      at: num(event.deal?.executionTimestamp, this.now()),
    };
  }

  async amend(
    accountId: number,
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void> {
    const live = await this.ready(accountId);
    refuseIf(
      await this.ask<Execution>(
        live,
        PayloadType.AmendPositionSltpReq,
        {
          ctidTraderAccountId: accountId,
          positionId,
          // Leaving a level out removes it.
          ...(stopLoss != null ? { stopLoss } : {}),
          ...(takeProfit != null ? { takeProfit } : {}),
        },
        PayloadType.ExecutionEvent,
      ),
    );
  }

  async close(accountId: number, positionId: number, volume: number): Promise<void> {
    const live = await this.ready(accountId);
    refuseIf(
      await this.ask<Execution>(
        live,
        PayloadType.ClosePositionReq,
        { ctidTraderAccountId: accountId, positionId, volume },
        PayloadType.ExecutionEvent,
        (e) => isFinal(e.executionType),
      ),
    );
    this.moneyCache.delete(accountId);
  }

  // ---- helpers ------------------------------------------------------------------------------

  /** Signs the account in (kept after drops) and gives its host. */
  private async ready(accountId: number): Promise<boolean> {
    const known = this.hosts.get(accountId);
    const live = known ?? (await this.deps.isLive(accountId));
    if (live == null) {
      throw new CTraderError(
        'ACCOUNT_NOT_LINKED',
        'The account is not in the owner\u2019s Operar link.',
      );
    }
    await this.deps.hub.keep(
      { ctidTraderAccountId: accountId, isLive: live },
      await this.deps.token(),
    );
    this.hosts.set(accountId, live);
    return live;
  }

  /** A request where a cTrader refusal becomes a `BrokerRefusal` (logged as "rejected"). */
  private async ask<T>(
    live: boolean,
    type: number,
    payload: Record<string, unknown>,
    expect: number,
    done?: (payload: T) => boolean,
  ): Promise<T> {
    try {
      return await this.deps.hub.request<T>(live, type, payload, expect, done);
    } catch (error) {
      if (error instanceof CTraderError && !TRANSIENT.has(error.code)) {
        throw new BrokerRefusal(error.code, error.message);
      }
      throw error;
    }
  }

  private async reconcileRaw(
    accountId: number,
  ): Promise<(RawPosition & { tradeData: { label?: string } })[]> {
    const live = await this.ready(accountId);
    const res = await this.ask<{ position?: RawPosition[] }>(
      live,
      PayloadType.ReconcileReq,
      { ctidTraderAccountId: accountId },
      PayloadType.ReconcileRes,
    );
    return res.position ?? [];
  }

  private async symbolList(accountId: number): Promise<ListedSymbol[]> {
    const hit = this.lists.get(accountId);
    if (hit && this.now() - hit.at < SYMBOL_TTL_MS) return hit.list;
    const loading = this.listLoads.get(accountId);
    if (loading) return loading;
    const load = (async () => {
      const live = await this.ready(accountId);
      const res = await this.ask<{
        symbol?: {
          symbolId: number | string;
          symbolName?: string;
          enabled?: boolean;
          baseAssetId?: number | string;
          quoteAssetId?: number | string;
        }[];
      }>(
        live,
        PayloadType.SymbolsListReq,
        { ctidTraderAccountId: accountId },
        PayloadType.SymbolsListRes,
      );
      const list = (res.symbol ?? [])
        .filter((s) => s.enabled !== false && s.symbolName)
        .map((s) => ({
          id: Number(s.symbolId),
          name: String(s.symbolName),
          baseAssetId: s.baseAssetId == null ? null : Number(s.baseAssetId),
          quoteAssetId: s.quoteAssetId == null ? null : Number(s.quoteAssetId),
        }));
      this.lists.set(accountId, { list, at: this.now() });
      return list;
    })().finally(() => this.listLoads.delete(accountId));
    this.listLoads.set(accountId, load);
    return load;
  }

  /** Net money of the positions closed today (La Paz day), from cTrader's deals. */
  private async closedToday(accountId: number, live: boolean): Promise<number> {
    const offset = (this.deps.dayOffsetMinutes ?? -240) * 60_000;
    const now = this.now();
    const day = Math.floor((now + offset) / 86_400_000) * 86_400_000 - offset;
    const hit = this.dayCache.get(accountId);
    if (hit && hit.day === day && now - hit.at < DAY_TTL_MS) return hit.net;
    const res = await this.ask<{ deal?: RawDeal[] }>(
      live,
      PayloadType.DealListReq,
      { ctidTraderAccountId: accountId, fromTimestamp: day, toTimestamp: now, maxRows: 1000 },
      PayloadType.DealListRes,
    );
    let net = 0;
    for (const deal of res.deal ?? []) {
      const d = deal.closePositionDetail;
      if (!d) continue;
      const digits = d.moneyDigits ?? deal.moneyDigits ?? 2;
      net += (num(d.grossProfit) + num(d.swap) + num(d.commission)) / 10 ** digits;
    }
    net = Math.round(net * 100) / 100;
    this.dayCache.set(accountId, { day, net, at: now });
    return net;
  }

  /** The mid price of a symbol: the last one heard, or the first that comes in 3 s. */
  private async mid(accountId: number, symbolId: number): Promise<number | null> {
    const live = await this.ready(accountId);
    const account = { ctidTraderAccountId: accountId, isLive: live };
    let stopSpots: (() => void) | null = null;
    const heard = new Promise<HubQuote | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), FIRST_QUOTE_MS);
      stopSpots = this.deps.hub.onSpot((a, s, quote) => {
        if (a !== accountId || s !== symbolId) return;
        clearTimeout(timer);
        resolve(quote);
      });
    });
    const sub = await this.deps.hub.subscribe(account, symbolId);
    try {
      const quote = sub.last ?? (await heard);
      return quote ? (quote.bid + quote.ask) / 2 : null;
    } finally {
      (stopSpots as (() => void) | null)?.();
      sub.stop();
    }
  }
}

/** cTrader codes that mean the request may not have reached the broker: not a refusal. */
const TRANSIENT = new Set(['TIMEOUT', 'CONNECTION', 'CLOSED', 'CANT_ROUTE_REQUEST']);

function refuseIf(event: Execution): void {
  if (REFUSED.has(String(event.executionType))) {
    throw new BrokerRefusal(
      String(event.errorCode ?? 'ORDER_REJECTED'),
      String(event.description ?? 'cTrader refused it.'),
    );
  }
}

/**
 * A price distance as cTrader's relative SL/TP (1/100000 of a price unit), rounded to the
 * symbol's digits, which cTrader requires. Null for no level or a distance that rounds to 0.
 */
export function relativeDistance(distance: number | null, digits: number): number | null {
  if (distance == null || !(distance > 0)) return null;
  const step = 10 ** Math.max(0, 5 - Math.min(digits, 5));
  const value = Math.round((distance * PRICE_SCALE) / step) * step;
  return value > 0 ? value : null;
}
