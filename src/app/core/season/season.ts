/**
 * Seasonal themes (Cris, 2026-12-29): small decorations that switch themselves on and off by date,
 * in the user's time zone (La Paz by default). A season is a range of 'MM-DD' days, both included;
 * a range may wrap the new year ('12-27' to '01-02'). Add a season here and style it under
 * `html[data-season='<key>']`; the inline script in `src/index.html` repeats these dates so the
 * loader shown before the app starts is decorated too (keep the two in step).
 */
export const SEASONS = [{ key: 'newYear', from: '12-27', to: '01-02' }] as const;

export type SeasonKey = (typeof SEASONS)[number]['key'];

/** `?season=<key>` (or `off`) previews a season in this tab before its dates (kept per tab). */
export const SEASON_PREVIEW_KEY = 'indab.seasonPreview';

export const isSeason = (value: unknown): value is SeasonKey =>
  SEASONS.some((season) => season.key === value);

/** The season of `date` ('YYYY-MM-DD'), or null. */
export function seasonOn(date: string): SeasonKey | null {
  const day = date.slice(5, 10);
  for (const season of SEASONS) {
    const inside =
      season.from <= season.to
        ? day >= season.from && day <= season.to
        : day >= season.from || day <= season.to;
    if (inside) {
      return season.key;
    }
  }
  return null;
}

/** The year a New Year season greets: next year in December, this one in January. */
export function greetedYear(date: string): number {
  const year = Number(date.slice(0, 4));
  return date.slice(5, 7) === '12' ? year + 1 : year;
}
