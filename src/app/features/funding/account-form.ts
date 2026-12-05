import { Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import {
  DEFAULT_MONTHLY_GOAL_PCT,
  DrawdownMode,
  FUNDING_KINDS,
  FUNDING_STATUSES,
  FundingAccount,
  FundingAccountInput,
  FundingKind,
  FundingStatus,
} from '../../core/models/funding';
import { closeDialog, openDialog } from './funding-format';
import { dateIn } from './funding-metrics';
import { FundingService } from './funding.service';

/** Prop firms and brokers offered while typing (any other name works too). */
export const FIRM_SUGGESTIONS = [
  'FTMO',
  'FundedNext',
  'The5ers',
  'Funding Pips',
  'Alpha Capital',
  'E8 Markets',
  'Pepperstone',
  'Exness',
];

interface FormState {
  name: string;
  firm: string;
  kind: FundingKind;
  status: FundingStatus;
  size: string;
  startDate: string;
  monthlyGoalPct: string;
  profitTargetPct: string;
  dailyLossPct: string;
  maxDrawdownPct: string;
  drawdownMode: DrawdownMode;
  visibleToMentors: boolean;
}

type FieldError =
  | 'name'
  | 'size'
  | 'startDate'
  | 'monthlyGoalPct'
  | 'profitTargetPct'
  | 'dailyLossPct'
  | 'maxDrawdownPct';

const pctText = (n: number | null) => (n === null ? '' : String(n));

/** The form state for a new account (with the usual prop-firm rules) or for `account`. */
export function formState(account: FundingAccount | null, today: string): FormState {
  if (!account) {
    return {
      name: '',
      firm: '',
      kind: 'evaluation',
      status: 'active',
      size: '',
      startDate: today,
      monthlyGoalPct: String(DEFAULT_MONTHLY_GOAL_PCT),
      profitTargetPct: '10',
      dailyLossPct: '5',
      maxDrawdownPct: '10',
      drawdownMode: 'static',
      visibleToMentors: true,
    };
  }
  return {
    name: account.name,
    firm: account.firm,
    kind: account.kind,
    status: account.status,
    size: String(account.size),
    startDate: account.startDate,
    monthlyGoalPct: String(account.monthlyGoalPct),
    profitTargetPct: pctText(account.profitTargetPct),
    dailyLossPct: pctText(account.dailyLossPct),
    maxDrawdownPct: pctText(account.maxDrawdownPct),
    drawdownMode: account.drawdownMode,
    visibleToMentors: account.visibleToMentors,
  };
}

/** Checks the form; returns the account to save or the fields that are wrong. */
export function parseForm(
  state: FormState,
): { input: FundingAccountInput } | { errors: Set<FieldError> } {
  const errors = new Set<FieldError>();
  const optionalPct = (key: FieldError, text: string): number | null => {
    if (!text.trim()) return null;
    const n = Number(text);
    if (!Number.isFinite(n) || n <= 0 || n > 100) errors.add(key);
    return n;
  };
  if (!state.name.trim()) errors.add('name');
  const size = Number(state.size);
  if (!state.size.trim() || !Number.isFinite(size) || size <= 0 || size > 1e9) errors.add('size');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(state.startDate)) errors.add('startDate');
  const goal = Number(state.monthlyGoalPct);
  if (!state.monthlyGoalPct.trim() || !Number.isFinite(goal) || goal <= 0 || goal > 100) {
    errors.add('monthlyGoalPct');
  }
  const profitTargetPct =
    state.kind === 'evaluation' ? optionalPct('profitTargetPct', state.profitTargetPct) : null;
  const dailyLossPct = optionalPct('dailyLossPct', state.dailyLossPct);
  const maxDrawdownPct = optionalPct('maxDrawdownPct', state.maxDrawdownPct);
  if (errors.size) return { errors };
  return {
    input: {
      name: state.name.trim(),
      firm: state.firm.trim(),
      kind: state.kind,
      status: state.status,
      size,
      startDate: state.startDate,
      monthlyGoalPct: goal,
      profitTargetPct,
      dailyLossPct,
      maxDrawdownPct,
      drawdownMode: state.drawdownMode,
      visibleToMentors: state.visibleToMentors,
    },
  };
}

/** Dialog to create or edit a funded account. */
@Component({
  selector: 'app-account-form',
  templateUrl: './account-form.html',
  styleUrl: './account-form.scss',
})
export class AccountForm {
  protected readonly i18n = inject(I18n);
  private readonly funding = inject(FundingService);
  private readonly zones = inject(TimeZoneService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** Emits the saved account's id. */
  readonly saved = output<string>();

  protected readonly kinds = FUNDING_KINDS;
  protected readonly statuses = FUNDING_STATUSES;
  protected readonly firms = FIRM_SUGGESTIONS;
  protected readonly modes: readonly DrawdownMode[] = ['static', 'trailing'];
  protected readonly editing = signal<FundingAccount | null>(null);
  protected readonly state = signal<FormState>(formState(null, '2026-01-01'));
  protected readonly errors = signal<ReadonlySet<FieldError>>(new Set());
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  open(account: FundingAccount | null = null): void {
    this.editing.set(account);
    this.state.set(formState(account, dateIn(this.zones.zone())));
    this.errors.set(new Set());
    this.failed.set(false);
    openDialog(this.dialog().nativeElement);
  }

  close(): void {
    closeDialog(this.dialog().nativeElement);
  }

  protected set<K extends keyof FormState>(key: K, value: FormState[K]): void {
    this.state.update((s) => ({ ...s, [key]: value }));
    if (this.errors().size) {
      const next = new Set(this.errors());
      next.delete(key as FieldError);
      this.errors.set(next);
    }
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement && !this.busy()) {
      this.close();
    }
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    const parsed = parseForm(this.state());
    if ('errors' in parsed) {
      this.errors.set(parsed.errors);
      return;
    }
    this.busy.set(true);
    this.failed.set(false);
    try {
      const id = await this.funding.save(parsed.input, this.editing()?.id);
      this.close();
      this.saved.emit(id);
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
