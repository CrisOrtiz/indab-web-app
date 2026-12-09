import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { assertFunding } from './broker/service.js';
import { AdminStore } from './broker/store.js';
import { SECURE_CALLABLE } from './options.js';

/** A mentor or admin a student can share a funded account with. */
export interface MentorChoice {
  uid: string;
  name: string;
  role: 'trainer' | 'admin';
  /** A mentor of one of the student's mentorships. */
  mine: boolean;
}

interface StaffProfile {
  uid: string;
  displayName?: string;
  email?: string;
  role?: string;
}

/**
 * The people a student can pick: mentors (trainers) and admins, never themselves. Their own
 * mentorships' mentors first, then mentors, then admins, each by name. Only names go out (no
 * emails), so the list can be shown to students.
 */
export function mentorChoices(
  caller: string,
  staff: StaffProfile[],
  myMentorIds: ReadonlySet<string>,
): MentorChoice[] {
  return staff
    .filter(
      (p) =>
        p.uid !== caller && (p.role === 'trainer' || p.role === 'admin' || p.role === 'superadmin'),
    )
    .map((p) => ({
      uid: p.uid,
      name:
        (p.displayName || '').trim().slice(0, 80) || (p.role === 'trainer' ? 'Mentor' : 'Admin'),
      role: (p.role === 'trainer' ? 'trainer' : 'admin') as MentorChoice['role'],
      mine: myMentorIds.has(p.uid),
    }))
    .sort(
      (a, b) =>
        Number(b.mine) - Number(a.mine) ||
        (a.role === b.role ? 0 : a.role === 'trainer' ? -1 : 1) ||
        a.name.localeCompare(b.name),
    );
}

/** Mentors and admins the caller can share a funded account with (`fundingMentors`). */
export const fundingMentors = onCall(SECURE_CALLABLE, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const uid = request.auth.uid;
  await assertFunding(new AdminStore(), uid, request.auth.token.email_verified === true);

  const db = getFirestore();
  const [staff, me] = await Promise.all([
    db.collection('users').where('role', 'in', ['trainer', 'admin', 'superadmin']).limit(200).get(),
    db.doc(`users/${uid}`).get(),
  ]);
  const mentorshipIds = ((me.get('mentorshipIds') as string[] | undefined) ?? []).slice(0, 20);
  const mentorships = mentorshipIds.length
    ? await db.getAll(...mentorshipIds.map((id) => db.doc(`mentorships/${id}`)))
    : [];
  const mine = new Set(
    mentorships.flatMap((m) => (m.exists ? ((m.get('mentorIds') as string[]) ?? []) : [])),
  );
  return {
    mentors: mentorChoices(
      uid,
      staff.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<StaffProfile, 'uid'>) })),
      mine,
    ),
  };
});
