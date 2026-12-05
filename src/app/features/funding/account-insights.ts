import { Component, inject, input } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { dayDate, money, percent, tone } from './funding-format';
import { AccountSummary, MonthProgress } from './funding-metrics';

/** The account's risk meters (daily loss, drawdown, phase target) and its months. */
@Component({
  selector: 'app-account-insights',
  providers: [LocalDatePipe],
  templateUrl: './account-insights.html',
  styleUrl: './account-insights.scss',
})
export class AccountInsights {
  protected readonly i18n = inject(I18n);
  private readonly datePipe = inject(LocalDatePipe);

  readonly summary = input.required<AccountSummary>();
  readonly history = input.required<MonthProgress[]>();
  readonly today = input.required<string>();

  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly tone = tone;
  protected readonly Math = Math;

  protected formatDate(date: string, format: string): string {
    return this.datePipe.transform(dayDate(date), format, 'UTC') ?? date;
  }
}
