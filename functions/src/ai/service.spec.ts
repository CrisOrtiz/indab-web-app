import { describe, expect, it } from 'vitest';
import type { Bar, RangeNews } from './prompt.js';
import type { AiProvider } from './providers.js';
import { ChartAiService, dailyLimit, dayIn, type AiStore } from './service.js';

class MemoryAiStore implements AiStore {
  roles = new Map<string, string>();
  trading = new Set<string>();
  usage = new Map<string, { day: string; count: number }>();
  newsList: RangeNews[] = [];
  newsAsked: [number, number] | null = null;
  countReads = 0;

  async role(uid: string) {
    return this.roles.get(uid);
  }
  async tradingEnabled(uid: string) {
    return this.trading.has(uid);
  }
  async tradingUsers() {
    this.countReads++;
    return this.trading.size;
  }
  async news(from: number, to: number) {
    this.newsAsked = [from, to];
    return this.newsList;
  }
  async reserve(uid: string, day: string, limit: number) {
    const u = this.usage.get(uid);
    const count = u?.day === day ? u.count : 0;
    if (count >= limit) return null;
    this.usage.set(uid, { day, count: count + 1 });
    return count + 1;
  }
  async refund(uid: string, day: string) {
    const u = this.usage.get(uid);
    if (u?.day === day) u.count--;
  }
}

const NOW = Date.UTC(2026, 11, 11, 3, 0); // 23:00 of Dec 10 in La Paz
const T0 = 1_765_000_000 - (1_765_000_000 % 60);
const bars: Bar[] = Array.from({ length: 30 }, (_, i) => [T0 + i * 60, 10, 11, 9, 10.5, 0]);
const request = {
  action: 'explain',
  symbol: 'EURUSD',
  barSeconds: 60,
  from: T0 + 600,
  to: T0 + 1200,
  bars,
};
const ok: AiProvider = { name: 'test', answer: async () => 'Respuesta' };

function setup(provider: AiProvider = ok) {
  const store = new MemoryAiStore();
  return {
    store,
    service: new ChartAiService(
      store,
      () => [provider],
      () => NOW,
    ),
  };
}

describe('ChartAiService', () => {
  it('counts the day in La Paz', () => {
    expect(dayIn(NOW)).toBe('2026-12-10');
  });

  it('shares the daily budget among the users with Operar, between 5 and 50 each', () => {
    expect(dailyLimit(0)).toBe(50);
    expect(dailyLimit(10)).toBe(50);
    expect(dailyLimit(40)).toBe(25);
    expect(dailyLimit(100)).toBe(10);
    expect(dailyLimit(1000)).toBe(5);
  });

  it('reads the count of users with Operar once an hour', async () => {
    let now = NOW;
    const store = new MemoryAiStore();
    const service = new ChartAiService(
      store,
      () => [ok],
      () => now,
    );
    for (let i = 0; i < 40; i++) store.trading.add(`u${i}`);
    expect((await service.ask('u1', true, request)).limit).toBe(25);
    for (let i = 40; i < 100; i++) store.trading.add(`u${i}`);
    expect((await service.ask('u1', true, request)).limit).toBe(25);
    expect(store.countReads).toBe(1);
    now += 61 * 60 * 1000;
    expect((await service.ask('u1', true, request)).limit).toBe(10);
  });

  it('only answers users with the trading tool', async () => {
    const { store, service } = setup();
    await expect(service.ask('u1', true, request)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    store.trading.add('u1');
    await expect(service.ask('u1', false, request)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    store.roles.set('admin1', 'admin');
    expect((await service.ask('admin1', false, request)).limit).toBe(60);
  });

  it('answers and counts the question, with news around the range', async () => {
    const { store, service } = setup();
    store.trading.add('u1');
    const answer = await service.ask('u1', true, request);
    expect(answer).toEqual({
      text: 'Respuesta',
      provider: 'test',
      remaining: 50 - 1,
      limit: 50,
    });
    expect(store.newsAsked).toEqual([T0 + 600 - 120, T0 + 1200 + 60]);
  });

  it('stops at the daily limit', async () => {
    const { store, service } = setup();
    store.trading.add('u1');
    store.usage.set('u1', { day: '2026-12-10', count: 50 });
    await expect(service.ask('u1', true, request)).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    store.usage.set('u1', { day: '2026-12-09', count: 50 });
    expect((await service.ask('u1', true, request)).remaining).toBe(50 - 1);
  });

  it('gives the question back when no model answers', async () => {
    const { store, service } = setup({
      name: 'down',
      answer: async () => {
        throw new Error('down');
      },
    });
    store.trading.add('u1');
    await expect(service.ask('u1', true, request)).rejects.toMatchObject({ code: 'unavailable' });
    expect(store.usage.get('u1')?.count).toBe(0);
  });
});
