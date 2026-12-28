import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, computed, inject, output, signal, viewChild } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import {
  BROKER_HISTORY_DAYS,
  BrokerPreview,
  DEFAULT_CARRY_FROM,
  DEFAULT_MONTHLY_GOAL_PCT,
  DrawdownMode,
  FUNDING_KINDS,
  FUNDING_STATUSES,
  FundingAccount,
  FundingAccountInput,
  FundingKind,
  FundingSource,
  FundingStatus,
  LinkedBrokerAccount,
  MAX_FUNDING_SOURCES,
  SOURCE_MODES,
  SourceMode,
} from '../../core/models/funding';
import {
  BROKER_CALLBACK_PATH,
  BROKER_NEW_ACCOUNT_PATH,
  BROKER_RETURN_KEY,
  BrokerErrorKind,
  BrokerLinkService,
  brokerErrorKind,
} from './broker-link.service';
import { brokerLabel } from './broker-panel';
import { closeDialog, money, monthDate, openDialog } from './funding-format';
import { addDays, dateIn } from './funding-metrics';
import { FundingService } from './funding.service';
import { InfoTip } from '../../shared/info-tip/info-tip';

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
  /** Unpaid returns join their capital (Cris, 2026-12-26). */
  reinvest: boolean;
  /** As saved, to keep the month it started from while it stays on. */
  reinvestWasOn: boolean;
  reinvestFrom: string | null;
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
  sources: SourceRow[];
  /** The cushion carries into the next month (Cris, 2026-12-26). */
  carryCushion: boolean;
  /** As saved, to keep the month it started from while it stays on. */
  carryWasOn: boolean;
  carryFrom: string | null;
  /** This month ('YYYY-MM'): a switch turned on now starts from it. */
  month: string;
}

/** Typed by hand, or followed from cTrader (size, start and days come from there). */
export type AccountOrigin = 'manual' | 'ctrader';

type FieldError =
  | 'broker'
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
      sources: [],
      carryCushion: true,
      carryWasOn: true,
      carryFrom: null,
      month: today.slice(0, 7),
    };
  }
  const carryOn = account.carryCushion !== false;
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
    sources: (account.sources ?? []).map((src) => ({
      id: src.id,
      name: src.name,
      amount: String(src.amount),
      mode: src.mode,
      pct: String(src.pct),
      reinvest: src.reinvest !== false,
      reinvestWasOn: src.reinvest !== false,
      reinvestFrom: src.reinvestFrom ?? null,
    })),
    carryCushion: carryOn,
    carryWasOn: carryOn,
    carryFrom: account.carryFrom ?? null,
    month: today.slice(0, 7),
  };
}

/**
 * The month a switch counts from once saved: the one it had while it stays on, this month when it
 * is turned on now (so closed months stay as they were), none (the default) otherwise.
 */
function startMonth(
  on: boolean,
  wasOn: boolean,
  from: string | null,
  month: string,
): string | null {
  if (!on) return from;
  return wasOn ? from : month;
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
  const sources: FundingSource[] = rows.map((row) => {
    const from = startMonth(row.reinvest, row.reinvestWasOn, row.reinvestFrom, state.month);
    return {
      id: row.id,
      name: row.name.trim().slice(0, 60),
      amount: Number(row.amount),
      mode: row.mode,
      pct: Number(row.pct),
      reinvest: row.reinvest,
      ...(from ? { reinvestFrom: from } : {}),
    };
  });
  const carryFrom = startMonth(state.carryCushion, state.carryWasOn, state.carryFrom, state.month);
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
      sources,
      carryCushion: state.carryCushion,
      ...(carryFrom ? { carryFrom } : {}),
    },
  };
}

/**
 * Where an account created from cTrader starts by default: the day the cTrader account was
 * opened, but no further back than the history a new account brings.
 */
export function brokerStartDate(openedOn: string | null, today: string): string {
  const earliest = addDays(today, -(BROKER_HISTORY_DAYS - 1));
  if (!openedOn) return earliest;
  return openedOn < earliest ? earliest : openedOn > today ? today : openedOn;
}

/** A short random id for a new source row. */
function newSourceId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Dialog to create or edit a funded account. */
@Component({
  selector: 'app-account-form',
  imports: [InfoTip, LocalDatePipe],
  templateUrl: './account-form.html',
  styleUrl: './account-form.scss',
})
export class AccountForm {
  protected readonly i18n = inject(I18n);
  private readonly auth = inject(AuthService);
  private readonly funding = inject(FundingService);
  private readonly links = inject(BrokerLinkService);
  private readonly zones = inject(TimeZoneService);
  private readonly document = inject(DOCUMENT);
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
  /** Saving a cTrader account: its history is coming in. */
  protected readonly importing = signal(false);
  protected readonly failed = signal(false);

  protected readonly origins: readonly AccountOrigin[] = ['manual', 'ctrader'];
  protected readonly origin = signal<AccountOrigin>('manual');
  /** The user's linked cTrader accounts: undefined while loading, null if never linked. */
  protected readonly linked = signal<LinkedBrokerAccount[] | null | undefined>(undefined);
  /** Demo accounts are for admins only (Cris, 2026-12-07); the server refuses them too. */
  protected readonly choices = computed(() =>
    (this.linked() ?? []).filter((a) => a.isLive || this.auth.isAdmin()),
  );
  protected readonly demoHidden = computed(
    () => (this.linked() ?? []).length > this.choices().length,
  );
  protected readonly selected = signal<number | null>(null);
  protected readonly preview = signal<BrokerPreview | 'loading' | null>(null);
  protected readonly brokerBusy = signal(false);
  protected readonly brokerError = signal<BrokerErrorKind | null>(null);
  protected readonly money = money;

  open(account: FundingAccount | null = null, origin: AccountOrigin = 'manual'): void {
    this.editing.set(account);
    const today = dateIn(this.zones.zone());
    this.state.set(formState(account, today));
    this.errors.set(new Set());
    this.failed.set(false);
    this.origin.set('manual');
    this.selected.set(null);
    this.preview.set(null);
    this.brokerError.set(null);
    if (!account && origin === 'ctrader') this.setOrigin('ctrader');
    openDialog(this.dialog().nativeElement);
  }

  protected setOrigin(origin: AccountOrigin): void {
    this.origin.set(origin);
    this.clearError('broker');
    if (origin === 'ctrader') {
      // A cTrader account is usually the trader's own broker account.
      if (this.state().kind === 'evaluation') this.set('kind', 'personal');
      if (this.linked() === undefined) void this.loadLinked();
      else if (this.selected() === null) this.pickFirst();
    }
  }

  private async loadLinked(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) return;
    try {
      this.linked.set(await this.links.linked(uid));
    } catch {
      this.linked.set(null);
    }
    if (this.origin() === 'ctrader') this.pickFirst();
  }

  private pickFirst(): void {
    const first = this.choices()[0];
    if (first) void this.pick(first.ctidTraderAccountId);
  }

  protected label(account: LinkedBrokerAccount): string {
    const t = this.i18n.messages().funding.broker;
    return brokerLabel(account, t.live, t.demo);
  }

  /** Reads the chosen cTrader account and fills in the form with it. */
  async pick(ctid: number): Promise<void> {
    const account = this.choices().find((a) => a.ctidTraderAccountId === ctid);
    if (!account) return;
    this.selected.set(ctid);
    this.clearError('broker');
    this.brokerError.set(null);
    this.preview.set('loading');
    try {
      const preview = await this.links.preview(ctid, this.zones.zone());
      if (this.selected() !== ctid) return;
      this.preview.set(preview);
      const today = dateIn(this.zones.zone());
      this.state.update((s) => ({
        ...s,
        name: `${account.brokerName || 'cTrader'} #${account.traderLogin ?? ctid}`,
        firm: account.brokerName || s.firm,
        size: String(preview.balance),
        startDate: brokerStartDate(preview.openedOn, today),
      }));
      for (const key of ['name', 'size', 'startDate'] as const) this.clearError(key);
    } catch (error) {
      if (this.selected() !== ctid) return;
      this.preview.set(null);
      this.brokerError.set(brokerErrorKind(error));
    }
  }

  /** The page's location (a method so specs can stand in for it). */
  location(): Pick<Location, 'origin' | 'assign'> {
    return this.document.location;
  }

  /** Sends the user to cTrader to grant read-only access; they come back to this form. */
  async connect(): Promise<void> {
    if (this.brokerBusy()) return;
    this.brokerBusy.set(true);
    this.brokerError.set(null);
    try {
      const location = this.location();
      const url = await this.links.start(location.origin + BROKER_CALLBACK_PATH);
      sessionStorage.setItem(BROKER_RETURN_KEY, BROKER_NEW_ACCOUNT_PATH);
      location.assign(url);
    } catch (error) {
      this.brokerError.set(brokerErrorKind(error));
      this.brokerBusy.set(false);
    }
  }

  private clearError(key: FieldError): void {
    if (this.errors().has(key)) {
      const next = new Set(this.errors());
      next.delete(key);
      this.errors.set(next);
    }
  }

  close(): void {
    closeDialog(this.dialog().nativeElement);
  }

  protected readonly monthDate = monthDate;

  /** The month a switch will count from, for its hint. */
  protected startOf(on: boolean, wasOn: boolean, from: string | null, month: string): string {
    return startMonth(on, wasOn, from, month) ?? DEFAULT_CARRY_FROM;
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
        {
          id: newSourceId(),
          name: '',
          amount: '',
          mode: 'fixed' as SourceMode,
          pct: '',
          reinvest: true,
          reinvestWasOn: true,
          reinvestFrom: null,
        },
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
    const fromBroker = !this.editing() && this.origin() === 'ctrader';
    const ctid = this.selected();
    const preview = this.preview();
    const parsed = parseForm(this.state());
    const errors = new Set('errors' in parsed ? parsed.errors : []);
    if (fromBroker && (ctid === null || !preview || preview === 'loading')) errors.add('broker');
    if (errors.size || 'errors' in parsed) {
      this.errors.set(errors);
      return;
    }
    this.busy.set(true);
    this.failed.set(false);
    let id: string;
    try {
      id = await this.funding.save(parsed.input, this.editing()?.id);
    } catch {
      this.failed.set(true);
      this.busy.set(false);
      return;
    }
    if (fromBroker && ctid !== null) {
      // The size, start and days come from cTrader. If this fails the account is still there,
      // and its cTrader panel shows what went wrong and lets the user try again.
      this.importing.set(true);
      try {
        await this.links.attach(id, ctid, this.zones.zone(), true);
      } catch {
        // Shown on the account page.
      } finally {
        this.importing.set(false);
      }
    }
    this.busy.set(false);
    this.close();
    this.saved.emit(id);
  }
}
