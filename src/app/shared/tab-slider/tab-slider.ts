import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';

/** The picked tab in a row: each row marks it its own way. */
const PICKED =
  ':scope > button:is(.selected, .active, .on, [aria-selected="true"], [aria-pressed="true"])';

/**
 * A row of tabs whose marker slides to the picked tab, and whose content comes in from that tab's
 * side, as the Operar/IA tabs over the ticket do (Cris, 2026-12-14: "la misma animación en el resto
 * de la app"). The row keeps its own look: `styles.scss` draws the marker (`.tab-slider::after`,
 * an underline, or a pill with `.tab-slider.pill`) from the custom properties set here:
 *
 * - `--tab-x`, `--tab-y`, `--tab-w`, `--tab-h`: where the picked tab is in the row;
 * - `--tab-from` (on the row's parent, so the content beside the row inherits it): -20px when the
 *   picked tab is left of the one before, 20px when it is right of it.
 *
 * `tabSliderContent` is a selector, looked up in the row's parent, for content that stays on the
 * page between tabs (so it gets no entry animation of its own); it is slid in from that side too.
 */
@Directive({
  selector: '[appTabSlider]',
  host: { class: 'tab-slider' },
})
export class TabSlider {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly tabSliderContent = input<string>('');
  private index = -1;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const row = this.el.nativeElement;
      // Counts in the labels and the window's width move the tabs (no observer in unit tests).
      const resized =
        typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.place(false));
      const watch = () => {
        if (!resized) return;
        resized.disconnect();
        resized.observe(row);
        for (const tab of Array.from(row.children)) resized.observe(tab);
      };
      const changed = new MutationObserver((records) => {
        if (records.some((r) => r.type === 'childList' && r.target === row)) watch();
        this.place(true);
      });
      changed.observe(row, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['class', 'aria-selected', 'aria-pressed'],
      });
      watch();
      this.place(false);
      // The marker only moves once it stands under the first picked tab: no slide on load.
      const ready = () => row.classList.add('tab-slider-ready');
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(ready);
      else ready();
      destroyRef.onDestroy(() => {
        resized?.disconnect();
        changed.disconnect();
      });
    });
  }

  /** Moves the marker under the picked tab; `slide` also brings the content in when it changed. */
  place(slide: boolean): void {
    const row = this.el.nativeElement;
    const tabs = Array.from(row.querySelectorAll<HTMLElement>(':scope > button'));
    const picked = row.querySelector<HTMLElement>(PICKED);
    const index = picked ? tabs.indexOf(picked) : -1;
    row.classList.toggle('tab-slider-none', !picked);
    if (picked) {
      row.style.setProperty('--tab-x', `${picked.offsetLeft}px`);
      row.style.setProperty('--tab-y', `${picked.offsetTop}px`);
      row.style.setProperty('--tab-w', `${picked.offsetWidth}px`);
      row.style.setProperty('--tab-h', `${picked.offsetHeight}px`);
    }
    if (index === this.index) return;
    const before = this.index;
    this.index = index;
    if (before < 0 || index < 0) return;
    const from = index < before ? -20 : 20;
    row.parentElement?.style.setProperty('--tab-from', `${from}px`);
    const selector = this.tabSliderContent();
    if (!slide || !selector || !row.parentElement || reducedMotion()) return;
    for (const content of Array.from(row.parentElement.querySelectorAll<HTMLElement>(selector))) {
      content.animate?.(
        [
          { opacity: 0, transform: `translateX(${from}px)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }
  }
}

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
