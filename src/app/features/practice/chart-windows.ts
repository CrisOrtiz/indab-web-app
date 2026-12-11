/**
 * Helpers of the chart's indicators and drawings windows (Cris, 2026-12-11): search that
 * ignores case and accents, and favourites kept as an ordered list of ids.
 */

/** Lower case without accents, so "fibo" finds "Fibonacci" and "indice" finds "Índice". */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

/** Whether every word of `query` is in one of `texts`; an empty query matches all. */
export function matchesQuery(query: string, ...texts: string[]): boolean {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = texts.map(foldText).join(' ');
  return words.every((word) => haystack.includes(word));
}

/** The list with `id` added at its end, or taken out if it was there. */
export function toggleFavorite<T extends string>(list: readonly T[], id: T): T[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

/** Only the ids `known` holds, once each, in the order given (a safe saved list). */
export function knownFavorites<T extends string>(saved: unknown, known: readonly T[]): T[] {
  if (!Array.isArray(saved)) return [];
  const out: T[] = [];
  for (const id of saved) {
    if (known.includes(id as T) && !out.includes(id as T)) out.push(id as T);
  }
  return out;
}
