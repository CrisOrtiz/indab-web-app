/**
 * The indicators the student has on the chart, as the chart draws them over the range
 * (src/app/features/practice/chart-ai-indicators.ts): lines with one value per bar of the range,
 * and marks (zones, levels, labels) with their bars and prices. The model reads them as the
 * student sees them. Anything malformed is dropped, never the question.
 */

export interface ChartIndicator {
  kind: string;
  name: string;
  pane: 'price' | 'own';
  lines: { name: string; values: (number | null)[] }[];
  marks: ChartMark[];
}

export interface ChartMark {
  label: string;
  from: number;
  to?: number;
  price?: number;
  top?: number;
  bottom?: number;
}

/** Indicators the chart can show at once, lines per indicator, marks per indicator. */
export const INDICATORS_MAX = 20;
export const LINES_MAX = 4;
export const MARKS_MAX = 40;

/** Names and labels: words, numbers and the signs indicators use ("BOS/CHoCH 5", "BB 20 2"). */
const TEXT = /^[\p{L}\p{N} .,/()%+:-]{1,60}$/u;

const text = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const clean = value.trim().slice(0, max);
  return TEXT.test(clean) ? clean : null;
};
const finite = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** The request's indicators, cleaned; `rangeBars` is how many bars the range has. */
export function parseIndicators(raw: unknown, rangeBars: number): ChartIndicator[] {
  if (!Array.isArray(raw)) return [];
  const out: ChartIndicator[] = [];
  for (const item of raw.slice(0, INDICATORS_MAX)) {
    const d = (item ?? {}) as Record<string, unknown>;
    const name = text(d['name'], 40);
    const kind = typeof d['kind'] === 'string' && /^[a-z]{1,20}$/.test(d['kind']) ? d['kind'] : '';
    if (!name || !kind) continue;
    const lines = (Array.isArray(d['lines']) ? d['lines'] : [])
      .slice(0, LINES_MAX)
      .map((l) => {
        const line = (l ?? {}) as Record<string, unknown>;
        const values = line['values'];
        const lineName = text(line['name'], 60);
        if (!lineName || !Array.isArray(values) || values.length !== rangeBars) return null;
        return { name: lineName, values: values.map((v) => finite(v) ?? null) };
      })
      .filter((l) => l !== null);
    const marks = (Array.isArray(d['marks']) ? d['marks'] : [])
      .slice(-MARKS_MAX)
      .map((m): ChartMark | null => {
        const mark = (m ?? {}) as Record<string, unknown>;
        const label = text(mark['label'], 60);
        const from = finite(mark['from']);
        if (!label || from === undefined) return null;
        const result: ChartMark = { label, from };
        for (const key of ['to', 'price', 'top', 'bottom'] as const) {
          const value = finite(mark[key]);
          if (value !== undefined) result[key] = value;
        }
        return result;
      })
      .filter((m) => m !== null);
    out.push({ kind, name, pane: d['pane'] === 'own' ? 'own' : 'price', lines, marks });
  }
  return out;
}

/** One mark in words: "Bullish fair value gap from <time> to <time>, zone 2001.50 to 2003.10". */
export function describeMark(
  mark: ChartMark,
  price: (n: number) => string,
  when: (seconds: number) => string,
): string {
  const span =
    mark.to !== undefined && mark.to !== mark.from
      ? `from ${when(mark.from)} to ${when(mark.to)}`
      : `at ${when(mark.from)}`;
  const level =
    mark.top !== undefined && mark.bottom !== undefined
      ? `, zone ${price(mark.bottom)} to ${price(mark.top)}`
      : mark.price !== undefined
        ? `, price ${price(mark.price)}`
        : '';
  return `${mark.label} ${span}${level}`;
}
