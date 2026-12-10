import { describe, expect, it, vi } from 'vitest';
import { LiveAgencyData, beaPeriod, blsPeriod, parseNumber } from './agencies.js';

const json = (body: unknown) =>
  ({ ok: true, status: 200, json: async () => body }) as unknown as Response;

describe('agency APIs', () => {
  it('parses numbers and periods', () => {
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('(NA)')).toBeNull();
    expect(parseNumber('')).toBeNull();
    expect(blsPeriod('2026', 'M11')).toBe('2026-11');
    expect(blsPeriod('2026', 'M13')).toBeNull();
    expect(beaPeriod('2026Q3')).toBe('2026-Q3');
    expect(beaPeriod('2026M02')).toBe('2026-02');
  });

  it('reads a BLS series with the key', async () => {
    const fetchFn = vi.fn(async () =>
      json({
        status: 'REQUEST_SUCCEEDED',
        Results: {
          series: [
            {
              seriesID: 'LNS14000000',
              data: [
                { year: '2026', period: 'M11', value: '4.3' },
                { year: '2026', period: 'M10', value: '-' },
              ],
            },
          ],
        },
      }),
    );
    const api = new LiveAgencyData(() => ({ bls: 'k1', bea: 'k2' }), fetchFn as typeof fetch);
    const values = await api.values({ agency: 'BLS', id: 'LNS14000000' }, [2025, 2026]);
    expect([...values]).toEqual([['2026-11', 4.3]]);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.bls.gov/publicAPI/v2/timeseries/data/');
    expect(JSON.parse(init.body as string)).toEqual({
      seriesid: ['LNS14000000'],
      startyear: '2025',
      endyear: '2026',
      registrationkey: 'k1',
    });
  });

  it('refuses a failed BLS answer', async () => {
    const api = new LiveAgencyData(() => ({ bls: 'k1', bea: 'k2' }), (async () =>
      json({ status: 'REQUEST_NOT_PROCESSED', message: ['Daily limit'] })) as typeof fetch);
    await expect(api.values({ agency: 'BLS', id: 'X' }, [2026])).rejects.toThrow('Daily limit');
  });

  it('reads the matching line of a BEA NIPA table', async () => {
    const fetchFn = vi.fn(async () =>
      json({
        BEAAPI: {
          Results: {
            Data: [
              {
                LineDescription: 'Personal consumption expenditures (PCE)',
                TimePeriod: '2026M10',
                DataValue: '0.2',
              },
              {
                LineDescription: 'PCE excluding food and energy',
                TimePeriod: '2026M10',
                DataValue: '0.3',
              },
              {
                LineDescription: 'PCE excluding food and energy',
                TimePeriod: '2026M09',
                DataValue: '0.2',
              },
            ],
          },
        },
      }),
    );
    const api = new LiveAgencyData(() => ({ bls: 'k1', bea: 'k2' }), fetchFn as typeof fetch);
    const values = await api.values(
      { agency: 'BEA', table: 'T20807', frequency: 'M', line: /excluding food and energy/i },
      [2025, 2026],
    );
    expect(Object.fromEntries(values)).toEqual({ '2026-10': 0.3, '2026-09': 0.2 });
    const url = new URL(fetchFn.mock.calls[0][0] as unknown as string);
    expect(url.searchParams.get('UserID')).toBe('k2');
    expect(url.searchParams.get('TableName')).toBe('T20807');
    expect(url.searchParams.get('Year')).toBe('2025,2026');
  });
});
