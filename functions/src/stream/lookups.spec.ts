import { describe, expect, it, vi } from 'vitest';
import type { Store } from '../broker/store.js';
import { encrypt } from '../crypto.js';
import { LOOKUP_TTL_MS, streamLookups } from './lookups.js';

function store(docs: Record<string, unknown>): Store & { get: ReturnType<typeof vi.fn> } {
  return {
    get: vi.fn(async (path: string) => (docs[path] as never) ?? null),
    set: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    ids: vi.fn(),
  } as never;
}

const verifiers = {
  idToken: vi.fn(async () => ({ uid: 'u1' })),
  appCheck: vi.fn(async () => undefined),
};

describe('streamLookups', () => {
  it('needs App Check and an ID token', async () => {
    const l = streamLookups(store({}), () => ({ current: 'k' }), verifiers);
    await expect(l.verify('id', 'ac')).resolves.toEqual({ uid: 'u1' });
    expect(verifiers.appCheck).toHaveBeenCalledWith('ac');
    const failing = streamLookups(store({}), () => ({ current: 'k' }), {
      ...verifiers,
      appCheck: async () => {
        throw new Error('no');
      },
    });
    await expect(failing.verify('id', 'ac')).rejects.toThrow();
  });

  it('checks the role, Operar and the flag, reading each once a minute', async () => {
    let now = 0;
    const s = store({
      'users/u1': { role: 'student' },
      'enrollments/u1': { trading: true },
      'users/u2': { role: 'student' },
      'config/features': { flags: { liveCandles: 'on' } },
    });
    const l = streamLookups(
      s,
      () => ({ current: 'k' }),
      verifiers,
      () => now,
    );
    expect(await l.allowed('u1')).toBe(true);
    expect(await l.allowed('u1')).toBe(true);
    // No Operar for u2.
    expect(await l.allowed('u2')).toBe(false);
    // users/u1, enrollments/u1, config/features, users/u2, enrollments/u2.
    expect(s.get).toHaveBeenCalledTimes(5);
    now = LOOKUP_TTL_MS;
    await l.allowed('u1');
    expect(s.get).toHaveBeenCalledTimes(8);
  });

  it('finds only accounts the user linked', async () => {
    const s = store({
      'users/u1/brokerLinks/ctraderTrading': {
        accounts: [{ ctidTraderAccountId: 7, isLive: true, brokerName: 'x' }],
      },
    });
    const l = streamLookups(s, () => ({ current: 'k' }), verifiers);
    expect(await l.account('u1', 7)).toEqual({ ctidTraderAccountId: 7, isLive: true });
    expect(await l.account('u1', 8)).toBeNull();
    expect(await l.account('u2', 7)).toBeNull();
  });

  it('opens the sealed token and refuses an expired one', async () => {
    const s = store({
      'tradingTokens/u1': { access: encrypt('secret-token', 'k'), expiresAt: 5000 },
    });
    const l = streamLookups(
      s,
      () => ({ current: 'k' }),
      verifiers,
      () => 1000,
    );
    expect(await l.token('u1')).toBe('secret-token');
    const late = streamLookups(
      s,
      () => ({ current: 'k' }),
      verifiers,
      () => 6000,
    );
    await expect(late.token('u1')).rejects.toMatchObject({ code: 'NOT_LINKED' });
  });

  it('lets the superadmin watch Fondeos in real time, others once the flag opens', async () => {
    const s = store({
      'users/u1': { role: 'superadmin' },
      'users/u2': { role: 'student' },
      'enrollments/u2': { funding: true },
    });
    const l = streamLookups(s, () => ({ current: 'k' }), verifiers);
    expect(await l.fundingAllowed!('u1')).toBe(true);
    expect(await l.fundingAllowed!('u2')).toBe(false);
  });

  it('reads a funded account with the Operar token, or else the Fondeos one', async () => {
    const docs: Record<string, unknown> = {
      'users/u1/fundingAccounts/a1': { broker: { ctidTraderAccountId: 7, isLive: true } },
      'users/u1/fundingAccounts/a2': { broker: { ctidTraderAccountId: 8, isLive: false } },
      'users/u1/fundingAccounts/manual': { size: 100 },
      'users/u1/brokerLinks/ctraderTrading': {
        accounts: [{ ctidTraderAccountId: 7, isLive: true }],
      },
      'tradingTokens/u1': { access: encrypt('trade-token', 'k'), expiresAt: 5000 },
      'brokerTokens/u1': { access: encrypt('funding-token', 'k'), expiresAt: 5000 },
    };
    const l = streamLookups(
      store(docs),
      () => ({ current: 'k' }),
      verifiers,
      () => 1000,
    );
    expect(await l.fundingLink('u1', 'a1')).toEqual({
      account: { ctidTraderAccountId: 7, isLive: true },
      token: 'trade-token',
    });
    expect(await l.fundingLink('u1', 'a2')).toEqual({
      account: { ctidTraderAccountId: 8, isLive: false },
      token: 'funding-token',
    });
    expect(await l.fundingLink('u1', 'manual')).toBeNull();
    expect(await l.fundingLink('u2', 'a1')).toBeNull();
    expect(await l.fundingLink('u1', '../x')).toBeNull();
    const late = streamLookups(
      store(docs),
      () => ({ current: 'k' }),
      verifiers,
      () => 6000,
    );
    await expect(late.fundingLink('u1', 'a2')).rejects.toMatchObject({ code: 'NOT_LINKED' });
  });
});
