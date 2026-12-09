import { CTraderError } from './protocol.js';

/** Read-only scope (Fondeos): account info and history, never trading. */
export const SCOPE = 'accounts';
/** Full scope, only for the "Operar" tool, after the user agrees to let INDAB place orders. */
export const TRADING_SCOPE = 'trading';
export type Scope = typeof SCOPE | typeof TRADING_SCOPE;
const AUTH_URL = 'https://id.ctrader.com/my/settings/openapi/grantingaccess/';
const TOKEN_URL = 'https://openapi.ctrader.com/apps/token';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  /** When the access token stops working (ms). */
  expiresAt: number;
}

export interface AppCredentials {
  clientId: string;
  clientSecret: string;
}

/** Where cTrader sends the student to grant INDAB access to their accounts (read-only by default). */
export function authorizeUrl(
  clientId: string,
  redirectUri: string,
  state: string,
  scope: Scope = SCOPE,
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    product: 'web',
    state,
  });
  return `${AUTH_URL}?${params}`;
}

type Fetch = typeof fetch;

async function tokenRequest(
  params: Record<string, string>,
  fetcher: Fetch,
  now: number,
): Promise<Tokens> {
  const response = await fetcher(`${TOKEN_URL}?${new URLSearchParams(params)}`, {
    headers: { Accept: 'application/json' },
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || body['errorCode'] || typeof body['accessToken'] !== 'string') {
    throw new CTraderError(
      String(body['errorCode'] ?? `HTTP_${response.status}`),
      String(body['description'] ?? 'cTrader refused the token request.'),
    );
  }
  return {
    accessToken: body['accessToken'] as string,
    refreshToken: String(body['refreshToken'] ?? ''),
    expiresAt: now + Number(body['expiresIn'] ?? 0) * 1000,
  };
}

/** Swaps the one-minute authorization code for tokens. */
export function exchangeCode(
  code: string,
  redirectUri: string,
  app: AppCredentials,
  fetcher: Fetch = fetch,
  now = Date.now(),
): Promise<Tokens> {
  return tokenRequest(
    {
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: app.clientId,
      client_secret: app.clientSecret,
    },
    fetcher,
    now,
  );
}

/** New access and refresh tokens; the old ones stop working. */
export function refreshTokens(
  refreshToken: string,
  app: AppCredentials,
  fetcher: Fetch = fetch,
  now = Date.now(),
): Promise<Tokens> {
  return tokenRequest(
    {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: app.clientId,
      client_secret: app.clientSecret,
    },
    fetcher,
    now,
  );
}
