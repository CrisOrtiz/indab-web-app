import { describe, expect, it } from 'vitest';
import type { BellEntry, PushDeps } from '../push/send.js';
import { HOLIDAY_KEYS, easter, holidaysOn, laPaz, seasonDue, thanksgiving } from './dates.js';
import { seasonMessage, sendSeasonNotices } from './notices.js';
import { SEASON_TEXTS } from './texts.js';

function deps(wants: 'all' | 'bell' | 'none' = 'all') {
  const bells = new Map<string, BellEntry>();
  const titles: string[] = [];
  const base: PushDeps = {
    wants: async () => wants,
    bell: async (uid, entry) => {
      const id = `${uid}/${entry.id}`;
      if (bells.has(id)) return false;
      bells.set(id, entry);
      return true;
    },
    devices: async () => [{ token: 't', lang: 'es' }],
    drop: async () => undefined,
    send: async (items) => {
      titles.push(...items.map((i) => i.message.title));
      return items.map(() => 'sent' as const);
    },
  };
  return { base, bells, titles };
}

describe('season notices', () => {
  it('tells each date on its main day', () => {
    expect(holidaysOn('2027-01-01')).toEqual(['newYear']);
    expect(holidaysOn('2027-02-06')).toEqual(['carnival', 'chineseNewYear']);
    expect(holidaysOn('2027-02-04')).toEqual([]);
    expect(holidaysOn('2027-08-06')).toEqual(['bolivia']);
    expect(holidaysOn('2027-12-25')).toEqual(['christmas']);
    expect(holidaysOn('2027-12-24')).toEqual([]);
    expect(holidaysOn(easter(2027))).toEqual(['easter']);
    expect(holidaysOn(thanksgiving(2027))).toEqual(['thanksgiving']);
    expect(thanksgiving(2027)).toBe('2027-11-25');
    const year = new Set(
      Array.from({ length: 365 }, (_, i) =>
        holidaysOn(new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)),
      ).flat(),
    );
    expect([...year].sort()).toEqual([...HOLIDAY_KEYS].sort());
  });

  it('runs in the first minutes after midnight in La Paz (UTC-4)', () => {
    expect(seasonDue(Date.parse('2027-01-01T04:00:30Z'))).toBe(true);
    expect(seasonDue(Date.parse('2027-01-01T04:02:59Z'))).toBe(true);
    expect(seasonDue(Date.parse('2027-01-01T04:03:00Z'))).toBe(false);
    expect(seasonDue(Date.parse('2027-01-01T00:00:00Z'))).toBe(false);
    expect(laPaz(Date.parse('2027-01-01T04:00:30Z')).date).toBe('2027-01-01');
  });

  it('greets with a fun fact, or wishes a happy birthday by first name', () => {
    expect(seasonMessage('newYear', '2027-01-01', 'es')).toEqual({
      title: 'Feliz 2027',
      body: SEASON_TEXTS.es.facts.newYear,
      url: '/?celebrate=1',
      tag: 'season-newYear',
    });
    expect(seasonMessage('birthday', '2027-03-02', 'en', 'Ana').title).toBe('Happy birthday, Ana!');
    for (const lang of ['es', 'en', 'pt'] as const) {
      for (const key of [...HOLIDAY_KEYS, 'birthday' as const]) {
        expect(SEASON_TEXTS[lang].facts[key]).toBeTruthy();
      }
    }
  });

  it('sends the holiday and the birthday once, even when the job runs again', async () => {
    const { base, bells, titles } = deps();
    const users = [{ uid: 'a', birthDate: '1990-02-14', displayName: 'Ana María' }, { uid: 'b' }];
    expect(await sendSeasonNotices(base, users, '2027-02-14')).toBe(3);
    expect(titles).toEqual(['¡Feliz cumpleaños, Ana!', 'Feliz San Valentín', 'Feliz San Valentín']);
    expect(bells.get('a/season_birthday_2027-02-14')).toMatchObject({
      type: 'season',
      kind: 'season',
      refId: 'birthday',
      title: 'Ana',
    });
    expect(await sendSeasonNotices(base, users, '2027-02-14')).toBe(0);
    expect(bells.size).toBe(3);
  });

  it('sends nothing on a plain day, and leaves the bell when unchecked', async () => {
    const plain = deps();
    expect(await sendSeasonNotices(plain.base, [{ uid: 'a' }], '2027-06-15')).toBe(0);
    const off = deps('none');
    expect(await sendSeasonNotices(off.base, [{ uid: 'a' }], '2027-12-25')).toBe(0);
    expect(off.bells.size).toBe(0);
  });
});
