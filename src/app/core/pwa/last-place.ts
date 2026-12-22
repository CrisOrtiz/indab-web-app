import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, effect, inject, untracked } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  Router,
} from '@angular/router';
import { AuthService } from '../auth/auth.service';

/** Where the last page of the installed app is kept, in localStorage. */
export const LAST_PLACE_KEY = 'indab.lastPlace';
/**
 * How long reopening waits for the session before giving up and showing the home page. A slow
 * network must not leave the app stuck on the logo (see `LoadingService`).
 */
export const RESUME_WAIT_MS = 5_000;

/**
 * Pages the app never reopens on: sign-in and sign-up, the account setup and the legal texts
 * (the guards send people there when needed), cTrader's returns (they finish a one-time link)
 * and the not-found page. Leaving the app on one of them reopens it on the home page.
 */
export const NOT_RESUMED = new Set([
  'login',
  'register',
  'account-setup',
  'legal',
  'academy/funding/broker',
  'academy/trade/broker',
  '**',
]);

/** The page kept for the next start: its address, and whose it was (null: signed out). */
export interface LastPlace {
  url: string;
  uid: string | null;
}

/**
 * Whether the site runs as the installed app (PWA) on a phone, tablet or computer: Android,
 * iPhone and iPad (home screen), Windows and Mac (Chrome, Edge, Safari's Add to Dock). A browser
 * tab is left alone: desktop browsers already reopen their tabs where they were.
 */
export function runsAsApp(win: Window): boolean {
  const modes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
  return (
    modes.some((mode) => win.matchMedia?.(`(display-mode: ${mode})`).matches) ||
    (win.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** The route the router ended on (the deepest one), by its path in `app.routes.ts`. */
function leafPath(root: ActivatedRouteSnapshot): string | undefined {
  let route = root;
  while (route.firstChild) route = route.firstChild;
  return route.routeConfig?.path;
}

/**
 * "Volver donde lo dejé" (Cris, 2026-12-17): the installed app reopens on the page it was left
 * on, on every device, instead of the home page. Each page reached is kept here with the account
 * it belongs to; `resumeGuard` sends the app's start (its `start_url`, "/") back there. Links
 * that open the app on a page of their own (notifications, shared links) are left as they are.
 */
@Injectable({ providedIn: 'root' })
export class LastPlaceService {
  private readonly win = inject(DOCUMENT).defaultView;
  private readonly enabled =
    isPlatformBrowser(inject(PLATFORM_ID)) && !!this.win && runsAsApp(this.win);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  /** The page the app is reopening on, until the router gets there. */
  private resuming: string | null = null;
  /** Counts the pages reached, so a slow session keeps only the latest one. */
  private seen = 0;

  constructor() {
    if (!this.enabled) return;
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.resuming = null;
        const path = leafPath(this.router.routerState.snapshot.root);
        const seen = ++this.seen;
        if (path !== undefined && NOT_RESUMED.has(path)) {
          this.forget();
        } else {
          // Public pages open before the session is back: wait for it, or the page would be
          // kept as signed out and never reopened for the account.
          const url = event.urlAfterRedirects;
          void this.auth.whenReady().then(() => {
            if (seen === this.seen) this.save({ url, uid: this.auth.user()?.uid ?? null });
          });
        }
      } else if (
        (event instanceof NavigationError || event instanceof NavigationCancel) &&
        this.resuming !== null &&
        event.url === this.resuming
      ) {
        // The kept page could not open (a new version without it, no access any more): next
        // time the app starts on the home page.
        this.resuming = null;
        this.forget();
      }
    });
    // Signing out forgets the page, so the next person on this device starts on the home page.
    let uid: string | null | undefined;
    effect(() => {
      const now = this.auth.user()?.uid ?? null;
      untracked(() => {
        if (uid && !now) this.forget();
        uid = now;
      });
    });
  }

  /**
   * Where the app should reopen, or null to show the page asked for: only the app's own start
   * ("/" with nothing after it), only as the installed app, and only on a page kept for whoever
   * is signed in now (or for nobody, if nobody is).
   */
  async resumeUrl(url: string): Promise<string | null> {
    if (!this.enabled || url !== '/') return null;
    const place = this.read();
    if (!place || place.url === '/') return null;
    const ready = await Promise.race([
      this.auth.whenReady().then(() => true),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), RESUME_WAIT_MS)),
    ]);
    if (!ready || (this.auth.user()?.uid ?? null) !== place.uid) return null;
    this.resuming = place.url;
    return place.url;
  }

  private read(): LastPlace | null {
    try {
      const place = JSON.parse(this.win?.localStorage.getItem(LAST_PLACE_KEY) ?? 'null');
      // Only an address inside the app ("/academy/...", never "//other.site").
      const url = typeof place?.url === 'string' ? place.url : '';
      return url.startsWith('/') && !url.startsWith('//')
        ? { url, uid: typeof place.uid === 'string' ? place.uid : null }
        : null;
    } catch {
      return null;
    }
  }

  private save(place: LastPlace): void {
    try {
      this.win?.localStorage.setItem(LAST_PLACE_KEY, JSON.stringify(place));
    } catch {
      // Private mode or full storage: the app just starts on the home page.
    }
  }

  private forget(): void {
    try {
      this.win?.localStorage.removeItem(LAST_PLACE_KEY);
    } catch {
      // Nothing kept.
    }
  }
}

/**
 * On the home page route: the installed app's first page goes back to where it was left (see
 * `LastPlaceService`). The kept page's own guards still run, so it opens only if still allowed.
 */
export const resumeGuard: CanActivateFn = async (_route, state) => {
  const router = inject(Router);
  if (router.navigated) return true;
  const url = await inject(LastPlaceService).resumeUrl(state.url);
  return url ? router.parseUrl(url) : true;
};
