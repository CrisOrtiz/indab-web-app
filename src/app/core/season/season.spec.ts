import {
  CHINESE_NEW_YEAR,
  SEASON_KEYS,
  easter,
  greetedYear,
  seasonOn,
  seasonsOn,
  thanksgiving,
} from './season';

describe('seasons', () => {
  it('computes Easter, Carnival and Thanksgiving by their rules', () => {
    expect(easter(2027)).toBe('2027-03-28');
    expect(easter(2028)).toBe('2028-04-16');
    expect(thanksgiving(2027)).toBe('2027-11-25');
    expect(thanksgiving(2026)).toBe('2026-11-26');
    // Carnival: two days before its Saturday (6 Feb 2027) to Shrove Tuesday.
    expect(seasonOn('2027-02-03')).toBeNull();
    expect(seasonOn('2027-02-04')).toBe('carnival');
    expect(seasonOn('2027-02-09')).toBe('carnival');
    expect(seasonOn('2027-02-10')).toBe('oruro');
  });

  it('runs New Year from 27 December to 2 January and greets the coming year', () => {
    expect(seasonOn('2026-12-26')).toBe('christmas');
    expect(seasonOn('2026-12-27')).toBe('newYear');
    expect(seasonOn('2027-01-02')).toBe('newYear');
    expect(seasonOn('2027-01-03')).toBeNull();
    expect(greetedYear('2026-12-29')).toBe(2027);
    expect(greetedYear('2027-01-01')).toBe(2027);
  });

  it('lets a one-day date win over a longer one, and the birthday over all', () => {
    // Chinese New Year 2027 falls inside Carnival.
    expect(CHINESE_NEW_YEAR[2027]).toBe('02-06');
    expect(seasonOn('2027-02-06')).toBe('chineseNewYear');
    expect(seasonOn('2027-08-05')).toBe('bolivia');
    expect(seasonOn('2027-02-14', '1990-02-14')).toBe('birthday');
    // Both show together (Cris, 2026-12-29), the birthday first.
    expect(seasonsOn('2027-02-14', '1990-02-14')).toEqual(['birthday', 'valentine']);
    expect(seasonsOn('2027-02-06')).toEqual(['chineseNewYear', 'carnival']);
    expect(seasonsOn('2027-06-15', '1990-06-15')).toEqual(['birthday']);
    expect(seasonOn('2027-09-24')).toBe('santaCruz');
    expect(seasonOn('2027-06-15')).toBeNull();
  });

  it('has every season on some day of 2027 or as the birthday', () => {
    const seen = new Set<string>(['birthday']);
    for (let t = Date.UTC(2027, 0, 1); t < Date.UTC(2028, 0, 1); t += 86_400_000) {
      const key = seasonOn(new Date(t).toISOString().slice(0, 10));
      if (key) seen.add(key);
    }
    expect([...seen].sort()).toEqual([...SEASON_KEYS].sort());
  });
});
