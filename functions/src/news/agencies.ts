import { Period, SeriesRef } from './figures.js';
import { AgencyData } from './fill.js';

type Fetch = typeof fetch;

const BLS_URL = 'https://api.bls.gov/publicAPI/v2/timeseries/data/';
const BEA_URL = 'https://apps.bea.gov/api/data';

interface BlsResponse {
  status?: string;
  message?: string[];
  Results?: {
    series?: { seriesID: string; data?: { year: string; period: string; value: string }[] }[];
  };
}

interface BeaResponse {
  BEAAPI?: {
    Results?: {
      Data?: { LineDescription?: string; TimePeriod?: string; DataValue?: string }[];
      Error?: unknown;
    };
    Error?: unknown;
  };
}

/** "1,234.5" -> 1234.5; null for blanks and marks such as "(NA)" or "-". */
export function parseNumber(text: string | undefined): number | null {
  if (text === undefined) return null;
  const n = Number(text.replace(/,/g, '').trim());
  return text.trim() !== '' && Number.isFinite(n) ? n : null;
}

/** BLS "M11" of 2026 -> "2026-11" (annual averages "M13" are skipped). */
export function blsPeriod(year: string, period: string): Period | null {
  const month = /^M(0[1-9]|1[0-2])$/.exec(period);
  return month ? `${year}-${month[1]}` : null;
}

/** BEA "2026Q3" -> "2026-Q3", "2026M11" -> "2026-11". */
export function beaPeriod(text: string): Period | null {
  const quarter = /^(\d{4})Q([1-4])$/.exec(text);
  if (quarter) return `${quarter[1]}-Q${quarter[2]}`;
  const month = /^(\d{4})M(0[1-9]|1[0-2])$/.exec(text);
  return month ? `${month[1]}-${month[2]}` : null;
}

/**
 * The BLS Public Data API (v2, free key) and the BEA Data API (free UserID). Keys come from
 * Secret Manager; `fetchFn` is swapped in tests.
 */
export class LiveAgencyData implements AgencyData {
  constructor(
    private readonly keys: () => { bls: string; bea: string },
    private readonly fetchFn: Fetch = fetch,
  ) {}

  values(ref: SeriesRef, years: readonly number[]): Promise<ReadonlyMap<Period, number>> {
    return ref.agency === 'BLS' ? this.bls(ref.id, years) : this.bea(ref, years);
  }

  private async bls(id: string, years: readonly number[]): Promise<ReadonlyMap<Period, number>> {
    const res = await this.fetchFn(BLS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seriesid: [id],
        startyear: String(Math.min(...years)),
        endyear: String(Math.max(...years)),
        registrationkey: this.keys().bls,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`BLS answered ${res.status}`);
    const body = (await res.json()) as BlsResponse;
    if (body.status !== 'REQUEST_SUCCEEDED') {
      throw new Error(`BLS: ${body.status ?? 'no status'} ${(body.message ?? []).join(' ')}`);
    }
    const values = new Map<Period, number>();
    for (const row of body.Results?.series?.find((s) => s.seriesID === id)?.data ?? []) {
      const period = blsPeriod(row.year, row.period);
      const value = parseNumber(row.value);
      if (period && value !== null) values.set(period, value);
    }
    return values;
  }

  private async bea(
    ref: Extract<SeriesRef, { agency: 'BEA' }>,
    years: readonly number[],
  ): Promise<ReadonlyMap<Period, number>> {
    const query = new URLSearchParams({
      UserID: this.keys().bea,
      method: 'GetData',
      datasetname: 'NIPA',
      TableName: ref.table,
      Frequency: ref.frequency,
      Year: years.join(','),
      ResultFormat: 'JSON',
    });
    const res = await this.fetchFn(`${BEA_URL}?${query}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`BEA answered ${res.status}`);
    const body = (await res.json()) as BeaResponse;
    const results = body.BEAAPI?.Results;
    if (!results?.Data) {
      throw new Error(`BEA: ${JSON.stringify(results?.Error ?? body.BEAAPI?.Error ?? 'no data')}`);
    }
    const values = new Map<Period, number>();
    for (const row of results.Data) {
      if (!ref.line.test(row.LineDescription ?? '')) continue;
      const period = beaPeriod(row.TimePeriod ?? '');
      const value = parseNumber(row.DataValue);
      // A table can repeat a description (e.g. sub-lines); the first line wins.
      if (period && value !== null && !values.has(period)) values.set(period, value);
    }
    return values;
  }
}
