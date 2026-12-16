/**
 * Shows a tooltip in the browser's top layer (the popover API), above the whole page. A box drawn
 * `position: fixed` is still cut by a panel that scrolls or hides its overflow once anything around
 * it is transformed or contained, as the order ticket's sliding tabs are (Cris, 2026-12-15: the
 * order type and risk tips cut at the ticket's edge). In the top layer nothing around it can.
 *
 * The element needs `popover="manual"` and styles that undo the browser's popover box (see
 * info-tip.scss). Browsers without popovers keep the fixed box.
 */
export function raise(el: HTMLElement | null | undefined): void {
  if (!el || typeof el.showPopover !== 'function' || !el.hasAttribute('popover')) return;
  if (isRaised(el)) return;
  try {
    el.showPopover();
  } catch {
    // Not in the page any more, or already shown: nothing to do.
  }
}

/** Takes a tooltip shown with `raise` out of the top layer again. */
export function lower(el: HTMLElement | null | undefined): void {
  if (!el || typeof el.hidePopover !== 'function' || !isRaised(el)) return;
  try {
    el.hidePopover();
  } catch {
    // Already hidden.
  }
}

function isRaised(el: HTMLElement): boolean {
  try {
    return el.matches(':popover-open');
  } catch {
    // A browser that doesn't know the selector has no popovers either.
    return false;
  }
}
