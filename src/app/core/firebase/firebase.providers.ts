import {
  EnvironmentProviders,
  InjectionToken,
  Injector,
  inject,
  makeEnvironmentProviders,
} from '@angular/core';
import { FirebaseApp, FirebaseOptions, initializeApp } from 'firebase/app';
import { Auth, connectAuthEmulator, getAuth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { Functions } from 'firebase/functions';

export interface FirebaseConfig {
  options: FirebaseOptions;
  useEmulators: boolean;
  /** Fraud Defense (reCAPTCHA Enterprise) key ID for App Check; empty leaves App Check off. */
  appCheckSiteKey?: string;
}

/** App Check runs in the browser against the real project, once a site key is set. */
export function usesAppCheck(config: FirebaseConfig): boolean {
  return !!config.appCheckSiteKey && !config.useEmulators && typeof document !== 'undefined';
}

/** Loads the Firestore SDK on first use; `instance()` is null until then. */
export interface FirestoreLoader {
  load(): Promise<Firestore>;
  instance(): Firestore | null;
}

/** Calls Cloud Functions (functions/src). Loads the Functions SDK on the first call. */
export interface FunctionsCaller {
  call<Req, Res>(name: string, data?: Req): Promise<Res>;
}

export const FIREBASE_APP = new InjectionToken<FirebaseApp>('FIREBASE_APP');
export const FIREBASE_AUTH = new InjectionToken<Auth>('FIREBASE_AUTH');
export const FIRESTORE_LOADER = new InjectionToken<FirestoreLoader>('FIRESTORE_LOADER');
/**
 * The Firestore instance, for the services of signed-in pages. `AuthService` loads it before the
 * route guards let a signed-in user in, so it is ready by the time those pages ask for it.
 */
export const FIRESTORE = new InjectionToken<Firestore>('FIRESTORE');
export const CLOUD_FUNCTIONS = new InjectionToken<FunctionsCaller>('CLOUD_FUNCTIONS');

/**
 * Registers the Firebase app, Auth, Firestore and Cloud Functions for injection.
 * Uses the modular Firebase JS SDK directly, so it works with the latest Angular release.
 * Firestore and Functions load lazily (see `FIRESTORE_LOADER`, `CLOUD_FUNCTIONS`), so the public
 * pages stay light.
 */
export function provideFirebase(config: FirebaseConfig): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: FIREBASE_APP, useFactory: () => initializeApp(config.options) },
    {
      provide: FIREBASE_AUTH,
      useFactory: () => {
        const auth = getAuth(inject(FIREBASE_APP));
        if (config.useEmulators) {
          connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
        }
        return auth;
      },
    },
    {
      provide: FIRESTORE_LOADER,
      useFactory: (): FirestoreLoader => {
        const app = inject(FIREBASE_APP);
        let firestore: Firestore | null = null;
        let pending: Promise<Firestore> | undefined;
        return {
          instance: () => firestore,
          load: () =>
            (pending ??= (async () => {
              // App Check starts before Firestore's first request, so every request has a token.
              if (usesAppCheck(config)) {
                const { startAppCheck } = await import('./app-check');
                startAppCheck(app, config.appCheckSiteKey!);
              }
              const m = await import('./firestore');
              return (firestore = m.connectFirestore(app, config.useEmulators));
            })()),
        };
      },
    },
    {
      provide: CLOUD_FUNCTIONS,
      useFactory: (): FunctionsCaller => {
        const app = inject(FIREBASE_APP);
        const loader = inject(FIRESTORE_LOADER);
        const injector = inject(Injector);
        let functions: Functions | undefined;
        let module: Promise<typeof import('./functions')> | undefined;
        return {
          call: async <Req, Res>(name: string, data?: Req) => {
            // Loading Firestore first starts App Check, so the call carries its token.
            await loader.load();
            const m = await (module ??= import('./functions'));
            functions ??= m.connectFunctions(app, config.useEmulators);
            try {
              return await m.callFunction<Req, Res>(functions, name, data);
            } catch (error) {
              // Server failures go to the superadmin's error log; the caller still gets the error.
              // (Imported when needed: error-reporter imports this file's tokens.)
              void import('../errors/error-reporter')
                .then((r) => injector.get(r.ErrorReporter).reportCall(name, error))
                .catch(() => undefined);
              throw error;
            }
          },
        };
      },
    },
    {
      provide: FIRESTORE,
      useFactory: () => {
        const firestore = inject(FIRESTORE_LOADER).instance();
        if (!firestore) {
          throw new Error('Firestore is not loaded yet: await FIRESTORE_LOADER.load() first.');
        }
        return firestore;
      },
    },
  ]);
}
