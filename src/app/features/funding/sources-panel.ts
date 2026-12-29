import { Component, computed, inject, input } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount } from '../../core/models/funding';
import { money, percent, tone } from './funding-format';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { monthHistory, monthOf } from './funding-metrics';
import { carryFrom, investorLedger, monthCarry, monthSplit } from './funding-moves';

/**
 * How this month's result splits among the account's capital sources: what each investor is
 * owed (fixed monthly return or a % of the profit) and what the trader keeps. Shown only when
 * the account has investors. Investors who reinvest show the returns added to their capital and
 * what joins it at the close; the cushion brought from last month shows under the totals.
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
  /**
   * The open positions' result right now (Fondeos in real time, Cris 2026-12-29), or null: the
   * split then also shows "if you close now", apart from what is closed.
   */
  readonly floating = input<number | null>(null);

  protected readonly money = money;
  protected readonly tone = tone;

  protected readonly split = computed(() =>
    monthSplit(this.account(), monthOf(this.today()), this.monthPnl()),
  );
  /** The split as if the open positions closed now; null without any open. */
  protected readonly ifClosed = computed(() => {
    const floating = this.floating();
    if (floating === null || floating === 0) return null;
    const split = monthSplit(this.account(), monthOf(this.today()), this.monthPnl() + floating);
    return { floating, owed: split.owedTotal, keeps: split.keeps };
  });
  /** The cushion this month brought and what it covers (Cris, 2026-12-26); null when off. */
  protected readonly carry = computed(() => {
    if (!carryFrom(this.account())) return null;
    const carry = monthCarry(this.account(), monthOf(this.today()));
    return carry.carried > 0 || carry.closing > 0 ? carry : null;
  });
  /** Every investor reinvests this month, so the last column says what happens at the close. */
  protected readonly allReinvest = computed(() => {
    const sp = this.split();
    return sp.rows.length > 0 && sp.rows.every((r) => sp.atClose.has(r.source.id));
  });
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

  protected readonly max = Math.max;

  protected share(value: number): string {
    return percent(value * 100).replace(/^\+/, '');
  }
}
