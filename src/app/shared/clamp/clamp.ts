import {
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';

/**
 * Cuts a text to a few lines (`--clamp-lines`, 3 by default) and tells whether anything was cut,
 * so the template only offers "Ver más" when there is more to read. `[appClamp]` takes the text,
 * so an edited text is measured again; a resize measures again too.
 */
@Directive({
  selector: '[appClamp]',
  exportAs: 'clamp',
  host: {
    class: 'clamp',
    '[class.clamped]': '!open()',
  },
})
export class Clamp {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The text shown, only to measure again when it changes. */
  readonly appClamp = input<string>('');

  /** The whole text is shown. */
  readonly open = signal(false);
  /** The clamped text hides part of it. */
  readonly overflows = signal(false);

  private frame = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.measure();
      const resize =
        typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.measure());
      resize?.observe(this.host.nativeElement);
      destroyRef.onDestroy(() => {
        cancelAnimationFrame(this.frame);
        resize?.disconnect();
      });
    });
    effect(() => {
      this.appClamp();
      this.measure();
    });
  }

  toggle(): void {
    this.open.update((v) => !v);
  }

  private measure(): void {
    if (typeof requestAnimationFrame === 'undefined') return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      // Open, the text is whole and nothing overflows; keep what was measured while clamped.
      if (this.open()) return;
      const el = this.host.nativeElement;
      this.overflows.set(el.scrollHeight > el.clientHeight + 1);
    });
  }
}
