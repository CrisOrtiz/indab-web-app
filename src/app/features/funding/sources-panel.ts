import { Component, computed, inject, input } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount } from '../../core/models/funding';
import { money, percent, tone } from './funding-format';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { monthHistory, monthOf } from './funding-metrics';
import { investorLedger, monthSplit } from './funding-moves';

/**
 * How this month's result splits among the account's capital sources: what each investor is
 * owed (fixed monthly return or a % of the profit) and what the trader keeps. Shown only when
 * the account has investors.
 */
@Component({
  selector: 'app-sources-panel',
  imports: [InfoTip],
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
  /** YYYY-MM-DD in the user's time zone. */
  readonly today = input.required<string>();

  protected readonly money = money;
  protected readonly tone = tone;

  protected readonly split = computed(() =>
    monthSplit(this.account(), monthOf(this.today()), this.monthPnl()),
  );
  /** Owed in closed months against everything paid so far, by source id. */
  protected readonly ledger = computed(() => {
    const month = monthOf(this.today());
    const closed = monthHistory(this.account(), this.today()).filter((m) => m.month < month);
    const rows = investorLedger(this.account(), closed, '', month);
    return new Map(rows.map((r) => [r.source.id, r] as const));
  });
  /** Capital moved this month, which only counts from the next one. */
  protected readonly capitalMoved = computed(() => {
    const month = monthOf(this.today());
    return Object.entries(this.account().days ?? {}).some(
      ([date, day]) =>
        monthOf(date) === month &&
        (day.moves ?? []).some((m) => m.type === 'contribution' || m.type === 'cashout'),
    );
  });
  /** The goal falls short of the fixed returns owed. */
  protected readonly goalShort = computed(
    () => this.split().fixedTotal > 0 && this.monthGoal() < this.split().fixedTotal,
  );

  protected share(value: number): string {
    return percent(value * 100).replace(/^\+/, '');
  }
}
