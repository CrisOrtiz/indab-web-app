/**
 * The parts of the cTrader Open API (JSON over WebSocket) that INDAB uses: account data for
 * Fondeos and, for the "Operar" tool, symbols, prices and orders. Payload type numbers come from ProtoOAPayloadType; money fields are integers scaled by
 * 10^moneyDigits. Docs: https://help.ctrader.com/open-api/
 */
export const PayloadType = {
  ErrorRes: 50,
  Heartbeat: 51,
  ApplicationAuthReq: 2100,
  ApplicationAuthRes: 2101,
  AccountAuthReq: 2102,
  AccountAuthRes: 2103,
  AssetListReq: 2112,
  AssetListRes: 2113,
  NewOrderReq: 2106,
  CancelOrderReq: 2108,
  AmendOrderReq: 2109,
  AmendPositionSltpReq: 2110,
  ClosePositionReq: 2111,
  SymbolsListReq: 2114,
  SymbolsListRes: 2115,
  SymbolByIdReq: 2116,
  SymbolByIdRes: 2117,
  TraderReq: 2121,
  TraderRes: 2122,
  ReconcileReq: 2124,
  ReconcileRes: 2125,
  ExecutionEvent: 2126,
  SubscribeSpotsReq: 2127,
  SubscribeSpotsRes: 2128,
  UnsubscribeSpotsReq: 2129,
  UnsubscribeSpotsRes: 2130,
  SpotEvent: 2131,
  /** The forming bar of a period, sent inside every SpotEvent of the symbol once subscribed. */
  SubscribeLiveTrendbarReq: 2135,
  SubscribeLiveTrendbarRes: 2165,
  OrderErrorEvent: 2132,
  DealListReq: 2133,
  DealListRes: 2134,
  /** Every order of one position, for the SL and TP it closed with (Operar's history). */
  OrderListByPositionIdReq: 2183,
  OrderListByPositionIdRes: 2184,
  OaErrorRes: 2142,
  CashFlowHistoryListReq: 2143,
  CashFlowHistoryListRes: 2144,
  GetAccountListByAccessTokenReq: 2149,
  /** Past ticks of one side (bid or ask), newest first, for the seconds candles of the stream. */
  GetTickDataReq: 2145,
  GetTickDataRes: 2146,
  /** The user revoked the token, or it expired: the accounts it signed in are signed out. */
  AccountsTokenInvalidatedEvent: 2147,
  /** The account was signed out of this connection (e.g. by the broker). */
  AccountDisconnectEvent: 2164,
  GetTrendbarsReq: 2137,
  GetTrendbarsRes: 2138,
  ExpectedMarginReq: 2139,
  ExpectedMarginRes: 2140,
  GetAccountListByAccessTokenRes: 2150,
  GetPositionUnrealizedPnlReq: 2187,
  GetPositionUnrealizedPnlRes: 2188,
} as const;

export type Num = number | string;

/** One message on the wire. */
export interface Envelope {
  clientMsgId?: string;
  payloadType: number;
  payload?: Record<string, unknown>;
}

export interface CtidTraderAccount {
  ctidTraderAccountId: Num;
  isLive?: boolean;
  traderLogin?: Num;
  brokerTitleShort?: string;
}

export interface Trader {
  ctidTraderAccountId: Num;
  balance: Num;
  moneyDigits?: number;
  traderLogin?: Num;
  brokerName?: string;
  registrationTimestamp?: Num;
}

export interface Deal {
  dealId: Num;
  executionTimestamp: Num;
  dealStatus?: number | string;
  moneyDigits?: number;
  symbolId?: Num;
  /** 1 buy, 2 sell: the deal's own side, so a closing deal is the opposite of its position. */
  tradeSide?: number | string;
  closePositionDetail?: {
    balance: Num;
    grossProfit?: Num;
    swap?: Num;
    commission?: Num;
    pnlConversionFee?: Num;
    moneyDigits?: number;
  };
}

export interface DepositWithdraw {
  operationType: number | string;
  balance: Num;
  delta: Num;
  changeBalanceTimestamp: Num;
  moneyDigits?: number;
  /** The note the broker wrote on the movement, when it wrote one. */
  externalNote?: string;
}

/** ProtoOAChangeBalanceType values that are real cash moving in or out. */
export const BALANCE_DEPOSIT = 0;
export const BALANCE_WITHDRAW = 1;

/** cTrader caps a cash flow history request at one week. */
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const host = (live: boolean) =>
  live ? 'wss://live.ctraderapi.com:5036' : 'wss://demo.ctraderapi.com:5036';

/** An integer money amount scaled by 10^digits, as a plain number. */
export function money(value: Num, digits = 2): number {
  return Number(value) / 10 ** digits;
}

/**
 * Codes that mean cTrader or the broker's server can't be reached right now, usually during a
 * scheduled maintenance (brokers such as Pepperstone run short ones at weekends): the user is told
 * so instead of getting a generic error.
 * Docs: ProtoOAErrorCode and ProtoErrorCode in https://help.ctrader.com/open-api/
 */
export const BROKER_DOWN_CODES: ReadonlySet<string> = new Set([
  'SERVER_IS_UNDER_MAINTENANCE',
  'CH_SERVER_NOT_REACHABLE',
  'CANT_ROUTE_REQUEST',
]);

export const isBrokerDown = (code: string) => BROKER_DOWN_CODES.has(code);

export class CTraderError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CTraderError';
  }
}
