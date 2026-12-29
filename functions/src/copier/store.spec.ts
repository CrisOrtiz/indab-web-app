import { Timestamp } from 'firebase-admin/firestore';
import { describe, expect, it } from 'vitest';
import { readAccount, readSettings } from './store.js';

describe('copier store reading', () => {
  it('reads settings and turns anything unknown into "off"', () => {
    expect(readSettings(undefined)).toBeNull();
    expect(
      readSettings({ ownerUid: 'cris', mode: 'live', masterAccountId: 5, stops: 'price' }),
    ).toEqual({
      mode: 'live',
      paused: false,
      masterAccountId: 5,
      ownerUid: 'cris',
      stops: 'price',
      maxEntryDelaySec: 10,
    });
    expect(readSettings({ ownerUid: 'cris', mode: 'turbo', masterAccountId: -1 })).toMatchObject({
      mode: 'off',
      masterAccountId: null,
      stops: 'distance',
    });
  });

  it('reads an account, its rule and when its firm rules were checked', () => {
    const account = readAccount('2002', {
      label: 'Demo',
      active: true,
      rule: { kind: 'risk', percent: 1 },
      maxLots: 2,
      maxPositions: 3,
      dailyLossPercent: 4,
      rulesCheckedAt: Timestamp.fromMillis(1_000),
      rulesCheckedBy: 'cris',
      symbols: { XAUUSD: 'GOLD', BAD: 3 },
    });
    expect(account).toMatchObject({
      accountId: 2002,
      rule: { kind: 'risk', percent: 1 },
      rulesCheckedAt: 1_000,
      symbols: { XAUUSD: 'GOLD' },
    });
    expect(readAccount('x', {})).toBeNull();
    expect(readAccount('9', { rule: { kind: 'martingale' } })).toMatchObject({
      active: false,
      rule: { kind: 'balance' },
    });
  });
});
