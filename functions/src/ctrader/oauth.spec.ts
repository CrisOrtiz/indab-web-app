import { describe, expect, it, vi } from 'vitest';
import { authorizeUrl, exchangeCode, refreshTokens } from './oauth.js';
import { CTraderError } from './protocol.js';

const app = { clientId: 'cid', clientSecret: 'csecret' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('cTrader OAuth', () => {
  it('asks only for the read-only scope', () => {
    const url = new URL(
      authorizeUrl('cid', 'https://indab-academy.web.app/academy/funding/broker', 'st'),
    );
    expect(url.origin + url.pathname).toBe(
      'https://id.ctrader.com/my/settings/openapi/grantingaccess/',
    );
    expect(url.searchParams.get('scope')).toBe('accounts');
    expect(url.searchParams.get('state')).toBe('st');
    expect(url.searchParams.get('client_id')).toBe('cid');
  });

  it('exchanges the code and works out when the token expires', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(json({ accessToken: 'a', refreshToken: 'r', expiresIn: 100 }));
    const tokens = await exchangeCode('code1', 'https://x/cb', app, fetcher, 1000);
    expect(tokens).toEqual({ accessToken: 'a', refreshToken: 'r', expiresAt: 101_000 });
    const url = new URL(fetcher.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe('https://openapi.ctrader.com/apps/token');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      grant_type: 'authorization_code',
      code: 'code1',
      redirect_uri: 'https://x/cb',
      client_id: 'cid',
      client_secret: 'csecret',
    });
  });

  it('refreshes tokens and surfaces cTrader errors', async () => {
    const ok = vi
      .fn()
      .mockResolvedValue(json({ accessToken: 'a2', refreshToken: 'r2', expiresIn: 10 }));
    await expect(refreshTokens('r1', app, ok, 0)).resolves.toMatchObject({
      accessToken: 'a2',
      refreshToken: 'r2',
    });
    expect(new URL(ok.mock.calls[0][0] as string).searchParams.get('grant_type')).toBe(
      'refresh_token',
    );

    const bad = vi
      .fn()
      .mockResolvedValue(json({ errorCode: 'ACCESS_DENIED', description: 'nope' }, 400));
    await expect(exchangeCode('c', 'u', app, bad)).rejects.toThrow(CTraderError);
  });
});
