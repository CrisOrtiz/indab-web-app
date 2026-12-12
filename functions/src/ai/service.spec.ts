import { describe, expect, it } from 'vitest';
import type { Bar, RangeNews } from './prompt.js';
import type { AiProvider } from './providers.js';
import type { Digest, PromptSource } from './strategy.js';
import { ChartAiService, dailyLimit, dayIn, type AiQuestion, type AiStore } from './service.js';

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
  saved: { uid: string; question: AiQuestion; keep: number }[] = [];
  saveFails = false;
  async save(uid: string, question: AiQuestion, keep: number) {
    if (this.saveFails) throw new Error('offline');
    this.saved.push({ uid, question, keep });
    return `q${this.saved.length}`;
  }
  sourceList: PromptSource[] = [];
  async sources() {
    return this.sourceList;
  }
  docs = new Map<string, { title: string; text: string }>();
  digests: { owner: string | null; id: string; digest: Digest | null }[] = [];
  async source(owner: string | null, id: string) {
    return this.docs.get(`${owner ?? 'indab'}/${id}`) ?? null;
  }
  async saveDigest(owner: string | null, id: string, digest: Digest | null) {
    this.digests.push({ owner, id, digest });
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
      review: [],
      checklist: [],
      verdict: null,
      draw: [],
      sources: [],
      provider: 'test',
      remaining: 50 - 1,
      limit: 50,
      id: 'q1',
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

  it("keeps the question and its answer in the user's history, the last 25", async () => {
    const { store, service } = setup();
    store.trading.add('u1');
    await service.ask('u1', true, { ...request, action: 'question', question: ' ¿Por qué? ' });
    expect(store.saved).toEqual([
      {
        uid: 'u1',
        keep: 25,
        question: {
          symbol: 'EURUSD',
          barSeconds: 60,
          from: T0 + 600,
          to: T0 + 1200,
          bars: 11,
          action: 'question',
          question: '¿Por qué?',
          text: 'Respuesta',
          review: [],
          checklist: [],
          verdict: null,
          draw: [],
          sources: [],
          provider: 'test',
        },
      },
    ]);
    await service.ask('u1', true, request);
    expect(store.saved[1].question.question).toBeNull();
  });

  it('still answers when the history cannot be written', async () => {
    const { store, service } = setup();
    store.trading.add('u1');
    store.saveFails = true;
    expect(await service.ask('u1', true, request)).toMatchObject({ text: 'Respuesta', id: null });
  });

  it('answers from the strategy sources, as JSON, and keeps only known citations', async () => {
    let asked = '';
    const { store, service } = setup({
      name: 'json',
      answer: async (_system, user, json) => {
        asked = user;
        expect(json).toBe(true);
        return JSON.stringify({
          text: 'Cumple [1]',
          review: [{ id: 7, status: 'bad', note: 'Off', fix: [{ time: T0, price: 10.2 }] }],
          checklist: [{ status: 'ok', rule: 'Sesión', cites: ['1', '9'] }],
          verdict: 'Espera',
          draw: [{ kind: 'hray', label: 'Soporte', points: [{ time: T0 + 61, price: 9 }] }],
        });
      },
    });
    store.trading.add('u1');
    store.sourceList = [
      {
        ref: '1',
        title: 'Mi plan',
        kind: 'pdf',
        official: false,
        summary: 'SMC',
        rules: [{ text: 'Solo Nueva York', page: 3 }],
        text: '[page 3] Solo Nueva York',
      },
    ];
    const answer = await service.ask('u1', true, {
      ...request,
      action: 'plan',
      drawings: [{ id: 7, kind: 'hray', points: [{ time: T0 + 600, price: 10 }] }],
    });
    expect(asked).toContain('[1] "Mi plan"');
    expect(asked).toContain('1. Solo Nueva York (page 3)');
    expect(asked).toContain('#7 horizontal ray');
    expect(answer.text).toBe('Cumple [1]');
    expect(answer.review).toEqual([
      { id: 7, status: 'bad', note: 'Off', fix: [{ time: T0, price: 10.2 }] },
    ]);
    expect(answer.checklist).toEqual([{ status: 'ok', rule: 'Sesión', cites: ['1'] }]);
    expect(answer.verdict).toBe('Espera');
    expect(answer.draw).toEqual([
      { kind: 'hray', label: 'Soporte', points: [{ time: T0 + 60, price: 9 }], stop: null },
    ]);
    expect(answer.sources).toEqual([{ ref: '1', title: 'Mi plan', kind: 'pdf', official: false }]);
    expect(store.saved[0].question.sources).toEqual(answer.sources);
  });

  it('digests a source into a summary and rules, counted as a question', async () => {
    const { store, service } = setup({
      name: 'json',
      answer: async () => JSON.stringify({ summary: 'Resumen', rules: [{ text: 'R1', page: 2 }] }),
    });
    store.trading.add('u1');
    store.docs.set('u1/s1', { title: 'Plan', text: 'texto' });
    expect(await service.digest('u1', true, { id: 's1' })).toEqual({
      summary: 'Resumen',
      rules: [{ text: 'R1', page: 2 }],
    });
    expect(store.digests).toEqual([
      { owner: 'u1', id: 's1', digest: { summary: 'Resumen', rules: [{ text: 'R1', page: 2 }] } },
    ]);
    expect(store.usage.get('u1')?.count).toBe(1);
    await expect(service.digest('u1', true, { id: 's9' })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    await expect(service.digest('u1', true, { id: 's2' })).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it("lets only admins digest INDAB's sources, and marks a failed digest", async () => {
    const { store, service } = setup({ name: 'text', answer: async () => 'not json' });
    store.trading.add('u1');
    store.roles.set('admin1', 'admin');
    store.docs.set('indab/i1', { title: 'Riesgo', text: 'texto' });
    await expect(service.digest('u1', true, { id: 'i1', official: true })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      service.digest('admin1', true, { id: 'i1', official: true }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect(store.digests).toEqual([{ owner: null, id: 'i1', digest: null }]);
    expect(store.usage.get('admin1')?.count).toBe(0);
  });
});
