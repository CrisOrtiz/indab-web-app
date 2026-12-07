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
  FundingSource,
  FundingStatus,
  MAX_FUNDING_SOURCES,
  SOURCE_MODES,
  SourceMode,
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

/** A capital source row as typed. */
export interface SourceRow {
  id: string;
  name: string;
  amount: string;
  mode: SourceMode;
  pct: string;
}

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
  sources: SourceRow[];
}

type FieldError =
  | 'name'
  | 'size'
  | 'startDate'
  | 'monthlyGoalPct'
  | 'profitTargetPct'
  | 'dailyLossPct'
  | 'maxDrawdownPct'
  | 'sources'
  | 'sourcesTotal';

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
      sources: [],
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
    sources: (account.sources ?? []).map((src) => ({
      id: src.id,
      name: src.name,
      amount: String(src.amount),
      mode: src.mode,
      pct: String(src.pct),
    })),
  };
}

/** What is wrong with a source row, if anything. */
export function sourceRowIssue(row: SourceRow): 'name' | 'amount' | 'pct' | null {
  if (!row.name.trim()) return 'name';
  const amount = Number(row.amount);
  if (!row.amount.trim() || !Number.isFinite(amount) || amount <= 0) return 'amount';
  const pct = Number(row.pct);
  if (!row.pct.trim() || !Number.isFinite(pct) || pct <= 0 || pct > 100) return 'pct';
  return null;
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
  const rows = state.sources.slice(0, MAX_FUNDING_SOURCES);
  if (rows.some((row) => sourceRowIssue(row))) errors.add('sources');
  const sources: FundingSource[] = rows.map((row) => ({
    id: row.id,
    name: row.name.trim().slice(0, 60),
    amount: Number(row.amount),
    mode: row.mode,
    pct: Number(row.pct),
  }));
  if (
    !errors.has('sources') &&
    !errors.has('size') &&
    sources.reduce((sum, src) => sum + src.amount, 0) > size
  ) {
    errors.add('sourcesTotal');
  }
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
      sources,
    },
  };
}

/** A short random id for a new source row. */
function newSourceId(): string {
  return Math.random().toString(36).slice(2, 10);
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
  protected readonly sourceModes = SOURCE_MODES;
  protected readonly maxSources = MAX_FUNDING_SOURCES;
  protected readonly rowIssue = sourceRowIssue;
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

  protected addSource(): void {
    this.state.update((s) => ({
      ...s,
      sources: [
        ...s.sources,
        { id: newSourceId(), name: '', amount: '', mode: 'fixed' as SourceMode, pct: '' },
      ].slice(0, MAX_FUNDING_SOURCES),
    }));
  }

  protected setSource<K extends keyof SourceRow>(index: number, key: K, value: SourceRow[K]): void {
    this.state.update((s) => ({
      ...s,
      sources: s.sources.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    }));
    this.clearSourceErrors();
  }

  protected removeSource(index: number): void {
    this.state.update((s) => ({ ...s, sources: s.sources.filter((_, i) => i !== index) }));
    this.clearSourceErrors();
  }

  private clearSourceErrors(): void {
    if (this.errors().has('sources') || this.errors().has('sourcesTotal')) {
      const next = new Set(this.errors());
      next.delete('sources');
      next.delete('sourcesTotal');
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
