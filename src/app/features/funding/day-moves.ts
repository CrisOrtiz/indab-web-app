import { Component, computed, inject, input, output } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import {
  CashFlow,
  DEPOSIT_MOVES,
  FundingMove,
  FundingSource,
  MoveType,
  WITHDRAWAL_MOVES,
} from '../../core/models/funding';
import { Icon } from '../../shared/icon/icon';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { money } from './funding-format';
import { brokerRows, isInvestorMove } from './funding-moves';

/** One money move as typed in the day log. */
export interface MoveDraft {
  type: MoveType;
  amount: string;
  sourceId: string;
  /**
   * The cTrader deposit or withdrawal this move categorizes, on accounts connected to cTrader:
   * its amount is cTrader's and only the type and investor change.
   */
  flow?: { kind: CashFlow['kind']; time: number | null; opening: boolean; note?: string };
}

/** The moves to save: those with an amount, investor moves only with their investor. */
export function draftMoves(drafts: MoveDraft[]): FundingMove[] | null {
  const moves: FundingMove[] = [];
  for (const d of drafts) {
    const amount = Number(d.amount);
    if (!d.amount.trim() || !Number.isFinite(amount) || amount <= 0) continue;
    if (isInvestorMove(d.type) && !d.sourceId) return null;
    moves.push({
      type: d.type,
      amount,
      ...(isInvestorMove(d.type) ? { sourceId: d.sourceId } : {}),
      ...(d.flow?.opening ? { opening: true as const } : {}),
    });
  }
  return moves;
}

/** Move types to offer: investor ones only when the account has investors. */
export function moveChoices(sources: readonly FundingSource[] | undefined): {
  deposits: MoveType[];
  withdrawals: MoveType[];
} {
  const keep = (t: MoveType) => !!sources?.length || !isInvestorMove(t);
  return { deposits: DEPOSIT_MOVES.filter(keep), withdrawals: WITHDRAWAL_MOVES.filter(keep) };
}

/** A connected account's day as cards: one per movement cTrader recorded, with its category. */
export function brokerDrafts(day: Parameters<typeof brokerRows>[0]): MoveDraft[] {
  return brokerRows(day).map((r) => ({
    type: r.type,
    amount: String(r.amount),
    sourceId: r.sourceId ?? '',
    flow: {
      kind: r.kind,
      time: r.time,
      opening: r.opening,
      ...(r.note ? { note: r.note } : {}),
    },
  }));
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
