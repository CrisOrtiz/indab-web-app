/**
 * The published figure of the official releases that INDAB's calendar loads (see
 * src/app/features/admin/news/official-schedule.ts), read from the agencies' own free APIs: BLS
 * (jobs, prices) and BEA (GDP, PCE). Their data are US government works (public domain). FRED is
 * not used: its terms forbid storing its content. Forecasts have no free licensed source, so
 * staff keep typing them, as well as the figures of releases not listed here (retail sales,
 * jobless claims, Fed decisions, GDP revisions).
 */

/** Where a figure comes from. */
export type Agency = 'BLS' | 'BEA';

/** A month ("2026-11") or a quarter ("2026-Q3"), as the agencies date their data. */
export type Period = string;

/** A BLS series, or a line of a BEA NIPA table. */
export type SeriesRef =
  | { agency: 'BLS'; id: string }
  | { agency: 'BEA'; table: string; frequency: 'M' | 'Q'; line: RegExp };

export interface FigureSpec {
  series: SeriesRef;
  /** Months between the reference month and the release month (monthly data). */
  lag: number;
  /** Quarterly data: the release reports the quarter before its own. */
  quarterly?: boolean;
  /** The figure for `period`, or null while a period it needs is missing. */
  figure(values: ReadonlyMap<Period, number>, period: Period): string | null;
}

/** Steps a month or quarter period back by `n`. */
export function periodBefore(period: Period, n = 1): Period {
  const quarter = /^(\d{4})-Q([1-4])$/.exec(period);
  if (quarter) {
    const index = Number(quarter[1]) * 4 + Number(quarter[2]) - 1 - n;
    return `${Math.floor(index / 4)}-Q${(index % 4) + 1}`;
  }
  const [year, month] = period.split('-').map(Number);
  const index = year * 12 + month - 1 - n;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** The period a release on `date` (YYYY-MM-DD) reports. */
export function referencePeriod(spec: FigureSpec, date: string): Period {
  const [year, month] = date.split('-').map(Number);
  if (spec.quarterly) {
    return periodBefore(`${year}-Q${Math.ceil(month / 3)}`);
  }
  return periodBefore(`${year}-${String(month).padStart(2, '0')}`, spec.lag);
}

function percent(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  return `${(rounded === 0 ? 0 : rounded).toFixed(1)}%`;
}

/** The value itself, as a percent ("4.3%"). */
function level(values: ReadonlyMap<Period, number>, period: Period): string | null {
  const now = values.get(period);
  return now === undefined ? null : percent(now);
}

/** Change from the month before, in percent ("0.3%"). */
function monthOverMonth(values: ReadonlyMap<Period, number>, period: Period): string | null {
  const now = values.get(period);
  const before = values.get(periodBefore(period));
  return now === undefined || before === undefined || before === 0
    ? null
    : percent(((now - before) / before) * 100);
}

const CORE_PCE: SeriesRef = {
  agency: 'BEA',
  table: 'T20807',
  frequency: 'M',
  line: /excluding food and energy/i,
};

export const FIGURES: Readonly<Record<string, FigureSpec>> = {
  // Non-farm payrolls, thousands of jobs: the month's change ("119K").
  nfp: {
    series: { agency: 'BLS', id: 'CES0000000001' },
    lag: 1,
    figure: (values, period) => {
      const now = values.get(period);
      const before = values.get(periodBefore(period));
      if (now === undefined || before === undefined) return null;
      const change = Math.round(now - before);
      return `${change === 0 ? 0 : change}K`;
    },
  },
  unemployment: { series: { agency: 'BLS', id: 'LNS14000000' }, lag: 1, figure: level },
  cpi: { series: { agency: 'BLS', id: 'CUSR0000SA0' }, lag: 1, figure: monthOverMonth },
  ppi: { series: { agency: 'BLS', id: 'WPSFD4' }, lag: 1, figure: monthOverMonth },
  // Job openings (thousands) in millions: "7.67M".
  jolts: {
    series: { agency: 'BLS', id: 'JTS000000000000000JOL' },
    lag: 2,
    figure: (values, period) => {
      const now = values.get(period);
      return now === undefined ? null : `${(now / 1000).toFixed(2)}M`;
    },
  },
  // Real GDP, change from the quarter before at an annual rate (NIPA table 1.1.1).
  'gdp-advance': {
    series: { agency: 'BEA', table: 'T10101', frequency: 'Q', line: /^Gross domestic product$/i },
    lag: 0,
    quarterly: true,
    figure: level,
  },
  // Core PCE prices, change from the month before (NIPA table 2.8.7, already in percent).
  pce: { series: CORE_PCE, lag: 1, figure: level },
  'pce-jan': { series: CORE_PCE, lag: 1, figure: level },
};

/** A key that names the series, for reading each one once per run. */
export function seriesKey(ref: SeriesRef): string {
  return ref.agency === 'BLS' ? `BLS:${ref.id}` : `BEA:${ref.table}:${ref.frequency}:${ref.line}`;
}

/** The release key and New York date of an official calendar id ("official-cpi-2026-12-10"). */
export function officialKey(id: string): { key: string; date: string } | null {
  const match = /^official-(.+)-(\d{4}-\d{2}-\d{2})$/.exec(id);
  return match ? { key: match[1], date: match[2] } : null;
}
