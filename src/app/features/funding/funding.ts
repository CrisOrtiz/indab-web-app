import {
  Component,
  DestroyRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { FeatureFlags } from '../../core/features/feature-flags.service';
import { I18n } from '../../core/i18n/i18n.service';
import { SeasonGarland } from '../../shared/season/season-decor';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { LoadingService } from '../../core/loading/loading.service';
import { FundingAccount, MAX_FUNDING_ACCOUNTS } from '../../core/models/funding';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import { AccountForm } from './account-form';
import { Icon } from '../../shared/icon/icon';
import { PushPrompt } from '../notifications/push-prompt';
import { SortMove, Sortable } from '../../shared/sortable/sortable';
import { TabSlider } from '../../shared/tab-slider/tab-slider';
import { ExportDialog } from './export-dialog';
import { dayDate, money, monthDate, percent, tone } from './funding-format';
import { AccountSummary, RiskLevel, combine, dateIn, monthOf, summarize } from './funding-metrics';
import { FundingService } from './funding.service';
import { GoalAccountChange, GoalAccountsMenu } from './goal-accounts-menu';
import { GoalBand } from './goal-band';
import { FundingStream } from './funding-stream.service';
import { AUTO_SYNC_GAP_MS, BrokerLinkService } from './broker-link.service';
import { LiveAccountRow, LiveAccounts } from './live-accounts';

type Tab = 'mine' | 'students';

interface Row {
  account: FundingAccount;
  summary: AccountSummary;
}

// /academy/funding: the trader's funded accounts with this month's goal, and for staff the
// accounts students share with them. `?tab=students` (the admin page's card) opens that tab.
@Component({
  selector: 'app-funding',
  imports: [
    SeasonGarland,
    AccountForm,
    ExportDialog,
    GoalAccountsMenu,
    GoalBand,
    Icon,
    LocalDatePipe,
    PushPrompt,
    RouterLink,
    LiveAccounts,
    Sortable,
    TabSlider,
  ],
  providers: [FundingStream],
  templateUrl: './funding.html',
  styleUrl: './funding.scss',
})
export class Funding {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  private readonly funding = inject(FundingService);
  private readonly broker = inject(BrokerLinkService);
  private readonly loading = inject(LoadingService);
  private readonly zones = inject(TimeZoneService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly flags = inject(FeatureFlags);
  /** The "Operar" button, for who has the trading tool (Cris, 2026-12-16). */
  protected readonly tradeShown = computed(
    () => this.auth.hasTrading() && this.flags.shown('trade'),
  );
  private readonly form = viewChild.required(AccountForm);
  private readonly exporter = viewChild.required(ExportDialog);

  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly tone = tone;
  protected readonly dayDate = dayDate;
  protected readonly maxAccounts = MAX_FUNDING_ACCOUNTS;

  protected readonly today = signal(dateIn(this.zones.zone()));
  protected readonly monthLabel = computed(() => monthDate(monthOf(this.today())));
  /** Opened from the admin page's card: start on the students tab and go back to admin. */
  protected readonly fromAdmin =
    this.auth.isStaff() && this.route.snapshot.queryParamMap.get('tab') === 'students';
  protected readonly tab = signal<Tab>(
    this.auth.hasFunding() && !this.fromAdmin ? 'mine' : 'students',
  );
  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly accounts = signal<FundingAccount[]>([]);
  protected readonly shared = signal<FundingAccount[] | null>(null);
  protected readonly sharedError = signal(false);

  protected readonly rows = computed<Row[]>(() =>
    this.accounts().map((account) => ({ account, summary: summarize(account, this.today()) })),
  );
  protected readonly active = computed(() =>
    this.rows().filter((r) => r.account.status === 'active'),
  );
  /** Active accounts the owner counts in the month's goal (demos and the like can be left out). */
  protected readonly counted = computed(() =>
    this.active().filter((r) => r.account.inMonthGoal !== false),
  );
  protected readonly activeAccounts = computed(() => this.active().map((r) => r.account));
  protected readonly goalPickFailed = signal(false);
  protected readonly orderFailed = signal(false);
  /** The order last saved, to undo a drag that fails to save. */
  private savedOrder: FundingAccount[] = [];
  protected readonly total = computed(() => combine(this.counted().map((r) => r.summary)));
  /** Remaining money per trading day, across the counted accounts. */
  protected readonly perDay = computed(() => {
    const rows = this.counted();
    const days = Math.max(0, ...rows.map((r) => r.summary.daysLeft));
    const remaining = Math.max(0, this.total().goal - this.total().pnl);
    return { days, amount: days ? remaining / days : 0, remaining };
  });
  protected readonly sharedRows = computed<Row[]>(() =>
    (this.shared() ?? []).map((account) => ({
      account,
      summary: summarize(account, this.today()),
    })),
  );

  /**
   * Fondeos in real time (Cris, 2026-12-29): the active accounts connected to cTrader, followed
   * while this list is open, with the `liveFunding` flag.
   */
  protected readonly stream = inject(FundingStream);
  private readonly liveIds = computed(() =>
    this.tab() === 'mine' && this.stream.available()
      ? this.active()
          .filter((r) => !!r.account.broker)
          .map((r) => r.account.id)
      : [],
  );
  /**
   * The live card's rows: the active accounts the owner chose to see there (three-dot menu, Cris
   * 2026-12-29), the manual ones marked as not live. Hidden ones are still followed, so the card
   * (and its menu to show them again) stays even when every live account is hidden.
   */
  protected readonly liveRows = computed<LiveAccountRow[] | null>(() => {
    // Shown once the server has sent at least one account.
    const live = this.stream.live();
    if (!this.liveIds().some((id) => live.has(id))) return null;
    return this.active()
      .filter((r) => r.account.inLiveTotal !== false)
      .map((r) => ({
        id: r.account.id,
        ownerId: r.account.ownerId,
        name: r.account.name,
        live: live.get(r.account.id) ?? null,
        manual: !r.account.broker,
        lastBalance: r.summary.balance,
      }));
  });
  protected readonly livePickFailed = signal(false);

  constructor() {
    effect(() => {
      const ids = this.liveIds();
      untracked(() => this.stream.follow(ids));
    });
    // A trade closed on a followed account: save its day here too (Cris, 2026-12-29).
    this.stream.onClosed = (id) => this.autoSync(id);
    inject(DestroyRef).onDestroy(() => {
      for (const timer of this.syncTimers.values()) clearTimeout(timer);
    });
    if (this.auth.hasFunding()) {
      void this.load();
    } else {
      this.status.set('ready');
    }
    if (this.tab() === 'students') {
      void this.loadShared();
    }
    // Back from authorizing cTrader in the new-account form: open it again on "From cTrader".
    if (this.auth.hasFunding() && this.route.snapshot.queryParamMap.get('new') === 'ctrader') {
      afterNextRender(() => {
        this.form().open(null, 'ctrader');
        void this.router.navigate([], { queryParams: { new: null }, replaceUrl: true });
      });
    }
  }

  protected async load(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) {
      // Never "loading" with nothing being read: the message offers to try again.
      this.status.set('error');
      return;
    }
    this.status.set('loading');
    try {
      this.accounts.set(await this.loading.track(this.funding.mine(uid)));
      this.savedOrder = this.accounts();
      this.status.set('ready');
      this.openLinked();
    } catch {
      this.status.set('error');
    }
  }

  /**
   * From Operar's "Fondeos" (`?ctid=`, the cTrader account on screen there): the Fondeo synced
   * from that account opens straight away, the active one first; without one, this list stays.
   */
  private openLinked(): void {
    const ctid = Number(this.route.snapshot.queryParamMap.get('ctid'));
    if (!ctid) return;
    const linked = this.accounts().filter((a) => a.broker?.ctidTraderAccountId === ctid);
    const account = linked.find((a) => a.status === 'active') ?? linked[0];
    if (account) {
      void this.router.navigate(['/academy/funding', account.ownerId, account.id], {
        replaceUrl: true,
      });
    } else {
      void this.router.navigate([], { queryParams: { ctid: null }, replaceUrl: true });
    }
  }

  protected async loadShared(): Promise<void> {
    this.sharedError.set(false);
    try {
      this.shared.set(await this.loading.track(this.funding.shared()));
    } catch {
      this.sharedError.set(true);
    }
  }

  protected show(tab: Tab): void {
    this.tab.set(tab);
    if (tab === 'students' && this.shared() === null) {
      void this.loadShared();
    }
  }

  /** Counts an account in the month's goal or leaves it out; shown at once, undone if it fails. */
  protected async setInGoal({ id, included }: GoalAccountChange): Promise<void> {
    const before = this.accounts();
    this.goalPickFailed.set(false);
    this.accounts.update((list) =>
      list.map((a) => (a.id === id ? { ...a, inMonthGoal: included } : a)),
    );
    try {
      await this.funding.setInMonthGoal(id, included);
    } catch {
      this.accounts.set(before);
      this.goalPickFailed.set(true);
    }
  }

  private readonly syncTimers = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * Saves the closed day of an account whose trade just closed, like its own page does (Cris,
   * 2026-12-29: "en todo lado"); the "Sincronizar" button stays. The server allows one sync by
   * hand every few minutes, so one asked too soon waits for its turn. Quiet on failure.
   */
  private autoSync(id: string, delayMs = 0): void {
    clearTimeout(this.syncTimers.get(id));
    this.syncTimers.set(
      id,
      setTimeout(() => void this.runAutoSync(id), delayMs),
    );
  }

  private async runAutoSync(id: string): Promise<void> {
    this.syncTimers.delete(id);
    const a = this.accounts().find((x) => x.id === id);
    if (!a?.broker || a.status !== 'active') return;
    const wait = (a.broker.syncedAt ?? 0) + AUTO_SYNC_GAP_MS - Date.now();
    if (wait > 0) {
      this.autoSync(id, wait + 1000);
      return;
    }
    try {
      await this.broker.sync(id);
      const fresh = await this.funding.get(a.ownerId, id);
      if (fresh) this.accounts.update((list) => list.map((x) => (x.id === id ? fresh : x)));
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'functions/resource-exhausted') {
        this.autoSync(id, AUTO_SYNC_GAP_MS);
      }
    }
  }

  /** Shows an account on the live card or hides it there; shown at once, undone if it fails. */
  protected async setInLive({ id, included }: GoalAccountChange): Promise<void> {
    const before = this.accounts();
    this.livePickFailed.set(false);
    this.accounts.update((list) =>
      list.map((a) => (a.id === id ? { ...a, inLiveTotal: included } : a)),
    );
    try {
      await this.funding.setInLiveTotal(id, included);
    } catch {
      this.accounts.set(before);
      this.livePickFailed.set(true);
    }
  }

  /** A card dragged one place (or moved with the arrow keys on its grip). */
  protected moveCard({ from, to }: SortMove): void {
    this.accounts.update((list) => {
      const next = [...list];
      const [card] = next.splice(from, 1);
      next.splice(to, 0, card);
      return next;
    });
  }

  /** Saves the new order once a card is let go; puts the old one back if it fails. */
  protected async saveOrder(): Promise<void> {
    const list = this.accounts();
    if (list.every((a, i) => a === this.savedOrder[i])) return;
    this.orderFailed.set(false);
    try {
      await this.funding.reorder(list);
      const placed = list.map((a, i) => (a.position === i ? a : { ...a, position: i }));
      this.accounts.set(placed);
      this.savedOrder = placed;
    } catch {
      this.accounts.set(this.savedOrder);
      this.orderFailed.set(true);
    }
  }

  protected openExport(): void {
    this.exporter().open(this.accounts());
  }

  /** Bar width in percent for a ratio. */
  protected fill(ratio: number): number {
    return Math.min(100, Math.max(0, ratio * 100));
  }

  /** The worse of the daily and drawdown meters, or null without limits. */
  protected riskLevel(s: AccountSummary): RiskLevel | null {
    return worstLevel(s);
  }

  protected newAccount(): void {
    this.form().open();
  }

  protected async created(id: string): Promise<void> {
    const uid = this.auth.user()?.uid;
    await this.router.navigate(['/academy/funding', uid, id]);
  }
}

const LEVELS: RiskLevel[] = ['ok', 'warn', 'danger', 'breached'];

/** The worse of an account's daily and drawdown meters, or null without limits. */
export function worstLevel(s: AccountSummary): RiskLevel | null {
  const levels = [s.daily?.level, s.drawdown?.level].filter((l): l is RiskLevel => !!l);
  return levels.length ? LEVELS[Math.max(...levels.map((l) => LEVELS.indexOf(l)))] : null;
}
