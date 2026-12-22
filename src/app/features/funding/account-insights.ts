import { Component, inject, input, output } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { DrawdownMode, LiveEquity } from '../../core/models/funding';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { dayDate, money, percent, tone } from './funding-format';
import { AccountSummary, MonthProgress } from './funding-metrics';

/** Live equity on the risk panel: the owner's switch and the last reading. */
export interface LiveView {
  on: boolean;
  equity: LiveEquity | null;
  failed: boolean;
}

/** The account's risk meters (daily loss, drawdown, phase target) and its months. */
@Component({
  selector: 'app-account-insights',
  imports: [InfoTip],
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
  /** Picks the drawdown tip (static or trailing). */
  readonly drawdownMode = input<DrawdownMode>('static');
  /** Live equity, for the owner of an account connected to cTrader; null hides it. */
  readonly live = input<LiveView | null>(null);
  /** The owner turned live equity on or off. */
  readonly liveChange = output<boolean>();

  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly tone = tone;
  protected readonly Math = Math;

  /** A reading time on the user's clock. */
  protected time(ms: number): string {
    return this.datePipe.transform(ms, 'HH:mm') ?? '';
  }

  protected formatDate(date: string, format: string): string {
    return this.datePipe.transform(dayDate(date), format, 'UTC') ?? date;
  }
}
