import {
  Firestore,
  collection,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  FeatureFlagMap,
  FeatureKey,
  FeatureMode,
  FeatureTesterMap,
  readFlags,
  readTesters,
} from '../models/feature-flags';

// The Firestore side of `FeatureFlags`, loaded with the Firestore SDK once someone signs in.

/** `config/features`: one document for the whole site. */
export const featuresRef = (firestore: Firestore) => doc(firestore, 'config', 'features');

/** What `config/features` holds, read safely. */
export interface FeatureSettings {
  flags: FeatureFlagMap;
  testers: FeatureTesterMap;
}

/**
 * Listens to the flags (one read, then one per change). A missing or unreadable document counts
 * as every feature on. Returns the unsubscribe function.
 */
export function watchFlags(
  firestore: Firestore,
  onFlags: (settings: FeatureSettings) => void,
  onError: () => void,
): () => void {
  return onSnapshot(
    featuresRef(firestore),
    (snapshot) => {
      const data = snapshot.data();
      onFlags({ flags: readFlags(data), testers: readTesters(data) });
    },
    onError,
  );
}

/** Sets one feature's mode; the other flags are kept (merge). */
export function saveFlag(
  firestore: Firestore,
  key: FeatureKey,
  mode: FeatureMode,
  uid: string,
): Promise<void> {
  return setDoc(
    featuresRef(firestore),
    { flags: { [key]: mode }, updatedAt: serverTimestamp(), updatedBy: uid },
    { merge: true },
  );
}

/** Replaces one feature's testers; the other features are kept (merge). */
export function saveTesters(
  firestore: Firestore,
  key: FeatureKey,
  testers: string[],
  uid: string,
): Promise<void> {
  return setDoc(
    featuresRef(firestore),
    { testers: { [key]: testers }, updatedAt: serverTimestamp(), updatedBy: uid },
    { merge: true },
  );
}

/** Someone the superadmin can pick as a tester. */
export interface FeaturePerson {
  uid: string;
  name: string;
  email: string;
  role: string;
}

/** Every account, by name (staff read `users`; only the superadmin's page asks). */
export async function listPeople(firestore: Firestore): Promise<FeaturePerson[]> {
  const snapshot = await getDocs(collection(firestore, 'users'));
  return snapshot.docs
    .map((d) => {
      const data = d.data() as { displayName?: unknown; email?: unknown; role?: unknown };
      const email = typeof data.email === 'string' ? data.email : '';
      const name =
        typeof data.displayName === 'string' && data.displayName.trim()
          ? data.displayName.trim()
          : email;
      return {
        uid: d.id,
        name,
        email,
        role: typeof data.role === 'string' ? data.role : 'student',
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
}
