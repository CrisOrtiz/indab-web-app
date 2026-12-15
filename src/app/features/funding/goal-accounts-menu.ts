import { Component, ElementRef, inject, input, output, signal } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount } from '../../core/models/funding';
import { Icon } from '../../shared/icon/icon';

/** An account ticked in or out of the month's summed goal. */
export interface GoalAccountChange {
  id: string;
  included: boolean;
}

/**
 * The three-dot button on the month's goal band: a list of the active accounts to tick the ones
 * that count in the summed goal (demos and the like can be left out). Emits each change; the page
 * saves it. Closes on Escape or a click outside.
 */
@Component({
  selector: 'app-goal-accounts-menu',
  imports: [Icon],
  template: `
    @let t = i18n.messages().funding.month;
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
                [checked]="a.inMonthGoal !== false"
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
  },
})
export class GoalAccountsMenu {
  protected readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The active accounts, whether they count or not. */
  readonly accounts = input.required<FundingAccount[]>();
  readonly changed = output<GoalAccountChange>();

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
