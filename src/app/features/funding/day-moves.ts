import { Component, inject, input, output } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingSource, MoveType } from '../../core/models/funding';
import { Icon } from '../../shared/icon/icon';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { isInvestorMove } from './funding-moves';

/** One money move as typed in the day log. */
export interface MoveDraft {
  type: MoveType;
  amount: string;
  sourceId: string;
}

/**
 * The money moves of the day being logged, one card each (type, investor, amount), laid out
 * to read well on phones. The day log keeps the state; this only shows it and reports edits.
 */
@Component({
  selector: 'app-day-moves',
  imports: [Icon, InfoTip],
  templateUrl: './day-moves.html',
  styleUrl: './day-moves.scss',
})
export class DayMoves {
  protected readonly i18n = inject(I18n);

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

  protected set(index: number, key: keyof MoveDraft, value: string): void {
    this.changed.emit({ index, key, value });
  }
}
