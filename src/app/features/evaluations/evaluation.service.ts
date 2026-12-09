import { Injectable, inject } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import { LoadingService } from '../../core/loading/loading.service';
import {
  Evaluation,
  EvaluationAdjustment,
  EvaluationGrade,
  EvaluationRubric,
  RubricScores,
} from '../../core/models/evaluation';
import { Enrollment, UserProfile, isAdminRole } from '../../core/models/user-profile';

/** What a trainer fills in to set up an evaluation. */
export type EvaluationInput = Omit<
  Evaluation,
  'id' | 'opensAt' | 'closesAt' | 'createdBy' | 'createdAt' | 'updatedAt'
> & { opensAt: Date; closesAt: Date };

/** A student who can be assigned to an evaluation. */
export interface StudentOption {
  uid: string;
  name: string;
  email: string;
  academy: boolean;
  /** The student's mentorships. */
  mentorshipIds: string[];
  /** Set for trainers and admins offered alongside students (see `assignable()`). */
  role?: 'trainer' | 'admin';
}

/** A trainer or admin, who can lead a mentorship. */
export interface StaffOption {
  uid: string;
  name: string;
  role: 'trainer' | 'admin';
}

/**
 * Practice evaluations (`evaluations/{id}`): trainers and admins set them up and assign
 * students; students read the ones assigned to them (see `firestore.rules`).
 */
@Injectable({ providedIn: 'root' })
export class EvaluationService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);
  private readonly loading = inject(LoadingService);

  private readonly evaluations = collection(this.firestore, 'evaluations');

  /** Every evaluation, newest window first (trainers and admins). */
  async all(): Promise<Evaluation[]> {
    return sortByWindow(this.read(await this.loading.track(getDocs(this.evaluations))));
  }

  /**
   * The evaluations assigned to a student, by name or through one of their mentorships, newest
   * window first.
   */
  async assignedTo(uid: string, mentorshipIds: string[] = []): Promise<Evaluation[]> {
    // `array-contains-any` takes at most 30 values (a student has at most 20 mentorships).
    const groups = mentorshipIds.slice(0, 30);
    const snapshots = await this.loading.track(
      Promise.all([
        getDocs(query(this.evaluations, where('studentIds', 'array-contains', uid))),
        ...(groups.length
          ? [getDocs(query(this.evaluations, where('mentorshipIds', 'array-contains-any', groups)))]
          : []),
      ]),
    );
    const byId = new Map(snapshots.flatMap((s) => this.read(s)).map((e) => [e.id, e]));
    return sortByWindow([...byId.values()]);
  }

  /** One evaluation (staff, or a student it is assigned to), or null if missing. */
  async get(id: string): Promise<Evaluation | null> {
    const snapshot = await getDoc(doc(this.evaluations, id));
    return snapshot.exists() ? { ...(snapshot.data() as Evaluation), id: snapshot.id } : null;
  }

  async create(input: EvaluationInput): Promise<string> {
    const ref = doc(this.evaluations);
    await setDoc(ref, {
      ...input,
      createdBy: this.auth.user()?.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  }

  update(id: string, input: EvaluationInput): Promise<void> {
    return updateDoc(doc(this.evaluations, id), { ...input, updatedAt: serverTimestamp() });
  }

  setResultsPublished(id: string, resultsPublished: boolean): Promise<void> {
    return updateDoc(doc(this.evaluations, id), { resultsPublished, updatedAt: serverTimestamp() });
  }

  /** What staff did to the evaluation's attempts when they went wrong, newest first. */
  async adjustments(evaluationId: string): Promise<EvaluationAdjustment[]> {
    const snapshot = await getDocs(
      query(collection(this.evaluations, evaluationId, 'adjustments'), orderBy('at', 'desc')),
    );
    return snapshot.docs.map((d) => ({ ...(d.data() as EvaluationAdjustment), id: d.id }));
  }

  /** Records an adjustment, signed by the staff member making it. */
  async logAdjustment(
    evaluationId: string,
    input: Pick<EvaluationAdjustment, 'uid' | 'studentName' | 'kind' | 'minutes' | 'reason'>,
  ): Promise<void> {
    const user = this.auth.user();
    await setDoc(doc(collection(this.evaluations, evaluationId, 'adjustments')), {
      ...input,
      studentName: input.studentName.slice(0, 120),
      reason: input.reason.slice(0, 500),
      by: user?.uid,
      byName: (this.auth.profile()?.displayName || user?.email || user?.uid || '').slice(0, 120),
      at: serverTimestamp(),
    });
  }

  /** The mentor rubrics of an evaluation's attempts, by student (staff). */
  async rubrics(evaluationId: string): Promise<Map<string, EvaluationRubric>> {
    const snapshot = await getDocs(collection(this.evaluations, evaluationId, 'rubrics'));
    return new Map(snapshot.docs.map((d) => [d.id, d.data() as EvaluationRubric]));
  }

  /** A student's own rubric, once the results are published; null if there is none. */
  async myRubric(evaluationId: string, uid: string): Promise<EvaluationRubric | null> {
    const snapshot = await getDoc(doc(this.evaluations, evaluationId, 'rubrics', uid));
    return snapshot.exists() ? (snapshot.data() as EvaluationRubric) : null;
  }

  /** Saves the mentor's rating of a student's attempt, signed by the staff member. */
  async saveRubric(evaluationId: string, uid: string, scores: RubricScores): Promise<void> {
    const user = this.auth.user();
    await setDoc(doc(this.evaluations, evaluationId, 'rubrics', uid), {
      uid,
      scores,
      by: user?.uid,
      byName: (this.auth.profile()?.displayName || user?.email || user?.uid || '').slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  }

  /** Removes a rubric (its attempt was restarted). */
  removeRubric(evaluationId: string, uid: string): Promise<void> {
    return deleteDoc(doc(this.evaluations, evaluationId, 'rubrics', uid));
  }

  /** The INDAB scores saved for an evaluation's attempts, by student. */
  async grades(evaluationId: string): Promise<Map<string, EvaluationGrade>> {
    const snapshot = await getDocs(collection(this.evaluations, evaluationId, 'grades'));
    return new Map(snapshot.docs.map((d) => [d.id, d.data() as EvaluationGrade]));
  }

  /** Saves an attempt's INDAB score for the students' ranking (staff). */
  async saveGrade(
    evaluationId: string,
    uid: string,
    grade: Required<Pick<EvaluationGrade, 'score' | 'parts' | 'verdict' | 'failedBy'>>,
  ): Promise<void> {
    await setDoc(doc(this.evaluations, evaluationId, 'grades', uid), {
      score: grade.score,
      parts: grade.parts,
      verdict: grade.verdict,
      failedBy: grade.failedBy,
      by: this.auth.user()?.uid,
      updatedAt: serverTimestamp(),
    });
  }

  /** Removes an attempt's score (its attempt was restarted). */
  removeGrade(evaluationId: string, uid: string): Promise<void> {
    return deleteDoc(doc(this.evaluations, evaluationId, 'grades', uid));
  }

  /** Deletes the evaluation; its attempts stay in the practice review. */
  remove(id: string): Promise<void> {
    return deleteDoc(doc(this.evaluations, id));
  }

  /** Students that can be assigned, by name, with their academy access and mentorships. */
  async students(): Promise<StudentOption[]> {
    return (await this.directory()).students;
  }

  /**
   * Who a practice evaluation can be given to: students (as `students()`) and also trainers and
   * admins, who have academy access by role and can take it to try it out (Cris, 2026-11-11).
   */
  async assignable(): Promise<StudentOption[]> {
    const { students, staff } = await this.directory();
    const people: StudentOption[] = [
      ...students,
      ...staff.map(({ uid, name, role, email, mentorshipIds }) => ({
        uid,
        name,
        email,
        academy: true,
        mentorshipIds,
        role,
      })),
    ];
    return people.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  }

  /** Students (as `students()`) and the trainers and admins, by name, from one read. */
  async directory(): Promise<{
    students: StudentOption[];
    staff: (StaffOption & { email: string; mentorshipIds: string[] })[];
  }> {
    const [users, enrollments] = await this.loading.track(
      Promise.all([
        getDocs(collection(this.firestore, 'users')),
        getDocs(collection(this.firestore, 'enrollments')),
      ]),
    );
    const access = new Map(
      enrollments.docs.map((d) => [d.id, (d.data() as Enrollment).academy === true]),
    );
    const profiles = users.docs
      .map((d) => ({ ...(d.data() as UserProfile), uid: d.id }))
      .map((profile) => ({ profile, name: profile.displayName || profile.email || profile.uid }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
    return {
      students: profiles
        .filter(({ profile }) => profile.role === 'student')
        .map(({ profile, name }) => ({
          uid: profile.uid,
          name,
          email: profile.email ?? '',
          academy: access.get(profile.uid) ?? false,
          mentorshipIds: profile.mentorshipIds ?? [],
        })),
      staff: profiles
        .filter(({ profile }) => profile.role === 'trainer' || isAdminRole(profile.role))
        .map(({ profile, name }) => ({
          uid: profile.uid,
          name,
          role: (profile.role === 'trainer' ? 'trainer' : 'admin') as StaffOption['role'],
          email: profile.email ?? '',
          mentorshipIds: profile.mentorshipIds ?? [],
        })),
    };
  }

  private read(snapshot: { docs: { id: string; data: () => unknown }[] }): Evaluation[] {
    return snapshot.docs.map((d) => ({ ...(d.data() as Evaluation), id: d.id }));
  }
}

const sortByWindow = (list: Evaluation[]): Evaluation[] =>
  [...list].sort((a, b) => (b.opensAt?.toMillis() ?? 0) - (a.opensAt?.toMillis() ?? 0));
