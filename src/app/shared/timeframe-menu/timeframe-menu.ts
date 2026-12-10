import { Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';

export interface TimeframeOption {
  value: string;
  label: string;
}

/**
 * The chart's timeframe as one button that opens a small menu (Cris, 2026-12-10: a dropdown
 * saves the toolbar's room, as in TradingView), on every screen size.
 */
@Component({
  selector: 'app-timeframe-menu',
  host: {
    '(document:pointerdown)': 'outside($event)',
    '(document:keydown.escape)': 'open.set(false)',
  },
  template: `
    <button
      type="button"
      class="tf-trigger"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="label() + ': ' + current()"
      [disabled]="disabled()"
      (click)="toggle()"
      data-testid="timeframe-menu"
    >
      <span>{{ current() }}</span>
      <span class="caret" aria-hidden="true">▾</span>
    </button>
    @if (open()) {
      <div
        class="tf-menu"
        [class.up]="up()"
        role="menu"
        [attr.aria-label]="label()"
        [style.left.px]="x()"
        [style.top.px]="y()"
      >
        @for (o of options(); track o.value) {
          <button
            type="button"
            role="menuitemradio"
            [attr.aria-checked]="o.value === value()"
            [class.selected]="o.value === value()"
            (click)="pick(o.value)"
          >
            {{ o.label }}
          </button>
        }
      </div>
    }
  `,
  styleUrl: './timeframe-menu.scss',
})
export class TimeframeMenu {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly options = input.required<TimeframeOption[]>();
  readonly value = input.required<string>();
  /** The menu's name, for screen readers ("Temporalidad"). */
  readonly label = input.required<string>();
  readonly disabled = input(false);
  /** Shown instead of the current label while a switch loads ("…"). */
  readonly pending = input<string | null>(null);
  readonly picked = output<string>();

  protected readonly open = signal(false);
  /** Where the menu opens, on the screen (fixed, so a toolbar that scrolls doesn't cut it). */
  protected readonly x = signal(0);
  protected readonly y = signal(0);
  /** No room below (the toolbar at the bottom of a phone's full screen): it opens above. */
  protected readonly up = signal(false);
  protected readonly current = computed(
    () =>
      this.pending() ?? this.options().find((o) => o.value === this.value())?.label ?? this.value(),
  );

  protected toggle(): void {
    if (this.open()) {
      this.open.set(false);
      return;
    }
    const rect = this.host.nativeElement.getBoundingClientRect?.();
    if (rect) {
      const height = globalThis.innerHeight || 0;
      const width = globalThis.innerWidth || 0;
      const up = !!height && rect.bottom + 140 > height && rect.top > 140;
      this.up.set(up);
      this.x.set(Math.round(Math.max(8, Math.min(rect.left, width - 216))));
      this.y.set(Math.round(up ? rect.top - 6 : rect.bottom + 6));
    }
    this.open.set(true);
  }

  protected pick(value: string): void {
    this.open.set(false);
    if (value !== this.value()) this.picked.emit(value);
  }

  protected outside(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}
