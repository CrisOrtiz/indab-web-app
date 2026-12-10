import {
  Agency,
  FIGURES,
  Period,
  SeriesRef,
  officialKey,
  periodBefore,
  referencePeriod,
  seriesKey,
} from './figures.js';

/** How long after a release its figure is still looked for. */
export const LOOK_BACK_SECONDS = 3 * 86_400;
/** Not before a few minutes past the release time. */
export const AFTER_SECONDS = 5 * 60;
/**
 * The oldest release a backfill reads (1 May 2026, New York): before it, BLS and BEA were still
 * catching up after the 2025 US government shutdown, and some releases reported another month
 * than the usual one, so their figures stay typed by hand.
 */
export const BACKFILL_FROM = Date.UTC(2026, 4, 1, 4) / 1000;

/** A calendar entry still waiting for its figure. */
export interface PendingNews {
  id: string;
  time: number;
  actual: string | null;
  previous: string | null;
}

/** The agencies' data: every value of a series in the years asked, by period. */
export interface AgencyData {
  values(ref: SeriesRef, years: readonly number[]): Promise<ReadonlyMap<Period, number>>;
}

/** The calendar entries the job reads and writes. */
export interface NewsStore {
  /** Entries released between `from` and `to` (seconds) with no actual figure. */
  pending(from: number, to: number): Promise<PendingNews[]>;
  /** Writes the figures (only the fields given). */
  write(id: string, figures: { actual: string; previous?: string }, source: Agency): Promise<void>;
}

export interface FillResult {
  filled: string[];
  waiting: string[];
}

/**
 * Fills the actual figure (and the previous one, when nobody typed it) of official releases from
 * the last days, once the agency publishes the reported period. Staff's own figures are never
 * replaced: only entries with no actual figure are read, and `previous` only when empty.
 */
export async function fillActuals(
  store: NewsStore,
  data: AgencyData,
  now: number = Date.now(),
  from?: number,
): Promise<FillResult> {
  const seconds = Math.floor(now / 1000);
  const pending = await store.pending(from ?? seconds - LOOK_BACK_SECONDS, seconds - AFTER_SECONDS);
  const result: FillResult = { filled: [], waiting: [] };
  // Each series is read once per run, however many entries share it.
  const reads = new Map<string, Promise<ReadonlyMap<Period, number>>>();

  for (const news of pending) {
    const official = officialKey(news.id);
    const spec = official ? FIGURES[official.key] : undefined;
    if (!official || !spec || news.actual !== null) continue;
    const period = referencePeriod(spec, official.date);
    const year = Number(official.date.slice(0, 4));
    try {
      const key = seriesKey(spec.series);
      if (!reads.has(key)) reads.set(key, data.values(spec.series, [year - 1, year]));
      const values = await reads.get(key)!;
      const actual = spec.figure(values, period);
      if (actual === null) {
        result.waiting.push(news.id);
        continue;
      }
      const previous = news.previous === null ? spec.figure(values, periodBefore(period)) : null;
      await store.write(
        news.id,
        { actual, ...(previous !== null ? { previous } : {}) },
        spec.series.agency,
      );
      result.filled.push(news.id);
    } catch (error) {
      // Tried again on the next run.
      reads.delete(seriesKey(spec.series));
      console.error('news figure failed', news.id, error instanceof Error ? error.message : error);
      result.waiting.push(news.id);
    }
  }
  return result;
}
