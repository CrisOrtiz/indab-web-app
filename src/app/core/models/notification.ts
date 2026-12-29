import { Timestamp } from 'firebase/firestore';

/** What a note or a notification is about. */
export type WorkKind = 'practice' | 'evaluation' | 'exam';

/** Student activity a trainer or admin can choose to hear of. */
export type ActivityType = 'practiceFinished' | 'evaluationFinished' | 'examSubmitted';

/**
 * `note`: a mentor left a note on the student's work. `assigned` / `results`: an evaluation or
 * form was given to the student / its results were published. The activity types go to the
 * trainers and admins who follow the student.
 */
export type NotificationType = 'note' | 'assigned' | 'results' | ActivityType | AlertType;

/**
 * Written by the server for the owner (Cris, 2026-12-15): an Operar price alert was reached, or a
 * funded account reached its profit target or the month's goal, or passed the daily loss or the
 * maximum drawdown, or the superadmin's INDAB Bot stopped beating (`copierDown`, the bell's Operar
 * checkbox). The profile's notification checkboxes turn them off.
 */
export type AlertType =
  | 'priceAlert'
  | 'fundingTarget'
  | 'fundingMonth'
  | 'fundingDailyLoss'
  | 'fundingDrawdown'
  | 'copierDown'
  | 'season';

/**
 * `trade` for the price alerts of Operar, `funding` for the funded accounts, `season` for the
 * greeting of a festive date or the birthday (`refId` the theme's key, `title` the first name on
 * the birthday, `detail` the date), sent at midnight in La Paz (Cris, 2026-12-29).
 */
export type AlertKind = 'trade' | 'funding' | 'season';

export const ACTIVITY_TYPES: readonly ActivityType[] = [
  'practiceFinished',
  'evaluationFinished',
  'examSubmitted',
];

/** What a trainer or admin can follow: a student, a mentorship, an evaluation, a form, or 'all'. */
export type FollowKind = 'student' | 'mentorship' | 'evaluation' | 'exam' | 'all';

/**
 * Stored at `users/{uid}/notifications/{type}_{refId}` (`note_{noteId}` for notes), written by
 * whoever caused it: there is no server, so the rules check each event happened and that the
 * sender may tell the owner. The id names the event, so it is sent once.
 */
export interface AppNotification {
  id: string;
  type: NotificationType;
  kind: WorkKind | AlertKind;
  /**
   * The practice session or form attempt (notes, activity), or the evaluation or form
   * (`assigned`, `results`), or the price alert or funded account (alerts).
   */
  refId: string;
  /** The evaluation or form it belongs to; null for free practice. */
  contextId: string | null;
  /** Notes only: the note's id. */
  noteId?: string;
  /**
   * The evaluation's or form's title (Firestore content, not translated); empty for practice. The
   * symbol or the funded account's name for alerts.
   */
  title: string;
  /** Alerts only: the price reached, or what the account showed (a balance, a month, a day). */
  detail?: string;
  actorId: string;
  actorName: string;
  /** The student it is about. */
  studentId: string;
  /** Activity only: the subject the owner follows that let it through. */
  followKind?: FollowKind;
  followId?: string;
  read: boolean;
  createdAt: Timestamp | null;
}

/**
 * Stored at `users/{uid}/settings/notifications` for trainers and admins: what they follow and
 * which activity they hear of. Missing means nothing is followed, so nobody gets activity
 * notifications they did not ask for. The follower documents
 * (`follows/{kind}/subjects/{id}/followers/{uid}`) mirror it so students can find whom to tell.
 */
export interface NotificationSettings {
  types: ActivityType[];
  /** Every student. */
  all: boolean;
  studentIds: string[];
  mentorshipIds: string[];
  evaluationIds: string[];
  examIds: string[];
}

/** Most ids per list in the settings (mirrors `firestore.rules`). */
export const MAX_FOLLOWS = 100;

export const DEFAULT_SETTINGS: NotificationSettings = {
  types: [...ACTIVITY_TYPES],
  all: false,
  studentIds: [],
  mentorshipIds: [],
  evaluationIds: [],
  examIds: [],
};

/** Each followed subject as `kind/id`, the path of its follower list. */
export function followedSubjects(settings: NotificationSettings): string[] {
  return [
    ...(settings.all ? ['all/all'] : []),
    ...settings.studentIds.map((id) => `student/${id}`),
    ...settings.mentorshipIds.map((id) => `mentorship/${id}`),
    ...settings.evaluationIds.map((id) => `evaluation/${id}`),
    ...settings.examIds.map((id) => `exam/${id}`),
  ];
}

/** The id of the notification for an event, the same for every recipient. */
export function notificationId(type: NotificationType, refId: string): string {
  return `${type}_${refId}`;
}

/** Where a notification leads: the student's work, or the staff page to review it. */
export function notificationLink(
  n: Pick<AppNotification, 'type' | 'kind' | 'refId' | 'contextId'> &
    Partial<Pick<AppNotification, 'studentId'>>,
): { path: string; query?: Record<string, string> } {
  switch (n.type) {
    case 'priceAlert':
      return { path: '/academy/trade' };
    case 'copierDown':
      return { path: '/tools/bot' };
    case 'season':
      // Opening it plays the theme's animation (Cris, 2026-12-29).
      return { path: '/', query: { celebrate: '1' } };
    case 'fundingTarget':
    case 'fundingMonth':
    case 'fundingDailyLoss':
    case 'fundingDrawdown':
      return { path: `/academy/funding/${n.studentId}/${n.refId}` };
    case 'note':
      return n.kind === 'exam'
        ? { path: `/academy/exams/${n.contextId}` }
        : { path: `/academy/practice/sessions/${n.refId}` };
    case 'assigned':
      return n.kind === 'exam'
        ? { path: `/academy/exams/${n.refId}` }
        : { path: '/academy/practice' };
    case 'results':
      return n.kind === 'exam'
        ? { path: `/academy/exams/${n.refId}` }
        : { path: '/academy/ranking' };
    case 'examSubmitted':
      return { path: `/admin/forms/${n.contextId}`, query: { submission: n.refId } };
    default:
      return { path: `/academy/practice/sessions/${n.refId}` };
  }
}
