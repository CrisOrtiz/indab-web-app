import { Injectable, inject } from '@angular/core';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import {
  TradeQuote,
  TradeAccount,
  TradeAccountState,
  TradeBar,
  TradeOrderInput,
  TradeOrderResult,
  TradePeriod,
  TradeSymbol,
  TradeSymbolItem,
  TradeClosedTrade,
  apiPeriod,
} from '../../core/models/broker-trading';

/** Path cTrader sends the user back to; must be in TRADE_REDIRECT_URIS (functions/src/trading). */
export const TRADE_CALLBACK_PATH = '/academy/trade/broker';
/** Bumped with the consent text; must match CONSENT_VERSION in functions/src/trading/service.ts. */
export const TRADE_CONSENT_VERSION = 1;

/** What went wrong with a call, by cTrader's or the server's code, for a translated message. */
export function tradeErrorCode(error: unknown): string {
  const e = error as { code?: string; details?: { code?: string } };
  if (e.details?.code) return e.details.code;
  switch (e.code) {
    case 'functions/permission-denied':
      return 'FORBIDDEN';
    case 'functions/unavailable':
    case 'functions/deadline-exceeded':
      return 'UNAVAILABLE';
    case 'functions/failed-precondition':
      return 'EXPIRED';
    default:
      return 'FAILED';
  }
}

/**
 * Trading the user's own cTrader accounts through the trading Cloud Functions: the tokens stay on
 * the server, the browser only sends what the user asked for.
 */
@Injectable({ providedIn: 'root' })
export class TradeService {
  private readonly functions = inject(CLOUD_FUNCTIONS);

  /** Every action goes through the one `trade` function (functions/src/trading.ts). */
  private call<Res>(action: string, data: Record<string, unknown> = {}): Promise<Res> {
    return this.functions.call<Record<string, unknown>, Res>('trade', { action, ...data });
  }

  /** The cTrader page where the user grants trading access, once they agreed to the terms. */
  async start(redirectUri: string): Promise<string> {
    const res = await this.call<{ url: string }>('start', {
      redirectUri,
      consentVersion: TRADE_CONSENT_VERSION,
    });
    return res.url;
  }

  async complete(code: string, state: string): Promise<TradeAccount[]> {
    return (await this.call<{ accounts: TradeAccount[] }>('complete', { code, state })).accounts;
  }

  async accounts(): Promise<TradeAccount[]> {
    return (await this.call<{ accounts: TradeAccount[] }>('accounts')).accounts;
  }

  async symbols(account: number): Promise<TradeSymbolItem[]> {
    return (await this.call<{ symbols: TradeSymbolItem[] }>('symbols', { account })).symbols;
  }

  async symbol(account: number, symbolId: number): Promise<TradeSymbol> {
    return (await this.call<{ symbol: TradeSymbol }>('symbol', { account, symbolId })).symbol;
  }

  async bars(
    account: number,
    symbolId: number,
    period: TradePeriod,
    count = 500,
    before?: number,
  ): Promise<TradeBar[]> {
    const data = {
      account,
      symbolId,
      period: apiPeriod(period),
      count,
      ...(before ? { before } : {}),
    };
    return (await this.call<{ bars: TradeBar[] }>('bars', data)).bars;
  }

  async state(account: number, symbolId: number | null): Promise<TradeAccountState> {
    return (await this.call<{ state: TradeAccountState }>('state', { account, symbolId })).state;
  }

  /**
   * Only the latest streamed price (cheap: the server answers from memory); with the chart's
   * period, also cTrader's forming bar of it.
   */
  async quote(account: number, symbolId: number, period?: TradePeriod): Promise<TradeQuote | null> {
    return (
      await this.call<{ quote: TradeQuote | null }>('quote', {
        account,
        symbolId,
        ...(period ? { period: apiPeriod(period) } : {}),
      })
    ).quote;
  }

  async order(account: number, order: TradeOrderInput): Promise<TradeOrderResult> {
    return (
      await this.call<{ result: TradeOrderResult }>('order', {
        account,
        order: { ...order },
      })
    ).result;
  }

  async close(account: number, positionId: number, volume: number): Promise<void> {
    await this.call('close', { account, positionId, volume });
  }

  async amend(
    account: number,
    positionId: number,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void> {
    await this.call('amend', { account, positionId, stopLoss, takeProfit });
  }

  async amendOrder(
    account: number,
    orderId: number,
    price: number,
    stopLoss: number | null,
    takeProfit: number | null,
    volume?: number,
  ): Promise<void> {
    await this.call('amendOrder', {
      account,
      orderId,
      price,
      stopLoss,
      takeProfit,
      ...(volume != null ? { volume } : {}),
    });
  }

  /** Closed trades of the last `days` days, newest first. */
  async history(account: number, days: number): Promise<TradeClosedTrade[]> {
    return (await this.call<{ trades: TradeClosedTrade[] }>('history', { account, days })).trades;
  }

  async cancel(account: number, orderId: number): Promise<void> {
    await this.call('cancel', { account, orderId });
  }

  /** Forgets INDAB's trading access to the user's cTrader. Fondeos keeps its own link. */
  async unlink(): Promise<void> {
    await this.call('unlink');
  }
}
