/**
 * Seasonal themes (Cris, 2026-12-29): decorations that switch themselves on and off by date, in
 * the user's time zone (La Paz by default). No switch in the superadmin panel: dates only.
 * Their art lives in `shared/season/season-art.ts` and their greetings in `season.greetings` of
 * the message files.
 */
export const SEASON_KEYS = [
  'birthday',
  'newYear',
  'alasitas',
  'carnival',
  'chineseNewYear',
  'oruro',
  'valentine',
  'womensDay',
  'fathersDay',
  'easter',
  'childrensDay',
  'tarija',
  'laborDay',
  'bitcoinPizza',
  'wallStreet',
  'chuquisaca',
  'mothersDay',
  'teachersDay',
  'july4',
  'laPaz',
  'bolivia',
  'flagDay',
  'brazil',
  'cochabamba',
  'spring',
  'santaCruz',
  'bolivianWomen',
  'halloween',
  'potosi',
  'beni',
  'mensDay',
  'fibonacci',
  'thanksgiving',
  'christmas',
] as const;

export type SeasonKey = (typeof SEASON_KEYS)[number];

/** `?season=<key>` (or `off`) previews a season in this tab before its dates (kept per tab). */
export const SEASON_PREVIEW_KEY = 'indab.seasonPreview';

export const isSeason = (value: unknown): value is SeasonKey =>
  SEASON_KEYS.includes(value as SeasonKey);

/** A season's days in `year`, as 'YYYY-MM-DD' (from and to included), or null that year. */
type Rule = (year: number) => { from: string; to: string } | null;

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const day = (year: number, monthDay: string) => `${year}-${monthDay}`;
const shift = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return ymd(d);
};

/** Easter Sunday of `year` (Gregorian, anonymous algorithm). */
export function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const date = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(date)}`;
}

/** The fourth Thursday of November (US Thanksgiving). */
export function thanksgiving(year: number): string {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  return day(year, `11-${pad(1 + ((4 - first + 7) % 7) + 21)}`);
}

/** Chinese New Year's day; it follows the lunar calendar, so it is a table (add years here). */
export const CHINESE_NEW_YEAR: Record<number, string> = {
  2027: '02-06',
  2028: '01-26',
  2029: '02-13',
  2030: '02-03',
  2031: '01-23',
  2032: '02-11',
  2033: '01-31',
  2034: '02-19',
  2035: '02-08',
  2036: '01-28',
};

const on =
  (monthDay: string): Rule =>
  (year) => ({
    from: day(year, monthDay),
    to: day(year, monthDay),
  });
const range =
  (from: string, to: string): Rule =>
  (year) => ({
    from: day(year, from),
    to: day(year, to),
  });

/**
 * Dates of each season (Cris's list, 2026-12-29). Carnival starts two days before its Saturday
 * (Easter - 50) and runs to Shrove Tuesday. The New Year wraps two years, so it is checked
 * separately in `seasonOn`. The birthday comes from the user's profile.
 */
export const RULES: Record<Exclude<SeasonKey, 'birthday' | 'newYear'>, Rule> = {
  alasitas: on('01-24'),
  carnival: (year) => {
    const sunday = easter(year);
    return { from: shift(sunday, -52), to: shift(sunday, -47) };
  },
  chineseNewYear: (year) => (CHINESE_NEW_YEAR[year] ? on(CHINESE_NEW_YEAR[year])(year) : null),
  oruro: on('02-10'),
  valentine: on('02-14'),
  womensDay: on('03-08'),
  fathersDay: on('03-19'),
  easter: (year) => ({ from: easter(year), to: easter(year) }),
  childrensDay: on('04-12'),
  tarija: on('04-15'),
  laborDay: on('05-01'),
  wallStreet: on('05-17'),
  bitcoinPizza: on('05-22'),
  chuquisaca: on('05-25'),
  mothersDay: on('05-27'),
  teachersDay: on('06-06'),
  july4: on('07-04'),
  laPaz: on('07-16'),
  bolivia: range('08-04', '08-07'),
  flagDay: on('08-17'),
  brazil: on('09-07'),
  cochabamba: on('09-14'),
  spring: on('09-21'),
  santaCruz: on('09-24'),
  bolivianWomen: on('10-11'),
  halloween: on('10-31'),
  potosi: on('11-10'),
  beni: on('11-18'),
  mensDay: on('11-19'),
  fibonacci: on('11-23'),
  thanksgiving: (year) => ({ from: thanksgiving(year), to: thanksgiving(year) }),
  christmas: range('12-15', '12-26'),
};

/** New Year: 27 December to 2 January (Cris, 2026-12-29). */
const isNewYear = (date: string) => date.slice(5) >= '12-27' || date.slice(5) <= '01-02';

/**
 * The seasons of `date` ('YYYY-MM-DD'), main one first, at most two; they are shown together
 * (Cris, 2026-12-29). `birthDate` ('YYYY-MM-DD') is the user's, when known. The user's birthday
 * leads, then a one-day date before a longer one it falls in (Chinese New Year in Carnival).
 */
export function seasonsOn(date: string, birthDate?: string | null): SeasonKey[] {
  const year = Number(date.slice(0, 4));
  const single: SeasonKey[] = [];
  const long: SeasonKey[] = isNewYear(date) ? ['newYear'] : [];
  for (const [key, rule] of Object.entries(RULES) as [SeasonKey, Rule][]) {
    const days = rule(year);
    if (days && date >= days.from && date <= days.to) {
      (days.from === days.to ? single : long).push(key);
    }
  }
  const birthday: SeasonKey[] =
    birthDate && birthDate.slice(5) === date.slice(5) ? ['birthday'] : [];
  return [...birthday, ...single, ...long].slice(0, 2);
}

/** The main season of `date`, or null (see `seasonsOn`). */
export const seasonOn = (date: string, birthDate?: string | null): SeasonKey | null =>
  seasonsOn(date, birthDate)[0] ?? null;

/** The year a New Year season greets: next year in December, this one in January. */
export function greetedYear(date: string): number {
  const year = Number(date.slice(0, 4));
  return date.slice(5, 7) === '12' ? year + 1 : year;
}

/** A season's greeting split for the animation's gold letters: "FELIZ" over "2027". */
export interface SeasonTitle {
  kicker: string;
  main: string;
  /** A second, smaller line ("y Pando"), or ''. */
  sub: string;
}
