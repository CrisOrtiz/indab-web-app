import { describe, expect, it } from 'vitest';
import { FIGURES, officialKey, periodBefore, referencePeriod } from './figures.js';

const values = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe('news figures', () => {
  it('steps months and quarters back across years', () => {
    expect(periodBefore('2027-01')).toBe('2026-12');
    expect(periodBefore('2026-11', 2)).toBe('2026-09');
    expect(periodBefore('2027-Q1')).toBe('2026-Q4');
    expect(periodBefore('2026-Q3')).toBe('2026-Q2');
  });

  it('knows which period each release reports', () => {
    expect(referencePeriod(FIGURES['nfp'], '2027-01-08')).toBe('2026-12');
    expect(referencePeriod(FIGURES['cpi'], '2026-12-10')).toBe('2026-11');
    expect(referencePeriod(FIGURES['jolts'], '2027-01-05')).toBe('2026-11');
    expect(referencePeriod(FIGURES['gdp-advance'], '2027-01-28')).toBe('2026-Q4');
    expect(referencePeriod(FIGURES['gdp-advance'], '2027-04-29')).toBe('2027-Q1');
    expect(referencePeriod(FIGURES['pce'], '2027-12-22')).toBe('2027-11');
  });

  it('works out the figures as calendars show them', () => {
    expect(
      FIGURES['nfp'].figure(values({ '2026-10': 159_500, '2026-11': 159_619.4 }), '2026-11'),
    ).toBe('119K');
    expect(
      FIGURES['nfp'].figure(values({ '2026-10': 159_500, '2026-11': 159_480 }), '2026-11'),
    ).toBe('-20K');
    expect(FIGURES['unemployment'].figure(values({ '2026-11': 4.3 }), '2026-11')).toBe('4.3%');
    expect(FIGURES['cpi'].figure(values({ '2026-10': 320, '2026-11': 320.96 }), '2026-11')).toBe(
      '0.3%',
    );
    expect(FIGURES['ppi'].figure(values({ '2026-10': 150, '2026-11': 149.85 }), '2026-11')).toBe(
      '-0.1%',
    );
    expect(FIGURES['ppi'].figure(values({ '2026-10': 150, '2026-11': 150.01 }), '2026-11')).toBe(
      '0.0%',
    );
    expect(FIGURES['jolts'].figure(values({ '2026-10': 7_670 }), '2026-10')).toBe('7.67M');
    expect(FIGURES['gdp-advance'].figure(values({ '2026-Q4': 2.14 }), '2026-Q4')).toBe('2.1%');
    // Missing periods mean "not published yet".
    expect(FIGURES['cpi'].figure(values({ '2026-10': 320 }), '2026-11')).toBeNull();
  });

  it('reads official calendar ids', () => {
    expect(officialKey('official-gdp-advance-2027-01-28')).toEqual({
      key: 'gdp-advance',
      date: '2027-01-28',
    });
    expect(officialKey('abc123')).toBeNull();
  });
});
