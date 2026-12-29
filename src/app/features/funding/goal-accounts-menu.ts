import { Component, computed, ElementRef, inject, input, output, signal } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount } from '../../core/models/funding';
import { Icon } from '../../shared/icon/icon';

/** An account ticked in or out of a summed list (the month's goal or the live total). */
export interface GoalAccountChange {
  id: string;
  included: boolean;
}

/** Which account flag the menu ticks: the month's goal or the live total card. */
export type AccountPickField = 'inMonthGoal' | 'inLiveTotal';

/**
 * A three-dot button with a list of the active accounts to tick the ones that count: on the
 * month's goal band (demos and the like can be left out) and on the live total card (Cris,
 * 2026-12-29). Emits each change; the page saves it. Closes on Escape or a click outside.
 */
@Component({
  selector: 'app-goal-accounts-menu',
  imports: [Icon],
  template: `
    @let t = texts();
    <button
      type="button"
      class="trigger"
      aria-haspopup="true"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="t.pick"
      [attr.title]="t.pick"
      (click)="toggle()"
    >
      <app-icon name="more" [size]="20" />
    </button>
    @if (open()) {
      <div class="panel" role="group" [attr.aria-label]="t.pick">
        <p class="title">{{ t.pick }}</p>
        <p class="hint">{{ t.pickHint }}</p>
        <div class="list">
          @for (a of accounts(); track a.id) {
            <label>
              <input
                type="checkbox"
                [checked]="a[field()] !== false"
                (change)="pick(a.id, $event)"
              />
              <span>
                {{ a.name }}
                @if (a.firm) {
                  <small>{{ a.firm }}</small>
                }
              </span>
            </label>
          }
        </div>
      </div>
    }
  `,
  styleUrl: './goal-accounts-menu.scss',
  host: {
    '(document:click)': 'closeOnOutsideClick($event)',
    '(keydown.escape)': 'close(true)',
    '[class.on-panel]': "field() === 'inLiveTotal'",
  },
})
export class GoalAccountsMenu {
  protected readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The active accounts, whether they count or not. */
  readonly accounts = input.required<FundingAccount[]>();
  readonly field = input<AccountPickField>('inMonthGoal');
  readonly changed = output<GoalAccountChange>();

  protected readonly texts = computed(() => {
    const m = this.i18n.messages().funding;
    return this.field() === 'inLiveTotal'
      ? { pick: m.now.pick, pickHint: m.now.pickHint }
      : { pick: m.month.pick, pickHint: m.month.pickHint };
  });
  protected readonly open = signal(false);

  protected toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    this.open.set(true);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('input')?.focus());
  }

  close(returnFocus = false): void {
    if (!this.open()) return;
    this.open.set(false);
    if (returnFocus) {
      this.host.nativeElement.querySelector<HTMLElement>('.trigger')?.focus();
    }
  }

  protected pick(id: string, event: Event): void {
    this.changed.emit({ id, included: (event.target as HTMLInputElement).checked });
  }

  protected closeOnOutsideClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.close();
    }
  }
}
