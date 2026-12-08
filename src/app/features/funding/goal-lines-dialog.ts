import { Component, ElementRef, computed, inject, output, signal, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import {
  FundingAccount,
  FundingGoalLine,
  GOAL_LINE_KINDS,
  GoalLineKind,
  MAX_GOAL_LABEL,
  MAX_GOAL_LINES,
} from '../../core/models/funding';
import { Icon } from '../../shared/icon/icon';
import { closeDialog, money, openDialog } from './funding-format';
import { FundingService } from './funding.service';
import { agreedReturn, goalLevel } from './goal-lines';

/** A goal line as typed in the dialog. */
export interface GoalDraft {
  id: string;
  label: string;
  kind: GoalLineKind;
  value: string;
  sourceId: string;
}

export type GoalIssue = 'label' | 'value' | 'source';

/** What is wrong with a typed line, or null. */
export function goalIssue(draft: GoalDraft, sourceIds: readonly string[]): GoalIssue | null {
  if (!draft.label.trim()) return 'label';
  if (draft.kind === 'investor' && !sourceIds.includes(draft.sourceId)) return 'source';
  const value = Number(draft.value);
  const max = draft.kind === 'pct' ? 1000 : 1000000000;
  if (!draft.value.trim() || !Number.isFinite(value) || value <= 0 || value > max) return 'value';
  return null;
}

/** The typed lines as saved, or null if any is wrong. */
export function parseGoals(
  drafts: readonly GoalDraft[],
  sourceIds: readonly string[],
): FundingGoalLine[] | null {
  if (drafts.some((d) => goalIssue(d, sourceIds))) return null;
  return drafts.slice(0, MAX_GOAL_LINES).map((d) => ({
    id: d.id,
    label: d.label.trim().slice(0, MAX_GOAL_LABEL),
    kind: d.kind,
    value: Math.round(Number(d.value) * 100) / 100,
    ...(d.kind === 'investor' ? { sourceId: d.sourceId } : {}),
  }));
}

function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Dialog where the owner keeps the goal lines of an account's balance chart (Cris, 2026-12-08):
 * an investor's return for the month, a monthly % or a target balance, each with a name.
 */
@Component({
  selector: 'app-goal-lines-dialog',
  imports: [Icon],
  templateUrl: './goal-lines-dialog.html',
  styleUrl: './goal-lines-dialog.scss',
})
export class GoalLinesDialog {
  protected readonly i18n = inject(I18n);
  private readonly funding = inject(FundingService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** Emits the lines once saved. */
  readonly saved = output<FundingGoalLine[]>();

  protected readonly max = MAX_GOAL_LINES;
  protected readonly maxLabel = MAX_GOAL_LABEL;
  protected readonly money = money;
  protected readonly account = signal<FundingAccount | null>(null);
  /** The month's starting balance, to show where each line falls. */
  protected readonly monthStart = signal(0);
  protected readonly drafts = signal<GoalDraft[]>([]);
  protected readonly showErrors = signal(false);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  protected readonly sources = computed(() => this.account()?.sources ?? []);
  /** Investor lines only make sense when the account has investors. */
  protected readonly kinds = computed(() =>
    GOAL_LINE_KINDS.filter((k) => k !== 'investor' || this.sources().length > 0),
  );
  private readonly sourceIds = computed(() => this.sources().map((s) => s.id));

  open(account: FundingAccount, monthStart: number): void {
    this.account.set(account);
    this.monthStart.set(monthStart);
    this.drafts.set(
      (account.goalLines ?? []).map((l) => ({
        id: l.id,
        label: l.label,
        kind: l.kind,
        value: String(l.value),
        sourceId: l.sourceId ?? '',
      })),
    );
    if (!this.drafts().length) this.add();
    this.showErrors.set(false);
    this.failed.set(false);
    openDialog(this.dialog().nativeElement);
  }

  close(): void {
    closeDialog(this.dialog().nativeElement);
  }

  protected issue(draft: GoalDraft): GoalIssue | null {
    return this.showErrors() ? goalIssue(draft, this.sourceIds()) : null;
  }

  /** Where the line would sit, for the hint under it. */
  protected level(draft: GoalDraft): number | null {
    const account = this.account();
    if (!account || goalIssue(draft, this.sourceIds())) return null;
    const [line] = parseGoals([draft], this.sourceIds()) ?? [];
    return line ? goalLevel(line, account, this.monthStart()) : null;
  }

  protected add(): void {
    if (this.drafts().length >= MAX_GOAL_LINES) return;
    const first = this.sources()[0];
    const draft: GoalDraft = first
      ? this.forInvestor(
          { id: newId(), label: '', kind: 'investor', value: '', sourceId: '' },
          first.id,
        )
      : { id: newId(), label: '', kind: 'pct', value: '', sourceId: '' };
    this.drafts.update((list) => [...list, draft]);
  }

  protected remove(index: number): void {
    this.drafts.update((list) => list.filter((_, i) => i !== index));
  }

  protected set(index: number, key: keyof GoalDraft, value: string): void {
    this.drafts.update((list) =>
      list.map((d, i) => {
        if (i !== index) return d;
        if (key === 'sourceId') return this.forInvestor(d, value);
        if (key === 'kind' && value === 'investor' && d.kind !== 'investor') {
          return this.forInvestor({ ...d, kind: 'investor' }, this.sources()[0]?.id ?? '');
        }
        return { ...d, [key]: value };
      }),
    );
  }

  /** Points a line at an investor, naming it after them and filling in their agreed return. */
  private forInvestor(draft: GoalDraft, sourceId: string): GoalDraft {
    const sources = this.sources();
    const previous = sources.find((s) => s.id === draft.sourceId);
    const source = sources.find((s) => s.id === sourceId);
    if (!source) return { ...draft, sourceId };
    const t = this.i18n.messages().funding.goals;
    const autoLabel =
      !draft.label.trim() || (previous && draft.label === t.investorLabel(previous.name));
    const agreed = agreedReturn(source);
    const prevAgreed = previous ? agreedReturn(previous) : null;
    const autoValue =
      !draft.value.trim() || (prevAgreed !== null && Number(draft.value) === prevAgreed);
    return {
      ...draft,
      sourceId,
      label: autoLabel ? t.investorLabel(source.name).slice(0, MAX_GOAL_LABEL) : draft.label,
      value: autoValue ? (agreed === null ? '' : String(agreed)) : draft.value,
    };
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement && !this.busy()) this.close();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const account = this.account();
    if (!account || this.busy()) return;
    const lines = parseGoals(this.drafts(), this.sourceIds());
    if (!lines) {
      this.showErrors.set(true);
      return;
    }
    this.busy.set(true);
    this.failed.set(false);
    try {
      await this.funding.saveGoalLines(account.id, lines);
      this.close();
      this.saved.emit(lines);
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
