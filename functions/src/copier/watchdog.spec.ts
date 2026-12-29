import { describe, expect, it } from 'vitest';
import { DOWN_AFTER_MS, copierOutage, watchDue } from './watchdog.js';

const NOW = 10_000_000;
const on = { mode: 'live', ownerUid: 'u1', updatedAt: NOW - DOWN_AFTER_MS * 10 };

describe('copierOutage', () => {
  it('stays quiet while the bot is off or beating', () => {
    expect(copierOutage({ settings: null, status: null, now: NOW })).toBeNull();
    expect(copierOutage({ settings: { ...on, mode: 'off' }, status: null, now: NOW })).toBeNull();
    expect(
      copierOutage({ settings: on, status: { state: 'online', beatAt: NOW - 30_000 }, now: NOW }),
    ).toBeNull();
  });

  it('reports a server that stopped beating, once per last beat', () => {
    const beatAt = NOW - DOWN_AFTER_MS - 1;
    expect(copierOutage({ settings: on, status: { state: 'online', beatAt }, now: NOW })).toEqual({
      ownerUid: 'u1',
      since: beatAt,
    });
    expect(
      copierOutage({ settings: on, status: { state: 'stopped', beatAt }, now: NOW }),
    ).not.toBeNull();
  });

  it('gives a bot just turned on time to start, then reports one that never beat', () => {
    const fresh = { ...on, updatedAt: NOW - 60_000 };
    expect(copierOutage({ settings: fresh, status: null, now: NOW })).toBeNull();
    expect(copierOutage({ settings: on, status: null, now: NOW })).toEqual({
      ownerUid: 'u1',
      since: on.updatedAt,
    });
  });
});

describe('watchDue', () => {
  it('runs every fifth minute', () => {
    expect(watchDue(0)).toBe(true);
    expect(watchDue(60_000)).toBe(false);
    expect(watchDue(5 * 60_000 + 59_000)).toBe(true);
  });
});
