import { describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '../broker/store.js';
import { encrypt, open } from '../crypto.js';
import { RENEW_AHEAD_MS, TOKEN_READ_MS, TokenKeeper } from './tokens.js';

const DAY = 24 * 60 * 60 * 1000;
const KEY = 'k'.repeat(32);
const keys = () => ({ current: KEY });

function setup(expiresIn: number, refresh = true) {
  let now = 1_000_000_000;
  const store = new MemoryStore();
  void store.set('tradingTokens/u1', {
    access: encrypt('old-access', KEY),
    ...(refresh ? { refresh: encrypt('old-refresh', KEY) } : {}),
    expiresAt: now + expiresIn,
  });
  const renew = vi.fn(async (refreshToken: string) => {
    expect(refreshToken).toBe('old-refresh');
    return { accessToken: 'new-access', refreshToken: 'new-refresh', expiresAt: now + 30 * DAY };
  });
  const keeper = new TokenKeeper({
    store,
    keys,
    app: () => ({ clientId: 'id', clientSecret: 's' }),
    renew,
    now: () => now,
  });
  return { keeper, store, renew, tick: (ms: number) => (now += ms) };
}

describe('TokenKeeper', () => {
  it('uses the stored token while plenty is left, from memory for a while', async () => {
    const { keeper, renew, store } = setup(10 * DAY);
    expect(await keeper.token('u1')).toBe('old-access');
    const read = vi.spyOn(store, 'get');
    expect(await keeper.token('u1')).toBe('old-access');
    expect(read).not.toHaveBeenCalled();
    expect(renew).not.toHaveBeenCalled();
  });

  it('renews it in the bot window and saves the new pair sealed', async () => {
    const { keeper, renew, store } = setup(2 * DAY);
    const [a, b] = await Promise.all([keeper.token('u1'), keeper.token('u1')]);
    expect([a, b]).toEqual(['new-access', 'new-access']);
    expect(renew).toHaveBeenCalledTimes(1);
    const doc = (await store.get<{ access: string; refresh: string }>('tradingTokens/u1'))!;
    expect(open(doc.access, keys()).plain).toBe('new-access');
    expect(open(doc.refresh, keys()).plain).toBe('new-refresh');
  });

  it('leaves the last day to Operar, which renews it then', async () => {
    const { keeper, renew } = setup(DAY / 2);
    expect(await keeper.token('u1')).toBe('old-access');
    expect(renew).not.toHaveBeenCalled();
  });

  it('renews one that ran out while the server was off', async () => {
    const { keeper, renew } = setup(-DAY);
    expect(await keeper.token('u1')).toBe('new-access');
    expect(renew).toHaveBeenCalledTimes(1);
  });

  it('asks to open Operar when there is no token or no way to renew it', async () => {
    const { keeper } = setup(-DAY, false);
    await expect(keeper.token('u1')).rejects.toMatchObject({ code: 'NOT_LINKED' });
    await expect(keeper.token('nobody')).rejects.toMatchObject({ code: 'NOT_LINKED' });
  });

  it('reads it again later, as it comes into the window', async () => {
    const { keeper, renew, tick } = setup(RENEW_AHEAD_MS + TOKEN_READ_MS / 2);
    expect(await keeper.token('u1')).toBe('old-access');
    tick(TOKEN_READ_MS);
    expect(await keeper.token('u1')).toBe('new-access');
    expect(renew).toHaveBeenCalledTimes(1);
  });
});
