import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeTradingApi } from './fake.js';

const account = { ctidTraderAccountId: 1001, isLive: false };

describe('FakeTradingApi', () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  it('shares the books through a file, as the emulator workers do', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fake-trading-'));
    dirs.push(dir);
    const file = join(dir, 'books.json');
    const now = () => 1_800_000_000_000;
    const one = new FakeTradingApi(now, file);
    const two = new FakeTradingApi(now, file);

    const placed = await one.placeOrder('t', account, {
      symbolId: 41,
      side: 'buy',
      kind: 'market',
      volume: 100,
    });
    expect((await two.state('t', account, null)).positions).toHaveLength(1);

    await two.closePosition('t', account, placed.positionId!, 100);
    expect((await one.state('t', account, null)).positions).toHaveLength(0);
    const closed = await one.history('t', account, 0, now());
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ positionId: placed.positionId, side: 'buy' });
  });

  it('keeps the books in memory without a file', async () => {
    const one = new FakeTradingApi();
    await one.placeOrder('t', account, { symbolId: 41, side: 'buy', kind: 'market', volume: 100 });
    expect((await new FakeTradingApi().state('t', account, null)).positions).toHaveLength(0);
    expect((await one.state('t', account, null)).positions).toHaveLength(1);
  });
});
