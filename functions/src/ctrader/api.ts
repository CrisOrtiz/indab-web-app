import { CTraderConnection, type SocketFactory } from './connection.js';
import {
  CTraderError,
  type CtidTraderAccount,
  type Deal,
  type DepositWithdraw,
  type Num,
  PayloadType,
  type Trader,
  WEEK_MS,
  host,
} from './protocol.js';
import type { AppCredentials } from './oauth.js';

/** What INDAB reads from cTrader. Implemented over the WebSocket API, and faked in tests. */
export interface CTraderApi {
  accounts(accessToken: string): Promise<CtidTraderAccount[]>;
  /** The account's balance and opening date, before it is followed. */
  trader(
    accessToken: string,
    account: { ctidTraderAccountId: number; isLive: boolean },
  ): Promise<Trader>;
  history(
    accessToken: string,
    account: { ctidTraderAccountId: number; isLive: boolean },
    fromMs: number,
    toMs: number,
  ): Promise<{
    trader: Trader;
    deals: Deal[];
    cashFlows: DepositWithdraw[];
    /** Symbol names by id, for the day summaries; missing when cTrader didn't send them. */
    symbols?: Record<number, string>;
  }>;
  /** The account right now: its balance and its open positions with their floating result. */
  equity(
    accessToken: string,
    account: { ctidTraderAccountId: number; isLive: boolean },
  ): Promise<OpenEquity>;
}

/** Balance and open positions, money already in units (not cTrader's scaled integers). */
export interface OpenEquity {
  balance: number;
  /** Net floating result of the open positions (swaps and commissions included). */
  floating: number;
  positions: number;
}

const unit = (value: Num | undefined, digits = 2) => Number(value ?? 0) / 10 ** digits;

const MAX_DEALS = 1000;

/** cTrader's proxy could not reach the account's server (wrong host, or the broker side is down). */
export const CANT_ROUTE = 'CANT_ROUTE_REQUEST';

/** How long to wait before the last try on the account's own host. */
const ROUTE_RETRY_MS = 3_000;

export class LiveCTraderApi implements CTraderApi {
  constructor(
    private readonly app: AppCredentials,
    private readonly socketFactory?: SocketFactory,
    private readonly retryMs = ROUTE_RETRY_MS,
  ) {}

  /**
   * Runs `read` on the account's host. When cTrader answers that it can't route the request, it
   * tries the other host (an account listed with the wrong environment) and, last, its own host
   * again after a short pause (a brief outage between cTrader and the broker).
   */
  private async routed<T>(
    isLive: boolean,
    read: (connection: CTraderConnection) => Promise<T>,
  ): Promise<T> {
    const tries: { live: boolean; waitMs: number }[] = [
      { live: isLive, waitMs: 0 },
      { live: !isLive, waitMs: 0 },
      { live: isLive, waitMs: this.retryMs },
    ];
    let last: unknown;
    for (const attempt of tries) {
      if (attempt.waitMs) await new Promise((r) => setTimeout(r, attempt.waitMs));
      let connection: CTraderConnection | undefined;
      try {
        connection = await this.connect(attempt.live);
        return await read(connection);
      } catch (error) {
        if (!(error instanceof CTraderError) || error.code !== CANT_ROUTE) throw error;
        last = error;
      } finally {
        connection?.close();
      }
    }
    throw last;
  }

  private async connect(live: boolean): Promise<CTraderConnection> {
    const connection = new CTraderConnection(host(live), this.socketFactory);
    await connection.open();
    await connection.request(
      PayloadType.ApplicationAuthReq,
      { clientId: this.app.clientId, clientSecret: this.app.clientSecret },
      PayloadType.ApplicationAuthRes,
    );
    return connection;
  }

  async accounts(accessToken: string): Promise<CtidTraderAccount[]> {
    // The account list is the same on both hosts; live is the one every token can use.
    const connection = await this.connect(true);
    try {
      const res = await connection.request<{ ctidTraderAccount?: CtidTraderAccount[] }>(
        PayloadType.GetAccountListByAccessTokenReq,
        { accessToken },
        PayloadType.GetAccountListByAccessTokenRes,
      );
      return res.ctidTraderAccount ?? [];
    } finally {
      connection.close();
    }
  }

  /** Signs in to one cTrader account and reads it. */
  private async readTrader(connection: CTraderConnection, id: number, accessToken: string) {
    await connection.request(
      PayloadType.AccountAuthReq,
      { ctidTraderAccountId: id, accessToken },
      PayloadType.AccountAuthRes,
    );
    const { trader } = await connection.request<{ trader: Trader }>(
      PayloadType.TraderReq,
      { ctidTraderAccountId: id },
      PayloadType.TraderRes,
    );
    return trader;
  }

  async trader(accessToken: string, account: { ctidTraderAccountId: number; isLive: boolean }) {
    return this.routed(account.isLive, (connection) =>
      this.readTrader(connection, account.ctidTraderAccountId, accessToken),
    );
  }

  /**
   * The account's symbol names, to name the trades of the day summaries. Best effort: without
   * them the summaries still come, with the symbol's number instead of its name.
   */
  private async symbolNames(
    connection: CTraderConnection,
    id: number,
  ): Promise<Record<number, string>> {
    try {
      const res = await connection.request<{ symbol?: { symbolId: Num; symbolName?: string }[] }>(
        PayloadType.SymbolsListReq,
        { ctidTraderAccountId: id },
        PayloadType.SymbolsListRes,
      );
      const names: Record<number, string> = {};
      for (const s of res.symbol ?? []) {
        if (s.symbolName) names[Number(s.symbolId)] = String(s.symbolName).slice(0, 20);
      }
      return names;
    } catch {
      return {};
    }
  }

  async history(
    accessToken: string,
    account: { ctidTraderAccountId: number; isLive: boolean },
    fromMs: number,
    toMs: number,
  ) {
    const id = account.ctidTraderAccountId;
    return this.routed(account.isLive, async (connection) => {
      const trader = await this.readTrader(connection, id, accessToken);
      const deals: Deal[] = [];
      const cashFlows: DepositWithdraw[] = [];
      // Week by week: cTrader caps cash flow requests at a week, and it keeps deal pages small.
      for (let start = fromMs; start < toMs; start += WEEK_MS) {
        const end = Math.min(start + WEEK_MS, toMs);
        const dealRes = await connection.request<{ deal?: Deal[]; hasMore?: boolean }>(
          PayloadType.DealListReq,
          { ctidTraderAccountId: id, fromTimestamp: start, toTimestamp: end, maxRows: MAX_DEALS },
          PayloadType.DealListRes,
        );
        deals.push(...(dealRes.deal ?? []));
        const cashRes = await connection.request<{ depositWithdraw?: DepositWithdraw[] }>(
          PayloadType.CashFlowHistoryListReq,
          { ctidTraderAccountId: id, fromTimestamp: start, toTimestamp: end },
          PayloadType.CashFlowHistoryListRes,
        );
        cashFlows.push(...(cashRes.depositWithdraw ?? []));
      }
      const symbols = deals.some((d) => d.closePositionDetail && d.symbolId != null)
        ? await this.symbolNames(connection, id)
        : {};
      return { trader, deals, cashFlows, symbols };
    });
  }

  /**
   * Reads the open positions and their floating result. Only reads: the same `accounts` scope as
   * the sync, never `trading`.
   */
  async equity(accessToken: string, account: { ctidTraderAccountId: number; isLive: boolean }) {
    const id = account.ctidTraderAccountId;
    return this.routed(account.isLive, async (connection) => {
      const trader = await this.readTrader(connection, id, accessToken);
      const reconcile = await connection.request<{ position?: { positionId: Num }[] }>(
        PayloadType.ReconcileReq,
        { ctidTraderAccountId: id },
        PayloadType.ReconcileRes,
      );
      const positions = reconcile.position?.length ?? 0;
      let floating = 0;
      if (positions) {
        const pnl = await connection.request<{
          positionUnrealizedPnL?: { netUnrealizedPnL?: Num }[];
          moneyDigits?: number;
        }>(
          PayloadType.GetPositionUnrealizedPnlReq,
          { ctidTraderAccountId: id },
          PayloadType.GetPositionUnrealizedPnlRes,
        );
        const digits = pnl.moneyDigits ?? trader.moneyDigits ?? 2;
        floating = (pnl.positionUnrealizedPnL ?? []).reduce(
          (sum, p) => sum + unit(p.netUnrealizedPnL, digits),
          0,
        );
      }
      return {
        balance: Math.round(unit(trader.balance, trader.moneyDigits ?? 2) * 100) / 100,
        floating: Math.round(floating * 100) / 100,
        positions,
      };
    });
  }
}
