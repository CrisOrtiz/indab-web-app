import { Injectable, inject } from '@angular/core';
import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { ErrorReporter } from '../errors/error-reporter';
import { FIRESTORE } from './firebase.providers';

/**
 * A page read gets this long to answer. Past it, Firestore's connection is most likely stuck
 * (seen after moving from Operar to Fondeos, on the web and in the iPhone app; Cris, 2026-12-17):
 * the read would wait forever and the page loader with it.
 */
export const READ_TIMEOUT_MS = 8_000;

/** A read that did not answer in time, even after Firestore reconnected. */
export class ReadTimeoutError extends Error {
  constructor() {
    super('Firestore read timed out');
    this.name = 'ReadTimeoutError';
  }
}

/** `work`'s result, or a `ReadTimeoutError` once `ms` go by without one. */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ReadTimeoutError()), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * One-off Firestore reads that never leave a page waiting: a read with no answer in
 * `READ_TIMEOUT_MS` restarts Firestore's connection (as going offline and back does) and is asked
 * once more; if that one doesn't answer either, it fails with `ReadTimeoutError`, so the page can
 * show its "try again" instead of loading forever.
 */
@Injectable({ providedIn: 'root' })
export class FirestoreReads {
  private readonly firestore = inject(FIRESTORE);
  private readonly reporter = inject(ErrorReporter);
  /** One reconnection at a time, shared by the reads that got stuck together. */
  private reconnecting?: Promise<void>;

  async read<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await withTimeout(work(), READ_TIMEOUT_MS);
    } catch (error) {
      if (!(error instanceof ReadTimeoutError)) throw error;
    }
    // Logged so the superadmin sees how often it happens (the report waits for the connection).
    this.reporter.report(new Error(`A Firestore read got no answer in ${READ_TIMEOUT_MS} ms`));
    await withTimeout(this.reconnect(), READ_TIMEOUT_MS).catch(() => undefined);
    return withTimeout(work(), READ_TIMEOUT_MS);
  }

  /** Drops Firestore's connection and opens a new one; listeners carry on once it is back. */
  private reconnect(): Promise<void> {
    return (this.reconnecting ??= (async () => {
      try {
        await disableNetwork(this.firestore);
        await enableNetwork(this.firestore);
      } finally {
        this.reconnecting = undefined;
      }
    })());
  }
}
