import {
  RulesTestEnvironment,
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  count,
  getDoc,
  getAggregateFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  sum,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { FEATURE_KEYS } from '../src/app/core/models/feature-flags';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-indab-rules',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});

afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/admin'), { uid: 'admin', role: 'admin' });
    await setDoc(doc(db, 'users/trainer'), { uid: 'trainer', role: 'trainer' });
    await setDoc(doc(db, 'users/student'), { uid: 'student', role: 'student', displayName: 'Ana' });
    await setDoc(doc(db, 'enrollments/enrolled'), { academy: true, courses: [] });
    await setDoc(doc(db, 'enrollments/partial'), { academy: false, courses: ['forex-101'] });
    await setDoc(doc(db, 'materials/m1'), {
      title: 'Gestión de riesgo',
      published: true,
      audience: 'all',
      studentIds: [],
    });
    await setDoc(doc(db, 'courses/forex-101'), { title: 'Forex 101', published: true });
    await setDoc(doc(db, 'courses/draft'), { title: 'Borrador', published: false });
    await setDoc(doc(db, 'courses/forex-101/lessons/l1'), { title: 'Lección 1' });
    await setDoc(doc(db, 'investors/investor'), { balance: 1000 });
  });
});

// Every test user has confirmed their email (as Google accounts have) unless it says otherwise,
// and signs in as {uid}@indab.test.
const as = (uid: string | null, emailVerified = true) =>
  (uid
    ? env.authenticatedContext(uid, { email: `${uid}@indab.test`, email_verified: emailVerified })
    : env.unauthenticatedContext()
  ).firestore();

describe('users', () => {
  it('lets a user create their own student profile', async () => {
    await assertSucceeds(
      setDoc(doc(as('new'), 'users/new'), {
        uid: 'new',
        email: 'new@indab.test',
        displayName: 'Nuevo',
        role: 'student',
        createdAt: new Date(),
      }),
    );
  });

  it('blocks creating a profile with the admin role', async () => {
    await assertFails(
      setDoc(doc(as('new'), 'users/new'), {
        uid: 'new',
        email: 'new@indab.test',
        displayName: 'Nuevo',
        role: 'admin',
        createdAt: new Date(),
      }),
    );
  });

  it('lets a user accept the legal texts, stamped with the server time', async () => {
    const student = doc(as('student'), 'users/student');
    await assertSucceeds(
      updateDoc(student, { legal: { version: '2026-12-15', acceptedAt: serverTimestamp() } }),
    );
    // Accepting a newer version later, and editing the profile after accepting, still work.
    await assertSucceeds(
      updateDoc(student, { legal: { version: '2027-01-02', acceptedAt: serverTimestamp() } }),
    );
    await assertSucceeds(updateDoc(student, { displayName: 'Ana M.' }));
  });

  it('blocks backdated, malformed or someone else’s acceptance of the legal texts', async () => {
    const student = doc(as('student'), 'users/student');
    await assertFails(
      updateDoc(student, { legal: { version: '2026-12-15', acceptedAt: new Date(2020, 0, 1) } }),
    );
    await assertFails(updateDoc(student, { legal: { version: '2026-12-15' } }));
    await assertFails(
      updateDoc(student, {
        legal: { version: '2026-12-15', acceptedAt: serverTimestamp(), by: 'admin' },
      }),
    );
    await assertFails(
      updateDoc(student, { legal: { version: 'x'.repeat(21), acceptedAt: serverTimestamp() } }),
    );
    await assertFails(
      updateDoc(student, { legal: { version: '', acceptedAt: serverTimestamp() } }),
    );
    await assertFails(updateDoc(student, { legal: 'accepted' }));
    await assertFails(
      updateDoc(doc(as('admin'), 'users/student'), {
        legal: { version: '2026-12-15', acceptedAt: serverTimestamp() },
      }),
    );
    await assertFails(
      updateDoc(doc(as('trainer'), 'users/student'), {
        legal: { version: '2026-12-15', acceptedAt: serverTimestamp() },
      }),
    );
  });

  it('blocks self-promotion and reading other profiles', async () => {
    await assertFails(updateDoc(doc(as('student'), 'users/student'), { role: 'admin' }));
    await assertSucceeds(updateDoc(doc(as('student'), 'users/student'), { displayName: 'Ana M.' }));
    await assertFails(getDoc(doc(as('student'), 'users/admin')));
  });
});

describe('superadmin', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/super'), { uid: 'super', role: 'superadmin' });
    });
  });

  it('has every admin power', async () => {
    await assertSucceeds(getDoc(doc(as('super'), 'users/student')));
    await assertSucceeds(updateDoc(doc(as('super'), 'users/student'), { role: 'trainer' }));
    await assertSucceeds(
      setDoc(doc(as('super'), 'enrollments/student'), {
        academy: true,
        courses: [],
        updatedAt: serverTimestamp(),
        updatedBy: 'super',
      }),
    );
  });

  it('is given and taken only in the console: no admin, not even itself, changes it', async () => {
    await assertFails(updateDoc(doc(as('admin'), 'users/student'), { role: 'superadmin' }));
    await assertFails(updateDoc(doc(as('admin'), 'users/super'), { role: 'student' }));
    await assertFails(updateDoc(doc(as('super'), 'users/super'), { role: 'admin' }));
    await assertFails(updateDoc(doc(as('super'), 'users/admin'), { role: 'superadmin' }));
    await assertFails(updateDoc(doc(as('student'), 'users/student'), { role: 'superadmin' }));
  });
});

describe('superadmin panel', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/super'), { uid: 'super', role: 'superadmin' });
      await setDoc(doc(db, 'appErrors/old'), {
        uid: 'student',
        source: 'app',
        message: 'boom',
        detail: '',
        url: '/academy',
        version: '1.5.24',
        agent: 'test',
        at: new Date(),
      });
    });
  });

  const flags = (uid: string, values: Record<string, unknown>) => ({
    flags: values,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  });

  it('lets every signed-in account read the feature flags, and nobody else', async () => {
    await assertSucceeds(getDoc(doc(as('student'), 'config/features')));
    await assertFails(getDoc(doc(as(null), 'config/features')));
    await assertFails(getDoc(doc(as('student'), 'config/other')));
  });

  it('lets only the superadmin change the feature flags, with known modes', async () => {
    const ref = (uid: string) => doc(as(uid), 'config/features');
    await assertSucceeds(
      setDoc(ref('super'), flags('super', { trade: 'admins', ranking: 'staff' })),
    );
    await assertSucceeds(setDoc(ref('super'), flags('super', { practice: 'on' }), { merge: true }));
    await assertFails(setDoc(ref('super'), flags('super', { trade: 'off' })));
    await assertFails(setDoc(ref('super'), flags('admin', { trade: 'on' })));
    await assertFails(setDoc(ref('admin'), flags('admin', { trade: 'on' })));
    await assertFails(setDoc(ref('trainer'), flags('trainer', { trade: 'on' })));
    await assertFails(setDoc(ref('student'), flags('student', { trade: 'on' })));
    await assertFails(setDoc(doc(as('super'), 'config/other'), flags('super', {})));
  });

  it('accepts the superadmin-only mode', async () => {
    const ref = doc(as('super'), 'config/features');
    await assertSucceeds(setDoc(ref, flags('super', { chartAi: 'superadmin' })));
    await assertFails(
      setDoc(doc(as('admin'), 'config/features'), flags('admin', { chartAi: 'superadmin' })),
    );
  });

  it('lets only the superadmin pick testers, up to 30 per known feature', async () => {
    const ref = (uid: string) => doc(as(uid), 'config/features');
    const withTesters = (uid: string, testers: unknown) => ({
      ...flags(uid, { trade: 'superadmin' }),
      testers,
    });
    // Every feature the app knows can have testers (fails if the rules miss a new key).
    const all = Object.fromEntries(FEATURE_KEYS.map((key) => [key, ['student', 'trainer']]));
    await assertSucceeds(setDoc(ref('super'), withTesters('super', all)));
    await assertSucceeds(
      setDoc(
        ref('super'),
        { testers: { trade: ['student'] }, updatedAt: serverTimestamp(), updatedBy: 'super' },
        { merge: true },
      ),
    );
    const thirty = Array.from({ length: 30 }, (_, i) => `u${i}`);
    await assertSucceeds(setDoc(ref('super'), withTesters('super', { trade: thirty })));
    await assertFails(setDoc(ref('super'), withTesters('super', { trade: [...thirty, 'u30'] })));
    await assertFails(setDoc(ref('super'), withTesters('super', { trade: ['a', 'a'] })));
    await assertFails(setDoc(ref('super'), withTesters('super', { trade: 'student' })));
    await assertFails(setDoc(ref('super'), withTesters('super', { other: ['student'] })));
    await assertFails(setDoc(ref('super'), withTesters('super', [])));
    await assertFails(setDoc(ref('admin'), withTesters('admin', { trade: ['admin'] })));
    await assertFails(setDoc(ref('student'), withTesters('student', { trade: ['student'] })));
  });

  const error = (uid: string, extra: Record<string, unknown> = {}) => ({
    uid,
    source: 'app',
    message: 'TypeError: x is undefined',
    detail: 'at x (main.js:1:1)',
    url: '/academy/practice',
    version: '1.5.24',
    agent: 'Mozilla/5.0',
    at: serverTimestamp(),
    ...extra,
  });

  it('lets signed-in people log their own errors, bounded', async () => {
    const add = (uid: string | null, data: Record<string, unknown>) =>
      setDoc(doc(collection(as(uid), 'appErrors')), data);
    await assertSucceeds(add('student', error('student')));
    await assertSucceeds(
      add('student', error('student', { source: 'server', fn: 'trade', code: 'internal' })),
    );
    await assertSucceeds(
      add('student', error('student', { source: 'csp', message: 'CSP report-only: script-src' })),
    );
    await assertFails(add(null, error('student')));
    await assertFails(add('student', error('admin')));
    await assertFails(add('student', error('student', { source: 'other' })));
    await assertFails(add('student', error('student', { message: '' })));
    await assertFails(add('student', error('student', { message: 'x'.repeat(501) })));
    await assertFails(add('student', error('student', { detail: 'x'.repeat(2001) })));
    await assertFails(add('student', error('student', { fn: 'x'.repeat(61) })));
    await assertFails(add('student', error('student', { extra: true })));
    await assertFails(add('student', error('student', { at: new Date(0) })));
  });

  it('lets visitors log only failed sign-ins, without an author', async () => {
    const add = (uid: string | null, data: Record<string, unknown>) =>
      setDoc(doc(collection(as(uid), 'appErrors')), data);
    const signIn = (extra: Record<string, unknown> = {}) =>
      error('', {
        source: 'signin',
        fn: 'email',
        code: 'auth/internal-error',
        url: '/login',
        ...extra,
      });
    await assertSucceeds(add(null, signIn()));
    await assertSucceeds(add('student', error('student', { source: 'signin', fn: 'google' })));
    await assertFails(add(null, signIn({ uid: 'student' })));
    await assertFails(add(null, signIn({ source: 'app' })));
    await assertFails(add(null, signIn({ message: 'x'.repeat(501) })));
    await assertFails(add(null, signIn({ code: 'x'.repeat(61) })));
    await assertFails(add(null, signIn({ email: 'a@b.c' })));
    await assertFails(add(null, signIn({ at: new Date(0) })));
    await assertFails(add('student', signIn()));
  });

  it('lets only the superadmin read and clear the error log', async () => {
    await assertSucceeds(getDocs(collection(as('super'), 'appErrors')));
    await assertSucceeds(deleteDoc(doc(as('super'), 'appErrors/old')));
    for (const uid of ['admin', 'trainer', 'student']) {
      await assertFails(getDocs(collection(as(uid), 'appErrors')));
      await assertFails(getDoc(doc(as(uid), 'appErrors/old')));
      await assertFails(deleteDoc(doc(as(uid), 'appErrors/old')));
    }
    await assertFails(updateDoc(doc(as('super'), 'appErrors/old'), { message: 'x' }));
  });
});

describe('user profiles', () => {
  const profile = (uid: string, extra: Record<string, unknown> = {}) => ({
    uid,
    email: `${uid}@indab.test`,
    displayName: 'Nuevo',
    role: 'student',
    createdAt: new Date(),
    ...extra,
  });

  it('only lets a user create the profile for their own uid', async () => {
    await assertFails(setDoc(doc(as(null), 'users/new'), profile('new')));
    await assertFails(setDoc(doc(as('new'), 'users/other'), profile('other')));
    await assertFails(setDoc(doc(as('new'), 'users/new'), profile('other')));
  });

  it('only takes the email of the signed-in account', async () => {
    await assertFails(
      setDoc(doc(as('new'), 'users/new'), profile('new', { email: 'admin@indab.test' })),
    );
    await assertFails(setDoc(doc(as('new'), 'users/new'), profile('new', { email: '' })));
    await assertSucceeds(setDoc(doc(as('new'), 'users/new'), profile('new')));
  });

  it('validates the new profile shape', async () => {
    await assertFails(setDoc(doc(as('new'), 'users/new'), profile('new', { extra: true })));
    await assertFails(setDoc(doc(as('new'), 'users/new'), profile('new', { displayName: 42 })));
    await assertFails(
      setDoc(doc(as('new'), 'users/new'), profile('new', { displayName: 'x'.repeat(81) })),
    );
    await assertSucceeds(
      setDoc(doc(as('new'), 'users/new'), profile('new', { displayName: 'x'.repeat(80) })),
    );
  });

  it('lets owners edit only a valid display name', async () => {
    const own = doc(as('student'), 'users/student');
    await assertFails(updateDoc(own, { displayName: 'x'.repeat(81) }));
    await assertFails(updateDoc(own, { email: 'otro@b.co' }));
    await assertFails(updateDoc(own, { uid: 'admin' }));
    await assertFails(updateDoc(own, { displayName: 'Ana', role: 'admin' }));
  });

  it('lets owners set, replace and remove a small inline photo', async () => {
    const own = doc(as('student'), 'users/student');
    const photo = 'data:image/jpeg;base64,' + 'A'.repeat(40000);
    await assertSucceeds(updateDoc(own, { photoURL: photo }));
    await assertSucceeds(updateDoc(own, { photoURL: 'data:image/png;base64,iVBORw0KGgo=' }));
    await assertSucceeds(updateDoc(own, { displayName: 'Ana M.' }));
    await assertSucceeds(updateDoc(own, { photoURL: deleteField() }));
  });

  it('rejects photos that are too big, not images or not inline', async () => {
    const own = doc(as('student'), 'users/student');
    await assertFails(updateDoc(own, { photoURL: 'data:image/jpeg;base64,' + 'A'.repeat(100000) }));
    await assertFails(updateDoc(own, { photoURL: 'https://evil.example/tracker.png' }));
    await assertFails(updateDoc(own, { photoURL: 'data:text/html;base64,PHNjcmlwdD4=' }));
    await assertFails(updateDoc(own, { photoURL: 42 }));
    await assertFails(
      updateDoc(doc(as('admin'), 'users/student'), { photoURL: 'data:image/png;base64,AAAA' }),
    );
  });

  it('keeps profiles private and only admins delete them', async () => {
    await assertFails(getDoc(doc(as(null), 'users/student')));
    await assertSucceeds(getDoc(doc(as('student'), 'users/student')));
    await assertSucceeds(getDoc(doc(as('admin'), 'users/student')));
    await assertFails(updateDoc(doc(as('student'), 'users/admin'), { displayName: 'x' }));
    await assertFails(deleteDoc(doc(as('student'), 'users/student')));
    await assertSucceeds(deleteDoc(doc(as('admin'), 'users/student')));
  });
});

describe('personal details', () => {
  const profile = (extra: Record<string, unknown> = {}) => ({
    uid: 'new',
    email: 'new@indab.test',
    displayName: 'Nuevo',
    role: 'student',
    createdAt: new Date(),
    ...extra,
  });

  it('accepts a birth date and an optional WhatsApp number at registration', async () => {
    await assertSucceeds(setDoc(doc(as('new'), 'users/new'), profile({ birthDate: '1995-04-30' })));
    await assertSucceeds(
      setDoc(
        doc(as('other'), 'users/other'),
        profile({
          uid: 'other',
          email: 'other@indab.test',
          birthDate: '1995-04-30',
          whatsapp: '+5215512345678',
        }),
      ),
    );
  });

  it('rejects badly formatted details', async () => {
    const own = doc(as('new'), 'users/new');
    await assertFails(setDoc(own, profile({ birthDate: '30/04/1995' })));
    await assertFails(setDoc(own, profile({ birthDate: new Date() })));
    await assertFails(setDoc(own, profile({ whatsapp: '5512345678' })));
    await assertFails(setDoc(own, profile({ whatsapp: '+52 55 1234 5678' })));
    await assertFails(setDoc(own, profile({ whatsapp: '+1234567' })));
  });

  it('lets owners add, change and remove their details later', async () => {
    const own = doc(as('student'), 'users/student');
    await assertSucceeds(updateDoc(own, { birthDate: '2001-12-01', whatsapp: '+56912345678' }));
    await assertSucceeds(updateDoc(own, { whatsapp: deleteField() }));
    await assertFails(updateDoc(own, { birthDate: 'mañana' }));
    await assertFails(updateDoc(doc(as('admin'), 'users/student'), { whatsapp: '+56912345678' }));
  });
});

describe('email verification', () => {
  it('keeps academy content closed until the email is verified', async () => {
    await assertFails(getDoc(doc(as('enrolled', false), 'materials/m1')));
    await assertFails(getDoc(doc(as('partial', false), 'courses/forex-101/lessons/l1')));
    await assertFails(getDoc(doc(as('admin', false), 'materials/m1')));
    await assertSucceeds(getDoc(doc(as('enrolled'), 'materials/m1')));
  });

  it('still lets an unverified user read and complete their own profile', async () => {
    const own = doc(as('student', false), 'users/student');
    await assertSucceeds(getDoc(own));
    await assertSucceeds(updateDoc(own, { birthDate: '1990-01-15' }));
  });
});

describe('device sessions', () => {
  const device = (extra: Record<string, unknown> = {}) => ({
    browser: 'Chrome',
    os: 'Windows',
    mobile: false,
    createdAt: serverTimestamp(),
    lastSeen: serverTimestamp(),
    revoked: false,
    ...extra,
  });
  const path = 'users/student/sessions/s1';
  const seed = () =>
    env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), path), {
        ...device(),
        createdAt: new Date(),
        lastSeen: new Date(),
      }),
    );

  it('lets each browser record itself under its owner only', async () => {
    await assertSucceeds(setDoc(doc(as('student'), path), device()));
    await assertFails(setDoc(doc(as('admin'), 'users/student/sessions/s2'), device()));
    await assertFails(
      setDoc(doc(as('student'), 'users/student/sessions/s3'), device({ revoked: true })),
    );
    await assertFails(
      setDoc(doc(as('student'), 'users/student/sessions/s4'), device({ createdAt: new Date(0) })),
    );
    await assertFails(
      setDoc(doc(as('student'), 'users/student/sessions/s5'), device({ ip: '1.2.3.4' })),
    );
    await assertFails(
      setDoc(doc(as('student'), 'users/student/sessions/s6'), device({ browser: 'x'.repeat(41) })),
    );
  });

  it('is private to its owner', async () => {
    await seed();
    await assertSucceeds(getDocs(collection(as('student'), 'users/student/sessions')));
    await assertFails(getDocs(collection(as('admin'), 'users/student/sessions')));
    await assertFails(getDoc(doc(as('enrolled'), path)));
    await assertFails(getDoc(doc(as(null), path)));
  });

  it('refreshes the last activity and signs a session out once', async () => {
    await seed();
    const own = doc(as('student'), path);
    await assertSucceeds(updateDoc(own, { lastSeen: serverTimestamp() }));
    await assertFails(updateDoc(own, { lastSeen: new Date(0) }));
    await assertFails(updateDoc(own, { browser: 'Firefox' }));
    await assertSucceeds(updateDoc(own, { revoked: true }));
    await assertFails(updateDoc(own, { revoked: false }));
    await assertFails(updateDoc(doc(as('enrolled'), path), { revoked: true }));
  });

  it('is deleted by its owner on sign-out, or by admins', async () => {
    await seed();
    await assertFails(deleteDoc(doc(as('enrolled'), path)));
    await assertSucceeds(deleteDoc(doc(as('student'), path)));
    await seed();
    await assertSucceeds(deleteDoc(doc(as('admin'), path)));
  });
});

describe('enrollments', () => {
  it('is readable by its owner and writable only by admins', async () => {
    await assertSucceeds(getDoc(doc(as('enrolled'), 'enrollments/enrolled')));
    await assertFails(
      setDoc(doc(as('student'), 'enrollments/student'), { academy: true, courses: [] }),
    );
    await assertSucceeds(
      setDoc(doc(as('admin'), 'enrollments/student'), { academy: true, courses: [] }),
    );
  });
});

describe('admin user management', () => {
  it('lets only admins list users and enrollments', async () => {
    await assertSucceeds(getDocs(collection(as('admin'), 'users')));
    await assertSucceeds(getDocs(collection(as('admin'), 'enrollments')));
    await assertFails(getDocs(collection(as('student'), 'users')));
    await assertFails(getDocs(collection(as('enrolled'), 'enrollments')));
    await assertFails(getDocs(collection(as(null), 'users')));
  });

  it("lets admins change other users' roles, and nothing else", async () => {
    await assertSucceeds(updateDoc(doc(as('admin'), 'users/student'), { role: 'admin' }));
    await assertSucceeds(updateDoc(doc(as('admin'), 'users/student'), { role: 'student' }));
    await assertFails(updateDoc(doc(as('admin'), 'users/student'), { role: 'owner' }));
    await assertFails(updateDoc(doc(as('admin'), 'users/student'), { email: 'x@y.co' }));
    await assertFails(updateDoc(doc(as('enrolled'), 'users/student'), { role: 'admin' }));
  });

  it('blocks admins from removing their own admin role', async () => {
    await assertFails(updateDoc(doc(as('admin'), 'users/admin'), { role: 'student' }));
  });

  it('lets admins grant and revoke academy access with a valid enrollment', async () => {
    const grant = { academy: true, courses: [], updatedAt: new Date(), updatedBy: 'admin' };
    await assertSucceeds(setDoc(doc(as('admin'), 'enrollments/student'), grant));
    await assertSucceeds(
      setDoc(doc(as('admin'), 'enrollments/student'), { ...grant, academy: false }),
    );
    await assertSucceeds(deleteDoc(doc(as('admin'), 'enrollments/student')));
    await assertFails(
      setDoc(doc(as('admin'), 'enrollments/student'), { ...grant, academy: 'yes' }),
    );
    await assertFails(setDoc(doc(as('admin'), 'enrollments/student'), { ...grant, extra: 1 }));
    await assertFails(
      setDoc(doc(as('admin'), 'enrollments/student'), { ...grant, updatedBy: 'someone' }),
    );
    await assertFails(
      setDoc(doc(as('student'), 'enrollments/student'), { ...grant, updatedBy: 'student' }),
    );
    await assertFails(deleteDoc(doc(as('enrolled'), 'enrollments/enrolled')));
  });
});

describe('enrollment privacy', () => {
  it("hides other users' enrollments", async () => {
    await assertFails(getDoc(doc(as(null), 'enrollments/enrolled')));
    await assertFails(getDoc(doc(as('student'), 'enrollments/enrolled')));
    await assertSucceeds(getDoc(doc(as('admin'), 'enrollments/enrolled')));
  });

  it('blocks owners from editing their own enrollment', async () => {
    await assertFails(updateDoc(doc(as('partial'), 'enrollments/partial'), { academy: true }));
    await assertFails(
      updateDoc(doc(as('partial'), 'enrollments/partial'), { courses: ['forex-101', 'pro'] }),
    );
  });

  it('requires courses to be a list', async () => {
    await assertFails(
      setDoc(doc(as('admin'), 'enrollments/student'), { academy: true, courses: 'forex-101' }),
    );
  });
});

describe('study material', () => {
  const material = (extra: Record<string, unknown> = {}) => ({
    title: 'Gestión de riesgo',
    description: 'Clase grabada',
    kind: 'video',
    url: 'https://youtu.be/dQw4w9WgXcQ',
    category: 'Riesgo',
    audience: 'all',
    studentIds: [],
    mentorshipIds: [],
    published: true,
    createdBy: 'trainer',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });
  const ref = (uid: string | null, id = 'm1') => doc(as(uid), `materials/${id}`);
  const seed = (id: string, extra: Record<string, unknown> = {}) =>
    env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `materials/${id}`), {
        ...material(extra),
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    );

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'enrollments/other'), { academy: true, courses: [] });
      await setDoc(doc(db, 'users/other'), {
        uid: 'other',
        role: 'student',
        mentorshipIds: ['g1'],
      });
    });
    await seed('m1');
  });

  it('shows published material for everyone to students with academy access only', async () => {
    await assertFails(getDoc(ref(null)));
    await assertFails(getDoc(ref('student')));
    await assertFails(getDoc(ref('partial')));
    await assertSucceeds(getDoc(ref('enrolled')));
    await assertSucceeds(getDoc(ref('admin')));
    await assertSucceeds(getDoc(ref('trainer')));
    await assertFails(getDocs(collection(as('student'), 'materials')));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('enrolled'), 'materials'),
          where('published', '==', true),
          where('audience', '==', 'all'),
        ),
      ),
    );
    // Students cannot list everything (drafts included); staff can.
    await assertFails(getDocs(collection(as('enrolled'), 'materials')));
    await assertSucceeds(getDocs(collection(as('trainer'), 'materials')));
  });

  it('keeps drafts for staff and assigned material for its students and mentorships', async () => {
    await seed('draft', { published: false });
    await assertFails(getDoc(ref('enrolled', 'draft')));
    await assertSucceeds(getDoc(ref('trainer', 'draft')));

    await seed('named', { audience: 'selected', studentIds: ['enrolled'] });
    await assertSucceeds(getDoc(ref('enrolled', 'named')));
    await assertFails(getDoc(ref('other', 'named')));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('enrolled'), 'materials'),
          where('published', '==', true),
          where('studentIds', 'array-contains', 'enrolled'),
        ),
      ),
    );

    await seed('group', { audience: 'selected', mentorshipIds: ['g1'] });
    await assertSucceeds(getDoc(ref('other', 'group')));
    await assertFails(getDoc(ref('enrolled', 'group')));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('other'), 'materials'),
          where('published', '==', true),
          where('mentorshipIds', 'array-contains-any', ['g1']),
        ),
      ),
    );
  });

  it('is managed by trainers and admins', async () => {
    await assertSucceeds(setDoc(ref('trainer', 'm2'), material()));
    await assertSucceeds(setDoc(ref('admin', 'm3'), material({ createdBy: 'admin' })));
    await assertFails(setDoc(ref('enrolled', 'm4'), material({ createdBy: 'enrolled' })));
    await assertFails(setDoc(ref('trainer', 'm4'), material({ createdBy: 'admin' })));
    await assertSucceeds(
      updateDoc(ref('admin'), { published: false, updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(ref('admin'), { createdBy: 'admin', updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(ref('enrolled'), { title: 'x', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(ref('enrolled')));
    await assertSucceeds(deleteDoc(ref('trainer')));
  });

  it('validates a material', async () => {
    const create = (extra: Record<string, unknown>) =>
      setDoc(ref('trainer', 'm5'), material(extra));
    await assertFails(create({ title: '' }));
    await assertFails(create({ kind: 'audio' }));
    await assertFails(create({ url: 'http://example.com/video' }));
    await assertFails(create({ url: 'javascript:alert(1)' }));
    await assertFails(create({ url: `https://x.co/${'a'.repeat(1000)}` }));
    await assertFails(create({ category: 'x'.repeat(61) }));
    await assertFails(create({ audience: 'group' }));
    await assertFails(create({ file: 'data:application/pdf;base64,AAAA' }));
    await assertSucceeds(create({ kind: 'presentation', url: 'https://docs.google.com/x' }));
  });
});

describe('courses', () => {
  it('shows published courses publicly and gates lessons by enrollment', async () => {
    await assertSucceeds(getDoc(doc(as(null), 'courses/forex-101')));
    await assertFails(getDoc(doc(as(null), 'courses/draft')));
    await assertFails(getDoc(doc(as('student'), 'courses/forex-101/lessons/l1')));
    await assertSucceeds(getDoc(doc(as('partial'), 'courses/forex-101/lessons/l1')));
    await assertSucceeds(getDoc(doc(as('enrolled'), 'courses/forex-101/lessons/l1')));
  });

  it('limits course enrollment to the listed courses', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'courses/draft/lessons/l1'), { title: 'Oculta' }),
    );
    await assertFails(getDoc(doc(as('partial'), 'courses/draft/lessons/l1')));
    await assertSucceeds(getDoc(doc(as('enrolled'), 'courses/draft/lessons/l1')));
    await assertFails(getDoc(doc(as(null), 'courses/forex-101/lessons/l1')));
  });

  it('shows drafts to admins and lets only admins edit courses and lessons', async () => {
    await assertFails(getDoc(doc(as('enrolled'), 'courses/draft')));
    await assertSucceeds(getDoc(doc(as('admin'), 'courses/draft')));
    await assertFails(updateDoc(doc(as('enrolled'), 'courses/forex-101'), { published: false }));
    await assertFails(setDoc(doc(as('enrolled'), 'courses/forex-101/lessons/l2'), { title: 'x' }));
    await assertSucceeds(updateDoc(doc(as('admin'), 'courses/draft'), { published: true }));
    await assertSucceeds(setDoc(doc(as('admin'), 'courses/forex-101/lessons/l2'), { title: 'x' }));
  });
});

describe('investors', () => {
  it('lets investors read only their own account', async () => {
    await assertSucceeds(getDoc(doc(as('investor'), 'investors/investor')));
    await assertFails(getDoc(doc(as('student'), 'investors/investor')));
    await assertFails(setDoc(doc(as('investor'), 'investors/investor'), { balance: 1e9 }));
  });

  it('is managed by admins and hidden from visitors', async () => {
    await assertFails(getDoc(doc(as(null), 'investors/investor')));
    await assertFails(getDocs(collection(as('investor'), 'investors')));
    await assertSucceeds(getDoc(doc(as('admin'), 'investors/investor')));
    await assertSucceeds(updateDoc(doc(as('admin'), 'investors/investor'), { balance: 1100 }));
    await assertFails(setDoc(doc(as('new'), 'investors/new'), { balance: 1 }));
  });
});

describe('trading practice', () => {
  const session = (uid: string, extra: Record<string, unknown> = {}) => ({
    uid,
    userName: 'Ana',
    symbol: 'BTCUSDT',
    interval: '1h',
    replayStart: 1_620_000_000_000,
    startingBalance: 10000,
    balance: 10000,
    pnl: 0,
    tradeCount: 0,
    status: 'active',
    startedAt: serverTimestamp(),
    evaluationId: null,
    ...extra,
  });
  const trade = (uid: string, extra: Record<string, unknown> = {}) => ({
    uid,
    side: 'long',
    orderType: 'market',
    orderPrice: null,
    placedTime: 1_620_000_000,
    quantity: 0.02,
    entryPrice: 50000.5,
    entryTime: 1_620_000_000,
    stopLoss: 49000,
    takeProfit: null,
    status: 'open',
    openedAt: serverTimestamp(),
    ...extra,
  });
  const limitOrder = (uid: string, extra: Record<string, unknown> = {}) =>
    trade(uid, {
      orderType: 'limit',
      orderPrice: 49500,
      entryPrice: 49500,
      status: 'pending',
      ...extra,
    });
  const close = (extra: Record<string, unknown> = {}) => ({
    status: 'closed',
    exitPrice: 51000,
    exitTime: 1_620_003_600,
    exitReason: 'manual',
    pnl: 19.99,
    closedAt: serverTimestamp(),
    ...extra,
  });
  const sessionRef = (uid: string | null, id = 's1') => doc(as(uid), `practiceSessions/${id}`);
  const tradeRef = (uid: string | null, id = 't1', sessionId = 's1') =>
    doc(as(uid), `practiceSessions/${sessionId}/trades/${id}`);

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'enrollments/other'), { academy: true, courses: [] });
      await setDoc(doc(db, 'practiceSessions/s1'), {
        ...session('enrolled'),
        startedAt: new Date(),
      });
      await setDoc(doc(db, 'practiceSessions/s1/trades/t1'), {
        ...trade('enrolled'),
        openedAt: new Date(),
      });
      await setDoc(doc(db, 'practiceSessions/s1/trades/p1'), {
        ...limitOrder('enrolled'),
        openedAt: new Date(),
      });
      await setDoc(doc(db, 'practiceSessions/done'), {
        ...session('enrolled'),
        status: 'finished',
        startedAt: new Date(),
      });
    });
  });

  it('lets students with academy access start their own session', async () => {
    await assertSucceeds(setDoc(sessionRef('enrolled', 'new'), session('enrolled')));
    await assertSucceeds(setDoc(sessionRef('admin', 'new2'), session('admin')));
    await assertFails(setDoc(sessionRef('partial', 'new3'), session('partial')));
    await assertFails(setDoc(sessionRef('student', 'new4'), session('student')));
    await assertFails(setDoc(sessionRef(null, 'new5'), session('enrolled')));
  });

  it('validates a new session', async () => {
    const create = (extra: Record<string, unknown>) =>
      setDoc(sessionRef('enrolled', 'new'), session('enrolled', extra));
    await assertFails(setDoc(sessionRef('enrolled', 'new'), session('other')));
    await assertFails(create({ status: 'finished' }));
    await assertFails(create({ pnl: 500 }));
    await assertFails(create({ balance: 1_000_000 }));
    await assertFails(create({ interval: '1s' }));
    await assertFails(create({ startedAt: new Date(2020, 0, 1) }));
    await assertFails(create({ grade: 'A' }));
  });

  it('accepts a live session only as free practice starting now', async () => {
    const minute = Math.floor(Date.now() / 60_000) * 60_000;
    const live = (extra: Record<string, unknown> = {}) =>
      session('enrolled', { live: true, replayStart: minute, ...extra });
    await assertSucceeds(setDoc(sessionRef('enrolled', 'live'), live()));
    await assertFails(setDoc(sessionRef('enrolled', 'live2'), live({ live: false })));
    // It starts on the market of now, not on a replay of the past or the future.
    await assertFails(
      setDoc(sessionRef('enrolled', 'live3'), live({ replayStart: minute - 3_600_000 })),
    );
    await assertFails(
      setDoc(sessionRef('enrolled', 'live4'), live({ replayStart: minute + 3_600_000 })),
    );
    await assertFails(
      setDoc(sessionRef('enrolled', 'live5'), live({ evaluationId: 'e1', durationMinutes: 30 })),
    );
  });

  it('accepts sessions on every practice timeframe', async () => {
    for (const interval of ['1m', '3m', '5m', '15m', '1h', '4h']) {
      await assertSucceeds(
        setDoc(sessionRef('enrolled', `tf-${interval}`), session('enrolled', { interval })),
      );
    }
  });

  it('keeps free sessions private to their owner and staff', async () => {
    await assertSucceeds(getDoc(sessionRef('enrolled')));
    await assertSucceeds(getDoc(sessionRef('admin')));
    await assertFails(getDoc(sessionRef('other')));
    await assertFails(getDoc(sessionRef('student')));
    await assertFails(getDoc(sessionRef('partial')));
    await assertFails(getDoc(sessionRef(null)));

    const sessions = (uid: string) => collection(as(uid), 'practiceSessions');
    await assertSucceeds(
      getDocs(
        query(sessions('enrolled'), where('uid', '==', 'enrolled'), orderBy('startedAt', 'desc')),
      ),
    );
    await assertFails(getDocs(sessions('enrolled')));
    await assertFails(getDocs(sessions('student')));
    await assertSucceeds(getDocs(query(sessions('admin'), orderBy('startedAt', 'desc'))));
  });

  it('lets students page and count only their own sessions, with filters', async () => {
    const sessions = (uid: string) => collection(as(uid), 'practiceSessions');
    const filtered = (uid: string, owner: string) =>
      query(
        sessions(uid),
        where('uid', '==', owner),
        where('evaluationId', '==', null),
        where('status', '==', 'active'),
        where('startedAt', '>=', new Date(2020, 0, 1)),
        where('startedAt', '<', new Date(2100, 0, 1)),
        orderBy('startedAt', 'desc'),
        limit(11),
      );
    const first = await assertSucceeds(getDocs(filtered('enrolled', 'enrolled')));
    // The finished session is filtered out.
    expect(first.docs.map((d) => d.id)).toEqual(['s1']);
    await assertSucceeds(
      getDocs(query(filtered('enrolled', 'enrolled'), startAfter(first.docs[0]))),
    );
    await assertFails(getDocs(filtered('student', 'enrolled')));
    await assertFails(getDocs(filtered('other', 'enrolled')));
    const totals = (uid: string, owner?: string) =>
      getAggregateFromServer(query(sessions(uid), ...(owner ? [where('uid', '==', owner)] : [])), {
        sessions: count(),
        trades: sum('tradeCount'),
      });
    await assertSucceeds(totals('enrolled', 'enrolled'));
    await assertFails(totals('enrolled'));
    await assertFails(totals('other', 'enrolled'));
  });

  it('lets staff page and count every session, by student, type or status', async () => {
    const sessions = (uid: string) => collection(as(uid), 'practiceSessions');
    for (const uid of ['admin', 'trainer']) {
      await assertSucceeds(
        getDocs(
          query(
            sessions(uid),
            where('uid', '==', 'enrolled'),
            where('evaluationId', '==', 'e1'),
            where('status', '==', 'finished'),
            orderBy('startedAt', 'desc'),
            limit(21),
          ),
        ),
      );
      await assertSucceeds(
        getAggregateFromServer(query(sessions(uid), where('status', '==', 'active')), {
          sessions: count(),
          trades: sum('tradeCount'),
        }),
      );
    }
  });

  it('lets the owner update the summary and finish the session, once', async () => {
    await assertFails(updateDoc(sessionRef('other'), { pnl: 5 }));
    await assertFails(updateDoc(sessionRef('enrolled'), { symbol: 'ETHUSDT' }));
    await assertFails(updateDoc(sessionRef('enrolled'), { tradeCount: 1.5 }));
    await assertSucceeds(
      updateDoc(sessionRef('enrolled'), { balance: 10020.5, pnl: 20.5, tradeCount: 1 }),
    );
    await assertFails(updateDoc(sessionRef('enrolled'), { status: 'finished' }));
    await assertSucceeds(
      updateDoc(sessionRef('enrolled'), { status: 'finished', endedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(sessionRef('enrolled'), { pnl: 9999 }));
    await assertFails(updateDoc(sessionRef('enrolled', 'done'), { status: 'active' }));
  });

  it('lets the owner save where an active replay was left', async () => {
    const resume = (extra: Record<string, unknown> = {}) => ({
      time: 1_620_003_600,
      interval: '15m',
      hideDates: true,
      speed: 2,
      drawings: [{ id: 1, kind: 'hline', price: 2300.5 }],
      ...extra,
    });
    await assertSucceeds(updateDoc(sessionRef('enrolled'), { resume: resume() }));
    await assertFails(updateDoc(sessionRef('other'), { resume: resume() }));
    await assertFails(updateDoc(sessionRef('admin'), { resume: resume() }));
    await assertFails(updateDoc(sessionRef('enrolled'), { resume: resume({ time: 1.5 }) }));
    await assertFails(updateDoc(sessionRef('enrolled'), { resume: resume({ interval: '1s' }) }));
    await assertFails(updateDoc(sessionRef('enrolled'), { resume: resume({ grade: 'A' }) }));
    await assertFails(updateDoc(sessionRef('enrolled'), { resume: 'here' }));
    await assertFails(
      updateDoc(sessionRef('enrolled'), {
        resume: resume({ drawings: Array.from({ length: 201 }, (_, id) => ({ id })) }),
      }),
    );
    await assertFails(updateDoc(sessionRef('enrolled', 'done'), { resume: resume() }));
  });

  it('lets only admins delete sessions with entries and their trades', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'practiceSessions/s1'), { tradeCount: 1 });
    });
    await assertFails(deleteDoc(tradeRef('enrolled')));
    await assertFails(deleteDoc(sessionRef('enrolled')));
    await assertFails(deleteDoc(sessionRef('enrolled', 'done')));
    await assertSucceeds(deleteDoc(tradeRef('admin')));
    await assertSucceeds(deleteDoc(sessionRef('admin')));
    await assertSucceeds(deleteDoc(sessionRef('admin', 'done')));
  });

  it('lets the owner discard active free practice without entries', async () => {
    // Its orders that never filled go with it; an entry (open or closed) never does.
    await assertFails(deleteDoc(tradeRef('enrolled')));
    await assertFails(deleteDoc(tradeRef('other', 'p1')));
    await assertFails(deleteDoc(sessionRef('other')));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), 'practiceSessions/s1/trades/t1'));
    });
    // As the app does it: its orders and the session in one batch.
    const db = as('enrolled');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'practiceSessions/s1/trades/p1'));
    batch.delete(doc(db, 'practiceSessions/s1'));
    await assertSucceeds(batch.commit());
    // A finished session stays, whatever its count.
    await assertFails(deleteDoc(sessionRef('enrolled', 'done')));
    // So does an evaluation attempt, entries or not.
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'evaluations/e9'), { title: 'E9' });
      await setDoc(doc(db, 'practiceSessions/e9_enrolled'), {
        ...session('enrolled', { evaluationId: 'e9', durationMinutes: 30 }),
        startedAt: new Date(),
      });
      await setDoc(doc(db, 'practiceSessions/e9_enrolled/trades/p1'), {
        ...limitOrder('enrolled'),
        openedAt: new Date(),
      });
    });
    await assertFails(deleteDoc(tradeRef('enrolled', 'p1', 'e9_enrolled')));
    await assertFails(deleteDoc(sessionRef('enrolled', 'e9_enrolled')));
  });

  it('lets admins query finished free practice without entries to purge it', async () => {
    const empty = query(
      collection(as('admin'), 'practiceSessions'),
      where('evaluationId', '==', null),
      where('status', '==', 'finished'),
      where('tradeCount', '==', 0),
      limit(200),
    );
    await assertSucceeds(getDocs(empty));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('admin'), 'practiceSessions/done/trades'),
          where('status', 'in', ['open', 'closed']),
        ),
      ),
    );
  });

  it('lets the owner open valid trades in an active session', async () => {
    await assertSucceeds(setDoc(tradeRef('enrolled', 't2'), trade('enrolled')));
    await assertSucceeds(
      setDoc(tradeRef('enrolled', 't3'), trade('enrolled', { side: 'short', stopLoss: null })),
    );
    await assertFails(setDoc(tradeRef('other', 't4'), trade('other')));
    await assertFails(setDoc(tradeRef('admin', 't4'), trade('admin')));
    await assertFails(setDoc(tradeRef('enrolled', 't4', 'done'), trade('enrolled')));
    await assertFails(setDoc(tradeRef('enrolled', 't4'), trade('enrolled', { status: 'closed' })));
    await assertFails(setDoc(tradeRef('enrolled', 't4'), trade('enrolled', { side: 'up' })));
    await assertFails(setDoc(tradeRef('enrolled', 't4'), trade('enrolled', { quantity: 0 })));
    await assertFails(setDoc(tradeRef('enrolled', 't4'), trade('enrolled', { stopLoss: -1 })));
    await assertFails(setDoc(tradeRef('enrolled', 't4'), trade('enrolled', { pnl: 100 })));
    await assertFails(
      setDoc(tradeRef('enrolled', 't4'), trade('enrolled', { orderType: 'iceberg' })),
    );
    await assertFails(
      setDoc(tradeRef('enrolled', 't4'), trade('enrolled', { orderPrice: 50000.5 })),
    );
  });

  it('keeps the stop loss a trade was placed with, unchangeable', async () => {
    await assertSucceeds(
      setDoc(tradeRef('enrolled', 'i1'), trade('enrolled', { initialStopLoss: 49000 })),
    );
    await assertSucceeds(
      setDoc(
        tradeRef('enrolled', 'i2'),
        trade('enrolled', { stopLoss: null, initialStopLoss: null }),
      ),
    );
    await assertFails(
      setDoc(tradeRef('enrolled', 'i3'), trade('enrolled', { initialStopLoss: 48000 })),
    );
    await assertFails(
      setDoc(tradeRef('enrolled', 'i4'), trade('enrolled', { initialStopLoss: null })),
    );
    await assertFails(updateDoc(tradeRef('enrolled', 'i1'), { initialStopLoss: 49900 }));
    await assertSucceeds(updateDoc(tradeRef('enrolled', 'i1'), { stopLoss: 49900 }));
  });

  it('places limit and stop orders as pending at their price', async () => {
    await assertSucceeds(setDoc(tradeRef('enrolled', 'p2'), limitOrder('enrolled')));
    await assertSucceeds(
      setDoc(
        tradeRef('enrolled', 'p3'),
        limitOrder('enrolled', { orderType: 'stop', stopLoss: null }),
      ),
    );
    await assertFails(
      setDoc(tradeRef('enrolled', 'p4'), limitOrder('enrolled', { status: 'open' })),
    );
    await assertFails(
      setDoc(tradeRef('enrolled', 'p4'), limitOrder('enrolled', { orderPrice: null })),
    );
    await assertFails(
      setDoc(tradeRef('enrolled', 'p4'), limitOrder('enrolled', { entryPrice: 1 })),
    );
    await assertFails(
      setDoc(tradeRef('enrolled', 'p4'), limitOrder('enrolled', { entryTime: 1_620_003_600 })),
    );
  });

  it('lets the owner move, fill or cancel a pending order, once', async () => {
    const order = tradeRef('enrolled', 'p1');
    await assertFails(updateDoc(tradeRef('other', 'p1'), { stopLoss: 49100 }));
    await assertSucceeds(
      updateDoc(order, {
        orderPrice: 49600,
        entryPrice: 49600,
        stopLoss: 49100,
        takeProfit: 52000,
      }),
    );
    await assertFails(updateDoc(order, { orderPrice: 49700 }));
    // Its size too (edited from the order panel), never to nothing.
    await assertSucceeds(updateDoc(order, { quantity: 5 }));
    await assertFails(updateDoc(order, { quantity: 0 }));
    await assertFails(updateDoc(order, { quantity: '5' }));
    await assertFails(
      updateDoc(order, {
        status: 'closed',
        exitPrice: 1,
        exitTime: 1_620_003_600,
        exitReason: 'manual',
        pnl: 0,
        closedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(order, {
        status: 'open',
        entryPrice: 49600,
        entryTime: 1_620_000_000,
        filledAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      updateDoc(order, {
        status: 'open',
        entryPrice: 49550,
        entryTime: 1_620_003_600,
        filledAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(order, { status: 'cancelled', closedAt: serverTimestamp() }));
    // Once filled, its size is fixed.
    await assertFails(updateDoc(order, { quantity: 2 }));

    await assertSucceeds(setDoc(tradeRef('enrolled', 'p2'), limitOrder('enrolled')));
    await assertSucceeds(
      updateDoc(tradeRef('enrolled', 'p2'), { status: 'cancelled', closedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(tradeRef('enrolled', 'p2'), { stopLoss: 49000 }));
  });

  it('shows trades to the session owner and admins only', async () => {
    await assertSucceeds(getDocs(collection(as('enrolled'), 'practiceSessions/s1/trades')));
    await assertSucceeds(getDocs(collection(as('admin'), 'practiceSessions/s1/trades')));
    await assertFails(getDocs(collection(as('other'), 'practiceSessions/s1/trades')));
    await assertFails(getDoc(tradeRef(null)));
  });

  it('lets only staff count trades across sessions (mentor dashboard)', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const closed = { ...trade('enrolled'), status: 'closed', closedAt: new Date() };
      await setDoc(doc(db, 'practiceSessions/done/trades/w1'), { ...closed, pnl: 12 });
      await setDoc(doc(db, 'practiceSessions/done/trades/l1'), { ...closed, pnl: -5 });
    });
    const closedTrades = (uid: string) =>
      query(
        collectionGroup(as(uid), 'trades'),
        where('uid', '==', 'enrolled'),
        where('status', '==', 'closed'),
        where('closedAt', '>=', new Date(Date.now() - 86_400_000)),
      );
    for (const uid of ['trainer', 'admin']) {
      const closed = await assertSucceeds(
        getAggregateFromServer(closedTrades(uid), { n: count() }),
      );
      const won = await assertSucceeds(
        getAggregateFromServer(query(closedTrades(uid), where('pnl', '>', 0)), { n: count() }),
      );
      expect([closed.data().n, won.data().n]).toEqual([2, 1]);
    }
    await assertFails(getDocs(closedTrades('enrolled')));
    await assertFails(getDocs(collectionGroup(as('student'), 'trades')));
    await assertFails(getDocs(collectionGroup(as(null), 'trades')));
  });

  it('moves stops of an open trade, closes it once and never edits its entry', async () => {
    await assertFails(updateDoc(tradeRef('other'), close()));
    await assertFails(updateDoc(tradeRef('enrolled'), { ...close(), entryPrice: 1 }));
    await assertFails(updateDoc(tradeRef('enrolled'), close({ exitReason: 'magic' })));
    await assertFails(updateDoc(tradeRef('enrolled'), close({ exitTime: 1 })));
    await assertFails(updateDoc(tradeRef('enrolled'), { stopLoss: 48000, entryPrice: 1 }));
    await assertFails(updateDoc(tradeRef('other'), { stopLoss: 48000 }));
    await assertSucceeds(updateDoc(tradeRef('enrolled'), { stopLoss: 48000, takeProfit: 55000 }));
    await assertFails(updateDoc(tradeRef('enrolled'), { stopLoss: -1 }));
    await assertSucceeds(updateDoc(tradeRef('enrolled'), close({ exitReason: 'stopLoss' })));
    await assertFails(updateDoc(tradeRef('enrolled'), close({ pnl: 5000 })));
    await assertFails(updateDoc(tradeRef('enrolled'), { stopLoss: 47000 }));
  });

  it('keeps a journal entry on each trade until the session ends', async () => {
    await assertSucceeds(
      setDoc(tradeRef('enrolled', 'j1'), trade('enrolled', { journal: 'Rechazo en soporte H1' })),
    );
    await assertFails(
      setDoc(tradeRef('enrolled', 'j2'), trade('enrolled', { journal: 'x'.repeat(281) })),
    );
    await assertFails(setDoc(tradeRef('enrolled', 'j2'), trade('enrolled', { journal: 5 })));
    await assertSucceeds(updateDoc(tradeRef('enrolled'), { journal: 'Ruptura y retesteo' }));
    await assertFails(updateDoc(tradeRef('other'), { journal: 'No es mío' }));
    await assertFails(updateDoc(tradeRef('enrolled'), { journal: 'Y muevo', stopLoss: 1 }));
    await assertSucceeds(updateDoc(tradeRef('enrolled'), close()));
    // Still while the session runs, even closed...
    await assertSucceeds(updateDoc(tradeRef('enrolled'), { journal: 'Escrito al cerrar' }));
    await assertFails(updateDoc(tradeRef('enrolled'), { journal: 'Y cambio el P/L', pnl: 1 }));
    // ...but not once it is finished.
    await assertSucceeds(
      updateDoc(sessionRef('enrolled'), { status: 'finished', endedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(tradeRef('enrolled'), { journal: 'Escrito después' }));
  });

  it('closes a trade on a margin stop out', async () => {
    await assertSucceeds(setDoc(tradeRef('enrolled', 't2'), trade('enrolled')));
    await assertSucceeds(updateDoc(tradeRef('enrolled', 't2'), close({ exitReason: 'stopOut' })));
  });
});

describe('trainers', () => {
  it('can be appointed by admins only', async () => {
    await assertSucceeds(updateDoc(doc(as('admin'), 'users/student'), { role: 'trainer' }));
    await assertFails(updateDoc(doc(as('trainer'), 'users/enrolled'), { role: 'trainer' }));
    await assertFails(updateDoc(doc(as('trainer'), 'users/trainer'), { role: 'admin' }));
    await assertFails(updateDoc(doc(as('student'), 'users/student'), { role: 'admin' }));
    await assertFails(updateDoc(doc(as('enrolled'), 'users/student'), { role: 'trainer' }));
  });

  it('read users and enrollments', async () => {
    await assertSucceeds(getDocs(collection(as('trainer'), 'users')));
    await assertSucceeds(getDocs(collection(as('trainer'), 'enrollments')));
    await assertFails(deleteDoc(doc(as('trainer'), 'users/student')));
  });

  it("set students' mentorships, and nothing else", async () => {
    await assertSucceeds(
      updateDoc(doc(as('trainer'), 'users/student'), { mentorshipIds: ['m1', 'm2'] }),
    );
    await assertSucceeds(updateDoc(doc(as('trainer'), 'users/student'), { mentorshipIds: [] }));
    await assertFails(updateDoc(doc(as('trainer'), 'users/student'), { mentorshipIds: 'm1' }));
    await assertFails(
      updateDoc(doc(as('trainer'), 'users/student'), {
        mentorshipIds: Array.from({ length: 21 }, (_, i) => `m${i}`),
      }),
    );
    await assertFails(
      updateDoc(doc(as('trainer'), 'users/student'), { mentorshipIds: ['m1'], role: 'trainer' }),
    );
    await assertFails(updateDoc(doc(as('trainer'), 'users/student'), { displayName: 'X' }));
    await assertFails(updateDoc(doc(as('trainer'), 'users/admin'), { mentorshipIds: ['m1'] }));
    await assertFails(updateDoc(doc(as('trainer'), 'users/trainer'), { mentorshipIds: ['m1'] }));
    await assertFails(updateDoc(doc(as('enrolled'), 'users/student'), { mentorshipIds: ['m1'] }));
  });

  describe('granting academy access', () => {
    const grant = (extra: Record<string, unknown> = {}) => ({
      academy: true,
      courses: [],
      updatedAt: serverTimestamp(),
      updatedBy: 'trainer',
      ...extra,
    });
    const enrollment = (uid: string) => doc(as('trainer'), `enrollments/${uid}`);

    beforeEach(() =>
      env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'users/partial'), { uid: 'partial', role: 'student' });
        await setDoc(doc(db, 'users/enrolled'), { uid: 'enrolled', role: 'student' });
      }),
    );

    it('lets trainers open the academy to a new student', async () => {
      await assertSucceeds(setDoc(enrollment('student'), grant()));
    });

    it('lets trainers open it to a pending student, keeping the courses', async () => {
      await assertSucceeds(setDoc(enrollment('partial'), grant({ courses: ['forex-101'] })));
    });

    it('only lets trainers grant, signed by them, with the server time', async () => {
      await assertFails(setDoc(enrollment('student'), grant({ academy: false })));
      await assertFails(setDoc(enrollment('student'), grant({ updatedBy: 'admin' })));
      await assertFails(setDoc(enrollment('student'), grant({ updatedAt: new Date(0) })));
      await assertFails(setDoc(enrollment('student'), grant({ courses: ['forex-101'] })));
      await assertFails(setDoc(enrollment('student'), grant({ extra: 1 })));
      await assertFails(setDoc(enrollment('partial'), grant({ courses: [] })));
      await assertFails(setDoc(enrollment('partial'), grant({ courses: ['forex-101', 'pro'] })));
    });

    it('never lets trainers take access away or delete it', async () => {
      await assertFails(setDoc(enrollment('enrolled'), grant({ academy: false })));
      await assertFails(updateDoc(enrollment('enrolled'), { academy: false }));
      await assertFails(setDoc(enrollment('enrolled'), grant()));
      await assertFails(deleteDoc(enrollment('enrolled')));
    });

    it('keeps trainers away from staff accounts and missing users', async () => {
      await assertFails(setDoc(enrollment('admin'), grant()));
      await assertFails(setDoc(enrollment('trainer'), grant()));
      await assertFails(setDoc(enrollment('nobody'), grant()));
    });

    it('does not let students grant access', async () => {
      await assertFails(
        setDoc(doc(as('student'), 'enrollments/student'), grant({ updatedBy: 'student' })),
      );
      await assertFails(
        setDoc(doc(as('enrolled'), 'enrollments/student'), grant({ updatedBy: 'enrolled' })),
      );
    });
  });

  it('have academy access', async () => {
    await assertSucceeds(getDoc(doc(as('trainer'), 'materials/m1')));
  });
});

describe('evaluations', () => {
  const hour = 60 * 60 * 1000;
  const evaluation = (extra: Record<string, unknown> = {}) => ({
    title: 'Evaluación oro',
    description: '',
    symbol: 'PAXGUSDT',
    replayStart: 1_620_000_000_000,
    hideDates: true,
    startingBalance: 200,
    durationMinutes: 30,
    opensAt: new Date(Date.now() - hour),
    closesAt: new Date(Date.now() + hour),
    studentIds: ['enrolled'],
    resultsPublished: false,
    createdBy: 'trainer',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });
  const attempt = (uid: string, extra: Record<string, unknown> = {}) => ({
    uid,
    userName: 'Ana',
    symbol: 'PAXGUSDT',
    interval: '15m',
    replayStart: 1_620_000_000_000,
    startingBalance: 200,
    balance: 200,
    pnl: 0,
    tradeCount: 0,
    status: 'active',
    startedAt: serverTimestamp(),
    evaluationId: 'e1',
    durationMinutes: 30,
    ...extra,
  });
  const trade = {
    uid: 'enrolled',
    side: 'long',
    orderType: 'market',
    orderPrice: null,
    placedTime: 1_620_000_000,
    quantity: 1,
    entryPrice: 1800,
    entryTime: 1_620_000_000,
    stopLoss: null,
    takeProfit: null,
    status: 'open',
    openedAt: serverTimestamp(),
  };
  const evalRef = (uid: string | null, id = 'e1') => doc(as(uid), `evaluations/${id}`);
  const attemptRef = (uid: string | null, id = 'e1_enrolled') =>
    doc(as(uid), `practiceSessions/${id}`);
  const seed = (path: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));
  const seeded = (data: Record<string, unknown>) => ({
    ...data,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  beforeEach(async () => {
    await seed('enrollments/other', { academy: true, courses: [] });
    await seed('evaluations/e1', seeded(evaluation()));
  });

  it('are set up by trainers and admins only', async () => {
    await assertSucceeds(setDoc(evalRef('trainer', 'e2'), evaluation()));
    await assertSucceeds(setDoc(evalRef('admin', 'e3'), evaluation({ createdBy: 'admin' })));
    await assertFails(setDoc(evalRef('enrolled', 'e4'), evaluation({ createdBy: 'enrolled' })));
    await assertFails(setDoc(evalRef(null, 'e4'), evaluation()));
    await assertFails(setDoc(evalRef('trainer', 'e4'), evaluation({ createdBy: 'admin' })));
    await assertSucceeds(deleteDoc(evalRef('trainer', 'e2')));
    await assertFails(deleteDoc(evalRef('enrolled')));
  });

  it('validates an evaluation', async () => {
    const create = (extra: Record<string, unknown>) =>
      setDoc(evalRef('trainer', 'e5'), evaluation(extra));
    await assertFails(create({ title: '' }));
    await assertFails(create({ durationMinutes: 2 }));
    await assertFails(create({ durationMinutes: 30.5 }));
    await assertFails(create({ closesAt: new Date(Date.now() - 2 * hour) }));
    await assertFails(create({ studentIds: 'enrolled' }));
    await assertFails(create({ grade: 'A' }));
  });

  it('take a pace from the list, or none for free speed', async () => {
    const create = (id: string, extra: Record<string, unknown>) =>
      setDoc(evalRef('trainer', id), evaluation(extra));
    await assertSucceeds(create('p1', { pace: 60 }));
    await assertSucceeds(create('p2', { pace: 900 }));
    await assertSucceeds(create('p3', { pace: 1 }));
    await assertFails(create('p4', { pace: 120 }));
    await assertFails(create('p5', { pace: '60' }));
  });

  it('say how the chart shows the news, or nothing for revealed at their time', async () => {
    const create = (id: string, extra: Record<string, unknown>) =>
      setDoc(evalRef('trainer', id), evaluation(extra));
    await assertSucceeds(create('n1', { news: 'reveal' }));
    await assertSucceeds(create('n2', { news: 'impact' }));
    await assertSucceeds(create('n3', { news: 'off' }));
    await assertFails(create('n4', { news: 'full' }));
  });

  it('take a passing score from 0 to 100, or none for 70', async () => {
    const create = (id: string, extra: Record<string, unknown>) =>
      setDoc(evalRef('trainer', id), evaluation(extra));
    await assertSucceeds(create('s1', { passingScore: 70 }));
    await assertSucceeds(create('s2', { passingScore: 0 }));
    await assertSucceeds(create('s3', { passingScore: 100 }));
    await assertFails(create('s4', { passingScore: 101 }));
    await assertFails(create('s5', { passingScore: 65.5 }));
    await assertFails(create('s6', { passingScore: '70' }));
  });

  it('keep their author when edited', async () => {
    await assertSucceeds(
      updateDoc(evalRef('admin'), { title: 'Nuevo', updatedAt: serverTimestamp() }),
    );
    await assertFails(
      updateDoc(evalRef('admin'), { createdBy: 'admin', updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(evalRef('enrolled'), { title: 'x', updatedAt: serverTimestamp() }));
  });

  it('are visible to their students and staff', async () => {
    await assertSucceeds(getDoc(evalRef('enrolled')));
    await assertSucceeds(getDoc(evalRef('trainer')));
    await assertFails(getDoc(evalRef('other')));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('enrolled'), 'evaluations'),
          where('studentIds', 'array-contains', 'enrolled'),
        ),
      ),
    );
    await assertFails(getDocs(collection(as('enrolled'), 'evaluations')));
    await assertSucceeds(getDocs(collection(as('trainer'), 'evaluations')));
  });

  it('take one attempt per assigned student, inside the window', async () => {
    await assertFails(setDoc(attemptRef('enrolled', 'other-id'), attempt('enrolled')));
    await assertFails(setDoc(attemptRef('other', 'e1_other'), attempt('other')));
    await assertFails(setDoc(attemptRef('enrolled'), attempt('enrolled', { symbol: 'BTCUSDT' })));
    await assertFails(setDoc(attemptRef('enrolled'), attempt('enrolled', { replayStart: 1 })));
    await assertFails(
      setDoc(attemptRef('enrolled'), attempt('enrolled', { durationMinutes: 600 })),
    );
    await assertFails(
      setDoc(attemptRef('enrolled'), attempt('enrolled', { startingBalance: 100000 })),
    );
    await assertFails(
      setDoc(attemptRef('enrolled', 'e9_enrolled'), attempt('enrolled', { evaluationId: 'e9' })),
    );
    await assertSucceeds(setDoc(attemptRef('enrolled'), attempt('enrolled')));
    // Starting again would overwrite the first attempt.
    await assertFails(setDoc(attemptRef('enrolled'), attempt('enrolled')));
  });

  it('take attempts from trainers and admins assigned to them, as from students', async () => {
    // Not assigned: staff read every evaluation but only take the ones given to them.
    await assertFails(setDoc(attemptRef('admin', 'e1_admin'), attempt('admin')));
    await seed(
      'evaluations/staff',
      seeded(evaluation({ studentIds: ['enrolled', 'admin', 'trainer'] })),
    );
    for (const uid of ['admin', 'trainer']) {
      await assertSucceeds(
        setDoc(attemptRef(uid, `staff_${uid}`), attempt(uid, { evaluationId: 'staff' })),
      );
    }
  });

  it('cannot be started outside the window', async () => {
    await seed(
      'evaluations/later',
      seeded(
        evaluation({
          opensAt: new Date(Date.now() + hour),
          closesAt: new Date(Date.now() + 2 * hour),
        }),
      ),
    );
    await seed(
      'evaluations/past',
      seeded(
        evaluation({
          opensAt: new Date(Date.now() - 2 * hour),
          closesAt: new Date(Date.now() - hour),
        }),
      ),
    );
    await assertFails(
      setDoc(
        attemptRef('enrolled', 'later_enrolled'),
        attempt('enrolled', { evaluationId: 'later' }),
      ),
    );
    await assertFails(
      setDoc(
        attemptRef('enrolled', 'past_enrolled'),
        attempt('enrolled', { evaluationId: 'past' }),
      ),
    );
  });

  it('keeps free sessions free of a time limit', async () => {
    const free = attempt('enrolled', { evaluationId: null, durationMinutes: 30 });
    await assertFails(setDoc(attemptRef('enrolled', 'free'), free));
  });

  it('stop taking orders when the time is up', async () => {
    await seed('practiceSessions/e1_enrolled', {
      ...attempt('enrolled'),
      startedAt: new Date(Date.now() - 31 * 60 * 1000),
    });
    await seed('practiceSessions/e1_enrolled/trades/t1', { ...trade, openedAt: new Date() });
    const tradeRef = (id: string) =>
      doc(as('enrolled'), `practiceSessions/e1_enrolled/trades/${id}`);
    await assertFails(setDoc(tradeRef('t2'), trade));
    // Two more minutes to close what is open and finish.
    await assertSucceeds(
      updateDoc(tradeRef('t1'), {
        status: 'closed',
        exitPrice: 1810,
        exitTime: 1_620_001_800,
        exitReason: 'sessionEnd',
        pnl: 10,
        closedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      updateDoc(attemptRef('enrolled'), {
        balance: 210,
        pnl: 10,
        tradeCount: 1,
        status: 'finished',
        endedAt: serverTimestamp(),
      }),
    );
  });

  it('lock an attempt after its grace period', async () => {
    await seed('practiceSessions/e1_enrolled', {
      ...attempt('enrolled'),
      startedAt: new Date(Date.now() - 33 * 60 * 1000),
    });
    await assertFails(updateDoc(attemptRef('enrolled'), { pnl: 500, balance: 700 }));
    await assertFails(
      updateDoc(attemptRef('enrolled'), {
        resume: { time: 1, interval: '15m', hideDates: true, speed: 1, drawings: [] },
      }),
    );
  });

  it('close an attempt left open past its time, and nothing else', async () => {
    await seed('practiceSessions/e1_enrolled', {
      ...attempt('enrolled'),
      startedAt: new Date(Date.now() - 90 * 60 * 1000),
    });
    await seed('practiceSessions/e1_enrolled/trades/t1', { ...trade, openedAt: new Date() });
    await seed('practiceSessions/e1_enrolled/trades/p1', {
      ...trade,
      orderType: 'limit',
      orderPrice: 1790,
      entryPrice: 1790,
      status: 'pending',
      openedAt: new Date(),
    });
    const tradeRef = (id: string) =>
      doc(as('enrolled'), `practiceSessions/e1_enrolled/trades/${id}`);
    const close = (exitReason: string) => ({
      status: 'closed',
      exitPrice: 1810,
      exitTime: 1_620_001_800,
      exitReason,
      pnl: 10,
      closedAt: serverTimestamp(),
    });
    await assertFails(setDoc(tradeRef('t2'), trade));
    await assertFails(updateDoc(tradeRef('t1'), { stopLoss: 1700 }));
    await assertFails(updateDoc(tradeRef('t1'), close('manual')));
    await assertFails(updateDoc(tradeRef('p1'), { orderPrice: 1795, entryPrice: 1795 }));
    await assertSucceeds(updateDoc(tradeRef('t1'), close('sessionEnd')));
    await assertSucceeds(
      updateDoc(tradeRef('p1'), { status: 'cancelled', closedAt: serverTimestamp() }),
    );
    // Still active: the summary can only go with closing it.
    await assertFails(updateDoc(attemptRef('enrolled'), { pnl: 10, balance: 210 }));
    await assertFails(
      updateDoc(attemptRef('enrolled'), {
        status: 'finished',
        endedAt: serverTimestamp(),
        resume: { time: 1, interval: '15m', hideDates: true, speed: 1, drawings: [] },
      }),
    );
    await assertSucceeds(
      updateDoc(attemptRef('enrolled'), {
        balance: 210,
        pnl: 10,
        tradeCount: 1,
        status: 'finished',
        endedAt: serverTimestamp(),
      }),
    );
    // Once finished, nothing changes any more.
    await assertFails(updateDoc(attemptRef('enrolled'), { pnl: 500 }));
  });

  it('take orders while the time runs', async () => {
    await assertSucceeds(setDoc(attemptRef('enrolled'), attempt('enrolled')));
    await assertSucceeds(
      setDoc(doc(as('enrolled'), 'practiceSessions/e1_enrolled/trades/t1'), trade),
    );
  });

  it('let trainers review sessions and trades, and restart attempts but not free practice', async () => {
    await seed('practiceSessions/e1_enrolled', { ...attempt('enrolled'), startedAt: new Date() });
    await seed('practiceSessions/e1_enrolled/trades/t1', { ...trade, openedAt: new Date() });
    await seed('practiceSessions/free', {
      ...attempt('enrolled', { evaluationId: null }),
      startedAt: new Date(),
    });
    await seed('practiceSessions/free/trades/t1', { ...trade, openedAt: new Date() });
    await assertSucceeds(getDocs(collection(as('trainer'), 'practiceSessions')));
    await assertSucceeds(getDocs(collection(as('trainer'), 'practiceSessions/e1_enrolled/trades')));
    await assertFails(deleteDoc(doc(as('trainer'), 'practiceSessions/free/trades/t1')));
    await assertFails(deleteDoc(doc(as('trainer'), 'practiceSessions/free')));
    await assertFails(deleteDoc(attemptRef('enrolled')));
    await assertSucceeds(deleteDoc(doc(as('trainer'), 'practiceSessions/e1_enrolled/trades/t1')));
    await assertSucceeds(deleteDoc(attemptRef('trainer')));
    // Deleted, the student can take it again.
    await assertSucceeds(setDoc(attemptRef('enrolled'), attempt('enrolled')));
  });

  it('let staff add minutes to an open attempt, which then takes orders for longer', async () => {
    await seed('practiceSessions/e1_enrolled', {
      ...attempt('enrolled'),
      startedAt: new Date(Date.now() - 31 * 60 * 1000),
    });
    const tradeRef = doc(as('enrolled'), 'practiceSessions/e1_enrolled/trades/t2');
    await assertFails(setDoc(tradeRef, trade));
    await assertFails(updateDoc(attemptRef('enrolled'), { extraMinutes: 10 }));
    await assertFails(updateDoc(attemptRef('trainer'), { extraMinutes: 10.5 }));
    await assertFails(updateDoc(attemptRef('trainer'), { extraMinutes: 601 }));
    await assertFails(updateDoc(attemptRef('trainer'), { extraMinutes: 10, pnl: 5 }));
    await assertSucceeds(updateDoc(attemptRef('trainer'), { extraMinutes: 10 }));
    await assertSucceeds(setDoc(tradeRef, trade));
    await assertSucceeds(updateDoc(attemptRef('enrolled'), { pnl: 1, balance: 201 }));
    // Never fewer minutes.
    await assertFails(updateDoc(attemptRef('trainer'), { extraMinutes: 5 }));
    // Not on free practice nor once finished.
    await seed('practiceSessions/free', {
      ...attempt('enrolled', { evaluationId: null }),
      startedAt: new Date(),
    });
    await assertFails(updateDoc(doc(as('trainer'), 'practiceSessions/free'), { extraMinutes: 10 }));
    await seed('practiceSessions/done', { ...attempt('enrolled'), status: 'finished' });
    await assertFails(updateDoc(doc(as('trainer'), 'practiceSessions/done'), { extraMinutes: 10 }));
  });

  it('keep a staff-only record of adjustments, signed and never changed', async () => {
    const ref = (uid: string | null, id = 'a1') => doc(as(uid), `evaluations/e1/adjustments/${id}`);
    const adjustment = (by: string, extra: Record<string, unknown> = {}) => ({
      uid: 'enrolled',
      studentName: 'Ana',
      kind: 'extraTime',
      minutes: 10,
      reason: 'Se cortó internet',
      by,
      byName: 'Tomás',
      at: serverTimestamp(),
      ...extra,
    });
    await assertSucceeds(setDoc(ref('trainer'), adjustment('trainer')));
    await assertSucceeds(
      setDoc(ref('admin', 'a2'), adjustment('admin', { kind: 'reset', minutes: null })),
    );
    await assertFails(setDoc(ref('trainer', 'a3'), adjustment('admin')));
    await assertFails(setDoc(ref('trainer', 'a3'), adjustment('trainer', { reason: '' })));
    await assertFails(setDoc(ref('trainer', 'a3'), adjustment('trainer', { minutes: 0 })));
    await assertFails(setDoc(ref('trainer', 'a3'), adjustment('trainer', { kind: 'reset' })));
    await assertFails(setDoc(ref('enrolled', 'a3'), adjustment('enrolled')));
    await assertSucceeds(getDoc(ref('trainer')));
    await assertFails(getDoc(ref('enrolled')));
    await assertFails(updateDoc(ref('trainer'), { reason: 'Otro' }));
    await assertFails(deleteDoc(ref('admin')));
  });

  it('let staff rate an attempt 1 to 5 (journal 1 to 10), which the student reads once results are out', async () => {
    const ref = (uid: string | null, student = 'enrolled') =>
      doc(as(uid), `evaluations/e1/rubrics/${student}`);
    const scores = { plan: 4, context: 2, management: 5, emotions: 3, journal: 8 };
    const rubric = (by: string, extra: Record<string, unknown> = {}) => ({
      uid: 'enrolled',
      scores,
      by,
      byName: 'Tomás',
      updatedAt: serverTimestamp(),
      ...extra,
    });
    await assertSucceeds(setDoc(ref('trainer'), rubric('trainer')));
    await assertSucceeds(setDoc(ref('admin'), rubric('admin')));
    await assertFails(setDoc(ref('trainer'), rubric('admin')));
    await assertFails(setDoc(ref('trainer', 'other'), rubric('trainer')));
    await assertFails(
      setDoc(ref('trainer'), rubric('trainer', { scores: { ...scores, emotions: 6 } })),
    );
    await assertFails(
      setDoc(ref('trainer'), rubric('trainer', { scores: { ...scores, plan: 0 } })),
    );
    // The journal is rated 1 to 10, and left out when the student wrote none.
    await assertSucceeds(
      setDoc(ref('trainer'), rubric('trainer', { scores: { ...scores, journal: 10 } })),
    );
    await assertFails(
      setDoc(ref('trainer'), rubric('trainer', { scores: { ...scores, journal: 11 } })),
    );
    await assertFails(
      setDoc(ref('trainer'), rubric('trainer', { scores: { ...scores, journal: 7.5 } })),
    );
    const { journal: _none, ...withoutJournal } = scores;
    await assertSucceeds(setDoc(ref('trainer'), rubric('trainer', { scores: withoutJournal })));
    await assertFails(
      setDoc(ref('trainer'), rubric('trainer', { scores: { ...scores, luck: 5 } })),
    );
    await assertFails(
      setDoc(ref('trainer'), rubric('trainer', { scores: { plan: 4, context: 3 } })),
    );
    // The criteria before 2026-11-11 are no longer written.
    await assertFails(
      setDoc(
        ref('trainer'),
        rubric('trainer', { scores: { plan: 4, risk: 3, stops: 5, context: 2, discipline: 4 } }),
      ),
    );
    await assertFails(setDoc(ref('trainer'), rubric('trainer', { grade: 'A' })));
    await assertFails(setDoc(ref('enrolled'), rubric('enrolled')));

    // Hidden from the student until the results are published, and from everyone else.
    await assertSucceeds(getDoc(ref('trainer')));
    await assertFails(getDoc(ref('enrolled')));
    await seed('evaluations/e1', seeded(evaluation({ resultsPublished: true })));
    await assertSucceeds(getDoc(ref('enrolled')));
    await assertFails(getDoc(ref('other')));
    await assertSucceeds(deleteDoc(ref('trainer')));
  });

  it('show the INDAB scores staff save to assigned students once results are out', async () => {
    const ref = (uid: string | null, student = 'enrolled') =>
      doc(as(uid), `evaluations/e1/grades/${student}`);
    const parts = { result: 60, risk: 80, discipline: 85, rubric: 77.5, journal: 50 };
    const grade = (by: string, extra: Record<string, unknown> = {}) => ({
      score: 71.5,
      parts,
      verdict: 'passed',
      failedBy: [],
      by,
      updatedAt: serverTimestamp(),
      ...extra,
    });
    await assertSucceeds(setDoc(ref('trainer'), grade('trainer')));
    await assertSucceeds(
      setDoc(ref('trainer'), grade('trainer', { verdict: 'failed', failedBy: ['stopOut'] })),
    );
    await assertFails(setDoc(ref('trainer'), grade('admin')));
    await assertFails(setDoc(ref('trainer'), grade('trainer', { score: 101 })));
    await assertFails(setDoc(ref('trainer'), grade('trainer', { parts: { ...parts, risk: -1 } })));
    await assertFails(setDoc(ref('trainer'), grade('trainer', { parts: { ...parts, luck: 50 } })));
    // The shape before verdicts is no longer written.
    await assertFails(
      setDoc(ref('trainer'), grade('trainer', { parts: { return: 60, risk: 80, rubric: 50 } })),
    );
    await assertFails(setDoc(ref('trainer'), grade('trainer', { verdict: 'great' })));
    await assertFails(setDoc(ref('trainer'), grade('trainer', { failedBy: ['luck'] })));
    await assertFails(setDoc(ref('enrolled'), grade('enrolled')));

    await assertSucceeds(getDoc(ref('trainer')));
    await assertFails(getDoc(ref('enrolled')));
    await seed('evaluations/e1', seeded(evaluation({ resultsPublished: true })));
    await assertSucceeds(getDoc(ref('enrolled')));
    await assertSucceeds(getDocs(collection(as('enrolled'), 'evaluations/e1/grades')));
    await assertFails(getDoc(ref('other')));
    await assertSucceeds(deleteDoc(ref('admin')));
  });
});

describe('ranking', () => {
  const finished = (uid: string, extra: Record<string, unknown> = {}) => ({
    uid,
    userName: uid,
    symbol: 'PAXGUSDT',
    interval: '15m',
    replayStart: 1_620_000_000_000,
    startingBalance: 200,
    balance: 220,
    pnl: 20,
    tradeCount: 3,
    status: 'finished',
    startedAt: new Date(),
    endedAt: new Date(),
    evaluationId: null,
    ...extra,
  });
  const seed = (path: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));
  const sessions = (uid: string | null) => collection(as(uid), 'practiceSessions');
  const evaluation = (resultsPublished: boolean) => ({
    title: 'Evaluación',
    studentIds: ['enrolled', 'other'],
    resultsPublished,
  });

  beforeEach(async () => {
    await seed('enrollments/other', { academy: true, courses: [] });
    await seed('practiceSessions/f1', finished('enrolled'));
    await seed('practiceSessions/e1_enrolled', finished('enrolled', { evaluationId: 'e1' }));
    await seed('practiceSessions/e2_enrolled', finished('enrolled', { evaluationId: 'e2' }));
    await seed('evaluations/e1', evaluation(true));
    await seed('evaluations/e2', evaluation(false));
  });

  it('never lists free sessions to other students', async () => {
    const free = (uid: string | null) =>
      getDocs(
        query(
          sessions(uid),
          where('evaluationId', '==', null),
          where('status', '==', 'finished'),
          where('endedAt', '>=', new Date(0)),
          orderBy('endedAt', 'desc'),
        ),
      );
    await assertFails(free('other'));
    await assertSucceeds(free('trainer'));
    await assertFails(free('student'));
    await assertFails(free(null));
    await assertFails(getDoc(doc(as('other'), 'practiceSessions/f1')));
  });

  it('shows evaluation results to others once published', async () => {
    const results = (uid: string, id: string) =>
      getDocs(query(sessions(uid), where('evaluationId', '==', id)));
    await assertSucceeds(getDoc(doc(as('other'), 'practiceSessions/e1_enrolled')));
    await assertFails(getDoc(doc(as('other'), 'practiceSessions/e2_enrolled')));
    await assertSucceeds(results('other', 'e1'));
    await assertFails(results('other', 'e2'));
    await assertFails(results('student', 'e1'));
    await assertSucceeds(results('trainer', 'e2'));
    // Trades stay private either way.
    await assertFails(getDocs(collection(as('other'), 'practiceSessions/e1_enrolled/trades')));
  });
});

describe('evaluation forms', () => {
  const hour = 60 * 60 * 1000;
  const exam = (extra: Record<string, unknown> = {}) => ({
    title: 'Fundamentos de trading',
    description: '',
    totalPoints: 100,
    passingPoints: 70,
    durationMinutes: 30,
    maxAttempts: 2,
    audience: 'selected',
    studentIds: ['enrolled'],
    opensAt: new Date(Date.now() - hour),
    closesAt: new Date(Date.now() + hour),
    questions: [
      {
        id: 'q1',
        type: 'single',
        text: '¿RSI?',
        imageUrl: '',
        options: ['a', 'b'],
        points: 100,
        partial: false,
      },
    ],
    published: true,
    resultsPublished: false,
    showAnswers: false,
    createdBy: 'trainer',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });
  const submission = (uid: string, attempt = 1, extra: Record<string, unknown> = {}) => ({
    examId: 'x1',
    uid,
    userName: 'Ana',
    attempt,
    status: 'inProgress',
    answers: {},
    startedAt: serverTimestamp(),
    submittedAt: null,
    ...extra,
  });
  const grade = (extra: Record<string, unknown> = {}) => ({
    examId: 'x1',
    uid: 'enrolled',
    attempt: 1,
    scores: { q1: 100 },
    comments: {},
    feedback: 'Bien',
    total: 100,
    passed: true,
    gradedBy: 'trainer',
    gradedAt: serverTimestamp(),
    ...extra,
  });
  const examRef = (uid: string | null, id = 'x1') => doc(as(uid), `examForms/${id}`);
  const subRef = (uid: string | null, id = 'x1_enrolled_1') =>
    doc(as(uid), `examSubmissions/${id}`);
  const gradeRef = (uid: string | null, id = 'x1_enrolled_1') => doc(as(uid), `examGrades/${id}`);
  const keyRef = (uid: string | null, id = 'x1') => doc(as(uid), `examKeys/${id}`);
  const seed = (path: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));
  const seededExam = (extra: Record<string, unknown> = {}) =>
    seed('examForms/x1', { ...exam(extra), createdAt: new Date(), updatedAt: new Date() });

  beforeEach(async () => {
    await seed('enrollments/other', { academy: true, courses: [] });
    await seededExam();
    await seed('examKeys/x1', { answers: { q1: [0] }, updatedAt: new Date() });
  });

  it('are built by trainers and admins only', async () => {
    await assertSucceeds(setDoc(examRef('trainer', 'x2'), exam()));
    await assertSucceeds(setDoc(examRef('admin', 'x3'), exam({ createdBy: 'admin' })));
    await assertFails(setDoc(examRef('enrolled', 'x4'), exam({ createdBy: 'enrolled' })));
    await assertFails(setDoc(examRef(null, 'x4'), exam()));
    await assertFails(setDoc(examRef('trainer', 'x4'), exam({ createdBy: 'admin' })));
    await assertSucceeds(
      updateDoc(examRef('admin'), { title: 'Nuevo', updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(examRef('enrolled'), { title: 'x', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(examRef('enrolled')));
    await assertSucceeds(deleteDoc(examRef('trainer')));
  });

  it('validates a form', async () => {
    const create = (extra: Record<string, unknown>) =>
      setDoc(examRef('trainer', 'x5'), exam(extra));
    await assertFails(create({ title: '' }));
    await assertFails(create({ totalPoints: 0 }));
    await assertFails(create({ passingPoints: 120 }));
    await assertFails(create({ maxAttempts: 4 }));
    await assertFails(create({ durationMinutes: 601 }));
    await assertFails(create({ audience: 'group' }));
    await assertFails(create({ closesAt: new Date(Date.now() - 2 * hour) }));
    await assertFails(create({ answers: { q1: [0] } }));
  });

  it('show published forms to their students only, never the answer key', async () => {
    await assertSucceeds(getDoc(examRef('enrolled')));
    await assertFails(getDoc(examRef('other')));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('enrolled'), 'examForms'),
          where('published', '==', true),
          where('studentIds', 'array-contains', 'enrolled'),
        ),
      ),
    );
    await assertFails(getDoc(keyRef('enrolled')));
    await assertSucceeds(getDoc(keyRef('trainer')));
    await assertFails(setDoc(keyRef('enrolled'), { answers: {}, updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(keyRef('trainer'), { answers: {}, updatedAt: serverTimestamp() }));

    // Forms for everyone: any student with academy access, not one without it.
    await seededExam({ audience: 'all', studentIds: [] });
    await assertSucceeds(getDoc(examRef('other')));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('other'), 'examForms'),
          where('published', '==', true),
          where('audience', '==', 'all'),
        ),
      ),
    );
    await assertFails(getDoc(examRef('student')));

    // Drafts stay with the staff.
    await seededExam({ audience: 'all', published: false });
    await assertFails(getDoc(examRef('enrolled')));
  });

  it('share the right answers once results are published with them', async () => {
    await seededExam({ resultsPublished: true });
    await assertFails(getDoc(keyRef('enrolled')));
    await seededExam({ resultsPublished: true, showAnswers: true });
    await assertSucceeds(getDoc(keyRef('enrolled')));
    await assertFails(getDoc(keyRef('other')));
  });

  it('take attempts from assigned students inside the window', async () => {
    await assertSucceeds(setDoc(subRef('enrolled'), submission('enrolled')));
    await assertFails(setDoc(subRef('other', 'x1_other_1'), submission('other')));
    await assertFails(setDoc(subRef('enrolled', 'x1_other_1'), submission('enrolled')));
    await assertFails(setDoc(subRef('enrolled', 'x1_enrolled_3'), submission('enrolled', 3)));
    await assertFails(
      setDoc(subRef('enrolled', 'x1_enrolled_2'), submission('enrolled', 2, { examId: 'x1' })),
    );
    await assertFails(
      setDoc(
        subRef('enrolled', 'x1_enrolled_1'),
        submission('enrolled', 1, { status: 'submitted' }),
      ),
    );

    await seededExam({
      opensAt: new Date(Date.now() + hour),
      closesAt: new Date(Date.now() + 2 * hour),
    });
    await assertFails(setDoc(subRef('enrolled'), submission('enrolled')));
  });

  it('let the student save and hand in an attempt once, then open the next', async () => {
    await assertSucceeds(setDoc(subRef('enrolled'), submission('enrolled')));
    const answers = { q1: { choices: [0], text: '' } };
    await assertSucceeds(updateDoc(subRef('enrolled'), { answers }));
    await assertFails(updateDoc(subRef('other'), { answers }));
    await assertFails(updateDoc(subRef('enrolled'), { attempt: 2 }));
    // The second attempt waits for the first.
    await assertFails(setDoc(subRef('enrolled', 'x1_enrolled_2'), submission('enrolled', 2)));
    await assertSucceeds(
      updateDoc(subRef('enrolled'), { status: 'submitted', submittedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(subRef('enrolled'), { answers: {} }));
    await assertSucceeds(setDoc(subRef('enrolled', 'x1_enrolled_2'), submission('enrolled', 2)));
    await assertSucceeds(getDoc(subRef('enrolled')));
    await assertSucceeds(getDoc(subRef('trainer')));
    await assertFails(getDoc(subRef('other')));
    await assertFails(deleteDoc(subRef('enrolled')));
  });

  it('stop taking answers after the time limit', async () => {
    await seed('examSubmissions/x1_enrolled_1', {
      ...submission('enrolled'),
      startedAt: new Date(Date.now() - 40 * 60 * 1000),
    });
    await assertFails(updateDoc(subRef('enrolled'), { answers: {} }));
    // Its time is up, so the next attempt can start.
    await assertSucceeds(setDoc(subRef('enrolled', 'x1_enrolled_2'), submission('enrolled', 2)));
  });

  it('are graded by staff, and students see grades once published', async () => {
    await seed('examSubmissions/x1_enrolled_1', {
      ...submission('enrolled', 1, { status: 'submitted' }),
      startedAt: new Date(),
      submittedAt: new Date(),
    });
    await assertSucceeds(setDoc(gradeRef('trainer'), grade()));
    await assertFails(setDoc(gradeRef('enrolled'), grade({ gradedBy: 'enrolled' })));
    await assertFails(setDoc(gradeRef('admin'), grade()));
    await assertFails(setDoc(gradeRef('trainer', 'x1_enrolled_2'), grade({ attempt: 2 })));
    await assertFails(setDoc(gradeRef('trainer'), grade({ total: -1 })));
    await assertFails(getDoc(gradeRef('enrolled')));
    await assertSucceeds(getDoc(gradeRef('trainer')));
    await seededExam({ resultsPublished: true });
    await assertSucceeds(getDoc(gradeRef('enrolled')));
    await assertFails(getDoc(gradeRef('other')));
  });
});

describe('mentorships', () => {
  const hour = 60 * 60 * 1000;
  const mentorship = (extra: Record<string, unknown> = {}) => ({
    name: 'Mentoría oro 2026',
    description: '',
    mentorIds: ['trainer'],
    startDate: '2026-10-01',
    endDate: null,
    active: true,
    createdBy: 'admin',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });
  const ref = (uid: string | null, id = 'm1') => doc(as(uid), `mentorships/${id}`);
  const seed = (path: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));
  const stamps = { createdAt: new Date(), updatedAt: new Date() };
  const audience = {
    studentIds: [],
    mentorshipIds: ['m1'],
    opensAt: new Date(Date.now() - hour),
    closesAt: new Date(Date.now() + hour),
    createdBy: 'trainer',
    ...stamps,
  };

  beforeEach(async () => {
    await seed('mentorships/m1', { ...mentorship(), ...stamps });
    await seed('mentorships/m2', { ...mentorship({ name: 'Otra' }), ...stamps });
    // `enrolled` belongs to m1; `other` has academy access but no mentorship.
    await seed('users/enrolled', { uid: 'enrolled', role: 'student', mentorshipIds: ['m1'] });
    await seed('users/other', { uid: 'other', role: 'student' });
    await seed('enrollments/other', { academy: true, courses: [] });
  });

  it('are managed by admins only', async () => {
    await assertSucceeds(setDoc(ref('admin', 'm3'), mentorship()));
    await assertSucceeds(
      updateDoc(ref('admin'), {
        active: false,
        endDate: '2026-12-31',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(setDoc(ref('trainer', 'm4'), mentorship({ createdBy: 'trainer' })));
    await assertFails(updateDoc(ref('trainer'), { name: 'x', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref('enrolled', 'm4'), mentorship({ createdBy: 'enrolled' })));
    await assertFails(setDoc(ref('admin', 'm4'), mentorship({ createdBy: 'trainer' })));
    await assertFails(deleteDoc(ref('trainer')));
    await assertSucceeds(deleteDoc(ref('admin')));
  });

  it('validates a mentorship', async () => {
    const create = (extra: Record<string, unknown>) =>
      setDoc(ref('admin', 'm5'), mentorship(extra));
    await assertFails(create({ name: '' }));
    await assertFails(create({ name: 'x'.repeat(81) }));
    await assertFails(create({ startDate: '1 oct' }));
    await assertFails(create({ endDate: '2026-09-01' }));
    await assertFails(create({ mentorIds: 'trainer' }));
    await assertFails(create({ studentIds: ['enrolled'] }));
    await assertSucceeds(create({ endDate: '2027-03-31' }));
  });

  it('are read by staff and by their own students', async () => {
    await assertSucceeds(getDocs(collection(as('trainer'), 'mentorships')));
    await assertSucceeds(getDoc(ref('enrolled')));
    await assertFails(getDoc(ref('enrolled', 'm2')));
    await assertFails(getDoc(ref('other')));
    await assertFails(getDocs(collection(as('enrolled'), 'mentorships')));
    await assertFails(getDoc(ref(null)));
  });

  it('are assigned to students by admins and trainers, never by the student', async () => {
    await assertSucceeds(
      updateDoc(doc(as('admin'), 'users/other'), { mentorshipIds: ['m1', 'm2'] }),
    );
    await assertSucceeds(updateDoc(doc(as('admin'), 'users/other'), { mentorshipIds: [] }));
    await assertFails(updateDoc(doc(as('admin'), 'users/other'), { mentorshipIds: 'm1' }));
    await assertFails(updateDoc(doc(as('other'), 'users/other'), { mentorshipIds: ['m1'] }));
    await assertSucceeds(updateDoc(doc(as('trainer'), 'users/other'), { mentorshipIds: ['m1'] }));
  });

  it('give their students the evaluations assigned to the mentorship', async () => {
    await seed('evaluations/e1', {
      title: 'Evaluación oro',
      description: '',
      symbol: 'XAUUSDT',
      replayStart: 1_620_000_000_000,
      hideDates: true,
      startingBalance: 200,
      durationMinutes: 30,
      resultsPublished: false,
      ...audience,
    });
    await assertSucceeds(getDoc(doc(as('enrolled'), 'evaluations/e1')));
    await assertFails(getDoc(doc(as('other'), 'evaluations/e1')));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('enrolled'), 'evaluations'),
          where('mentorshipIds', 'array-contains-any', ['m1']),
        ),
      ),
    );
    await assertFails(
      getDocs(
        query(
          collection(as('enrolled'), 'evaluations'),
          where('mentorshipIds', 'array-contains-any', ['m2']),
        ),
      ),
    );
    const attempt = (uid: string) => ({
      uid,
      userName: 'Ana',
      symbol: 'XAUUSDT',
      interval: '15m',
      replayStart: 1_620_000_000_000,
      startingBalance: 200,
      balance: 200,
      pnl: 0,
      tradeCount: 0,
      status: 'active',
      startedAt: serverTimestamp(),
      evaluationId: 'e1',
      durationMinutes: 30,
    });
    await assertSucceeds(
      setDoc(doc(as('enrolled'), 'practiceSessions/e1_enrolled'), attempt('enrolled')),
    );
    await assertFails(setDoc(doc(as('other'), 'practiceSessions/e1_other'), attempt('other')));
  });

  it('give their students the forms assigned to the mentorship', async () => {
    await seed('examForms/x1', {
      title: 'Fundamentos',
      description: '',
      totalPoints: 10,
      passingPoints: 5,
      durationMinutes: 0,
      maxAttempts: 1,
      audience: 'selected',
      questions: [],
      published: true,
      resultsPublished: false,
      showAnswers: false,
      ...audience,
    });
    await assertSucceeds(getDoc(doc(as('enrolled'), 'examForms/x1')));
    await assertFails(getDoc(doc(as('other'), 'examForms/x1')));
    await assertSucceeds(
      getDocs(
        query(
          collection(as('enrolled'), 'examForms'),
          where('published', '==', true),
          where('mentorshipIds', 'array-contains-any', ['m1']),
        ),
      ),
    );
    const submission = (uid: string) => ({
      examId: 'x1',
      uid,
      userName: 'Ana',
      attempt: 1,
      status: 'inProgress',
      answers: {},
      startedAt: serverTimestamp(),
      submittedAt: null,
    });
    await assertSucceeds(
      setDoc(doc(as('enrolled'), 'examSubmissions/x1_enrolled_1'), submission('enrolled')),
    );
    await assertFails(setDoc(doc(as('other'), 'examSubmissions/x1_other_1'), submission('other')));
  });

  it('are an optional list on evaluations and forms', async () => {
    await assertFails(
      updateDoc(doc(as('trainer'), 'mentorships/m1'), { name: 'x', updatedAt: serverTimestamp() }),
    );
    await seed('examForms/x2', {
      title: 'F',
      description: '',
      totalPoints: 10,
      passingPoints: 5,
      durationMinutes: 0,
      maxAttempts: 1,
      audience: 'selected',
      questions: [],
      published: false,
      resultsPublished: false,
      showAnswers: false,
      ...audience,
    });
    await assertFails(
      updateDoc(doc(as('trainer'), 'examForms/x2'), {
        mentorshipIds: 'm1',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      updateDoc(doc(as('trainer'), 'examForms/x2'), {
        mentorshipIds: ['m1', 'm2'],
        updatedAt: serverTimestamp(),
      }),
    );
  });
});

describe('mentor notes and notifications', () => {
  const hour = 60 * 60 * 1000;
  const seed = (path: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), path), data));
  const stamps = { createdBy: 'trainer', createdAt: new Date(), updatedAt: new Date() };

  beforeEach(async () => {
    // `trainer` mentors m1, whose student is `ana`; `coach` is a trainer who mentors nobody.
    await seed('users/coach', { uid: 'coach', role: 'trainer' });
    await seed('users/ana', { uid: 'ana', role: 'student', mentorshipIds: ['m1'] });
    await seed('users/other', { uid: 'other', role: 'student' });
    await seed('enrollments/ana', { academy: true, courses: [] });
    await seed('enrollments/other', { academy: true, courses: [] });
    await seed('mentorships/m1', { name: 'Oro', mentorIds: ['trainer'], active: true });
    await seed('mentorships/m2', { name: 'Otra', mentorIds: ['coach'], active: true });
    await seed('practiceSessions/s1', { uid: 'ana', status: 'finished', evaluationId: null });
    await seed('practiceSessions/s2', { uid: 'ana', status: 'active', evaluationId: null });
    await seed('practiceSessions/s3', { uid: 'other', status: 'finished', evaluationId: null });
    await seed('evaluations/e1', {
      title: 'Evaluación oro',
      studentIds: [],
      mentorshipIds: ['m1'],
      resultsPublished: true,
      opensAt: new Date(Date.now() - hour),
      closesAt: new Date(Date.now() + hour),
      ...stamps,
    });
    await seed('practiceSessions/e1_ana', { uid: 'ana', status: 'finished', evaluationId: 'e1' });
    await seed('examForms/x1', {
      title: 'Examen 1',
      published: true,
      resultsPublished: false,
      audience: 'selected',
      studentIds: ['ana'],
      opensAt: new Date(Date.now() - hour),
      closesAt: new Date(Date.now() + hour),
      ...stamps,
    });
    await seed('examSubmissions/x1_ana_1', {
      examId: 'x1',
      uid: 'ana',
      attempt: 1,
      status: 'submitted',
    });
  });

  const note = (extra: Record<string, unknown> = {}) => ({
    studentId: 'ana',
    kind: 'practice',
    targetId: 's1',
    contextId: null,
    mentorshipId: 'm1',
    text: 'Buen manejo del stop loss.',
    authorId: 'trainer',
    authorName: 'Coach',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });
  const noteRef = (uid: string | null, id = 'n1') => doc(as(uid), `mentorNotes/${id}`);

  describe('mentor notes', () => {
    it('are written by mentors of one of the student’s mentorships, and by admins', async () => {
      await assertSucceeds(setDoc(noteRef('trainer'), note()));
      await assertSucceeds(
        setDoc(noteRef('admin', 'n2'), note({ authorId: 'admin', mentorshipId: null })),
      );
      // Not a mentor of ana's mentorship, or naming one she is not in.
      await assertFails(setDoc(noteRef('coach', 'n3'), note({ authorId: 'coach' })));
      await assertFails(
        setDoc(noteRef('coach', 'n3'), note({ authorId: 'coach', mentorshipId: 'm2' })),
      );
      await assertFails(setDoc(noteRef('trainer', 'n3'), note({ mentorshipId: null })));
      await assertFails(setDoc(noteRef('ana', 'n3'), note({ authorId: 'ana' })));
      await assertFails(setDoc(noteRef('trainer', 'n3'), note({ authorId: 'admin' })));
    });

    it('belong to the student’s own work and say what it is', async () => {
      await assertFails(
        setDoc(noteRef('admin', 'n3'), note({ authorId: 'admin', targetId: 's3' })),
      );
      await assertFails(setDoc(noteRef('trainer', 'n3'), note({ targetId: 'missing' })));
      // An evaluation attempt is not free practice, and names its evaluation.
      await assertFails(setDoc(noteRef('trainer', 'n3'), note({ targetId: 'e1_ana' })));
      await assertFails(
        setDoc(
          noteRef('trainer', 'n3'),
          note({ kind: 'evaluation', targetId: 'e1_ana', contextId: 'e2' }),
        ),
      );
      await assertSucceeds(
        setDoc(
          noteRef('trainer', 'n3'),
          note({ kind: 'evaluation', targetId: 'e1_ana', contextId: 'e1' }),
        ),
      );
      await assertFails(
        setDoc(noteRef('trainer', 'n4'), note({ kind: 'exam', targetId: 'x1_ana_1' })),
      );
      await assertSucceeds(
        setDoc(
          noteRef('trainer', 'n4'),
          note({ kind: 'exam', targetId: 'x1_ana_1', contextId: 'x1' }),
        ),
      );
      await assertFails(setDoc(noteRef('trainer', 'n5'), note({ text: '  ' })));
      await assertFails(setDoc(noteRef('trainer', 'n5'), note({ text: 'x'.repeat(2001) })));
      await assertFails(setDoc(noteRef('trainer', 'n5'), note({ extra: true })));
    });

    it('are read by staff and by their student only', async () => {
      await seed('mentorNotes/n1', { ...note(), createdAt: new Date(), updatedAt: new Date() });
      const mine = (uid: string) =>
        getDocs(
          query(
            collection(as(uid), 'mentorNotes'),
            where('studentId', '==', uid),
            where('targetId', '==', 's1'),
          ),
        );
      await assertSucceeds(mine('ana'));
      await assertSucceeds(getDoc(noteRef('ana')));
      await assertSucceeds(getDoc(noteRef('coach')));
      await assertSucceeds(
        getDocs(query(collection(as('coach'), 'mentorNotes'), where('targetId', '==', 's1'))),
      );
      await assertFails(getDoc(noteRef('other')));
      await assertFails(
        getDocs(query(collection(as('ana'), 'mentorNotes'), where('targetId', '==', 's1'))),
      );
      await assertFails(getDoc(noteRef(null)));
    });

    it('are edited by their author and deleted by them or an admin', async () => {
      await seed('mentorNotes/n1', { ...note(), createdAt: new Date(), updatedAt: new Date() });
      await assertSucceeds(
        updateDoc(noteRef('trainer'), { text: 'Mejor así.', updatedAt: serverTimestamp() }),
      );
      await assertFails(
        updateDoc(noteRef('trainer'), { studentId: 'other', updatedAt: serverTimestamp() }),
      );
      await assertFails(
        updateDoc(noteRef('admin'), { text: 'Otra cosa', updatedAt: serverTimestamp() }),
      );
      await assertFails(deleteDoc(noteRef('ana')));
      await assertFails(deleteDoc(noteRef('coach')));
      await assertSucceeds(deleteDoc(noteRef('admin')));
    });
  });

  describe('notifications', () => {
    const notice = (extra: Record<string, unknown> = {}) => ({
      type: 'assigned',
      kind: 'evaluation',
      refId: 'e1',
      contextId: 'e1',
      title: 'Evaluación oro',
      actorId: 'trainer',
      actorName: 'Coach',
      studentId: 'ana',
      read: false,
      createdAt: serverTimestamp(),
      ...extra,
    });
    const box = (uid: string | null, owner: string, id: string) =>
      doc(as(uid), `users/${owner}/notifications/${id}`);

    it('tell a student of a mentor’s new note, in the same batch', async () => {
      const db = as('trainer');
      const batch = writeBatch(db);
      batch.set(doc(db, 'mentorNotes/n9'), note());
      batch.set(
        doc(db, 'users/ana/notifications/note_n9'),
        notice({ type: 'note', kind: 'practice', refId: 's1', contextId: null, noteId: 'n9' }),
      );
      await assertSucceeds(batch.commit());
      // Nobody else can claim that note, nor send one for a note that does not exist.
      await assertFails(
        setDoc(
          box('coach', 'ana', 'note_n9'),
          notice({
            type: 'note',
            kind: 'practice',
            refId: 's1',
            contextId: null,
            noteId: 'n9',
            actorId: 'coach',
          }),
        ),
      );
      await assertFails(
        setDoc(
          box('trainer', 'ana', 'note_n8'),
          notice({ type: 'note', kind: 'practice', refId: 's1', contextId: null, noteId: 'n8' }),
        ),
      );
    });

    it('tell students of evaluations and forms given to them and of their results', async () => {
      await assertSucceeds(setDoc(box('trainer', 'ana', 'assigned_e1'), notice()));
      await assertSucceeds(
        setDoc(box('trainer', 'ana', 'results_e1'), notice({ type: 'results' })),
      );
      await assertSucceeds(
        setDoc(
          box('trainer', 'ana', 'assigned_x1'),
          notice({ kind: 'exam', refId: 'x1', contextId: 'x1', title: 'Examen 1' }),
        ),
      );
      // Not in the audience, results not published, a wrong id, or sent by a student.
      await assertFails(
        setDoc(box('trainer', 'other', 'assigned_e1'), notice({ studentId: 'other' })),
      );
      await assertFails(
        setDoc(
          box('trainer', 'ana', 'results_x1'),
          notice({ type: 'results', kind: 'exam', refId: 'x1', contextId: 'x1' }),
        ),
      );
      await assertFails(setDoc(box('trainer', 'ana', 'assigned_e1x'), notice()));
      await assertFails(setDoc(box('other', 'ana', 'assigned_e1'), notice({ actorId: 'other' })));
      await assertFails(setDoc(box('trainer', 'ana', 'assigned_e1'), notice({ actorId: 'admin' })));
    });

    it('are read, marked as read and deleted by their owner only', async () => {
      await seed('users/ana/notifications/assigned_e1', { ...notice(), createdAt: new Date() });
      await assertSucceeds(getDocs(collection(as('ana'), 'users/ana/notifications')));
      await assertFails(getDocs(collection(as('trainer'), 'users/ana/notifications')));
      await assertFails(getDoc(box('admin', 'ana', 'assigned_e1')));
      await assertFails(updateDoc(box('ana', 'ana', 'assigned_e1'), { title: 'Otra' }));
      await assertFails(updateDoc(box('trainer', 'ana', 'assigned_e1'), { read: true }));
      await assertSucceeds(updateDoc(box('ana', 'ana', 'assigned_e1'), { read: true }));
      // Sent once: the same event cannot be sent again.
      await assertFails(setDoc(box('trainer', 'ana', 'assigned_e1'), notice()));
      await assertSucceeds(deleteDoc(box('ana', 'ana', 'assigned_e1')));
    });

    describe('of student activity', () => {
      const follow = (kind: string, id: string, staff: string, types: string[]) =>
        seed(`follows/${kind}/subjects/${id}/followers/${staff}`, { types, updatedAt: new Date() });
      const activity = (extra: Record<string, unknown> = {}) =>
        notice({
          type: 'practiceFinished',
          kind: 'practice',
          refId: 's1',
          contextId: null,
          actorId: 'ana',
          actorName: 'Ana',
          title: '',
          followKind: 'student',
          followId: 'ana',
          ...extra,
        });

      it('reach only the staff who follow the student, for the activity they chose', async () => {
        await follow('student', 'ana', 'trainer', ['practiceFinished']);
        await assertSucceeds(setDoc(box('ana', 'trainer', 'practiceFinished_s1'), activity()));
        await assertFails(setDoc(box('ana', 'coach', 'practiceFinished_s1'), activity()));
        // Once per session, and only for the student's own finished sessions.
        await assertFails(setDoc(box('ana', 'trainer', 'practiceFinished_s1'), activity()));
        await assertFails(
          setDoc(box('ana', 'trainer', 'practiceFinished_s2'), activity({ refId: 's2' })),
        );
        await assertFails(
          setDoc(box('ana', 'trainer', 'practiceFinished_s3'), activity({ refId: 's3' })),
        );
        await assertFails(
          setDoc(
            box('other', 'trainer', 'practiceFinished_s1'),
            activity({ actorId: 'other', studentId: 'other', followId: 'other' }),
          ),
        );
        // The trainer did not ask to hear of evaluations.
        await assertFails(
          setDoc(
            box('ana', 'trainer', 'evaluationFinished_e1_ana'),
            activity({
              type: 'evaluationFinished',
              kind: 'evaluation',
              refId: 'e1_ana',
              contextId: 'e1',
            }),
          ),
        );
      });

      it('reach followers of a mentorship, an evaluation, a form or everyone', async () => {
        await follow('mentorship', 'm1', 'trainer', ['evaluationFinished']);
        await follow('mentorship', 'm2', 'coach', ['evaluationFinished']);
        await follow('exam', 'x1', 'coach', ['examSubmitted']);
        await follow('all', 'all', 'admin', ['practiceFinished']);
        const evaluationDone = activity({
          type: 'evaluationFinished',
          kind: 'evaluation',
          refId: 'e1_ana',
          contextId: 'e1',
          followKind: 'mentorship',
          followId: 'm1',
        });
        await assertSucceeds(
          setDoc(box('ana', 'trainer', 'evaluationFinished_e1_ana'), evaluationDone),
        );
        // Ana is not in m2.
        await assertFails(
          setDoc(
            box('ana', 'coach', 'evaluationFinished_e1_ana'),
            activity({ ...evaluationDone, followId: 'm2' }),
          ),
        );
        await assertSucceeds(
          setDoc(
            box('ana', 'coach', 'examSubmitted_x1_ana_1'),
            activity({
              type: 'examSubmitted',
              kind: 'exam',
              refId: 'x1_ana_1',
              contextId: 'x1',
              followKind: 'exam',
              followId: 'x1',
            }),
          ),
        );
        await assertSucceeds(
          setDoc(
            box('ana', 'admin', 'practiceFinished_s1'),
            activity({ followKind: 'all', followId: 'all' }),
          ),
        );
      });
    });
  });

  describe('follows', () => {
    const follower = (uid: string | null, kind: string, id: string, staff: string) =>
      doc(as(uid), `follows/${kind}/subjects/${id}/followers/${staff}`);
    const data = (types: unknown = ['practiceFinished']) => ({
      types,
      updatedAt: serverTimestamp(),
    });

    it('are written by trainers and admins for themselves only', async () => {
      await assertSucceeds(setDoc(follower('trainer', 'student', 'ana', 'trainer'), data()));
      await assertSucceeds(setDoc(follower('admin', 'all', 'all', 'admin'), data()));
      await assertFails(setDoc(follower('trainer', 'student', 'ana', 'coach'), data()));
      await assertFails(setDoc(follower('ana', 'student', 'ana', 'ana'), data()));
      await assertFails(setDoc(follower('admin', 'all', 'ana', 'admin'), data()));
      await assertFails(setDoc(follower('admin', 'course', 'c1', 'admin'), data()));
      await assertFails(setDoc(follower('trainer', 'student', 'ana', 'trainer'), data([])));
      await assertFails(setDoc(follower('trainer', 'student', 'ana', 'trainer'), data(['spam'])));
      await assertSucceeds(deleteDoc(follower('trainer', 'student', 'ana', 'trainer')));
    });

    it('are listed by the students they concern', async () => {
      const list = (uid: string, kind: string, id: string) =>
        getDocs(collection(as(uid), `follows/${kind}/subjects/${id}/followers`));
      await assertSucceeds(list('ana', 'student', 'ana'));
      await assertSucceeds(list('ana', 'mentorship', 'm1'));
      await assertSucceeds(list('ana', 'evaluation', 'e1'));
      await assertSucceeds(list('ana', 'exam', 'x1'));
      await assertSucceeds(list('ana', 'all', 'all'));
      // Only academy members finish work to notify staff of, so nobody else learns who follows.
      await assertFails(
        getDocs(collection(as('ana', false), 'follows/all/subjects/all/followers')),
      );
      await assertFails(list('stranger', 'all', 'all'));
      await assertFails(list('other', 'student', 'ana'));
      await assertFails(list('ana', 'mentorship', 'm2'));
      await assertFails(list('other', 'evaluation', 'e1'));
      await assertFails(list('other', 'exam', 'x1'));
    });
  });

  describe('notification settings', () => {
    const settings = (uid: string | null, owner: string) =>
      doc(as(uid), `users/${owner}/settings/notifications`);
    const data = (extra: Record<string, unknown> = {}) => ({
      types: ['practiceFinished', 'examSubmitted'],
      all: false,
      studentIds: ['ana'],
      mentorshipIds: ['m1'],
      evaluationIds: [],
      examIds: ['x1'],
      updatedAt: serverTimestamp(),
      ...extra,
    });

    it('belong to each trainer or admin', async () => {
      await assertSucceeds(setDoc(settings('trainer', 'trainer'), data()));
      await assertSucceeds(getDoc(settings('trainer', 'trainer')));
      await assertFails(getDoc(settings('admin', 'trainer')));
      await assertFails(setDoc(settings('admin', 'trainer'), data()));
      await assertFails(setDoc(settings('ana', 'ana'), data()));
      await assertFails(setDoc(settings('trainer', 'trainer'), data({ types: ['note'] })));
      await assertFails(
        setDoc(settings('trainer', 'trainer'), data({ studentIds: Array(101).fill('x') })),
      );
      await assertFails(setDoc(doc(as('trainer'), 'users/trainer/settings/other'), data()));
    });
  });
});

describe('chart settings', () => {
  const chart = (uid: string | null, owner: string) =>
    doc(as(uid), `users/${owner}/settings/chart`);
  const data = (extra: Record<string, unknown> = {}) => ({
    indicators: ['ema100', 'rsi14'],
    updatedAt: serverTimestamp(),
    ...extra,
  });

  it('belong to each user, students included', async () => {
    await assertSucceeds(setDoc(chart('ana', 'ana'), data()));
    await assertSucceeds(getDoc(chart('ana', 'ana')));
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ indicators: [] })));
    await assertSucceeds(setDoc(chart('admin', 'admin'), data({ indicators: ['volume'] })));
    await assertFails(getDoc(chart('admin', 'ana')));
    await assertFails(setDoc(chart('admin', 'ana'), data()));
    await assertFails(getDoc(chart(null, 'ana')));
    await assertFails(setDoc(chart(null, 'ana'), data()));
  });

  it('keep how the user set up known indicators', async () => {
    const config = { inputs: { length: 20, mult: 2 }, colors: {}, widths: {}, hidden: [60] };
    await assertSucceeds(
      setDoc(chart('ana', 'ana'), data({ indicators: ['bollinger', 'macd'], configs: {} })),
    );
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ configs: { bollinger: config } })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ configs: { ichimoku: config } })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ configs: [config] })));
  });

  it("keep INDAB's own EMAs and ICT tools", async () => {
    const own = [
      'ema20',
      'ema50',
      'sessions',
      'pivots',
      'fvg',
      'structure',
      'prevLevels',
      'orderBlocks',
      'liquidity',
      'adx',
      'premiumDiscount',
      'smcStructures',
      'prism',
    ];
    const sessions = {
      inputs: { asiaStart: 1140 },
      colors: {},
      widths: {},
      hidden: [],
      label: false,
    };
    await assertSucceeds(
      setDoc(
        chart('ana', 'ana'),
        data({ indicators: own, configs: { sessions }, favoriteIndicators: ['fvg'] }),
      ),
    );
    await assertFails(setDoc(chart('ana', 'ana'), data({ indicators: ['orderblocks'] })));
  });

  it('only keep known indicators', async () => {
    await assertFails(setDoc(chart('ana', 'ana'), data({ indicators: ['ichimoku'] })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ indicators: 'rsi14' })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ theme: 'dark' })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ updatedAt: 1 })));
  });

  it('keep whether the chart shows the news', async () => {
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ news: false })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ news: 'no' })));
  });

  it("keep Operar's chart type, only a known one", async () => {
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ chartType: 'heikin' })));
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ chartType: 'candles' })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ chartType: 'renko' })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ chartType: 3 })));
  });

  it('keep starred indicators and drawing tools, only known ones', async () => {
    await assertSucceeds(
      setDoc(
        chart('ana', 'ana'),
        data({
          favoriteIndicators: ['macd', 'ema100'],
          favoriteTools: ['fib', 'gannfan', 'xabcd'],
        }),
      ),
    );
    await assertSucceeds(
      setDoc(chart('ana', 'ana'), data({ favoriteIndicators: [], favoriteTools: [] })),
    );
    await assertFails(setDoc(chart('ana', 'ana'), data({ favoriteIndicators: ['ichimoku'] })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ favoriteTools: ['ai'] })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ favoriteTools: 'fib' })));
    await assertFails(setDoc(chart('bob', 'ana'), data({ favoriteTools: ['fib'] })));
  });

  it('keep how the user left each kind of drawing, only known kinds', async () => {
    const drawingStyles = {
      fib: { color: '#f23645', valuesSide: 'right' },
      level: { width: 3 },
      xabcd: { valuesHidden: true },
    };
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ drawingStyles })));
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ drawingStyles: {} })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ drawingStyles: { ai: {} } })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ drawingStyles: ['fib'] })));
    await assertFails(setDoc(chart('bob', 'ana'), data({ drawingStyles })));
  });

  it("keep the user's drawing templates, only for known kinds", async () => {
    const drawingTemplates = {
      fib: [
        { id: 'a1', name: 'Rojo', look: { color: '#f23645' }, isDefault: true },
        { id: 'b2', name: 'Limpio', look: { valuesHidden: true } },
      ],
      trend: [{ id: 'c3', name: 'Gruesa', look: { width: 4 } }],
    };
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ drawingTemplates })));
    await assertSucceeds(setDoc(chart('ana', 'ana'), data({ drawingTemplates: {} })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ drawingTemplates: { ai: [] } })));
    await assertFails(setDoc(chart('ana', 'ana'), data({ drawingTemplates: ['fib'] })));
    await assertFails(setDoc(chart('bob', 'ana'), data({ drawingTemplates })));
  });
});

describe('market news', () => {
  const news = (uid: string | null, id = 'n1') => doc(as(uid), `marketNews/${id}`);
  const data = (uid: string, extra: Record<string, unknown> = {}) => ({
    time: 1767965400,
    name: 'Non-Farm Payrolls',
    country: 'US',
    impact: 'high',
    actual: '50K',
    forecast: null,
    previous: '64K',
    updatedBy: uid,
    updatedAt: serverTimestamp(),
    ...extra,
  });

  beforeEach(() =>
    env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'marketNews/n1'), { ...data('admin'), updatedAt: new Date() }),
    ),
  );

  it('is read by academy members and staff only', async () => {
    await assertSucceeds(getDoc(news('enrolled')));
    await assertSucceeds(
      getDocs(query(collection(as('enrolled'), 'marketNews'), where('time', '>=', 0))),
    );
    await assertSucceeds(getDoc(news('trainer')));
    await assertSucceeds(getDoc(news('admin')));
    await assertFails(getDoc(doc(as('enrolled', false), 'marketNews/n1')));
    await assertFails(getDoc(news('partial')));
    await assertFails(getDoc(news('student')));
    await assertFails(getDoc(news(null)));
  });

  it('is kept by trainers and admins', async () => {
    await assertSucceeds(setDoc(news('trainer', 'n2'), data('trainer')));
    await assertSucceeds(setDoc(news('admin'), data('admin', { actual: '51K' })));
    await assertSucceeds(deleteDoc(news('trainer', 'n2')));
    await assertFails(setDoc(news('enrolled', 'n3'), data('enrolled')));
    await assertFails(setDoc(news('student', 'n3'), data('student')));
    await assertFails(deleteDoc(news('enrolled')));
  });

  it('only takes well formed releases, signed by who saves them', async () => {
    const bad = [
      { updatedBy: 'admin' },
      { time: 1.5 },
      { name: '' },
      { name: 'x'.repeat(81) },
      { country: 'MX' },
      { impact: 'huge' },
      { actual: 'x'.repeat(21) },
      { forecast: 3 },
      { source: 'web' },
      { updatedAt: 1 },
    ];
    for (const extra of bad) {
      await assertFails(setDoc(news('trainer', 'bad'), data('trainer', extra)));
    }
  });
});

describe('reviews', () => {
  const review = (uid: string | null, owner: string) => doc(as(uid), `reviews/${owner}`);
  const data = (extra: Record<string, unknown> = {}) => ({
    name: 'Ana P.',
    photoURL: null,
    rating: 5,
    text: 'La mentoría me ayudó a operar con un plan claro.',
    featured: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });
  const seed = (owner: string, extra: Record<string, unknown> = {}) =>
    env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `reviews/${owner}`), {
        name: 'Ana P.',
        photoURL: null,
        rating: 4,
        text: 'La mentoría me ayudó a operar con un plan claro.',
        featured: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...extra,
      }),
    );

  it('are written by students with academy access, for themselves only', async () => {
    await assertSucceeds(setDoc(review('enrolled', 'enrolled'), data()));
    await assertFails(setDoc(review('student', 'student'), data()));
    await assertFails(setDoc(review('enrolled', 'other'), data()));
    await assertFails(setDoc(review(null, 'enrolled'), data()));
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'enrollments/unverified'), { academy: true, courses: [] }),
    );
    await assertFails(setDoc(doc(as('unverified', false), 'reviews/unverified'), data()));
  });

  it('validate the review and never start on the landing', async () => {
    const write = (extra: Record<string, unknown>) =>
      setDoc(review('enrolled', 'enrolled'), data(extra));
    await assertFails(write({ featured: true }));
    await assertFails(write({ rating: 0 }));
    await assertFails(write({ rating: 6 }));
    await assertFails(write({ rating: 4.5 }));
    await assertFails(write({ text: 'Muy bueno' }));
    await assertFails(write({ text: 'x'.repeat(601) }));
    await assertFails(write({ name: '' }));
    await assertFails(write({ name: 'x'.repeat(61) }));
    await assertFails(write({ photoURL: 'https://example.com/me.jpg' }));
    await assertFails(write({ featuredBy: 'enrolled' }));
    await assertFails(write({ extra: true }));
    await assertFails(write({ createdAt: new Date(2020, 0, 1) }));
    await assertSucceeds(write({ photoURL: 'data:image/jpeg;base64,AAAA' }));
    await assertSucceeds(deleteDoc(review('enrolled', 'enrolled')));
    await assertSucceeds(write({ photoURL: 'https://lh3.googleusercontent.com/a/abc=s96-c' }));
  });

  it('go back to review when the author edits them', async () => {
    await seed('enrolled', { featured: true, featuredAt: new Date(), featuredBy: 'admin' });
    const edit = (extra: Record<string, unknown>) =>
      updateDoc(review('enrolled', 'enrolled'), {
        text: 'Ahora opero con gestión de riesgo y un diario.',
        updatedAt: serverTimestamp(),
        ...extra,
      });
    await assertFails(edit({}));
    await assertFails(edit({ featured: true }));
    await assertFails(edit({ featured: false, createdAt: serverTimestamp() }));
    await assertSucceeds(edit({ featured: false }));
    await assertFails(updateDoc(review('other', 'enrolled'), { rating: 1 }));
  });

  it('are picked for the landing by admins, who change nothing else', async () => {
    await seed('enrolled');
    const pick = (uid: string, extra: Record<string, unknown> = {}) =>
      updateDoc(review(uid, 'enrolled'), {
        featured: true,
        featuredAt: serverTimestamp(),
        featuredBy: uid,
        ...extra,
      });
    await assertFails(pick('trainer'));
    await assertFails(pick('enrolled'));
    await assertFails(pick('admin', { featuredBy: 'trainer' }));
    await assertFails(pick('admin', { text: 'Texto cambiado por el administrador.' }));
    await assertSucceeds(pick('admin'));
    await assertSucceeds(pick('admin', { featured: false }));
  });

  it('are read by everyone once picked, otherwise by the author and admins', async () => {
    await seed('enrolled');
    await seed('ana', { featured: true });
    await assertSucceeds(getDoc(review('enrolled', 'enrolled')));
    await assertSucceeds(getDoc(review('admin', 'enrolled')));
    await assertFails(getDoc(review(null, 'enrolled')));
    await assertFails(getDoc(review('trainer', 'enrolled')));
    await assertSucceeds(getDoc(review(null, 'ana')));
    const reviews = collection(as(null), 'reviews');
    const picked = (max: number) =>
      getDocs(
        query(reviews, where('featured', '==', true), orderBy('featuredAt', 'desc'), limit(max)),
      );
    await assertSucceeds(picked(12));
    // Bigger lists would cost visitors' reads from the free daily quota.
    await assertFails(picked(50));
    await assertFails(getDocs(query(reviews, where('featured', '==', true))));
    await assertFails(getDocs(reviews));
    await assertSucceeds(getDocs(collection(as('admin'), 'reviews')));
  });

  it('are deleted by the author or an admin', async () => {
    await seed('enrolled');
    await seed('ana');
    await assertFails(deleteDoc(review('trainer', 'enrolled')));
    await assertSucceeds(deleteDoc(review('enrolled', 'enrolled')));
    await assertSucceeds(deleteDoc(review('admin', 'ana')));
  });
});

describe('funded accounts', () => {
  const account = (owner: string, extra: Record<string, unknown> = {}) => ({
    ownerId: owner,
    ownerName: 'Ana',
    name: 'FTMO 100K',
    firm: 'FTMO',
    kind: 'evaluation',
    status: 'active',
    size: 100000,
    startDate: '2026-12-01',
    monthlyGoalPct: 10,
    profitTargetPct: 10,
    dailyLossPct: 5,
    maxDrawdownPct: 10,
    drawdownMode: 'static',
    days: {},
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });
  const path = (owner: string, id = 'a1') => `users/${owner}/fundingAccounts/${id}`;

  beforeEach(() =>
    env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/funded'), { uid: 'funded', role: 'student' });
      await setDoc(doc(db, 'enrollments/funded'), { academy: true, courses: [], funding: true });
      await setDoc(doc(db, path('funded', 'hidden')), account('funded', { createdAt: new Date() }));
      await setDoc(
        doc(db, path('funded', 'shown')),
        account('funded', { sharedWith: ['trainer', 'admin'], createdAt: new Date() }),
      );
    }),
  );

  it('lets users with the tool turned on keep their own accounts', async () => {
    const db = as('funded');
    await assertSucceeds(setDoc(doc(db, path('funded')), account('funded')));
    await assertSucceeds(
      updateDoc(doc(db, path('funded')), {
        'days.2026-12-02': { balance: 101200, note: 'Buen día' },
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(
      updateDoc(doc(db, path('funded')), {
        'days.2026-12-02': deleteField(),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDocs(collection(db, 'users/funded/fundingAccounts')));
    await assertSucceeds(deleteDoc(doc(db, path('funded'))));
  });

  it('gives admins the tool without turning it on', async () => {
    await assertSucceeds(setDoc(doc(as('admin'), path('admin')), account('admin')));
  });

  it('keeps the tool closed until an admin turns it on', async () => {
    await assertFails(setDoc(doc(as('enrolled'), path('enrolled')), account('enrolled')));
    await assertFails(setDoc(doc(as('trainer'), path('trainer')), account('trainer')));
    await assertFails(setDoc(doc(as('funded', false), path('funded')), account('funded')));
  });

  it('checks the account shape', async () => {
    const ref = doc(as('funded'), path('funded'));
    await assertFails(setDoc(ref, account('funded', { ownerId: 'student' })));
    await assertFails(setDoc(ref, account('funded', { name: '' })));
    await assertFails(setDoc(ref, account('funded', { size: 0 })));
    await assertFails(setDoc(ref, account('funded', { kind: 'other' })));
    await assertFails(setDoc(ref, account('funded', { monthlyGoalPct: 150 })));
    await assertFails(setDoc(ref, account('funded', { dailyLossPct: -1 })));
    await assertFails(setDoc(ref, account('funded', { startDate: '1/12/2026' })));
    await assertFails(setDoc(ref, account('funded', { drawdownMode: 'relative' })));
    await assertFails(setDoc(ref, account('funded', { days: [] })));
    await assertFails(setDoc(ref, account('funded', { extra: 1 })));
    await assertFails(setDoc(ref, account('funded', { updatedAt: new Date(0) })));
    await assertFails(setDoc(ref, account('funded', { sources: { a: 1 } })));
    await assertFails(
      setDoc(
        ref,
        account('funded', { sources: Array.from({ length: 11 }, (_, i) => ({ id: i })) }),
      ),
    );
    await assertSucceeds(
      setDoc(
        doc(as('funded'), path('funded', 'investors')),
        account('funded', {
          sources: [{ id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 }],
        }),
      ),
    );
    await assertSucceeds(setDoc(ref, account('funded', { dailyLossPct: null, firm: '' })));
  });

  it('lets the owner keep up to 8 goal lines on the chart', async () => {
    const ref = doc(as('funded'), path('funded', 'goals'));
    const line = (id: string) => ({ id, label: 'Retorno de Juan', kind: 'investor', value: 250 });
    await assertSucceeds(setDoc(ref, account('funded', { goalLines: [line('a')] })));
    await assertSucceeds(
      updateDoc(ref, {
        goalLines: Array.from({ length: 8 }, (_, i) => line(`g${i}`)),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(ref, {
        goalLines: Array.from({ length: 9 }, (_, i) => line(`g${i}`)),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(ref, { goalLines: { a: 1 }, updatedAt: serverTimestamp() }));
    // Staff the account is shared with only read it.
    await assertFails(
      updateDoc(doc(as('trainer'), path('funded', 'shown')), {
        goalLines: [line('x')],
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('lets the owner leave an account out of the month goal', async () => {
    const ref = doc(as('funded'), path('funded', 'demo'));
    await assertSucceeds(setDoc(ref, account('funded', { inMonthGoal: false })));
    await assertSucceeds(updateDoc(ref, { inMonthGoal: true, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { inMonthGoal: 'no', updatedAt: serverTimestamp() }));
    // Staff the account is shared with only read it.
    await assertFails(
      updateDoc(doc(as('trainer'), path('funded', 'shown')), {
        inMonthGoal: false,
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('lets the owner hide an account from the live total card', async () => {
    const ref = doc(as('funded'), path('funded', 'live-demo'));
    await assertSucceeds(setDoc(ref, account('funded', { inLiveTotal: false })));
    await assertSucceeds(updateDoc(ref, { inLiveTotal: true, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { inLiveTotal: 'no', updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(doc(as('trainer'), path('funded', 'shown')), {
        inLiveTotal: false,
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('lets the owner turn the cushion off and back on from a month', async () => {
    const ref = doc(as('funded'), path('funded', 'cushion'));
    await assertSucceeds(
      setDoc(ref, account('funded', { carryCushion: true, carryFrom: '2026-12' })),
    );
    await assertSucceeds(updateDoc(ref, { carryCushion: false, updatedAt: serverTimestamp() }));
    await assertSucceeds(
      updateDoc(ref, { carryCushion: true, carryFrom: '2027-02', updatedAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(ref, { carryCushion: 'yes', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { carryFrom: '2027-2', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { carryFrom: 202702, updatedAt: serverTimestamp() }));
  });

  it('lets the owner keep the order of the cards', async () => {
    const ref = doc(as('funded'), path('funded', 'ordered'));
    await assertSucceeds(setDoc(ref, account('funded', { position: 0 })));
    await assertSucceeds(updateDoc(ref, { position: 29, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { position: -1, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { position: 1.5, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { position: 'first', updatedAt: serverTimestamp() }));
  });

  it('never lets anyone write into another account', async () => {
    await assertFails(setDoc(doc(as('admin'), path('funded', 'x')), account('funded')));
    await assertFails(
      updateDoc(doc(as('student'), path('funded', 'shown')), { sharedWith: ['student'] }),
    );
    await assertFails(deleteDoc(doc(as('trainer'), path('funded', 'shown'))));
  });

  it('shows an account only to the mentors and admins its owner picked', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'users/trainer2'), { uid: 'trainer2', role: 'trainer' }),
    );
    await assertSucceeds(getDoc(doc(as('trainer'), path('funded', 'shown'))));
    await assertSucceeds(getDoc(doc(as('admin'), path('funded', 'shown'))));
    await assertFails(getDoc(doc(as('trainer2'), path('funded', 'shown'))));
    await assertFails(getDoc(doc(as('trainer'), path('funded', 'hidden'))));
    await assertFails(getDoc(doc(as('admin'), path('funded', 'hidden'))));
    await assertFails(getDoc(doc(as('student'), path('funded', 'shown'))));
    await assertFails(getDoc(doc(as(null), path('funded', 'shown'))));
    // Picking a student does not open it to them: only staff can be shared with.
    await env.withSecurityRulesDisabled((ctx) =>
      updateDoc(doc(ctx.firestore(), path('funded', 'shown')), {
        sharedWith: ['trainer', 'admin', 'student'],
      }),
    );
    await assertFails(getDoc(doc(as('student'), path('funded', 'shown'))));
    for (const who of ['trainer', 'admin']) {
      await assertSucceeds(
        getDocs(
          query(
            collectionGroup(as(who), 'fundingAccounts'),
            where('sharedWith', 'array-contains', who),
          ),
        ),
      );
      await assertFails(getDocs(collectionGroup(as(who), 'fundingAccounts')));
    }
    await assertFails(getDocs(collectionGroup(as('funded'), 'fundingAccounts')));
  });

  it('lets the owner choose who sees the account', async () => {
    const ref = doc(as('funded'), path('funded', 'hidden'));
    await assertSucceeds(
      updateDoc(ref, {
        sharedWith: ['trainer'],
        sharedNames: { trainer: 'Luis' },
        visibleToMentors: deleteField(),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(ref, {
        sharedWith: Array.from({ length: 11 }, (_, i) => `t${i}`),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(updateDoc(ref, { sharedWith: 'trainer', updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(doc(as('trainer'), path('funded', 'shown')), {
        sharedWith: ['trainer', 'trainer2'],
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it('lets only admins turn the tool on', async () => {
    const on = { academy: true, courses: [], funding: true, updatedAt: serverTimestamp() };
    await assertSucceeds(
      setDoc(doc(as('admin'), 'enrollments/student'), { ...on, updatedBy: 'admin' }),
    );
    await assertFails(setDoc(doc(as('admin'), 'enrollments/student'), { ...on, funding: 'yes' }));
    await assertFails(
      setDoc(doc(as('student'), 'enrollments/student'), { ...on, updatedBy: 'student' }),
    );
    await assertFails(
      setDoc(doc(as('trainer'), 'enrollments/student'), { ...on, updatedBy: 'trainer' }),
    );
  });

  it('lets trainers open the academy without touching the tool', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'enrollments/student'), {
        academy: false,
        courses: [],
        funding: true,
      }),
    );
    const grant = {
      academy: true,
      courses: [],
      updatedAt: serverTimestamp(),
      updatedBy: 'trainer',
    };
    const ref = doc(as('trainer'), 'enrollments/student');
    await assertFails(setDoc(ref, { ...grant, funding: false }));
    await assertFails(setDoc(ref, grant));
    await assertSucceeds(setDoc(ref, { ...grant, funding: true }));
  });

  it('leaves the broker link to the server', async () => {
    const broker = { provider: 'ctrader', ctidTraderAccountId: 1001, traderLogin: 5550001 };
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(
        doc(db, path('funded', 'linked')),
        account('funded', { broker, createdAt: new Date() }),
      );
      await setDoc(doc(db, 'users/funded/brokerLinks/ctrader'), { accounts: [] });
      await setDoc(doc(db, 'brokerTokens/funded'), { access: 'sealed' });
    });
    const db = as('funded');
    await assertFails(setDoc(doc(db, path('funded')), account('funded', { broker })));
    await assertFails(
      updateDoc(doc(db, path('funded', 'linked')), {
        'broker.ctidTraderAccountId': 2,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(db, path('funded', 'hidden')), { broker, updatedAt: serverTimestamp() }),
    );
    await assertSucceeds(
      updateDoc(doc(db, path('funded', 'linked')), {
        name: 'Pepperstone',
        'days.2026-12-02.note': 'Buen día',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(getDoc(doc(db, 'users/funded/brokerLinks/ctrader')));
    await assertFails(setDoc(doc(db, 'users/funded/brokerLinks/ctrader'), { accounts: [] }));
    await assertFails(getDoc(doc(as('admin'), 'users/funded/brokerLinks/ctrader')));
    await assertFails(getDoc(doc(db, 'brokerTokens/funded')));
    await assertFails(getDoc(doc(as('admin'), 'brokerTokens/funded')));
    await assertFails(setDoc(doc(db, 'brokerTokens/funded'), { access: 'x' }));
  });
});

describe('trading tool', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/admin'), { role: 'admin' });
      await setDoc(doc(db, 'users/trainer'), { role: 'trainer' });
      await setDoc(doc(db, 'users/student'), { role: 'student' });
      await setDoc(doc(db, 'enrollments/student'), { academy: false, courses: [], trading: true });
      await setDoc(doc(db, 'users/student/brokerLinks/ctraderTrading'), { accounts: [] });
      await setDoc(doc(db, 'tradingTokens/student'), { access: 'sealed', consentVersion: 1 });
    });
  });

  it('lets only admins turn it on', async () => {
    const on = { academy: true, courses: [], trading: true, updatedAt: serverTimestamp() };
    await assertSucceeds(
      setDoc(doc(as('admin'), 'enrollments/student'), { ...on, updatedBy: 'admin' }),
    );
    await assertFails(setDoc(doc(as('admin'), 'enrollments/student'), { ...on, trading: 1 }));
    await assertFails(
      setDoc(doc(as('student'), 'enrollments/student'), { ...on, updatedBy: 'student' }),
    );
  });

  it('lets trainers open the academy without touching it', async () => {
    const grant = {
      academy: true,
      courses: [],
      updatedAt: serverTimestamp(),
      updatedBy: 'trainer',
    };
    const ref = doc(as('trainer'), 'enrollments/student');
    await assertFails(setDoc(ref, grant));
    await assertFails(setDoc(ref, { ...grant, trading: false }));
    await assertSucceeds(setDoc(ref, { ...grant, trading: true }));
  });

  it('keeps the trading tokens server-only and the account list owner-read', async () => {
    const db = as('student');
    await assertSucceeds(getDoc(doc(db, 'users/student/brokerLinks/ctraderTrading')));
    await assertFails(
      setDoc(doc(db, 'users/student/brokerLinks/ctraderTrading'), { accounts: [] }),
    );
    await assertFails(getDoc(doc(as('admin'), 'users/student/brokerLinks/ctraderTrading')));
    await assertFails(getDoc(doc(db, 'tradingTokens/student')));
    await assertFails(getDoc(doc(as('admin'), 'tradingTokens/student')));
    await assertFails(setDoc(doc(db, 'tradingTokens/student'), { access: 'x' }));
  });

  it('keeps the AI question counter server-only', async () => {
    await assertFails(getDoc(doc(as('student'), 'aiUsage/student')));
    await assertFails(getDoc(doc(as('admin'), 'aiUsage/student')));
    await assertFails(
      setDoc(doc(as('student'), 'aiUsage/student'), { day: '2026-12-10', count: 0 }),
    );
  });

  it("keeps each user's AI question history to themselves", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users/student/aiQuestions/q1'), {
        symbol: 'XAUUSD',
        text: 'Respuesta',
      });
    });
    const ref = doc(as('student'), 'users/student/aiQuestions/q1');
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(
      getDocs(query(collection(as('student'), 'users/student/aiQuestions'), orderBy('createdAt'))),
    );
    await assertFails(getDoc(doc(as('admin'), 'users/student/aiQuestions/q1')));
    await assertFails(setDoc(doc(as('student'), 'users/student/aiQuestions/q2'), { text: 'x' }));
    await assertFails(updateDoc(ref, { text: 'x' }));
    await assertFails(deleteDoc(doc(as('admin'), 'users/student/aiQuestions/q1')));
    await assertSucceeds(deleteDoc(ref));
  });

  it("lets users keep the indicator panes' heights, by known indicator", async () => {
    const ref = doc(as('student'), 'users/student/settings/chart');
    const base = { indicators: ['rsi14'], news: true, configs: {}, updatedAt: serverTimestamp() };
    await assertSucceeds(setDoc(ref, { ...base, paneSizes: { rsi14: 0.3, macd: 0.2 } }));
    await assertFails(setDoc(ref, { ...base, paneSizes: { script: 0.3 } }));
    await assertFails(setDoc(ref, { ...base, paneSizes: [0.3] }));
  });

  it('lets users keep a chart look with known keys only', async () => {
    const ref = doc(as('student'), 'users/student/settings/chart');
    const base = { indicators: ['rsi14'], news: true, configs: {}, updatedAt: serverTimestamp() };
    await assertSucceeds(
      setDoc(ref, { ...base, appearance: { candleUp: '#ffffff', grid: false } }),
    );
    await assertSucceeds(setDoc(ref, { ...base, appearance: { alert: '#ffffff' } }));
    await assertSucceeds(
      setDoc(ref, { ...base, appearance: { borderUp: '#ffffff', borderDown: '#000000' } }),
    );
    await assertSucceeds(setDoc(ref, { ...base, appearance: { countdown: false } }));
    await assertSucceeds(setDoc(ref, { ...base, appearance: { zones: false } }));
    await assertSucceeds(
      setDoc(ref, { ...base, appearance: { levelLabel: 'percentFirst', entryLabel: 'percent' } }),
    );
    await assertFails(setDoc(ref, { ...base, appearance: { levelLabel: 'big' } }));
    await assertFails(setDoc(ref, { ...base, appearance: { entryLabel: 1 } }));
    await assertSucceeds(setDoc(ref, { ...base, appearance: { crosshair: 'free' } }));
    await assertSucceeds(setDoc(ref, { ...base, appearance: { crosshair: 'ohlc' } }));
    await assertFails(setDoc(ref, { ...base, appearance: { crosshair: 'magnet' } }));
    await assertSucceeds(
      setDoc(ref, {
        ...base,
        appearance: {
          tradeArrows: false,
          tradeAmounts: true,
          tradePath: false,
          tradeBoxes: true,
          tradeFilter: 'wins',
        },
      }),
    );
    await assertFails(setDoc(ref, { ...base, appearance: { tradeFilter: 'best' } }));
    await assertFails(setDoc(ref, { ...base, appearance: { tradeBoxes: 'yes' } }));
    await assertFails(setDoc(ref, { ...base, appearance: { script: 'x' } }));
    await assertFails(setDoc(ref, { ...base, appearance: 'dark' }));
  });

  it("keeps each user's favourite and recent symbols to themselves", async () => {
    const ref = doc(as('student'), 'users/student/settings/trade');
    const ok = { favorites: ['XAUUSD'], recents: ['EURUSD'], updatedAt: serverTimestamp() };
    await assertSucceeds(setDoc(ref, ok));
    await assertSucceeds(getDoc(ref));
    await assertFails(getDoc(doc(as('admin'), 'users/student/settings/trade')));
    await assertFails(setDoc(ref, { ...ok, recents: ['A', 'B', 'C', 'D', 'E', 'F'] }));
    await assertFails(setDoc(ref, { ...ok, extra: true }));
    await assertFails(setDoc(doc(as('admin'), 'users/student/settings/trade'), ok));
  });

  it("keeps Operar's timeframe, only a known one", async () => {
    const ref = doc(as('student'), 'users/student/settings/trade');
    const ok = { favorites: [], recents: [], period: 'H1', updatedAt: serverTimestamp() };
    await assertSucceeds(setDoc(ref, ok));
    for (const period of ['M2', 'M3', 'M4', 'M10', 'M30', 'H12', 'W1', 'ALL'])
      await assertSucceeds(setDoc(ref, { ...ok, period }));
    await assertFails(setDoc(ref, { ...ok, period: 'H2' }));
    await assertFails(setDoc(ref, { ...ok, period: 'S5' }));
  });

  it("keeps each user's Operar drawings per symbol to themselves", async () => {
    const ref = doc(as('student'), 'users/student/chartDrawings/XAUUSD');
    const ok = {
      symbol: 'XAUUSD',
      drawings: [{ id: 1, kind: 'hline', price: 2650.5 }],
      updatedAt: serverTimestamp(),
    };
    await assertSucceeds(setDoc(ref, ok));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(setDoc(ref, { ...ok, drawings: [] }));
    await assertFails(getDoc(doc(as('admin'), 'users/student/chartDrawings/XAUUSD')));
    await assertFails(setDoc(doc(as('admin'), 'users/student/chartDrawings/XAUUSD'), ok));
    await assertFails(setDoc(ref, { ...ok, extra: true }));
    await assertFails(setDoc(ref, { ...ok, drawings: 'lines' }));
    await assertFails(
      setDoc(ref, { ...ok, drawings: Array.from({ length: 201 }, (_, id) => ({ id })) }),
    );
    await assertFails(setDoc(ref, { ...ok, updatedAt: 5 }));
    await assertFails(deleteDoc(doc(as('admin'), 'users/student/chartDrawings/XAUUSD')));
    await assertSucceeds(deleteDoc(ref));
  });

  it('shows the order log to the superadmin only, and nobody writes it', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'tradeLog/l1'), { uid: 'student', action: 'order' });
      await setDoc(doc(ctx.firestore(), 'users/super'), { uid: 'super', role: 'superadmin' });
    });
    await assertSucceeds(getDoc(doc(as('super'), 'tradeLog/l1')));
    await assertSucceeds(
      getDocs(query(collection(as('super'), 'tradeLog'), orderBy('at', 'desc'))),
    );
    await assertFails(getDoc(doc(as('admin'), 'tradeLog/l1')));
    await assertFails(getDoc(doc(as('trainer'), 'tradeLog/l1')));
    await assertFails(getDoc(doc(as('student'), 'tradeLog/l1')));
    await assertFails(setDoc(doc(as('super'), 'tradeLog/l2'), { uid: 'super', action: 'order' }));
    await assertFails(deleteDoc(doc(as('super'), 'tradeLog/l1')));
  });
});

describe('strategy sources', () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'enrollments/student'), { academy: false, courses: [], trading: true });
      await setDoc(doc(db, 'users/other'), { role: 'student' });
      await setDoc(doc(db, 'strategySources/i1'), { title: 'Riesgo', enabled: true });
    });
  });
  const source = () => ({
    title: 'Mi plan',
    kind: 'pdf',
    text: '[page 1] Solo Nueva York',
    pages: 6,
    enabled: true,
    status: 'pending',
    summary: '',
    rules: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  it('lets users with Operar keep up to five sources of their own', async () => {
    const ref = doc(as('student'), 'users/student/strategySources/s1');
    await assertSucceeds(setDoc(ref, source()));
    await assertSucceeds(getDoc(ref));
    await assertFails(setDoc(doc(as('student'), 'users/student/strategySources/s6'), source()));
    await assertFails(setDoc(doc(as('student'), 'users/student/strategySources/x'), source()));
    // Without Operar, or on someone else's list.
    await assertFails(setDoc(doc(as('other'), 'users/other/strategySources/s1'), source()));
    await assertFails(getDoc(doc(as('admin'), 'users/student/strategySources/s1')));
    await assertFails(setDoc(doc(as('admin'), 'users/student/strategySources/s2'), source()));
  });

  it('checks the new source and leaves its summary to the server', async () => {
    const ref = doc(as('student'), 'users/student/strategySources/s1');
    await assertFails(setDoc(ref, { ...source(), status: 'ready' }));
    await assertFails(setDoc(ref, { ...source(), summary: 'Mine' }));
    await assertFails(setDoc(ref, { ...source(), rules: [{ text: 'x' }] }));
    await assertFails(setDoc(ref, { ...source(), text: 'x'.repeat(40001) }));
    await assertFails(setDoc(ref, { ...source(), text: '' }));
    await assertFails(setDoc(ref, { ...source(), kind: 'video' }));
    await assertFails(setDoc(ref, { ...source(), title: '' }));
    await assertFails(setDoc(ref, { ...source(), extra: 1 }));
  });

  it('lets the author rename it, turn it off and edit its rules, nothing else', async () => {
    const ref = doc(as('student'), 'users/student/strategySources/s1');
    await assertSucceeds(setDoc(ref, source()));
    const edit = { updatedAt: serverTimestamp() };
    await assertSucceeds(updateDoc(ref, { ...edit, enabled: false, title: 'Plan 2' }));
    await assertSucceeds(updateDoc(ref, { ...edit, rules: [{ text: 'Riesgo 1%', page: 2 }] }));
    await assertFails(updateDoc(ref, { ...edit, rules: Array(31).fill({ text: 'r' }) }));
    await assertFails(updateDoc(ref, { ...edit, summary: 'Mine' }));
    await assertFails(updateDoc(ref, { ...edit, status: 'ready' }));
    await assertFails(updateDoc(ref, { ...edit, text: 'other' }));
    await assertFails(updateDoc(ref, { ...edit, enabled: 'yes' }));
    await assertSucceeds(deleteDoc(ref));
  });

  it('keeps whether the AI uses INDAB’s sources as a setting of its own', async () => {
    const ref = doc(as('student'), 'users/student/settings/strategy');
    await assertSucceeds(setDoc(ref, { useOfficial: false, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref, { useOfficial: 'no', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref, { useOfficial: true, other: 1, updatedAt: serverTimestamp() }));
  });

  it('keeps the time zone picked in the profile in the account, for its owner only', async () => {
    const ref = doc(as('student'), 'users/student/settings/preferences');
    const zone = (timeZone: unknown) => ({ timeZone, updatedAt: serverTimestamp() });
    await assertSucceeds(setDoc(ref, zone('America/La_Paz')));
    await assertSucceeds(setDoc(ref, zone('UTC')));
    await assertSucceeds(setDoc(ref, zone('America/Argentina/Buenos_Aires')));
    await assertSucceeds(getDoc(ref));
    await assertFails(setDoc(ref, zone(5)));
    await assertFails(setDoc(ref, zone('<script>')));
    await assertFails(setDoc(ref, { ...zone('UTC'), theme: 'dark' }));
    await assertFails(getDoc(doc(as('other'), 'users/student/settings/preferences')));
    await assertFails(setDoc(doc(as('other'), 'users/student/settings/preferences'), zone('UTC')));
  });

  it('shows INDAB’s sources to users with Operar and lets only admins write them', async () => {
    await assertSucceeds(getDoc(doc(as('student'), 'strategySources/i1')));
    await assertSucceeds(getDocs(collection(as('student'), 'strategySources')));
    await assertSucceeds(getDoc(doc(as('admin'), 'strategySources/i1')));
    await assertFails(getDoc(doc(as('other'), 'strategySources/i1')));
    await assertFails(getDoc(doc(as('student', false), 'strategySources/i1')));
    await assertFails(setDoc(doc(as('student'), 'strategySources/i2'), source()));
    await assertSucceeds(setDoc(doc(as('admin'), 'strategySources/i2'), source()));
    await assertFails(setDoc(doc(as('admin'), 'strategySources/i6'), source()));
    await assertSucceeds(
      updateDoc(doc(as('admin'), 'strategySources/i2'), {
        enabled: false,
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(deleteDoc(doc(as('student'), 'strategySources/i2')));
    await assertSucceeds(deleteDoc(doc(as('admin'), 'strategySources/i2')));
  });
});

// Cris, 2026-12-15: push notifications, which ones each user wants, and the Operar price alerts,
// which only the server writes so it can keep them within the limits and at no cost.
describe('push notifications and price alerts', () => {
  it('keeps the devices with push on for their owner only', async () => {
    const ref = doc(as('student'), 'users/student/pushTokens/tok-1');
    const token = (extra: Record<string, unknown> = {}) => ({
      token: 'tok-1',
      lang: 'es',
      updatedAt: serverTimestamp(),
      ...extra,
    });
    await assertSucceeds(setDoc(ref, token()));
    await assertSucceeds(getDoc(ref));
    await assertFails(setDoc(ref, token({ token: 'tok-2' })));
    await assertFails(setDoc(ref, token({ lang: 'fr' })));
    await assertFails(setDoc(ref, token({ uid: 'student' })));
    await assertFails(getDoc(doc(as('other'), 'users/student/pushTokens/tok-1')));
    await assertFails(setDoc(doc(as('other'), 'users/student/pushTokens/tok-1'), token()));
    await assertSucceeds(deleteDoc(ref));
  });

  it('keeps which notifications the owner wants, and push on or off in general', async () => {
    const ref = doc(as('student'), 'users/student/settings/push');
    const wants = (extra: Record<string, unknown> = {}) => ({
      enabled: false,
      trade: true,
      fundingGoals: false,
      fundingDaily: true,
      note: true,
      assigned: true,
      results: false,
      practiceFinished: true,
      evaluationFinished: true,
      examSubmitted: true,
      seasons: false,
      updatedAt: serverTimestamp(),
      ...extra,
    });
    await assertSucceeds(setDoc(ref, wants()));
    await assertFails(setDoc(ref, wants({ seasons: 'no' })));
    // What an older copy of the app writes, without the festive dates' checkbox.
    const older: Record<string, unknown> = wants();
    delete older['seasons'];
    await assertSucceeds(setDoc(ref, older));
    await assertSucceeds(getDoc(ref));
    await assertFails(setDoc(ref, wants({ trade: 'yes' })));
    await assertFails(setDoc(ref, wants({ email: true })));
    await assertFails(setDoc(ref, wants({ enabled: 'off' })));
    const withoutNote: Record<string, unknown> = wants();
    delete withoutNote['note'];
    await assertFails(setDoc(ref, withoutNote));
    await assertFails(setDoc(doc(as('other'), 'users/student/settings/push'), wants()));
  });

  it('shows a price alert to its owner and lets no one write it from the app', async () => {
    const alert = {
      ownerId: 'student',
      ctid: 1,
      symbolId: 41,
      symbolName: 'XAUUSD',
      price: 2400,
      direction: 'above',
      label: '',
      source: 'manual',
      status: 'active',
    };
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'priceAlerts/a1'), alert);
      await setDoc(doc(ctx.firestore(), 'serverIndex/priceAlerts'), { alerts: {} });
    });
    await assertSucceeds(getDoc(doc(as('student'), 'priceAlerts/a1')));
    await assertFails(getDoc(doc(as('other'), 'priceAlerts/a1')));
    await assertFails(
      setDoc(doc(as('student'), 'priceAlerts/a2'), { ...alert, createdAt: serverTimestamp() }),
    );
    await assertFails(updateDoc(doc(as('student'), 'priceAlerts/a1'), { status: 'triggered' }));
    await assertFails(deleteDoc(doc(as('student'), 'priceAlerts/a1')));
    await assertFails(getDoc(doc(as('admin'), 'serverIndex/priceAlerts')));
    await assertFails(setDoc(doc(as('admin'), 'serverIndex/priceAlerts'), { alerts: {} }));
  });
});

describe('unknown collections', () => {
  it('are closed to everyone, admins included', async () => {
    await assertFails(getDoc(doc(as('admin'), 'secrets/s1')));
    await assertFails(setDoc(doc(as('admin'), 'secrets/s1'), { x: 1 }));
    await assertFails(setDoc(doc(as(null), 'logs/l1'), { x: 1 }));
  });
});

describe('INDAB Bot (copier)', () => {
  // `student` tests the bot (a tester of the `bot` flag); `trainer` and `admin` are not let in.
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'users/super'), { uid: 'super', role: 'superadmin' });
      await setDoc(doc(db, 'config/features'), { flags: {}, testers: { bot: ['student'] } });
      for (const uid of ['super', 'student']) {
        await setDoc(doc(db, `copiers/${uid}/copierState/status`), { state: 'online' });
        await setDoc(doc(db, `copiers/${uid}/copierLinks/7`), { masterPositionId: 7 });
        await setDoc(doc(db, `copiers/${uid}/copierLog/l1`), { action: 'open', at: 1 });
      }
    });
  });

  const settings = (uid: string, over: Record<string, unknown> = {}) => ({
    mode: 'dryRun',
    paused: false,
    masterAccountId: 1001,
    ownerUid: uid,
    stops: 'distance',
    maxEntryDelaySec: 30,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...over,
  });

  const account = (uid: string, over: Record<string, unknown> = {}) => ({
    accountId: 2002,
    label: 'Demo 2',
    isLive: false,
    active: true,
    rule: { kind: 'balance' },
    maxLots: 2,
    maxPositions: 3,
    dailyLossPercent: 4,
    rulesCheckedAt: null,
    rulesCheckedBy: null,
    symbols: { XAUUSD: 'GOLD' },
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...over,
  });

  it('lets each allowed person keep their own bot settings, with known values', async () => {
    for (const uid of ['super', 'student']) {
      const ref = doc(as(uid), `copiers/${uid}`);
      await assertSucceeds(setDoc(ref, settings(uid)));
      await assertSucceeds(getDoc(ref));
      await assertSucceeds(getDoc(doc(as(uid), `copiers/${uid}/copierState/status`)));
      await assertFails(setDoc(ref, settings(uid, { mode: 'turbo' })));
      await assertFails(setDoc(ref, settings(uid, { ownerUid: 'admin' })));
      await assertFails(setDoc(ref, settings(uid, { maxEntryDelaySec: 3600 })));
      await assertFails(setDoc(ref, settings(uid, { extra: 1 })));
      await assertFails(setDoc(doc(as(uid), `copiers/${uid}/copierState/status`), { state: 'x' }));
    }
    // Nobody writes or reads someone else's bot; the superadmin reads all (status list).
    await assertFails(setDoc(doc(as('super'), 'copiers/student'), settings('student')));
    await assertFails(getDoc(doc(as('student'), 'copiers/super')));
    await assertSucceeds(getDoc(doc(as('super'), 'copiers/student')));
    await assertSucceeds(getDocs(collection(as('super'), 'copiers')));
    await assertFails(getDocs(collection(as('student'), 'copiers')));
    await assertFails(getDoc(doc(as(null), 'copiers/super/copierState/status')));
  });

  it('keeps the bot from people the flag does not let in, until the superadmin opens it', async () => {
    for (const uid of ['admin', 'trainer']) {
      await assertFails(setDoc(doc(as(uid), `copiers/${uid}`), settings(uid)));
    }
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'config/features'), { flags: { bot: 'staff' } });
    });
    await assertSucceeds(setDoc(doc(as('trainer'), 'copiers/trainer'), settings('trainer')));
    // The tester list went away with the new document: the student is out again.
    await assertFails(setDoc(doc(as('student'), 'copiers/student'), settings('student')));
    // Their own data stays readable, and "Cerrar todo" still works, so copies can be closed.
    await assertSucceeds(getDoc(doc(as('student'), 'copiers/student/copierLinks/7')));
    await assertSucceeds(
      setDoc(doc(as('student'), 'copiers/student/copierCommands/c1'), {
        kind: 'closeAll',
        confirm: 'CERRAR',
        by: 'student',
        at: serverTimestamp(),
      }),
    );
  });

  it('lets the owner keep copy accounts, with sane limits', async () => {
    const ref = doc(as('student'), 'copiers/student/copierAccounts/2002');
    await assertSucceeds(setDoc(ref, account('student')));
    await assertSucceeds(setDoc(ref, account('student', { rule: { kind: 'risk', percent: 0.5 } })));
    await assertFails(setDoc(ref, account('student', { rule: { kind: 'risk', percent: 50 } })));
    await assertFails(setDoc(ref, account('student', { rule: { kind: 'martingale' } })));
    await assertFails(setDoc(ref, account('student', { maxLots: 500 })));
    await assertFails(
      setDoc(doc(as('student'), 'copiers/student/copierAccounts/9'), account('student')),
    );
    await assertFails(
      setDoc(doc(as('admin'), 'copiers/student/copierAccounts/2002'), account('admin')),
    );
    await assertFails(getDoc(doc(as('admin'), 'copiers/student/copierAccounts/2002')));
    await assertSucceeds(deleteDoc(ref));
  });

  it('signs the firm rules check with the time and the owner', async () => {
    const ref = doc(as('super'), 'copiers/super/copierAccounts/2002');
    await assertSucceeds(
      setDoc(ref, account('super', { rulesCheckedAt: serverTimestamp(), rulesCheckedBy: 'super' })),
    );
    // Kept as it was on later saves, never back-dated or put in someone else's name.
    const saved = (await getDoc(ref)).data()!;
    await assertSucceeds(
      setDoc(
        ref,
        account('super', {
          rulesCheckedAt: saved['rulesCheckedAt'],
          rulesCheckedBy: 'super',
          label: 'x',
        }),
      ),
    );
    await assertFails(
      setDoc(
        ref,
        account('super', { rulesCheckedAt: new Date(2020, 0, 1), rulesCheckedBy: 'super' }),
      ),
    );
    await assertFails(
      setDoc(ref, account('super', { rulesCheckedAt: serverTimestamp(), rulesCheckedBy: 'admin' })),
    );
  });

  it('shows links and the log to their owner, and nobody writes them', async () => {
    await assertSucceeds(getDoc(doc(as('student'), 'copiers/student/copierLinks/7')));
    await assertSucceeds(
      getDocs(query(collection(as('student'), 'copiers/student/copierLog'), orderBy('at', 'desc'))),
    );
    await assertFails(getDoc(doc(as('admin'), 'copiers/student/copierLinks/7')));
    await assertFails(getDoc(doc(as('student'), 'copiers/super/copierLog/l1')));
    await assertFails(
      setDoc(doc(as('student'), 'copiers/student/copierLog/l2'), { action: 'open' }),
    );
    await assertFails(deleteDoc(doc(as('student'), 'copiers/student/copierLog/l1')));
    await assertFails(
      setDoc(doc(as('student'), 'copiers/student/copierLinks/8'), { masterPositionId: 8 }),
    );
  });

  it('takes panic commands from the owner, "Cerrar todo" only with CERRAR typed', async () => {
    const command = (kind: string, confirm?: string, uid = 'super') => ({
      kind,
      ...(confirm ? { confirm } : {}),
      by: uid,
      at: serverTimestamp(),
    });
    const path = (id: string) => `copiers/super/copierCommands/${id}`;
    await assertSucceeds(setDoc(doc(as('super'), path('c1')), command('closeAll', 'CERRAR')));
    await assertSucceeds(setDoc(doc(as('super'), path('c2')), command('unlinkAll')));
    await assertFails(setDoc(doc(as('super'), path('c3')), command('closeAll')));
    await assertFails(setDoc(doc(as('super'), path('c4')), command('closeAll', 'cerrar')));
    await assertFails(setDoc(doc(as('super'), path('c5')), command('sellAll', 'CERRAR')));
    await assertFails(
      setDoc(doc(as('student'), path('c6')), command('closeAll', 'CERRAR', 'student')),
    );
    await assertFails(updateDoc(doc(as('super'), path('c2')), { kind: 'closeAll' }));
  });

  it('accepts bot testers in the feature flags', async () => {
    await assertSucceeds(
      setDoc(doc(as('super'), 'config/features'), {
        flags: { bot: 'superadmin' },
        testers: { bot: ['student', 'trainer'] },
        updatedAt: serverTimestamp(),
        updatedBy: 'super',
      }),
    );
  });
});
