import { Injectable, Injector, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FIREBASE_AUTH, FIRESTORE_LOADER } from '../firebase/firebase.providers';
import { APP_ERROR_LIMITS, AppErrorSource } from '../models/app-error';
import { APP_VERSION } from '../version/version';

/** At most this many errors are sent from one page load, so a loop can't flood the log. */
export const MAX_REPORTS = 10;

/**
 * Functions error codes worth logging: the server failed or was out of reach. Codes the server
 * gives on purpose (`invalid-argument`, `permission-denied`, `failed-precondition`, ...) are
 * answers the page already shows, not errors.
 */
const SERVER_CODES = ['internal', 'unknown', 'unavailable', 'deadline-exceeded', 'data-loss'];

export interface ReportExtra {
  source?: AppErrorSource;
  fn?: string;
  code?: string;
}

/** The text and stack of anything thrown (errors, strings, error events, Firebase errors). */
export function describeError(error: unknown): { message: string; detail: string } {
  const value =
    (error as { error?: unknown } | null)?.error instanceof Error
      ? (error as { error: Error }).error
      : error;
  if (value instanceof Error) {
    const name = value.name && value.name !== 'Error' ? `${value.name}: ` : '';
    return { message: `${name}${value.message}`, detail: value.stack ?? '' };
  }
  if (typeof value === 'string') {
    return { message: value, detail: '' };
  }
  const message = (value as { message?: unknown } | null)?.message;
  if (typeof message === 'string') {
    return { message, detail: '' };
  }
  try {
    return { message: JSON.stringify(value) ?? String(value), detail: '' };
  } catch {
    return { message: String(value), detail: '' };
  }
}

/** The Functions code of a failed call (`functions/internal` → `internal`), or `null`. */
export function serverCode(error: unknown): string | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') {
    return null;
  }
  const short = code.replace(/^functions\//, '');
  return SERVER_CODES.includes(short) ? short : null;
}

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text);

/** A blocked address without query string or fragment (they can carry tokens), or `inline`. */
export function blockedTarget(uri: string): string {
  if (!uri || !uri.includes(':')) {
    return uri || 'inline';
  }
  try {
    const url = new URL(uri);
    return url.origin !== 'null' ? `${url.origin}${url.pathname}` : url.protocol;
  } catch {
    return uri.split(/[?#]/)[0];
  }
}

/** The log entry for a Content-Security-Policy violation (enforced or report-only). */
export function describeCspViolation(
  e: Pick<
    SecurityPolicyViolationEvent,
    'effectiveDirective' | 'blockedURI' | 'disposition' | 'sourceFile' | 'lineNumber' | 'sample'
  >,
): { message: string; detail: string } {
  const mode = e.disposition === 'report' ? 'report-only' : 'blocked';
  return {
    message: `CSP ${mode}: ${e.effectiveDirective} ${blockedTarget(e.blockedURI)}`,
    detail: [
      e.sourceFile ? `source: ${blockedTarget(e.sourceFile)}:${e.lineNumber}` : '',
      e.sample ? `sample: ${e.sample}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

/**
 * Sends the errors signed-in people run into to `appErrors`, for the superadmin's error log
 * (`/superadmin/errors`, Cris 2026-12-11). Visitors are skipped (their pages don't load
 * Firestore), except for failed sign-ins (`reportSignIn`), the same message is sent once per page load and at most `MAX_REPORTS` in all.
 * Reporting never throws: a failed write is dropped silently.
 */
@Injectable({ providedIn: 'root' })
export class ErrorReporter {
  private readonly injector = inject(Injector);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly seen = new Set<string>();
  private sent = 0;

  /** Reports a thrown error from the page. */
  report(error: unknown, extra: ReportExtra = {}): void {
    void this.send(error, extra);
  }

  /**
   * Sends the page's Content-Security-Policy violations to the log (source `csp`), so the
   * superadmin sees what the policy in firebase.json blocks (a host missing from its allowlists).
   */
  watchCsp(): void {
    if (!this.browser || typeof document === 'undefined') {
      return;
    }
    document.addEventListener('securitypolicyviolation', (event) => {
      const { message, detail } = describeCspViolation(event);
      const error = new Error(message);
      error.stack = detail;
      void this.send(error, { source: 'csp' });
    });
  }

  /** Reports a failed Cloud Function call when its code means the server failed. */
  reportCall(fn: string, error: unknown): void {
    const code = serverCode(error);
    if (code) {
      void this.send(error, { source: 'server', fn, code });
    }
  }

  /**
   * Reports a sign-in or sign-up that failed with an error the form shows as "unexpected"
   * (source `signin`, `fn` = how: `email`, `google`, `register`, `register-google`), so the
   * superadmin sees its code while the person only sees a plain message (Cris 2026-12-29, after
   * a sign-in outage left no trace). Also sent by visitors, whose entry has no author (`uid` '').
   */
  reportSignIn(method: string, error: unknown): void {
    const code = (error as { code?: unknown } | null)?.code;
    void this.send(error, {
      source: 'signin',
      fn: method,
      ...(typeof code === 'string' ? { code } : {}),
    });
  }

  private async send(error: unknown, extra: ReportExtra): Promise<void> {
    if (!this.browser || this.sent >= MAX_REPORTS) {
      return;
    }
    try {
      const signIn = extra.source === 'signin';
      const uid = this.injector.get(FIREBASE_AUTH).currentUser?.uid ?? (signIn ? '' : undefined);
      // The sign-in page loads Firestore itself; elsewhere a visitor's page never does.
      const loader = this.injector.get(FIRESTORE_LOADER);
      const firestore = signIn ? await loader.load() : loader.instance();
      if (uid === undefined || !firestore) {
        return;
      }
      const { message, detail } = describeError(error);
      const source = extra.source ?? 'app';
      const key = `${source}|${extra.fn ?? ''}|${message}`;
      if (this.seen.has(key)) {
        return;
      }
      this.seen.add(key);
      this.sent++;
      const data = await import('./error-log-data');
      await data.writeAppError(firestore, {
        uid,
        source,
        message: cut(message || '(sin mensaje)', APP_ERROR_LIMITS.message),
        detail: cut(detail, APP_ERROR_LIMITS.detail),
        url: cut(location.pathname, APP_ERROR_LIMITS.url),
        ...(extra.fn ? { fn: cut(extra.fn, APP_ERROR_LIMITS.fn) } : {}),
        ...(extra.code ? { code: cut(extra.code, APP_ERROR_LIMITS.code) } : {}),
        version: APP_VERSION,
        agent: cut(navigator.userAgent, APP_ERROR_LIMITS.agent),
      });
    } catch {
      // The log is best effort: never let reporting cause another error.
    }
  }
}
