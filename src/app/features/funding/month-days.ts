import { Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { FundingAccount } from '../../core/models/funding';
import { dayDate, money, percent, tone } from './funding-format';
import { dayMoveLabels } from './funding-moves';
import { DayResult, addMonths, monthGrid, monthOf } from './funding-metrics';
import { Icon } from '../../shared/icon/icon';
import { Clamp } from '../../shared/clamp/clamp';
import { Pager, storedPageSize } from '../../shared/pager/pager';

/** "+120", "−1.2k": a day's result in a calendar cell. */
export function shortResult(pnl: number): string {
  const abs = Math.abs(pnl);
  const text = abs >= 1000 ? `${(abs / 1000).toFixed(1)}k` : abs.toFixed(0);
  return `${pnl >= 0 ? '+' : '−'}${text}`;
}

/** Which logged days the list shows (Cris, 2026-12-28). */
export type DayFilter = 'all' | 'win' | 'loss' | 'flat' | 'note' | 'moves';

export const DAY_FILTERS: readonly DayFilter[] = ['all', 'win', 'loss', 'flat', 'note', 'moves'];

/** How many days a page of the list can hold (Cris, 2026-12-29). */
export const DAY_PAGE_SIZES: readonly number[] = [5, 10, 15, 30];

/** Days a page holds until the user picks another size. */
export const DAYS_PER_PAGE = 10;

export function matchesDayFilter(day: DayResult, filter: DayFilter): boolean {
  switch (filter) {
    case 'win':
      return day.pnl > 0;
    case 'loss':
      return day.pnl < 0;
    case 'flat':
      return day.pnl === 0;
    case 'note':
      return !!day.note?.trim();
    case 'moves':
      return day.deposit > 0 || day.withdrawal > 0;
    default:
      return true;
  }
}

/**
 * A month of an account: a calendar shaded by each day's result and the list of its days. The
 * owner picks a day to log or fix it; anyone opens a logged day's summary with its eye. On a
 * connected account the owner's tap already opens the summary, so its days have no eye
 * (Cris, 2026-12-16). The list can be filtered and pages 5, 10, 15 or 30 days (Cris, 2026-12-29), and long notes are cut to
 * three lines that open on a tap (Cris, 2026-12-28).
 */
@Component({
  selector: 'app-month-days',
  imports: [Icon, Clamp, Pager],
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
  protected readonly filters = DAY_FILTERS;
  protected readonly sizes = DAY_PAGE_SIZES;
  /** Days per page, kept in this browser. */
  protected readonly size = storedPageSize(
    'indab.funding.daysPageSize',
    DAYS_PER_PAGE,
    DAY_PAGE_SIZES,
  );
  protected readonly filter = signal<DayFilter>('all');
  /** Zero-based page of the filtered list. */
  protected readonly page = signal(0);
  protected readonly filteredDays = computed(() =>
    this.monthDays().filter((d) => matchesDayFilter(d, this.filter())),
  );
  protected readonly pages = computed(() =>
    Math.max(1, Math.ceil(this.filteredDays().length / this.size())),
  );
  /** The page shown, kept inside the list when days are deleted. */
  protected readonly safePage = computed(() => Math.min(this.page(), this.pages() - 1));
  protected readonly pageDays = computed(() => {
    const size = this.size();
    const start = this.safePage() * size;
    return this.filteredDays().slice(start, start + size);
  });
  protected readonly grid = computed(() => monthGrid(this.month()));
  private readonly scale = computed(() =>
    Math.max(1, ...this.monthDays().map((r) => Math.abs(r.pnl))),
  );
  protected readonly canGoForward = computed(() => this.month() < monthOf(this.today()));
  protected readonly canGoBack = computed(() => this.month() > monthOf(this.account().startDate));

  constructor() {
    // Another month starts the list on its first page.
    effect(() => {
      this.month();
      this.page.set(0);
    });
  }

  protected setFilter(value: string): void {
    this.filter.set(
      (DAY_FILTERS as readonly string[]).includes(value) ? (value as DayFilter) : 'all',
    );
    this.page.set(0);
  }

  protected setSize(size: number): void {
    if (!DAY_PAGE_SIZES.includes(size)) return;
    this.size.set(size);
    this.page.set(0);
  }

  protected goToPage(page: number): void {
    this.page.set(Math.max(0, Math.min(page, this.pages() - 1)));
  }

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
