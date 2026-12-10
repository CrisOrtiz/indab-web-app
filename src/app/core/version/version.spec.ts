import { en } from '../i18n/messages/en';
import { es } from '../i18n/messages/es';
import { pt } from '../i18n/messages/pt';
import { APP_VERSION, RELEASES } from './version';

describe('app version', () => {
  it('is a semantic version inside the newest milestone', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(APP_VERSION.startsWith(`${RELEASES[0].version}.`)).toBe(true);
    expect(RELEASES[0].prs[1]).toBeNull();
  });

  it('lists milestones newest first, back to back, with no gaps in PR numbers', () => {
    for (let i = 1; i < RELEASES.length; i++) {
      const newer = RELEASES[i - 1];
      const older = RELEASES[i];
      expect(older.date <= newer.date).toBe(true);
      expect(older.prs[1]).toBe(newer.prs[0] - 1);
    }
    expect(RELEASES.at(-1)).toEqual({ version: '0.1', date: '2026-10-22', prs: [1, 7] });
    expect(RELEASES.find((r) => r.version === '1.0')?.prs[0]).toBe(63);
  });

  it('has every milestone summarised in all three languages', () => {
    const keys = RELEASES.map((r) => r.version).sort();
    for (const messages of [es, en, pt]) {
      const items: Record<string, string> = messages.changelog.items;
      expect(Object.keys(items).sort()).toEqual(keys);
      expect(Object.values(items).every((text) => text.length > 0)).toBe(true);
    }
  });
});
