import { FirebaseApp } from 'firebase/app';
import {
  Functions,
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from 'firebase/functions';

/** Must match `REGION` in functions/src/options.ts. */
export const FUNCTIONS_REGION = 'southamerica-west1';

/**
 * Creates the Cloud Functions client. Kept in its own module so its SDK is only downloaded by
 * the pages that call a function, like the Firestore SDK.
 */
export function connectFunctions(app: FirebaseApp, useEmulators: boolean): Functions {
  const functions = getFunctions(app, FUNCTIONS_REGION);
  if (useEmulators) {
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
  return functions;
}

/** Calls a callable function and returns its answer. Errors keep the SDK's `functions/...` code. */
export async function callFunction<Req, Res>(
  functions: Functions,
  name: string,
  data?: Req,
): Promise<Res> {
  const result = await httpsCallable<Req | undefined, Res>(functions, name)(data);
  return result.data;
}
