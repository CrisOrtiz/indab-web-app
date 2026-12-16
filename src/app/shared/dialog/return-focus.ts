import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject } from '@angular/core';

/**
 * Puts focus back on what had it when a dialog opened (usually the button that opened it) once
 * the dialog's component is destroyed. Call it first thing in the constructor of a component
 * whose `<dialog>` is shown with `showModal()` and removed by its parent's `@if` without
 * `close()`: the browser only gives focus back on `close()`, so without this a keyboard or screen
 * reader user lands at the top of the page (WCAG 2.4.3, Cris 2026-12-15).
 *
 * Focus moves only if it was lost with the dialog: if something else took it meanwhile (another
 * window that opened), it stays there.
 */
export function returnFocusOnDestroy(): void {
  const document = inject(DOCUMENT);
  const opener = document.activeElement as HTMLElement | null;
  if (!opener || opener === document.body || typeof opener.focus !== 'function') return;
  inject(DestroyRef).onDestroy(() => {
    // After the dialog has left the page: while it is still there, the page behind is inert.
    queueMicrotask(() => {
      const active = document.activeElement;
      const lost = !active || active === document.body || !active.isConnected;
      if (lost && opener.isConnected) opener.focus({ preventScroll: true });
    });
  });
}
