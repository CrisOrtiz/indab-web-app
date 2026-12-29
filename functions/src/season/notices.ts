import type { BellEntry, PushDeps, PushLang } from '../push/send.js';
import { notify } from '../push/send.js';
import { type NoticeKey, holidaysOn } from './dates.js';
import { SEASON_TEXTS } from './texts.js';

/** Someone who may get the notices: their birth date ('YYYY-MM-DD') and name, when known. */
export interface SeasonUser {
  uid: string;
  birthDate?: string;
  displayName?: string;
}

const firstName = (name: string | undefined) => name?.trim().split(/\s+/)[0] ?? '';

/** The notice of `key` on `date`, in `lang`: the greeting, and a fun fact or a wish. */
export function seasonMessage(key: NoticeKey, date: string, lang: PushLang, name = '') {
  const t = SEASON_TEXTS[lang];
  const title =
    key === 'birthday'
      ? t.greetings.birthday(name)
      : key === 'newYear'
        ? t.greetings.newYear(Number(date.slice(0, 4)))
        : t.greetings[key];
  return {
    title,
    body: t.facts[key],
    // Opening it plays the theme's animation (Cris, 2026-12-29).
    url: '/?celebrate=1',
    tag: `season-${key}`,
  };
}

/**
 * Sends the day's seasonal notices (Cris, 2026-12-29): a greeting with a fun fact on each festive
 * date and a wish on each user's birthday, in the bell and by push, unless they unchecked them.
 * The bell's id names the event, so a second run the same day sends nothing again. Returns how
 * many devices got one.
 */
export async function sendSeasonNotices(
  deps: PushDeps,
  users: SeasonUser[],
  date: string,
): Promise<number> {
  const holidays = holidaysOn(date);
  let sent = 0;
  for (const user of users) {
    const keys: NoticeKey[] = [...holidays];
    if (user.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(user.birthDate)) {
      if (user.birthDate.slice(5) === date.slice(5)) keys.unshift('birthday');
    }
    const name = firstName(user.displayName);
    for (const key of keys) {
      const bell: BellEntry = {
        id: `season_${key}_${date}`,
        type: 'season',
        kind: 'season',
        refId: key,
        title: key === 'birthday' ? name : '',
        detail: date,
      };
      sent += await notify(
        deps,
        user.uid,
        'seasons',
        (lang) => seasonMessage(key, date, lang, name),
        {
          bell,
        },
      );
    }
  }
  return sent;
}
