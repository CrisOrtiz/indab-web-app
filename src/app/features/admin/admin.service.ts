import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import { I18n } from '../../core/i18n/i18n.service';
import { LoadingService } from '../../core/loading/loading.service';
import { Enrollment, UserProfile, UserRole } from '../../core/models/user-profile';
import { AdminUserRow, sortUsers } from './admin-users';

/**
 * Live list of every user and enrollment, for /admin/users. Provided by the page (not in root)
 * so the listeners stop when staff leave it. Admins make every change below; trainers (mentors)
 * only grant academy access and set the mentorships of students, as the Firestore rules allow.
 */
@Injectable()
export class AdminService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18n);

  private readonly _users = signal<UserProfile[]>([]);
  private readonly _enrollments = signal<ReadonlyMap<string, Enrollment>>(new Map());
  private readonly _loading = signal(true);
  private readonly _error = signal<string | null>(null);

  readonly loading = this._loading.asReadonly();
  readonly error = this._error.asReadonly();
  readonly users = computed<AdminUserRow[]>(() => {
    const enrollments = this._enrollments();
    return sortUsers(
      this._users().map((profile) => ({
        profile,
        enrollment: enrollments.get(profile.uid) ?? null,
      })),
    );
  });

  constructor() {
    if (!this.auth.isStaff()) {
      this._loading.set(false);
      return;
    }
    // The page loader shows until the first list of users arrives.
    const loaded = inject(LoadingService).begin();
    const onError = () => {
      this._error.set(this.i18n.messages().admin.loadFailed);
      this._loading.set(false);
      loaded();
    };
    const stopUsers = onSnapshot(
      collection(this.firestore, 'users'),
      (snapshot) => {
        this._users.set(snapshot.docs.map((d) => ({ ...(d.data() as UserProfile), uid: d.id })));
        this._loading.set(false);
        loaded();
      },
      onError,
    );
    const stopEnrollments = onSnapshot(
      collection(this.firestore, 'enrollments'),
      (snapshot) =>
        this._enrollments.set(new Map(snapshot.docs.map((d) => [d.id, d.data() as Enrollment]))),
      onError,
    );
    inject(DestroyRef).onDestroy(() => {
      loaded();
      stopUsers();
      stopEnrollments();
    });
  }

  setRole(uid: string, role: UserRole): Promise<void> {
    return updateDoc(doc(this.firestore, 'users', uid), { role });
  }

  /** Replaces the mentorships a student belongs to. */
  setMentorships(uid: string, mentorshipIds: string[]): Promise<void> {
    return updateDoc(doc(this.firestore, 'users', uid), { mentorshipIds });
  }

  /** Grants or revokes academy access, keeping any per-course enrollments. */
  setAcademyAccess(uid: string, academy: boolean): Promise<void> {
    const current = this._enrollments().get(uid);
    return setDoc(doc(this.firestore, 'enrollments', uid), {
      academy,
      courses: current?.courses ?? [],
      ...(current?.funding !== undefined && { funding: current.funding }),
      ...(current?.trading !== undefined && { trading: current.trading }),
      updatedAt: serverTimestamp(),
      updatedBy: this.auth.user()?.uid,
    });
  }

  /** Turns the funded accounts tool (/academy/funding) on or off; admins only. */
  setFunding(uid: string, funding: boolean): Promise<void> {
    const current = this._enrollments().get(uid);
    return setDoc(doc(this.firestore, 'enrollments', uid), {
      academy: current?.academy ?? false,
      courses: current?.courses ?? [],
      funding,
      ...(current?.trading !== undefined && { trading: current.trading }),
      updatedAt: serverTimestamp(),
      updatedBy: this.auth.user()?.uid,
    });
  }

  /** Turns the trading tool ("Operar", /academy/trade) on or off; admins only. */
  setTrading(uid: string, trading: boolean): Promise<void> {
    const current = this._enrollments().get(uid);
    return setDoc(doc(this.firestore, 'enrollments', uid), {
      academy: current?.academy ?? false,
      courses: current?.courses ?? [],
      ...(current?.funding !== undefined && { funding: current.funding }),
      trading,
      updatedAt: serverTimestamp(),
      updatedBy: this.auth.user()?.uid,
    });
  }
}
