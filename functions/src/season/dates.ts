/**
 * The days a seasonal notice goes out (Cris, 2026-12-29): each festive date of the app's themes,
 * at midnight in La Paz, and the user's birthday. A date that lasts several days is told on its
 * main day. The dates are the same as `src/app/core/season/season.ts` (the functions package
 * cannot import the app): keep both in step.
 */
export const HOLIDAY_KEYS = [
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

export type HolidayKey = (typeof HOLIDAY_KEYS)[number];
export type NoticeKey = HolidayKey | 'birthday';

const pad = (n: number) => String(n).padStart(2, '0');

const shift = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/** Easter Sunday (anonymous Gregorian algorithm). */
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
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** The fourth Thursday of November. */
export function thanksgiving(year: number): string {
  const first = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  return `${year}-11-${pad(1 + ((4 - first + 7) % 7) + 21)}`;
}

/** Chinese New Year, from the published tables. */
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

/** The day each date is told, 'MM-DD', or the full date for the movable ones. */
function noticeDay(key: HolidayKey, year: number): string | null {
  switch (key) {
    case 'newYear':
      return `${year}-01-01`;
    case 'carnival':
      return shift(easter(year), -50); // its Saturday
    case 'easter':
      return easter(year);
    case 'thanksgiving':
      return thanksgiving(year);
    case 'chineseNewYear':
      return CHINESE_NEW_YEAR[year] ? `${year}-${CHINESE_NEW_YEAR[year]}` : null;
  }
  const fixed: Record<string, string> = {
    alasitas: '01-24',
    oruro: '02-10',
    valentine: '02-14',
    womensDay: '03-08',
    fathersDay: '03-19',
    childrensDay: '04-12',
    tarija: '04-15',
    laborDay: '05-01',
    wallStreet: '05-17',
    bitcoinPizza: '05-22',
    chuquisaca: '05-25',
    mothersDay: '05-27',
    teachersDay: '06-06',
    july4: '07-04',
    laPaz: '07-16',
    bolivia: '08-06',
    flagDay: '08-17',
    brazil: '09-07',
    cochabamba: '09-14',
    spring: '09-21',
    santaCruz: '09-24',
    bolivianWomen: '10-11',
    halloween: '10-31',
    potosi: '11-10',
    beni: '11-18',
    mensDay: '11-19',
    fibonacci: '11-23',
    christmas: '12-25',
  };
  return `${year}-${fixed[key]}`;
}

/** The festive dates told on `date` ('YYYY-MM-DD'). */
export function holidaysOn(date: string): HolidayKey[] {
  const year = Number(date.slice(0, 4));
  return HOLIDAY_KEYS.filter((key) => noticeDay(key, year) === date);
}

/** Today in La Paz, 'YYYY-MM-DD', and whether it is the first minutes after its midnight. */
export const NOTICE_ZONE = 'America/La_Paz';

export function laPaz(now: number): { date: string; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: NOTICE_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
  };
}

/**
 * The notices go out in the first minutes after midnight in La Paz. The every-minute job runs
 * them on three minutes, so one missed run still sends; the bell's event id keeps it to once.
 */
export function seasonDue(now: number): boolean {
  const { hour, minute } = laPaz(now);
  return hour === 0 && minute < 3;
}
