import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { Snackbar } from '../../shared/snackbar/snackbar';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { FundingAccount, FundingBroker, LinkedBrokerAccount } from '../../core/models/funding';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import {
  BROKER_CALLBACK_PATH,
  BROKER_RETURN_KEY,
  BrokerErrorKind,
  BrokerLinkService,
  brokerErrorKind,
  storedBrokerError,
  syncFailure,
} from './broker-link.service';

/** "Pepperstone #5550001 · Demo" for a cTrader account. */
export function brokerLabel(
  account: Pick<
    LinkedBrokerAccount,
    'brokerName' | 'traderLogin' | 'ctidTraderAccountId' | 'isLive'
  >,
  live: string,
  demo: string,
): string {
  const name = account.brokerName || 'cTrader';
  return `${name} #${account.traderLogin ?? account.ctidTraderAccountId} · ${account.isLive ? live : demo}`;
}

type Busy = 'connect' | 'attach' | 'sync' | 'detach' | 'unlink' | null;

/**
 * Owner-only panel of a funded account: connects it, read-only, to an account at any broker that
 * uses cTrader, syncs it on demand and disconnects it. The days themselves are written by the server;
 * `changed` asks the page to load the account again.
 */
@Component({
  selector: 'app-broker-panel',
  imports: [ConfirmDialog, InfoTip, Snackbar],
  providers: [LocalDatePipe],
  templateUrl: './broker-panel.html',
  styleUrl: './broker-panel.scss',
})
export class BrokerPanel {
  protected readonly i18n = inject(I18n);
  private readonly auth = inject(AuthService);
  private readonly links = inject(BrokerLinkService);
  private readonly zones = inject(TimeZoneService);
  private readonly datePipe = inject(LocalDatePipe);
  private readonly document = inject(DOCUMENT);

  private readonly confirm = viewChild.required(ConfirmDialog);

  readonly account = input.required<FundingAccount>();
  readonly changed = output<void>();

  protected readonly linked = signal<LinkedBrokerAccount[] | null | undefined>(undefined);
  /** Demo accounts are for admins only (Cris, 2026-12-07); the server refuses them too. */
  protected readonly choices = computed(() =>
    (this.linked() ?? []).filter((a) => a.isLive || this.auth.isAdmin()),
  );
  protected readonly demoHidden = computed(
    () => (this.linked() ?? []).length > this.choices().length,
  );
  protected readonly selected = signal<number | null>(null);
  protected readonly busy = signal<Busy>(null);
  protected readonly notice = signal<{ kind: 'ok' | 'error'; text: string } | null>(null);
  /** "Todo está sincronizado" when the account was synced a moment ago (Cris, 2026-12-29). */
  protected readonly snack = signal<string | null>(null);
  /** The broker field as the last call answered (the account input may be older). */
  private readonly answered = signal<FundingBroker | null | undefined>(undefined);
  protected readonly broker = computed(() => {
    const answered = this.answered();
    return answered === undefined ? (this.account().broker ?? null) : answered;
  });

  constructor() {
    void this.loadLinked();
  }

  private async loadLinked(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) return;
    try {
      const list = await this.links.linked(uid);
      this.linked.set(list);
      const first = this.choices()[0];
      if (first) this.selected.set(first.ctidTraderAccountId);
    } catch {
      this.linked.set(null);
    }
  }

  protected label(account: LinkedBrokerAccount | FundingBroker): string {
    const t = this.i18n.messages().funding.broker;
    return brokerLabel(account, t.live, t.demo);
  }

  protected syncedAt(broker: FundingBroker): string {
    const t = this.i18n.messages().funding.broker;
    if (!broker.syncedAt) return t.neverSynced;
    return t.syncedAt(this.datePipe.transform(broker.syncedAt, 'd MMM y, HH:mm') ?? '');
  }

  /** The last sync's failure in words; never cTrader's own text (Cris, #153). */
  protected lastError(broker: FundingBroker): string {
    return this.i18n.messages().funding.broker.lastErrors[storedBrokerError(broker.error ?? '')];
  }

  private fail(error: unknown): void {
    const kind: BrokerErrorKind = brokerErrorKind(error);
    this.notice.set({ kind: 'error', text: this.i18n.messages().funding.broker.errors[kind] });
  }

  /** The page's location (a method so specs can stand in for it). */
  location(): Pick<Location, 'origin' | 'pathname' | 'assign'> {
    return this.document.location;
  }

  /** Sends the user to cTrader to grant read-only access; they come back to the callback page. */
  async connect(): Promise<void> {
    if (this.busy()) return;
    this.busy.set('connect');
    this.notice.set(null);
    try {
      const location = this.location();
      const url = await this.links.start(location.origin + BROKER_CALLBACK_PATH);
      sessionStorage.setItem(BROKER_RETURN_KEY, location.pathname);
      location.assign(url);
    } catch (error) {
      this.fail(error);
      this.busy.set(null);
    }
  }

  async attach(): Promise<void> {
    const ctid = this.selected();
    if (this.busy() || ctid === null) return;
    // cTrader becomes the source: what was typed by hand is replaced (Cris, 2026-12-08).
    const t = this.i18n.messages().funding.broker;
    const typed = Object.keys(this.account().days ?? {}).length > 0;
    if (
      typed &&
      !(await this.confirm().ask({
        title: t.replaceTitle,
        message: t.replaceConfirm,
        confirm: t.replaceOk,
        icon: 'restart',
      }))
    ) {
      return;
    }
    this.busy.set('attach');
    this.notice.set(null);
    try {
      const broker = await this.links.attach(this.account().id, ctid, this.zones.zone());
      this.answered.set(broker);
      this.notice.set({ kind: 'ok', text: this.i18n.messages().funding.broker.synced });
      this.changed.emit();
    } catch (error) {
      this.fail(error);
      // The account may be attached even if the first sync failed.
      this.changed.emit();
    } finally {
      this.busy.set(null);
    }
  }

  async sync(): Promise<void> {
    if (this.busy()) return;
    this.busy.set('sync');
    this.notice.set(null);
    try {
      this.answered.set(await this.links.sync(this.account().id));
      this.notice.set({ kind: 'ok', text: this.i18n.messages().funding.broker.synced });
      this.changed.emit();
    } catch (error) {
      // Synced a moment ago (by hand, on opening or when a trade closed): nothing to do.
      if ((error as { code?: string } | null)?.code === 'functions/resource-exhausted') {
        this.snack.set(this.i18n.messages().funding.broker.allSynced);
        return;
      }
      const kind = syncFailure(error);
      const broker = this.broker();
      // The server saved why on the account: show it there once instead of a second message.
      if (kind && broker) this.answered.set({ ...broker, error: kind });
      else this.fail(error);
    } finally {
      this.busy.set(null);
    }
  }

  async detach(): Promise<void> {
    if (this.busy()) return;
    const t = this.i18n.messages().funding.broker;
    const ok = await this.confirm().ask({
      title: t.detachTitle,
      message: t.detachConfirm,
      confirm: t.detach,
      tone: 'danger',
      icon: 'exit',
    });
    if (!ok) return;
    this.busy.set('detach');
    this.notice.set(null);
    try {
      await this.links.detach(this.account().id);
      this.answered.set(null);
      this.changed.emit();
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(null);
    }
  }

  async unlink(): Promise<void> {
    if (this.busy()) return;
    const t = this.i18n.messages().funding.broker;
    const ok = await this.confirm().ask({
      title: t.unlinkTitle,
      message: t.unlinkConfirm,
      confirm: t.unlinkOk,
      tone: 'danger',
      icon: 'shield',
    });
    if (!ok) return;
    this.busy.set('unlink');
    this.notice.set(null);
    try {
      await this.links.unlink();
      this.answered.set(null);
      this.linked.set(null);
      this.changed.emit();
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(null);
    }
  }
}
