import { beforeEach, describe, expect, it } from 'vitest';
import {
  BrokerRefusal,
  CopierEngine,
  DRY_POSITION,
  type CopierBroker,
  type CopierStore,
} from './engine.js';
import type {
  CopierLogEntry,
  CopierSettings,
  CopyAccountConfig,
  CopyLink,
  MasterPosition,
  SymbolSpec,
} from './types.js';

const gold: SymbolSpec = {
  name: 'XAUUSD',
  symbolId: 41,
  digits: 2,
  lotSize: 10_000,
  minVolume: 100,
  maxVolume: 10_000_000,
  stepVolume: 100,
};

const account = (id: number, over: Partial<CopyAccountConfig> = {}): CopyAccountConfig => ({
  accountId: id,
  label: `Demo ${id}`,
  isLive: false,
  active: true,
  rule: { kind: 'balance' },
  maxLots: 5,
  maxPositions: 3,
  dailyLossPercent: 0,
  rulesCheckedAt: 1,
  rulesCheckedBy: 'cris',
  symbols: {},
  ...over,
});

const NOW = 100_000;
const position = (over: Partial<MasterPosition> = {}): MasterPosition => ({
  positionId: 7,
  symbol: 'XAUUSD',
  side: 'buy',
  volume: 10_000,
  entryPrice: 2600,
  stopLoss: 2590,
  takeProfit: 2630,
  openedAt: NOW - 200,
  ...over,
});

class FakeBroker implements CopierBroker {
  balances = new Map<number, number>([
    [1, 10_000],
    [2, 5_000],
    [3, 20_000],
  ]);
  calls: string[] = [];
  refuse = new Map<number, number>();
  nextId = 500;
  async money(accountId: number) {
    const balance = this.balances.get(accountId) ?? 0;
    return { balance, equity: balance, dayStartBalance: balance };
  }
  async symbol(_accountId: number, name: string) {
    return name === 'XAUUSD' || name === 'GOLD' ? { ...gold, name } : null;
  }
  async unitValue() {
    return 1;
  }
  async positions() {
    return [];
  }
  async open(accountId: number, order: Parameters<CopierBroker['open']>[1]) {
    this.calls.push(
      `open ${accountId} ${order.side} ${order.volume} ${order.label} sl${order.stopLossDistance}`,
    );
    const left = this.refuse.get(accountId) ?? 0;
    if (left > 0) {
      this.refuse.set(accountId, left - 1);
      throw new BrokerRefusal('NOT_ENOUGH_MONEY', 'No margin');
    }
    return { positionId: this.nextId++, price: 2600.3, at: NOW };
  }
  async amend(accountId: number, positionId: number, sl: number | null, tp: number | null) {
    this.calls.push(`amend ${accountId} ${positionId} ${sl} ${tp}`);
  }
  async close(accountId: number, positionId: number, volume: number) {
    this.calls.push(`close ${accountId} ${positionId} ${volume}`);
  }
}

class MemoryStore implements CopierStore {
  current: CopierSettings = {
    mode: 'live',
    paused: false,
    masterAccountId: 1,
    ownerUid: 'cris',
    stops: 'distance',
    maxEntryDelaySec: 30,
  };
  list: CopyAccountConfig[] = [account(1), account(2), account(3)];
  saved = new Map<number, CopyLink>();
  entries: CopierLogEntry[] = [];
  settings() {
    return this.current;
  }
  accounts() {
    return this.list;
  }
  async links() {
    return [...this.saved.values()];
  }
  async saveLink(link: CopyLink) {
    this.saved.set(link.masterPositionId, structuredClone(link));
  }
  async deleteLink(id: number) {
    this.saved.delete(id);
  }
  async log(entry: CopierLogEntry) {
    this.entries.push(entry);
  }
}

describe('CopierEngine', () => {
  let broker: FakeBroker;
  let store: MemoryStore;
  let engine: CopierEngine;
  beforeEach(() => {
    broker = new FakeBroker();
    store = new MemoryStore();
    engine = new CopierEngine(broker, store, () => NOW);
  });

  it('copies an entry to every account but the master, sized by balance', async () => {
    await engine.handle({ kind: 'opened', position: position() });
    expect(broker.calls).toEqual(['open 2 buy 5000 INDAB:7 sl10', 'open 3 buy 20000 INDAB:7 sl10']);
    const link = store.saved.get(7)!;
    expect(link.copies.map((c) => [c.accountId, c.volume])).toEqual([
      [2, 5_000],
      [3, 20_000],
    ]);
    const done = store.entries.filter((e) => e.outcome === 'done');
    expect(done[0]).toMatchObject({ priceGap: 0.3, latencyMs: 200, reason: null });
  });

  it('only writes the log in dry-run mode', async () => {
    store.current.mode = 'dryRun';
    await engine.handle({ kind: 'opened', position: position() });
    await engine.handle({
      kind: 'closed',
      positionId: 7,
      closedVolume: 10_000,
      volumeBefore: 10_000,
    });
    expect(broker.calls).toEqual([]);
    expect(store.entries.map((e) => `${e.action} ${e.outcome} ${e.accountId}`)).toEqual([
      'open dryRun 2',
      'open dryRun 3',
      'close dryRun 2',
      'close dryRun 3',
    ]);
    expect(store.saved.size).toBe(0);
  });

  it('does nothing while off, and skips entries while paused or heard too late', async () => {
    store.current.mode = 'off';
    await engine.handle({ kind: 'opened', position: position() });
    expect(store.entries).toEqual([]);
    store.current = { ...store.current, mode: 'live', paused: true };
    await engine.handle({ kind: 'opened', position: position() });
    store.current.paused = false;
    await engine.handle({ kind: 'opened', position: position({ openedAt: NOW - 31_000 }) });
    expect(store.entries.map((e) => e.reason)).toEqual(['paused', 'late']);
    expect(broker.calls).toEqual([]);
  });

  it('skips accounts that are off, unchecked or have no matching symbol', async () => {
    store.list = [
      account(1),
      account(2, { active: false }),
      account(3, { rulesCheckedAt: null }),
      account(4, { symbols: { XAUUSD: 'XAU.r' } }),
    ];
    broker.balances.set(4, 5_000);
    await engine.handle({ kind: 'opened', position: position() });
    expect(broker.calls).toEqual([]);
    expect(store.entries.map((e) => `${e.accountId} ${e.reason}`)).toEqual([
      '2 inactive',
      '3 rulesNotChecked',
      '4 noSymbol',
    ]);
  });

  it('retries a refused order once and logs a second refusal without stopping the others', async () => {
    broker.refuse.set(2, 2);
    broker.refuse.set(3, 1);
    await engine.handle({ kind: 'opened', position: position() });
    expect(store.saved.get(7)!.copies.map((c) => c.accountId)).toEqual([3]);
    const failed = store.entries.find((e) => e.outcome === 'failed')!;
    expect(failed).toMatchObject({ accountId: 2, reason: 'rejected' });
    expect(failed.detail).toContain('NOT_ENOUGH_MONEY');
  });

  it('moves SL/TP by distance from each copy fill', async () => {
    store.list = [account(1), account(2)];
    await engine.handle({ kind: 'opened', position: position() });
    await engine.handle({ kind: 'amended', positionId: 7, stopLoss: 2595, takeProfit: null });
    expect(broker.calls.at(-1)).toBe('amend 2 500 2595.3 null');
    expect(store.saved.get(7)!.stopLoss).toBe(2595);
  });

  it('puts the exact master levels on copies in price mode', async () => {
    store.current.stops = 'price';
    store.list = [account(1), account(2)];
    await engine.handle({ kind: 'opened', position: position() });
    expect(broker.calls.at(-1)).toBe('amend 2 500 2590 2630');
  });

  it('closes the same share of each copy and forgets the link once all is closed', async () => {
    store.list = [account(1), account(2)];
    await engine.handle({ kind: 'opened', position: position() });
    await engine.handle({
      kind: 'closed',
      positionId: 7,
      closedVolume: 4_000,
      volumeBefore: 10_000,
    });
    expect(broker.calls.at(-1)).toBe('close 2 500 2000');
    expect(store.saved.get(7)!.copies[0].volume).toBe(3_000);
    await engine.handle({
      kind: 'closed',
      positionId: 7,
      closedVolume: 6_000,
      volumeBefore: 6_000,
    });
    expect(broker.calls.at(-1)).toBe('close 2 500 3000');
    expect(store.saved.has(7)).toBe(false);
  });

  it('closes every copy on "Cerrar todo" and leaves dry-run copies alone', async () => {
    await engine.handle({ kind: 'opened', position: position() });
    await store.saveLink({
      ...store.saved.get(7)!,
      masterPositionId: 8,
      dryRun: true,
      copies: [{ accountId: 2, positionId: DRY_POSITION, volume: 100, entryPrice: 1 }],
    });
    await engine.closeAll('cris');
    expect(broker.calls.filter((c) => c.startsWith('close'))).toEqual([
      'close 2 500 5000',
      'close 3 501 20000',
    ]);
    expect(store.saved.size).toBe(0);
  });

  it('closes copies of master positions that closed while away and never opens late', async () => {
    store.list = [account(1), account(2)];
    await engine.handle({ kind: 'opened', position: position() });
    const restarted = new CopierEngine(broker, store, () => NOW + 60_000);
    await restarted.start();
    await restarted.reconcile([position({ positionId: 9 })]);
    expect(broker.calls.at(-1)).toBe('close 2 500 5000');
    expect(store.saved.size).toBe(0);
  });

  it('puts drifted stops back and follows a partial close made while away', async () => {
    store.list = [account(1), account(2)];
    await engine.handle({ kind: 'opened', position: position() });
    await engine.reconcile([position({ stopLoss: 2598, volume: 5_000 })]);
    expect(broker.calls.slice(-2)).toEqual(['amend 2 500 2598.3 2630.3', 'close 2 500 2500']);
  });
});
