import { Directive, ElementRef, inject, input, output } from '@angular/core';

/**
 * The grab bar of a bottom sheet (a phone's full screen, Cris 2026-12-10): a tap closes the
 * sheet, and dragging it down moves the sheet along and closes it past `threshold` pixels, as in
 * TradingView's app. The sheet is the closest `.ticket` around the bar.
 */
@Directive({
  selector: '[appSheetDrag]',
  host: {
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'end($event)',
    '(pointercancel)': 'cancel()',
  },
})
export class SheetDrag {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly threshold = input(70);
  readonly dismissed = output<void>();
  private from: number | null = null;
  private moved = 0;

  private sheet(): HTMLElement | null {
    return this.el.nativeElement.closest('.ticket');
  }

  protected start(event: PointerEvent): void {
    this.from = event.clientY;
    this.moved = 0;
    this.el.nativeElement.setPointerCapture?.(event.pointerId);
    const sheet = this.sheet();
    if (sheet) sheet.style.transition = 'none';
  }

  protected move(event: PointerEvent): void {
    if (this.from === null) return;
    this.moved = Math.max(0, event.clientY - this.from);
    const sheet = this.sheet();
    if (sheet) sheet.style.transform = `translateY(${this.moved}px)`;
  }

  protected end(event: PointerEvent): void {
    if (this.from === null) return;
    this.moved = Math.max(this.moved, event.clientY - this.from);
    const close = this.moved > this.threshold() || this.moved < 4;
    this.cancel();
    if (close) this.dismissed.emit();
  }

  protected cancel(): void {
    this.from = null;
    const sheet = this.sheet();
    if (sheet) {
      sheet.style.transition = '';
      sheet.style.transform = '';
    }
  }
}
