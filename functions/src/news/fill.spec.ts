import { describe, expect, it, vi } from 'vitest';
import { Period, SeriesRef } from './figures.js';
import { AgencyData, NewsStore, PendingNews, fillActuals } from './fill.js';

const at = (iso: string) => Date.parse(iso) / 1000;
const NOW = Date.parse('2026-12-10T14:00:00Z');

function store(pending: PendingNews[]) {
  const writes: { id: string; figures: object; source: string }[] = [];
  const s: NewsStore = {
    pending: vi.fn(async (from: number, to: number) =>
      pending.filter((n) => n.time >= from && n.time <= to),
    ),
    write: vi.fn(async (id, figures, source) => {
      writes.push({ id, figures, source });
    }),
  };
  return { s, writes };
}

function data(series: Record<string, Record<string, number>>) {
  const d: AgencyData = {
    values: vi.fn(async (ref: SeriesRef) => {
      const key = ref.agency === 'BLS' ? ref.id : ref.table;
      return new Map<Period, number>(Object.entries(series[key] ?? {}));
    }),
  };
  return d;
}

const cpi: PendingNews = {
  id: 'official-cpi-2026-12-10',
  time: at('2026-12-10T13:30:00Z'),
  actual: null,
  previous: null,
};

describe('fillActuals', () => {
  it('fills the actual and previous figures once the agency has the period', async () => {
    const { s, writes } = store([cpi]);
    const d = data({ CUSR0000SA0: { '2026-09': 318, '2026-10': 319.59, '2026-11': 320.55 } });
    const result = await fillActuals(s, d, NOW);
    expect(result.filled).toEqual([cpi.id]);
    expect(writes).toEqual([
      { id: cpi.id, figures: { actual: '0.3%', previous: '0.5%' }, source: 'BLS' },
    ]);
    expect(d.values).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'CUSR0000SA0' }),
      [2025, 2026],
    );
  });

  it('waits while the reported period is not out, and keeps typed previous figures', async () => {
    const typed = { ...cpi, previous: '0.4%' };
    const { s, writes } = store([typed]);
    const before = await fillActuals(s, data({ CUSR0000SA0: { '2026-10': 319 } }), NOW);
    expect(before).toEqual({ filled: [], waiting: [cpi.id] });
    await fillActuals(s, data({ CUSR0000SA0: { '2026-10': 319, '2026-11': 320 } }), NOW);
    expect(writes[0].figures).toEqual({ actual: '0.3%' });
  });

  it('skips releases still to come, own entries and releases with no source', async () => {
    const { s, writes } = store([
      { ...cpi, id: 'official-cpi-2026-12-10', time: at('2026-12-10T13:58:00Z') },
      { ...cpi, id: 'powell-speech', time: at('2026-12-09T15:00:00Z') },
      { ...cpi, id: 'official-retail-2026-12-09', time: at('2026-12-09T13:30:00Z') },
    ]);
    const d = data({});
    expect(await fillActuals(s, d, NOW)).toEqual({ filled: [], waiting: [] });
    expect(d.values).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('reads a series once for several entries and survives an agency error', async () => {
    const nfp = { ...cpi, id: 'official-nfp-2026-12-09', time: at('2026-12-09T13:30:00Z') };
    const unemployment = { ...nfp, id: 'official-unemployment-2026-12-09' };
    const gdp = { ...nfp, id: 'official-gdp-advance-2026-12-09' };
    const { s } = store([nfp, unemployment, gdp]);
    const d: AgencyData = {
      values: vi.fn(async (ref: SeriesRef) => {
        if (ref.agency === 'BEA') throw new Error('BEA down');
        return new Map(
          Object.entries(
            ref.id === 'CES0000000001'
              ? { '2026-09': 100, '2026-10': 150, '2026-11': 300 }
              : { '2026-10': 4.4, '2026-11': 4.3 },
          ),
        );
      }),
    };
    const result = await fillActuals(s, d, NOW);
    expect(result.filled).toEqual([nfp.id, unemployment.id]);
    expect(result.waiting).toEqual([gdp.id]);
  });

  it('backfills from a given time, past the usual three days', async () => {
    const old = { ...cpi, id: 'official-cpi-2026-06-10', time: at('2026-06-10T12:30:00Z') };
    const { s, writes } = store([old]);
    const d = data({ CUSR0000SA0: { '2026-04': 300, '2026-05': 303 } });
    expect((await fillActuals(s, d, NOW)).filled).toEqual([]);
    const result = await fillActuals(s, d, NOW, at('2026-05-01T04:00:00Z'));
    expect(result.filled).toEqual([old.id]);
    expect(writes[0].figures).toEqual({ actual: '1.0%' });
  });
});
