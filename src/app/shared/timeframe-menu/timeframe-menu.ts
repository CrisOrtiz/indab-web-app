import { Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';

export interface TimeframeOption {
  value: string;
  label: string;
  /** The heading it goes under ("Minutos"); options of one group come together. */
  group?: string;
}

interface TimeframeSection {
  heading: string | null;
  options: TimeframeOption[];
}

/** Pills per row in the menu. */
const COLUMNS = 4;

/**
 * The chart's timeframe as one button that opens a small menu (Cris, 2026-12-10: a dropdown
 * saves the toolbar's room, as in TradingView), on every screen size. With many timeframes
 * (Operar, Cris 2026-12-29: "no tan amplio") the menu groups them under short headings, four
 * to a row; arrow keys move between them.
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
        [class.grouped]="grouped()"
        role="menu"
        [attr.aria-label]="label()"
        [style.left.px]="x()"
        [style.top.px]="y()"
        (keydown)="move($event)"
      >
        @for (section of sections(); track $index) {
          <div class="tf-section" role="group" [attr.aria-label]="section.heading">
            @if (section.heading) {
              <span class="tf-heading" aria-hidden="true">{{ section.heading }}</span>
            }
            <div class="tf-grid">
              @for (o of section.options; track o.value) {
                <button
                  type="button"
                  role="menuitemradio"
                  [attr.aria-checked]="o.value === value()"
                  [class.selected]="o.value === value()"
                  [attr.tabindex]="o.value === value() ? 0 : -1"
                  (click)="pick(o.value)"
                >
                  {{ o.label }}
                </button>
              }
            </div>
          </div>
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
  /** The options under their headings, in their order (one section without headings). */
  protected readonly sections = computed<TimeframeSection[]>(() => {
    const out: TimeframeSection[] = [];
    for (const o of this.options()) {
      const heading = o.group ?? null;
      const last = out[out.length - 1];
      if (last && last.heading === heading) last.options.push(o);
      else out.push({ heading, options: [o] });
    }
    return out;
  });
  protected readonly grouped = computed(() => this.sections().some((s) => s.heading));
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
      const tall = this.menuHeight();
      const up = !!height && rect.bottom + tall > height && rect.top > tall;
      this.up.set(up);
      this.x.set(Math.round(Math.max(8, Math.min(rect.left, width - 216))));
      this.y.set(Math.round(up ? rect.top - 6 : rect.bottom + 6));
    }
    this.open.set(true);
    // The picked timeframe takes the focus, so arrow keys start from it.
    setTimeout(() =>
      this.items()
        .find((b) => b.tabIndex === 0)
        ?.focus({ preventScroll: true }),
    );
  }

  /** About how tall the open menu is, to open it above the button when there's no room below. */
  private menuHeight(): number {
    const sections = this.sections();
    const rows = sections.reduce((n, s) => n + Math.ceil(s.options.length / COLUMNS), 0);
    const headings = sections.filter((s) => s.heading).length;
    return 16 + rows * 36 + headings * 24;
  }

  private items(): HTMLButtonElement[] {
    return [
      ...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    ];
  }

  /** Arrow keys go to the next or previous timeframe (up and down by a row), Home and End. */
  protected move(event: KeyboardEvent): void {
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: COLUMNS,
      ArrowUp: -COLUMNS,
    };
    const items = this.items();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else if (event.key in steps && at >= 0) {
      next = Math.min(items.length - 1, Math.max(0, at + steps[event.key]));
    }
    if (next == null) return;
    event.preventDefault();
    items[next]?.focus();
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
