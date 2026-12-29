/**
 * What the user is told about, each a checkbox of the profile's notifications section (Cris,
 * 2026-12-15). The price alerts of "Operar" and a funded account reaching a goal or passing a limit
 * also leave the bell when unchecked; how a funded account's day closed is push only. The rest are
 * the bell's other entries, whose checkbox is for push only: a mentor's note, a new evaluation or
 * form, results, and (for trainers and admins) a student's activity they follow. `seasons`: a
 * greeting on each festive date and the birthday (Cris, 2026-12-29), which also leaves the bell.
 */
export type PushTopic =
  | 'trade'
  | 'fundingGoals'
  | 'fundingDaily'
  | 'note'
  | 'assigned'
  | 'results'
  | 'practiceFinished'
  | 'evaluationFinished'
  | 'examSubmitted'
  | 'seasons';

export const PUSH_TOPICS: readonly PushTopic[] = [
  'trade',
  'fundingGoals',
  'fundingDaily',
  'note',
  'assigned',
  'results',
  'practiceFinished',
  'evaluationFinished',
  'examSubmitted',
  'seasons',
];

/** The kinds a student gets in the bell, and those of a student's activity for staff. */
export const STUDENT_PUSH_TOPICS: readonly PushTopic[] = ['note', 'assigned', 'results'];
export const STAFF_PUSH_TOPICS: readonly PushTopic[] = [
  'practiceFinished',
  'evaluationFinished',
  'examSubmitted',
];

/**
 * Stored at `users/{uid}/settings/push`. `enabled`: push on or off in general; turned off, the
 * checkboxes are hidden and nothing goes out, but they keep their marks for when it is turned on
 * again. Missing means checked, and push off until the user turns it on (the browser asks them).
 */
export type PushSettings = Record<PushTopic, boolean> & { enabled: boolean };

export const DEFAULT_PUSH_SETTINGS: PushSettings = {
  enabled: false,
  ...(Object.fromEntries(PUSH_TOPICS.map((topic) => [topic, true])) as Record<PushTopic, boolean>),
};

/**
 * Push on this device: the browser can't (on iPhone, until INDAB is added to the home screen),
 * the user blocked INDAB's notifications in the browser, it is off, or it is on.
 */
export type PushState = 'unsupported' | 'blocked' | 'off' | 'on';

/**
 * Stored at `users/{uid}/pushTokens/{token}`: one per device that has push on, with the language
 * its notifications are written in (the site's language is kept on the device only).
 */
export interface PushToken {
  token: string;
  lang: 'es' | 'en' | 'pt';
}

/** Where a tapped notification leads: a page of the site, never another site. */
export function pushPath(url: unknown): string {
  return typeof url === 'string' && /^\/(?![/\\])/.test(url) && url.length <= 300 ? url : '/';
}
