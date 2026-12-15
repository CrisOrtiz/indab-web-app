import { Component, computed, inject, input, output } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { CashFlow, FundingSource, MoveType } from '../../core/models/funding';
import { Icon } from '../../shared/icon/icon';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { money } from './funding-format';
import { isInvestorMove } from './funding-moves';

/** One money move as typed in the day log. */
export interface MoveDraft {
  type: MoveType;
  amount: string;
  sourceId: string;
  /**
   * The cTrader deposit or withdrawal this move categorizes, on accounts connected to cTrader:
   * its amount is cTrader's and only the type and investor change.
   */
  flow?: { kind: CashFlow['kind']; time: number | null; opening: boolean };
}

/**
 * The money moves of the day being logged, one card each (type, investor, amount), laid out
 * to read well on phones. On a connected account each card is a movement cTrader recorded, and
 * the owner only picks its category. The day log keeps the state; this only shows it and reports
 * edits.
 */
@Component({
  selector: 'app-day-moves',
  imports: [Icon, InfoTip],
  providers: [LocalDatePipe],
  templateUrl: './day-moves.html',
  styleUrl: './day-moves.scss',
})
export class DayMoves {
  protected readonly i18n = inject(I18n);
  private readonly datePipe = inject(LocalDatePipe);

  readonly moves = input.required<MoveDraft[]>();
  readonly sources = input<FundingSource[]>([]);
  readonly choices = input.required<{
    deposits: readonly MoveType[];
    withdrawals: readonly MoveType[];
  }>();
  readonly canAdd = input(true);
  /** Some investor move has no investor yet. */
  readonly investorMissing = input(false);

  readonly changed = output<{ index: number; key: keyof MoveDraft; value: string }>();
  readonly added = output<void>();
  readonly removed = output<number>();

  protected readonly isInvestorMove = isInvestorMove;
  /** The moves come from cTrader: no amounts to type, nothing to add or remove. */
  protected readonly fromBroker = computed(() => this.moves().some((m) => !!m.flow));

  protected set(index: number, key: keyof MoveDraft, value: string): void {
    this.changed.emit({ index, key, value });
  }

  /** "Depósito de cTrader · $250.00 · 10:32". */
  protected flowLabel(m: MoveDraft): string {
    const t = this.i18n.messages().funding.moves;
    const flow = m.flow!;
    const time = flow.time == null ? '' : (this.datePipe.transform(flow.time, 'HH:mm') ?? '');
    return t.flowHead(t.flowKind[flow.kind], money(Number(m.amount)), time);
  }
}
