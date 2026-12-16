import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { FundingAccount, FundingMove } from '../../core/models/funding';
import { DayMoves, MoveDraft, brokerDrafts, draftMoves, moveChoices } from './day-moves';
import { closeDialog, dayDate, money, openDialog, percent, tone } from './funding-format';
import { dayMoveLabels, isInvestorMove } from './funding-moves';
import { DayResult } from './funding-metrics';

/** Why a day shows no trades: none closed, not synced that far back, or a manual account. */
export type NoTradesReason = 'none' | 'notSynced' | 'manual';

export function noTradesReason(
  account: Pick<FundingAccount, 'broker'>,
  date: string,
): NoTradesReason {
  const since = account.broker?.tradesSince;
  if (!account.broker) return 'manual';
  return since && date >= since ? 'none' : 'notSynced';
}

/**
 * A day of a funded account at a glance (Cris, 2026-12-15): its result and, for accounts synced
 * from cTrader, what its closed trades came to. Opened with the eye on a calendar day.
 */
@Component({
  selector: 'app-day-summary-dialog',
  imports: [DayMoves],
  providers: [LocalDatePipe],
  templateUrl: './day-summary-dialog.html',
  styleUrl: './day-summary-dialog.scss',
})
export class DaySummaryDialog {
  protected readonly i18n = inject(I18n);
  private readonly datePipe = inject(LocalDatePipe);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  readonly account = input.required<FundingAccount>();
  readonly isOwner = input(false);
  /** The owner wants to fix the day shown. */
  readonly edit = output<string>();
  /** The owner picked what a connected day's cTrader movements were for. */
  readonly categorize = output<{ date: string; moves: FundingMove[] }>();

  protected readonly day = signal<DayResult | null>(null);

  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly tone = tone;

  /** What the day's money was for, one label per move (cTrader's movements on connected accounts). */
  protected moveLabels(date: string): string[] {
    return dayMoveLabels(this.account(), date, this.i18n.messages().funding.moves);
  }
  protected readonly reason = noTradesReason;

  /** A connected day's cTrader movements, for the owner to say what each was for. */
  protected readonly drafts = signal<MoveDraft[]>([]);
  protected readonly investorMissing = signal(false);
  protected readonly categorizing = computed(
    () => this.isOwner() && !!this.account().broker && this.drafts().length > 0,
  );
  protected readonly choices = computed(() => moveChoices(this.account().sources));

  /** cTrader already sent this day's deposits and withdrawals one by one (none means none). */
  protected flowsSynced(date: string): boolean {
    const since = this.account().broker?.flowsSince;
    return !!since && date >= since;
  }

  open(day: DayResult): void {
    const a = this.account();
    this.drafts.set(a.broker ? brokerDrafts(a.days[day.date]) : []);
    this.investorMissing.set(false);
    this.day.set(day);
    openDialog(this.dialog().nativeElement);
  }

  close(): void {
    closeDialog(this.dialog().nativeElement);
  }

  protected editDay(date: string): void {
    this.close();
    this.edit.emit(date);
  }

  protected setMove(index: number, key: keyof MoveDraft, value: string): void {
    const sources = this.account().sources ?? [];
    this.drafts.update((list) =>
      list.map((m, i) => {
        if (i !== index) return m;
        const next = { ...m, [key]: value };
        // One investor only: pick them already.
        if (key === 'type' && isInvestorMove(next.type) && !next.sourceId && sources.length === 1) {
          next.sourceId = sources[0].id;
        }
        return next;
      }),
    );
    this.investorMissing.set(false);
  }

  protected saveMoves(date: string): void {
    const moves = draftMoves(this.drafts());
    if (!moves) {
      this.investorMissing.set(true);
      return;
    }
    this.close();
    this.categorize.emit({ date, moves });
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  protected formatDay(date: string): string {
    return this.datePipe.transform(dayDate(date), 'EEEE d MMM y', 'UTC') ?? date;
  }

  /** A close time (ms) on the user's clock. */
  protected time(ms: number): string {
    return this.datePipe.transform(ms, 'HH:mm') ?? '';
  }
}
