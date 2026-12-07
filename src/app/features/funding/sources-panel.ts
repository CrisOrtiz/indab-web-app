import { Component, computed, inject, input } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount } from '../../core/models/funding';
import { money, percent, tone } from './funding-format';
import { splitMonth } from './funding-sources';

/**
 * How this month's result splits among the account's capital sources: what each investor is
 * owed (fixed monthly return or a % of the profit) and what the trader keeps. Shown only when
 * the account has investors.
 */
@Component({
  selector: 'app-sources-panel',
  templateUrl: './sources-panel.html',
  styleUrl: './sources-panel.scss',
})
export class SourcesPanel {
  protected readonly i18n = inject(I18n);

  readonly account = input.required<FundingAccount>();
  /** This month's result and goal, in USD. */
  readonly monthPnl = input.required<number>();
  readonly monthGoal = input.required<number>();
  /** "diciembre 2026". */
  readonly monthLabel = input.required<string>();

  protected readonly money = money;
  protected readonly tone = tone;

  protected readonly split = computed(() =>
    splitMonth(this.account().sources ?? [], this.account().size, this.monthPnl()),
  );
  /** The goal falls short of the fixed returns owed. */
  protected readonly goalShort = computed(
    () => this.split().fixedTotal > 0 && this.monthGoal() < this.split().fixedTotal,
  );

  protected share(value: number): string {
    return percent(value * 100).replace(/^\+/, '');
  }
}
