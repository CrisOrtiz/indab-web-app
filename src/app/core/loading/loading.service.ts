import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/**
 * A task stops counting after this long, so the page loader never covers the app for good: in
 * the installed app there is no reload button, and a read that never answered left the logo
 * over the page with no way out (Cris, 2026-12-17). The page under it says what it still waits
 * for and offers to try again.
 */
export const GIVE_UP_MS = 15_000;

/**
 * Counts what the app is waiting for (route changes, page data) so the loader (`AppLoader`)
 * can show the bouncing logo while anything is pending. Wrap reads with `track()`; background
 * work that should not cover the page (e.g. the replay's next candles) stays untracked.
 */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly pending = signal(0);

  readonly busy = computed(() => this.pending() > 0);

  /**
   * Marks one task as started; call the returned function once it is done (extra calls are
   * ignored). A task still running after `GIVE_UP_MS` no longer keeps the loader up.
   */
  begin(): () => void {
    this.pending.update((n) => n + 1);
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        this.pending.update((n) => n - 1);
      }
    };
    // Only in the browser: a prerendered page has no one waiting on the loader.
    if (this.browser) timer = setTimeout(end, GIVE_UP_MS);
    return end;
  }

  /** Shows the loader until `work` settles, and passes its result or error through. */
  async track<T>(work: Promise<T>): Promise<T> {
    const end = this.begin();
    try {
      return await work;
    } finally {
      end();
    }
  }
}
