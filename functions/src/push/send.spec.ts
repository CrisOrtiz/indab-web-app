import { describe, expect, it, vi } from 'vitest';
import { type BellEntry, type PushDeps, type PushLang, MAX_DEVICES, notify, sendPush } from './send.js';

function deps(overrides: Partial<PushDeps> = {}) {
  const sent: { token: string; title: string; urgent: boolean }[] = [];
  const dropped: string[] = [];
  const base: PushDeps = {
    wants: async () => 'all',
    bell: async () => true,
    devices: async () => [
      { token: 't-es', lang: 'es' },
      { token: 't-en', lang: 'en' },
      { token: 't-gone', lang: 'pt' },
    ],
    drop: async (_uid, token) => {
      dropped.push(token);
    },
    send: async (items) => {
      for (const i of items) sent.push({ token: i.token, title: i.message.title, urgent: i.urgent });
      return items.map((i) => (i.token === 't-gone' ? 'gone' : 'sent'));
    },
    ...overrides,
  };
  return { base, sent, dropped };
}

const message = (lang: PushLang) => ({ title: `hi-${lang}`, body: 'b', url: '/', tag: 'x' });

describe('sendPush', () => {
  it('sends each device the message in its language and drops tokens Firebase forgot', async () => {
    const { base, sent, dropped } = deps();
    await expect(sendPush(base, 'u1', 'trade', message, { urgent: true })).resolves.toBe(2);
    expect(sent).toEqual([
      { token: 't-es', title: 'hi-es', urgent: true },
      { token: 't-en', title: 'hi-en', urgent: true },
      { token: 't-gone', title: 'hi-pt', urgent: true },
    ]);
    expect(dropped).toEqual(['t-gone']);
  });

  it('sends nothing when the user turned that kind off', async () => {
    const send = vi.fn();
    const { base } = deps({ wants: async (_uid, topic) => (topic !== 'fundingDaily' ? 'all' : 'none'), send });
    await expect(sendPush(base, 'u1', 'fundingDaily', message)).resolves.toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends nothing without devices, caps them, and never throws', async () => {
    const send = vi.fn(async (items: unknown[]) => items.map(() => 'sent' as const));
    const none = deps({ devices: async () => [], send });
    await expect(sendPush(none.base, 'u1', 'trade', message)).resolves.toBe(0);
    expect(send).not.toHaveBeenCalled();

    const many = deps({
      devices: async () =>
        Array.from({ length: MAX_DEVICES + 5 }, (_, i) => ({ token: `t${i}`, lang: 'es' as const })),
      send,
    });
    await expect(sendPush(many.base, 'u1', 'trade', message)).resolves.toBe(MAX_DEVICES);

    const broken = deps({
      send: async () => {
        throw new Error('fcm down');
      },
    });
    await expect(sendPush(broken.base, 'u1', 'trade', message)).resolves.toBe(0);
  });
});

describe('notify', () => {
  const entry: BellEntry = {
    id: 'fundingDrawdown_acc1',
    type: 'fundingDrawdown',
    kind: 'funding',
    refId: 'acc1',
    title: 'FTMO 10k',
    detail: '9000',
  };

  it('puts the event in the bell once and sends push only the first time', async () => {
    const seen = new Set<string>();
    const { base, sent } = deps({
      bell: async (_uid, e) => {
        if (seen.has(e.id)) return false;
        seen.add(e.id);
        return true;
      },
    });
    await expect(notify(base, 'u1', 'fundingGoals', message, { bell: entry })).resolves.toBe(2);
    await expect(notify(base, 'u1', 'fundingGoals', message, { bell: entry })).resolves.toBe(0);
    expect(sent).toHaveLength(3);
  });

  it('skips the bell and push when that kind is unchecked, and never throws', async () => {
    const bell = vi.fn(async () => true);
    const off = deps({ wants: async () => 'none', bell });
    await expect(notify(off.base, 'u1', 'fundingGoals', message, { bell: entry })).resolves.toBe(0);
    expect(bell).not.toHaveBeenCalled();

    const broken = deps({
      bell: async () => {
        throw new Error('down');
      },
    });
    await expect(notify(broken.base, 'u1', 'trade', message, { bell: entry })).resolves.toBe(0);
  });

  it('keeps the bell but sends no push while push is off in general', async () => {
    const bell = vi.fn(async () => true);
    const off = deps({ wants: async () => 'bell', bell });
    await expect(notify(off.base, 'u1', 'trade', message, { bell: entry })).resolves.toBe(0);
    expect(bell).toHaveBeenCalledOnce();
    expect(off.sent).toHaveLength(0);
    await expect(sendPush(off.base, 'u1', 'note', message)).resolves.toBe(0);
  });
});
