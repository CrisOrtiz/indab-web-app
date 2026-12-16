import { Component, computed, inject, input, model, output } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { FundingAccount } from '../../core/models/funding';
import { dayDate, money, percent, tone } from './funding-format';
import { dayMoveLabels } from './funding-moves';
import { DayResult, addMonths, monthGrid, monthOf } from './funding-metrics';
import { Icon } from '../../shared/icon/icon';

/** "+120", "−1.2k": a day's result in a calendar cell. */
export function shortResult(pnl: number): string {
  const abs = Math.abs(pnl);
  const text = abs >= 1000 ? `${(abs / 1000).toFixed(1)}k` : abs.toFixed(0);
  return `${pnl >= 0 ? '+' : '−'}${text}`;
}

/**
 * A month of an account: a calendar shaded by each day's result and the list of its days. The
 * owner picks a day to log or fix it; anyone opens a logged day's summary with its eye. On a
 * connected account the owner's tap already opens the summary, so its days have no eye
 * (Cris, 2026-12-16).
 */
@Component({
  selector: 'app-month-days',
  imports: [Icon],
  providers: [LocalDatePipe],
  templateUrl: './month-days.html',
  styleUrl: './month-days.scss',
})
export class MonthDays {
  protected readonly i18n = inject(I18n);
  private readonly datePipe = inject(LocalDatePipe);

  readonly account = input.required<FundingAccount>();
  readonly results = input.required<DayResult[]>();
  readonly today = input.required<string>();
  readonly isOwner = input(false);
  readonly editingDate = input<string | null>(null);
  /** The month shown (YYYY-MM). */
  readonly month = model.required<string>();

  readonly pick = output<string>();
  readonly edit = output<DayResult>();
  readonly remove = output<DayResult>();
  /** The eye on a calendar day: show that day's summary. */
  readonly view = output<DayResult>();

  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly tone = tone;

  /** What the day's money was for, one label per move (cTrader's movements on connected accounts). */
  protected moveLabels(date: string): string[] {
    return dayMoveLabels(this.account(), date, this.i18n.messages().funding.moves);
  }
  protected readonly short = shortResult;
  /** The eye shows a day's summary, unless tapping the day already does (owner, connected). */
  protected readonly showEye = computed(() => !(this.isOwner() && !!this.account().broker));

  protected readonly byDate = computed(
    () => new Map(this.results().map((r) => [r.date, r] as const)),
  );
  protected readonly monthDays = computed(() =>
    this.results()
      .filter((r) => monthOf(r.date) === this.month())
      .reverse(),
  );
  protected readonly grid = computed(() => monthGrid(this.month()));
  private readonly scale = computed(() =>
    Math.max(1, ...this.monthDays().map((r) => Math.abs(r.pnl))),
  );
  protected readonly canGoForward = computed(() => this.month() < monthOf(this.today()));
  protected readonly canGoBack = computed(() => this.month() > monthOf(this.account().startDate));

  protected moveMonth(delta: number): void {
    this.month.update((m) => addMonths(m, delta));
  }

  /** Calendar cell shade: -1 (the month's biggest loss) to 1 (its biggest win). */
  protected shade(r: DayResult | undefined): number {
    return r ? Math.max(-1, Math.min(1, r.pnl / this.scale())) : 0;
  }

  protected formatDay(date: string): string {
    return this.formatDate(date, 'EEE d MMM');
  }

  protected formatDate(date: string, format: string): string {
    return this.datePipe.transform(dayDate(date), format, 'UTC') ?? date;
  }
}
