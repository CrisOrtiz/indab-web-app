import { Enrollment, UserProfile, UserRole } from '../../core/models/user-profile';

/** A user as shown in the admin area: their profile joined with their enrollment, if any. */
export interface AdminUserRow {
  profile: UserProfile;
  enrollment: Enrollment | null;
}

export interface AdminUserFilter {
  /** Free text matched against name, email and uid. */
  search: string;
  role: 'all' | UserRole;
  access: 'all' | 'granted' | 'pending';
  /** `''` for any, `none` for students in no mentorship, or a mentorship id. */
  mentorship: string;
}

export const hasAcademyAccess = (row: AdminUserRow): boolean => row.enrollment?.academy === true;

/** Lowercases and strips accents so "jose" matches "José". */
const normalize = (value: string): string =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function filterUsers(rows: AdminUserRow[], filter: AdminUserFilter): AdminUserRow[] {
  const terms = normalize(filter.search).split(/\s+/).filter(Boolean);
  return rows.filter(({ profile, enrollment }) => {
    // The superadmin is listed with the admins.
    const role = profile.role === 'superadmin' ? 'admin' : profile.role;
    if (filter.role !== 'all' && role !== filter.role) {
      return false;
    }
    const granted = enrollment?.academy === true;
    if ((filter.access === 'granted' && !granted) || (filter.access === 'pending' && granted)) {
      return false;
    }
    const mentorships = profile.mentorshipIds ?? [];
    if (
      (filter.mentorship === 'none' && (profile.role !== 'student' || mentorships.length)) ||
      (filter.mentorship &&
        filter.mentorship !== 'none' &&
        !mentorships.includes(filter.mentorship))
    ) {
      return false;
    }
    const haystack = normalize(
      `${profile.displayName ?? ''} ${profile.email ?? ''} ${profile.uid}`,
    );
    return terms.every((term) => haystack.includes(term));
  });
}

/** Sorts by name (falling back to email), using Spanish collation. */
export function sortUsers(rows: AdminUserRow[]): AdminUserRow[] {
  const label = (row: AdminUserRow) => row.profile.displayName || row.profile.email || '';
  return [...rows].sort((a, b) => label(a).localeCompare(label(b), 'es', { sensitivity: 'base' }));
}
