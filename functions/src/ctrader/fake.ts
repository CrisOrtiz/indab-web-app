import type { CTraderApi } from './api.js';
import type { CtidTraderAccount } from './protocol.js';

/**
 * A pretend cTrader for the emulator and e2e tests (CTRADER_FAKE=1): two accounts opened two
 * days ago with a deposit, a winning XAUUSD buy closed yesterday and a balance of 10,250.00 now. The token
 * endpoint is faked too.
 */
export const FAKE_ACCOUNTS: CtidTraderAccount[] = [
  {
    ctidTraderAccountId: 1001,
    isLive: false,
    traderLogin: 5550001,
    brokerTitleShort: 'Pepperstone',
  },
  {
    ctidTraderAccountId: 1002,
    isLive: true,
    traderLogin: 5550002,
    brokerTitleShort: 'Pepperstone',
  },
];

export class FakeCTraderApi implements CTraderApi {
  constructor(private readonly now: () => number = Date.now) {}

  async accounts(): Promise<CtidTraderAccount[]> {
    return FAKE_ACCOUNTS;
  }

  async trader() {
    const day = 24 * 60 * 60 * 1000;
    return {
      ctidTraderAccountId: 1001,
      balance: 1025000,
      moneyDigits: 2,
      registrationTimestamp: this.now() - 2 * day,
    };
  }

  async history() {
    const now = this.now();
    const day = 24 * 60 * 60 * 1000;
    return {
      trader: await this.trader(),
      deals: [
        {
          dealId: 1,
          executionTimestamp: now - day,
          symbolId: 41,
          tradeSide: 2,
          closePositionDetail: { balance: 1010000, grossProfit: 10000, moneyDigits: 2 },
        },
      ],
      cashFlows: [
        {
          operationType: 0,
          balance: 1000000,
          delta: 1000000,
          changeBalanceTimestamp: now - 2 * day,
          moneyDigits: 2,
        },
      ],
      symbols: { 41: 'XAUUSD' },
    };
  }

  /** One open XAUUSD position losing $120.50 on the $10,250.00 balance. */
  async equity() {
    return { balance: 10250, floating: -120.5, positions: 1 };
  }
}

/** Answers the token endpoint like cTrader does, for the emulator. */
export const fakeFetch: typeof fetch = async () =>
  new Response(
    JSON.stringify({
      accessToken: 'fake-access',
      refreshToken: 'fake-refresh',
      expiresIn: 2628000,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
