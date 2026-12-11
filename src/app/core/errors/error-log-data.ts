import { Firestore, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import type { AppErrorDoc } from '../models/app-error';

// The Firestore side of `ErrorReporter`, loaded only when an error is reported.

/** Writes one entry of `appErrors` (the rules check the shape and the author). */
export async function writeAppError(
  firestore: Firestore,
  entry: Omit<AppErrorDoc, 'at'>,
): Promise<void> {
  await addDoc(collection(firestore, 'appErrors'), { ...entry, at: serverTimestamp() });
}
