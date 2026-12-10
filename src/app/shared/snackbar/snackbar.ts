import { Component, effect, input, output } from '@angular/core';

export type SnackbarTone = 'success' | 'error';

/** How long a message stays before it goes by itself (errors stay longer, to be read). */
export const SNACKBAR_MS: Record<SnackbarTone, number> = { success: 4000, error: 9000 };

/**
 * A short message at the bottom of the screen, over everything (also over a chart in full
 * screen, when it sits inside the full-screen element). It closes by itself or with its ×.
 */
@Component({
  selector: 'app-snackbar',
  templateUrl: './snackbar.html',
  styleUrl: './snackbar.scss',
  host: { '[class.shown]': '!!message()' },
})
export class Snackbar {
  readonly message = input<string | null>(null);
  readonly tone = input<SnackbarTone>('success');
  /** The close button's label. */
  readonly closeLabel = input('Close');
  readonly closed = output<void>();

  constructor() {
    effect((onCleanup) => {
      if (!this.message()) return;
      const timer = setTimeout(() => this.closed.emit(), SNACKBAR_MS[this.tone()]);
      onCleanup(() => clearTimeout(timer));
    });
  }
}
