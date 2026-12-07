import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { LoadingService } from '../../core/loading/loading.service';
import { FundingAccount, FundingDay, MAX_FUNDING_NOTE } from '../../core/models/funding';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import { AccountForm } from './account-form';
import { BalanceChart, ChartPoint } from './balance-chart';
import {
  closeDialog,
  dayDate,
  money,
  monthDate,
  openDialog,
  percent,
  tone,
} from './funding-format';
import { DayResult, dateIn, dayResults, monthHistory, monthOf, summarize } from './funding-metrics';
import { FundingService } from './funding.service';
import { GoalBand } from './goal-band';
import { MonthDays } from './month-days';
import { AccountInsights } from './account-insights';
import { BrokerPanel } from './broker-panel';
import { Icon } from '../../shared/icon/icon';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { ExportDialog } from './export-dialog';
import { ShareDialog } from './share-dialog';
import { SourcesPanel } from './sources-panel';

interface LogState {
  date: string;
  balance: string;
  moneyMoved: boolean;
  withdrawal: string;
  deposit: string;
  note: string;
}

type LogError = 'date' | 'balance';

/** Checks the day log; returns the day to save or what is wrong. */
export function parseLog(
  state: LogState,
  startDate: string,
  today: string,
): { date: string; day: FundingDay } | { errors: Set<LogError> } {
  const errors = new Set<LogError>();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(state.date) || state.date < startDate || state.date > today) {
    errors.add('date');
  }
  const balance = Number(state.balance);
  if (!state.balance.trim() || !Number.isFinite(balance) || balance < 0) errors.add('balance');
  if (errors.size) return { errors };
  const amount = (text: string) => {
    const n = Number(text);
    return state.moneyMoved && Number.isFinite(n) && n > 0 ? n : 0;
  };
  return {
    date: state.date,
    day: {
      balance,
      withdrawal: amount(state.withdrawal),
      deposit: amount(state.deposit),
      note: state.note.slice(0, MAX_FUNDING_NOTE),
    },
  };
}

// One funded account: this month's goal, risk, chart, calendar, the day log (owner only) and
// the month-by-month history. Staff open students' shared accounts here read-only.
@Component({
  selector: 'app-funding-account',
  imports: [
    AccountForm,
    AccountInsights,
    BalanceChart,
    BrokerPanel,
    GoalBand,
    MonthDays,
    RouterLink,
    ExportDialog,
    Icon,
    InfoTip,
    ShareDialog,
    SourcesPanel,
  ],
  providers: [LocalDatePipe],
  templateUrl: './account-page.html',
  styleUrl: './account-page.scss',
})
export class AccountPage {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly datePipe = inject(LocalDatePipe);
  private readonly funding = inject(FundingService);
  private readonly loading = inject(LoadingService);
  private readonly zones = inject(TimeZoneService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly form = viewChild(AccountForm);
  private readonly shareDialog = viewChild(ShareDialog);
  private readonly exporter = viewChild(ExportDialog);
  private readonly deleteDialog = viewChild<ElementRef<HTMLDialogElement>>('deleteDialog');
  private readonly balanceInput = viewChild<ElementRef<HTMLInputElement>>('balanceInput');

  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly tone = tone;
  protected readonly dayDate = dayDate;
  protected readonly monthDate = monthDate;
  protected readonly maxNote = MAX_FUNDING_NOTE;

  private readonly ownerId = this.route.snapshot.paramMap.get('owner') ?? '';
  private readonly accountId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly isOwner = this.ownerId === this.auth.user()?.uid;

  protected readonly today = signal(dateIn(this.zones.zone()));
  protected readonly status = signal<'loading' | 'ready' | 'missing'>('loading');
  protected readonly account = signal<FundingAccount | null>(null);
  protected readonly viewMonth = signal(monthOf(this.today()));
  protected readonly chartRange = signal<'month' | 'all'>('month');

  protected readonly results = computed(() => {
    const a = this.account();
    return a ? dayResults(a) : [];
  });
  protected readonly summary = computed(() => {
    const a = this.account();
    return a ? summarize(a, this.today()) : null;
  });
  protected readonly history = computed(() => {
    const a = this.account();
    return a ? monthHistory(a, this.today()) : [];
  });
  protected readonly byDate = computed(
    () => new Map(this.results().map((r) => [r.date, r] as const)),
  );

  protected readonly chartPoints = computed<ChartPoint[]>(() => {
    const a = this.account();
    const s = this.summary();
    if (!a || !s) return [];
    const all = this.results().map((r) => ({ date: r.date, balance: r.balance }));
    if (this.chartRange() === 'all') {
      return [{ date: a.startDate, balance: a.size }, ...all.filter((p) => p.date !== a.startDate)];
    }
    const month = monthOf(this.today());
    const inMonth = all.filter((p) => monthOf(p.date) === month);
    const start = { date: `${month}-01`, balance: s.month.startBalance };
    return inMonth[0]?.date === start.date ? inMonth : [start, ...inMonth];
  });
  protected readonly goalLine = computed(() => {
    const s = this.summary();
    return s && this.chartRange() === 'month' ? s.month.startBalance + s.month.goal : null;
  });

  // Day log.
  protected readonly log = signal<LogState>(this.emptyLog());
  protected readonly editingDate = signal<string | null>(null);
  protected readonly logErrors = signal<ReadonlySet<LogError>>(new Set());
  protected readonly saving = signal(false);
  protected readonly notice = signal<{ kind: 'ok' | 'error' | 'party'; text: string } | null>(null);
  /** What the day being typed would come to. */
  protected readonly preview = computed(() => {
    const a = this.account();
    const state = this.log();
    const balance = Number(state.balance);
    if (!a || !state.balance.trim() || !Number.isFinite(balance)) return null;
    const before = this.results().filter((r) => r.date < state.date);
    const previous = before.length ? before[before.length - 1].balance : a.size;
    const deposit = state.moneyMoved ? Number(state.deposit) || 0 : 0;
    const withdrawal = state.moneyMoved ? Number(state.withdrawal) || 0 : 0;
    const pnl = balance - previous - deposit + withdrawal;
    const base = previous + deposit;
    return { pnl, pct: base > 0 ? (pnl / base) * 100 : 0 };
  });
  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const account = await this.loading.track(this.funding.get(this.ownerId, this.accountId));
      this.account.set(account);
      this.status.set(account ? 'ready' : 'missing');
      if (account) {
        this.openLog(this.today(), false);
        if (this.isOwner && this.route.snapshot.fragment === 'registrar') {
          afterNextRender(() => this.focusLog(), { injector: this.injector });
        }
        if (this.isOwner && this.route.snapshot.fragment === 'broker') {
          // Back from cTrader: show the panel that offers the linked accounts.
          afterNextRender(
            () =>
              this.host.nativeElement
                .querySelector('#broker')
                ?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }),
            { injector: this.injector },
          );
        }
      }
    } catch {
      this.status.set('missing');
    }
  }

  private emptyLog(date = this.today()): LogState {
    const last = this.results().filter((r) => r.date <= date);
    const balance = last.length ? last[last.length - 1].balance : this.account()?.size;
    return {
      date,
      balance: balance === undefined ? '' : String(balance),
      moneyMoved: false,
      withdrawal: '',
      deposit: '',
      note: '',
    };
  }

  private focusLog(): void {
    const input = this.balanceInput()?.nativeElement;
    input?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    input?.focus({ preventScroll: true });
    input?.select();
  }

  protected setLog<K extends keyof LogState>(key: K, value: LogState[K]): void {
    if (key === 'date') {
      // A day that already has a close opens it to edit, so it is never overwritten by mistake.
      this.openLog(value as string, false);
      return;
    }
    this.log.update((s) => ({ ...s, [key]: value }));
    this.logErrors.set(new Set());
  }

  /** Puts a day in the log: its record to edit, or a new one carrying the last balance. */
  private openLog(date: string, focus = true): void {
    const day = this.byDate().get(date);
    this.editingDate.set(day ? date : null);
    this.log.set(
      day
        ? {
            date,
            balance: String(day.balance),
            moneyMoved: day.deposit > 0 || day.withdrawal > 0,
            withdrawal: day.withdrawal ? String(day.withdrawal) : '',
            deposit: day.deposit ? String(day.deposit) : '',
            note: day.note,
          }
        : this.emptyLog(date),
    );
    this.logErrors.set(new Set());
    if (focus) this.focusLog();
  }

  /** Opens a day from the calendar. */
  protected pickDay(date: string): void {
    const a = this.account();
    if (!this.isOwner || !a || date > this.today() || date < a.startDate) return;
    this.openLog(date);
  }

  protected edit(day: DayResult): void {
    this.openLog(day.date);
  }

  /** Back to today from another day. */
  protected cancelEdit(): void {
    this.openLog(this.today(), false);
  }

  protected async saveLog(event: Event): Promise<void> {
    event.preventDefault();
    const a = this.account();
    if (!a) return;
    const parsed = parseLog(this.log(), a.startDate, this.today());
    if ('errors' in parsed) {
      this.logErrors.set(parsed.errors);
      return;
    }
    const t = this.i18n.messages().funding.log;
    const wasReached = this.summary()?.month.reached ?? false;
    this.saving.set(true);
    try {
      await this.funding.saveDay(a.id, parsed.date, parsed.day);
      const stored = { ...parsed.day };
      if (!stored.withdrawal) delete stored.withdrawal;
      if (!stored.deposit) delete stored.deposit;
      if (!stored.note?.trim()) delete stored.note;
      this.account.set({ ...a, days: { ...a.days, [parsed.date]: stored } });
      const label = this.formatDay(parsed.date);
      const reached = !wasReached && (this.summary()?.month.reached ?? false);
      this.notice.set(
        reached ? { kind: 'party', text: t.goalReached } : { kind: 'ok', text: t.saved(label) },
      );
      this.viewMonth.set(monthOf(parsed.date));
      this.openLog(this.today(), false);
    } catch {
      this.notice.set({ kind: 'error', text: t.saveFailed });
    } finally {
      this.saving.set(false);
    }
  }

  protected async deleteDay(day: DayResult): Promise<void> {
    const a = this.account();
    const t = this.i18n.messages().funding.days;
    if (!a || !confirm(t.deleteConfirm(this.formatDay(day.date)))) return;
    try {
      await this.funding.deleteDay(a.id, day.date);
      const days = { ...a.days };
      delete days[day.date];
      this.account.set({ ...a, days });
      if (this.log().date === day.date) this.openLog(day.date, false);
    } catch {
      this.notice.set({ kind: 'error', text: this.i18n.messages().funding.log.saveFailed });
    }
  }

  protected formatDay(date: string): string {
    return this.formatDate(date, 'EEE d MMM');
  }

  protected formatDate(date: string, format: string): string {
    return this.datePipe.transform(dayDate(date), format, 'UTC') ?? date;
  }

  protected openEdit(): void {
    const a = this.account();
    if (a) this.form()?.open(a);
  }

  protected openExport(): void {
    const a = this.account();
    if (a) this.exporter()?.open([a], a.id);
  }

  protected openShare(): void {
    const a = this.account();
    if (a) this.shareDialog()?.open(a);
  }

  /** Names of who sees the account, as saved when it was shared. */
  protected sharedNames(account: FundingAccount): string {
    return (account.sharedWith ?? []).map((uid) => account.sharedNames?.[uid] || '—').join(', ');
  }

  protected shared(people: { uid: string; name: string }[]): void {
    const a = this.account();
    if (!a) return;
    this.account.set({
      ...a,
      sharedWith: people.map((p) => p.uid),
      sharedNames: Object.fromEntries(people.map((p) => [p.uid, p.name])),
    });
    this.notice.set({ kind: 'ok', text: this.i18n.messages().funding.share.saved });
  }

  protected async edited(): Promise<void> {
    await this.load();
  }

  protected askDelete(): void {
    openDialog(this.deleteDialog()?.nativeElement);
  }

  protected closeDelete(): void {
    closeDialog(this.deleteDialog()?.nativeElement);
  }

  protected async confirmDelete(): Promise<void> {
    const a = this.account();
    if (!a) return;
    try {
      await this.funding.remove(a.id);
      this.closeDelete();
      await this.router.navigate(['/academy/funding']);
    } catch {
      this.closeDelete();
      this.notice.set({ kind: 'error', text: this.i18n.messages().funding.account.deleteFailed });
    }
  }
}
