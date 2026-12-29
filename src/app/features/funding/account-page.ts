import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { FeatureFlags } from '../../core/features/feature-flags.service';
import { I18n } from '../../core/i18n/i18n.service';
import { SeasonGarland, SeasonPill } from '../../shared/season/season-decor';
import { YearRecap } from './year-recap';
import { SeasonService } from '../../core/season/season.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { LoadingService } from '../../core/loading/loading.service';
import {
  DEPOSIT_MOVES,
  FundingAccount,
  FundingGoalLine,
  FundingDay,
  FundingMove,
  LiveEquity,
  MAX_DAY_MOVES,
  MAX_FUNDING_NOTE,
  MoveType,
  WITHDRAWAL_MOVES,
} from '../../core/models/funding';
import { isInvestorMove, moveTotals, movesOf } from './funding-moves';
import { DayMoves, MoveDraft, brokerDrafts, draftMoves, moveChoices } from './day-moves';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import { AccountForm } from './account-form';
import { BalanceChart, ChartPoint } from './balance-chart';
import { dayDate, money, monthDate, percent, tone } from './funding-format';
import {
  DayResult,
  dateIn,
  dayResults,
  monthHistory,
  monthOf,
  summarize,
  withLive,
} from './funding-metrics';
import { BrokerLinkService } from './broker-link.service';
import { FundingStream } from './funding-stream.service';
import { LiveNow } from './live-now';
import { FundingService } from './funding.service';
import { GoalBand } from './goal-band';
import { chartGoals } from './goal-lines';
import { GoalLinesDialog } from './goal-lines-dialog';
import { MonthDays } from './month-days';
import { DayDetails, DaySummaryDialog } from './day-summary-dialog';
import { AccountInsights } from './account-insights';
import { BrokerPanel } from './broker-panel';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { Icon } from '../../shared/icon/icon';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { ExportDialog } from './export-dialog';
import { ShareDialog } from './share-dialog';
import { DeleteAccountDialog } from './delete-account-dialog';
import { SourcesPanel } from './sources-panel';
import { ActionsMenu, MenuAction } from '../../shared/actions-menu/actions-menu';

export type { MoveDraft };

interface LogState {
  date: string;
  balance: string;
  moneyMoved: boolean;
  moves: MoveDraft[];
  note: string;
}

type LogError = 'date' | 'balance' | 'moves';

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
  const moves = state.moneyMoved ? draftMoves(state.moves) : [];
  if (!moves) errors.add('moves');
  if (errors.size || !moves) return { errors };
  return {
    date: state.date,
    day: {
      balance,
      ...moveTotals(moves),
      ...(moves.length ? { moves } : {}),
      note: state.note.slice(0, MAX_FUNDING_NOTE),
    },
  };
}

/** How often the page asks cTrader for the open positions while live equity is on. */
export const LIVE_POLL_MS = 60_000;
/** The server's gap between syncs asked by hand (functions/src/broker/service.ts). */
export const AUTO_SYNC_GAP_MS = 5 * 60_000;
const LIVE_KEY = 'indab.funding.live.';

/** Live equity is on unless the owner turned it off for this account on this device. */
export function readLivePref(accountId: string): boolean {
  try {
    return globalThis.localStorage?.getItem(LIVE_KEY + accountId) !== 'off';
  } catch {
    return true;
  }
}

function saveLivePref(accountId: string, on: boolean): void {
  try {
    if (on) globalThis.localStorage?.removeItem(LIVE_KEY + accountId);
    else globalThis.localStorage?.setItem(LIVE_KEY + accountId, 'off');
  } catch {
    // Private mode: the choice lasts this visit only.
  }
}

// One funded account: this month's goal, risk, chart, calendar, the day log (owner only) and
// the month-by-month history. Staff open students' shared accounts here read-only.
@Component({
  selector: 'app-funding-account',
  imports: [SeasonGarland, SeasonPill, YearRecap, 
    AccountForm,
    ActionsMenu,
    AccountInsights,
    BalanceChart,
    BrokerPanel,
    ConfirmDialog,
    DeleteAccountDialog,
    DayMoves,
    DaySummaryDialog,
    GoalBand,
    GoalLinesDialog,
    MonthDays,
    RouterLink,
    ExportDialog,
    Icon,
    InfoTip,
    LiveNow,
    ShareDialog,
    SourcesPanel,
  ],
  providers: [LocalDatePipe, FundingStream],
  templateUrl: './account-page.html',
  styleUrl: './account-page.scss',
})
export class AccountPage {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  protected readonly season = inject(SeasonService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly flags = inject(FeatureFlags);
  /** The "Operar" button, back to the chart in one tap (Cris, 2026-12-16). */
  protected readonly tradeShown = computed(
    () => this.auth.hasTrading() && this.flags.shown('trade'),
  );
  private readonly datePipe = inject(LocalDatePipe);
  private readonly funding = inject(FundingService);
  private readonly loading = inject(LoadingService);
  private readonly zones = inject(TimeZoneService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly broker = inject(BrokerLinkService);
  private readonly form = viewChild(AccountForm);
  private readonly shareDialog = viewChild(ShareDialog);
  private readonly goalsDialog = viewChild(GoalLinesDialog);
  private readonly exporter = viewChild(ExportDialog);
  private readonly deleteDialog = viewChild(DeleteAccountDialog);
  private readonly confirmDialog = viewChild(ConfirmDialog);
  private readonly daySummary = viewChild(DaySummaryDialog);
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
  protected readonly status = signal<'loading' | 'ready' | 'missing' | 'error'>('loading');
  protected readonly account = signal<FundingAccount | null>(null);
  protected readonly viewMonth = signal(monthOf(this.today()));
  protected readonly chartRange = signal<'month' | 'all'>('month');

  protected readonly results = computed(() => {
    const a = this.account();
    return a ? dayResults(a) : [];
  });
  /** Open positions read from cTrader while the page is open (Cris, 2026-12-15). */
  protected readonly liveOn = signal(readLivePref(this.accountId));
  protected readonly liveEquity = signal<LiveEquity | null>(null);
  protected readonly liveFailed = signal(false);
  /** Live equity applies to the owner's active accounts connected to cTrader. */
  protected readonly liveAvailable = computed(() => {
    const a = this.account();
    return this.isOwner && !!a?.broker && a.status === 'active';
  });
  private readonly liveActive = computed(() => this.liveAvailable() && this.liveOn());
  private liveReadAt = 0;

  /**
   * Fondeos in real time (Cris, 2026-12-29): with the `liveFunding` flag and live equity on, the
   * stream server sends the account about once a second, and the minute polling stops.
   */
  protected readonly stream = inject(FundingStream);
  private readonly streamWanted = computed(() => this.liveActive() && this.stream.available());
  /** The account as the stream last sent it; null without the stream. */
  protected readonly streamLive = computed(() =>
    this.streamWanted() ? (this.stream.live().get(this.accountId) ?? null) : null,
  );
  /** The live reading the risk panel and the meters use: the stream's, else the minute one. */
  protected readonly currentLive = computed<LiveEquity | null>(() => {
    const s = this.streamLive();
    if (s) {
      return {
        balance: s.balance,
        floating: s.floating,
        positions: s.positions.length,
        time: s.at,
      };
    }
    return this.liveEquity();
  });
  /** The balance right now with what is open, for the chart's "Ahora" point (this month only). */
  protected readonly nowBalance = computed(() => {
    const s = this.streamLive();
    return s && this.chartRange() === 'month'
      ? Math.round((s.balance + s.floating) * 100) / 100
      : null;
  });

  protected readonly summary = computed(() => {
    const a = this.account();
    if (!a) return null;
    const base = summarize(a, this.today());
    const live = this.currentLive();
    return this.liveActive() && live ? withLive(a, this.today(), base, live) : base;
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
  /** The owner's goal lines (e.g. investors' returns) for the chart's view. */
  protected readonly chartGoals = computed(() => {
    const a = this.account();
    const s = this.summary();
    return a && s ? chartGoals(a, s.month.startBalance, this.chartRange() === 'month') : [];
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
    const typed = state.moneyMoved ? (draftMoves(state.moves) ?? []) : [];
    const { deposit, withdrawal } = moveTotals(typed);
    const pnl = balance - previous - deposit + withdrawal;
    const base = previous + deposit;
    return { pnl, pct: base > 0 ? (pnl / base) * 100 : 0 };
  });
  constructor() {
    void this.load();
    // Fondeos in real time: follow this account while it is wanted; a closed trade saves the day.
    effect(() => {
      const wanted = this.streamWanted();
      untracked(() => this.stream.follow(wanted ? [this.accountId] : []));
    });
    this.stream.onClosed = () => this.autoSync();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.syncTimer));
    // While live equity is on: read now, then about once a minute while the tab is visible
    // (not while the stream sends it every second).
    effect((onCleanup) => {
      if (!this.liveActive() || (this.streamWanted() && this.stream.status() === 'live')) return;
      const tick = () => {
        if (document.visibilityState === 'hidden') return;
        if (Date.now() - this.liveReadAt < LIVE_POLL_MS - 1000) return;
        void untracked(() => this.readLive());
      };
      tick();
      const timer = setInterval(tick, LIVE_POLL_MS);
      document.addEventListener('visibilitychange', tick);
      onCleanup(() => {
        clearInterval(timer);
        document.removeEventListener('visibilitychange', tick);
      });
    });
  }

  private async readLive(): Promise<void> {
    const a = this.account();
    if (!a) return;
    this.liveReadAt = Date.now();
    try {
      const live = await this.broker.equity(a.id);
      if (!this.liveOn()) return;
      this.liveEquity.set(live);
      this.liveFailed.set(false);
    } catch {
      this.liveFailed.set(true);
    }
  }

  private syncTimer?: ReturnType<typeof setTimeout>;
  private autoSynced = false;

  /**
   * Saves the closed days by itself (Cris, 2026-12-29), on top of the 06:00 sync and the button,
   * which stays: when the account opens with the stream on, and when a trade closes. The server
   * allows one sync by hand every few minutes, so one asked too soon waits for its turn. Quiet:
   * a failure leaves the button to the owner.
   */
  private autoSync(delayMs = 0, onOpen = false): void {
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => void this.runAutoSync(onOpen), delayMs);
  }

  private async runAutoSync(onOpen: boolean): Promise<void> {
    const a = this.account();
    if (!a?.broker || !this.isOwner || a.status !== 'active') return;
    const wait = (a.broker.syncedAt ?? 0) + AUTO_SYNC_GAP_MS - Date.now();
    if (wait > 0) {
      // Synced a moment ago: on opening that is enough; after a close, it waits its turn.
      if (!onOpen) this.autoSync(wait + 1000);
      return;
    }
    try {
      await this.broker.sync(a.id);
      const fresh = await this.funding.get(this.ownerId, this.accountId);
      if (fresh) this.account.set(fresh);
    } catch (error) {
      // Too soon after another sync: once more when the gap has passed.
      if ((error as { code?: string } | null)?.code === 'functions/resource-exhausted') {
        this.autoSync(AUTO_SYNC_GAP_MS);
      }
    }
  }

  /** The switch on the risk panel: live equity on or off, remembered on this device. */
  protected setLive(on: boolean): void {
    this.liveOn.set(on);
    saveLivePref(this.accountId, on);
    if (!on) {
      this.liveEquity.set(null);
      this.liveFailed.set(false);
      this.liveReadAt = 0;
    }
  }

  private async load(): Promise<void> {
    try {
      const account = await this.loading.track(this.funding.get(this.ownerId, this.accountId));
      this.account.set(account);
      this.status.set(account ? 'ready' : 'missing');
      if (account && !this.autoSynced && this.streamWanted()) {
        this.autoSynced = true;
        this.autoSync(0, true);
      }
      if (account) {
        this.openLog(this.homeDate(), false);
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
      // Not read (no connection, or no answer in time): offer to try again. After an edit, the
      // account already on screen stays.
      if (!this.account()) this.status.set('error');
    }
  }

  /** "Reintentar" after the account could not be read. */
  protected retry(): void {
    this.status.set('loading');
    void this.load();
  }

  private emptyLog(date = this.today()): LogState {
    const last = this.results().filter((r) => r.date <= date);
    const balance = last.length ? last[last.length - 1].balance : this.account()?.size;
    return {
      date,
      balance: balance === undefined ? '' : String(balance),
      moneyMoved: false,
      moves: [],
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
    this.log.update((s) => {
      const next = { ...s, [key]: value };
      // Ticking the box opens the first move.
      if (key === 'moneyMoved' && value && !s.moves.length) next.moves = [this.newMove()];
      return next;
    });
    this.logErrors.set(new Set());
  }

  /** Connected to cTrader: deposits and withdrawals come from it, only their category is typed. */
  protected readonly connected = computed(() => !!this.account()?.broker);
  /** A manual account's first day with a deposit typed: it is likely the size itself. */
  protected readonly startDayDeposit = computed(() => {
    const s = this.log();
    return (
      s.date === this.account()?.startDate &&
      s.moneyMoved &&
      (draftMoves(s.moves) ?? []).some((m) => DEPOSIT_MOVES.includes(m.type))
    );
  });

  /** Move types the log offers: investor ones only when the account has investors. */
  protected readonly moveChoices = computed(() => moveChoices(this.account()?.sources));
  protected readonly maxMoves = MAX_DAY_MOVES;

  private newMove(): MoveDraft {
    return { type: 'other', amount: '', sourceId: '' };
  }

  protected addMove(): void {
    this.log.update((s) =>
      s.moves.length >= MAX_DAY_MOVES ? s : { ...s, moves: [...s.moves, this.newMove()] },
    );
  }

  protected removeMove(index: number): void {
    this.log.update((s) => ({ ...s, moves: s.moves.filter((_, i) => i !== index) }));
    this.logErrors.set(new Set());
  }

  protected setMove<K extends keyof MoveDraft>(index: number, key: K, value: MoveDraft[K]): void {
    this.log.update((s) => ({
      ...s,
      moves: s.moves.map((m, i) => {
        if (i !== index) return m;
        const next = { ...m, [key]: value };
        // One investor only: pick them already.
        const sources = this.account()?.sources ?? [];
        if (key === 'type' && isInvestorMove(next.type) && !next.sourceId && sources.length === 1) {
          next.sourceId = sources[0].id;
        }
        return next;
      }),
    }));
    this.logErrors.set(new Set());
  }

  /** Puts a day in the log: its record to edit, or a new one carrying the last balance. */
  private openLog(date: string, focus = true): void {
    const day = this.byDate().get(date);
    const stored = this.account()?.days[date];
    this.editingDate.set(day ? date : null);
    // On a connected account each movement is cTrader's, even on a day with no close yet.
    const moves: MoveDraft[] = this.connected()
      ? brokerDrafts(stored)
      : stored
        ? movesOf(stored).map((m) => ({
            type: m.type,
            amount: String(m.amount),
            sourceId: m.sourceId ?? '',
          }))
        : [];
    this.log.set(
      day
        ? {
            date,
            balance: String(day.balance),
            moneyMoved: this.connected() ? moves.length > 0 : day.deposit > 0 || day.withdrawal > 0,
            moves,
            note: day.note,
          }
        : { ...this.emptyLog(date), moneyMoved: this.connected() && moves.length > 0, moves },
    );
    this.logErrors.set(new Set());
    if (focus) this.focusLog();
  }

  /** Opens a day from the calendar. */
  protected pickDay(date: string): void {
    const a = this.account();
    if (!this.isOwner || !a || date > this.today() || date < a.startDate) return;
    // A connected day's close comes from cTrader: tapping it opens its trades and movements,
    // where the owner says what each movement was for (Cris, 2026-12-15).
    const day = this.byDate().get(date);
    if (this.connected() && day) this.viewDay(day);
    else this.openLog(date);
  }

  protected edit(day: DayResult): void {
    if (this.connected()) this.daySummary()?.open(day, 'edit');
    else this.openLog(day.date);
  }

  /** The day's window: to read it, or (a connected day) to edit its categories and note. */
  protected viewDay(day: DayResult): void {
    this.daySummary()?.open(day);
  }

  /** "Edit the day" on the side panel of a connected account. */
  protected openDay(date: string): void {
    const day = this.byDate().get(date);
    if (day) this.daySummary()?.open(day, 'edit');
  }

  /** "Edit the day" from a manual day's window: its log. */
  protected editFromSummary(date: string): void {
    this.openLog(date);
  }

  /** A connected day edited in its window: only its categories and note change. */
  protected async saveDayDetails({ date, moves, note }: DayDetails) {
    const a = this.account();
    const stored = a?.days[date];
    if (!a || !stored) return;
    const t = this.i18n.messages().funding.log;
    const day: FundingDay = { ...stored, moves, note };
    if (!moves.length) delete day.moves;
    try {
      await this.funding.saveDay(a.id, date, day);
      this.account.set({ ...a, days: { ...a.days, [date]: day } });
      this.notice.set({ kind: 'ok', text: t.saved(this.formatDay(date)) });
      if (this.log().date === date) this.openLog(date, false);
    } catch {
      this.notice.set({ kind: 'error', text: t.saveFailed });
    }
  }

  /**
   * The day the side panel starts on: today, or on a connected account the newest day cTrader
   * sent, since today's close only comes with a sync.
   */
  private homeDate(): string {
    const results = this.results();
    return this.connected() && results.length ? results[results.length - 1].date : this.today();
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
      // A synced day keeps its trade summary and cTrader's movements when the owner fixes it.
      const { trades, flows } = a.days[parsed.date] ?? {};
      const day: FundingDay = {
        ...parsed.day,
        ...(trades ? { trades } : {}),
        ...(flows?.length ? { flows } : {}),
      };
      await this.funding.saveDay(a.id, parsed.date, day);
      const stored = { ...day };
      if (!stored.withdrawal) delete stored.withdrawal;
      if (!stored.deposit) delete stored.deposit;
      if (!stored.moves?.length) delete stored.moves;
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
    if (!a) return;
    const ok = await this.confirmDialog()?.ask({
      title: t.deleteConfirm(this.formatDay(day.date)),
      message: t.deleteMessage,
      confirm: t.deleteOk,
      tone: 'danger',
    });
    if (!ok) return;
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

  protected openGoals(): void {
    const a = this.account();
    const s = this.summary();
    if (a && s) this.goalsDialog()?.open(a, s.month.startBalance);
  }

  protected goalsSaved(goalLines: FundingGoalLine[]): void {
    this.account.update((a) => (a ? { ...a, goalLines } : a));
    this.notice.set({ kind: 'ok', text: this.i18n.messages().funding.goals.saved });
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

  /** The three-dot menu next to Exportar and Compartir: edit, and delete in red. */
  protected readonly accountMenu = computed<MenuAction[]>(() => {
    const t = this.i18n.messages().funding.account;
    return [
      { id: 'edit', label: t.edit, icon: 'edit' },
      { id: 'delete', label: t.delete, icon: 'trash', danger: true },
    ];
  });

  protected accountAction(id: string): void {
    if (id === 'edit') this.openEdit();
    if (id === 'delete') this.askDelete();
  }

  protected askDelete(): void {
    const a = this.account();
    if (a) this.deleteDialog()?.open(a);
  }

  protected async deleted(): Promise<void> {
    await this.router.navigate(['/academy/funding']);
  }
}
