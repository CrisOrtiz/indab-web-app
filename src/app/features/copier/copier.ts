import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Unsubscribe } from 'firebase/firestore';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import type { TradeAccount } from '../../core/models/broker-trading';
import {
  CLOSE_ALL_WORD,
  COPIER_LIMITS,
  COPIER_MODES,
  type CopierLogEntry,
  type CopierMode,
  type CopierSettings,
  type CopierStatus,
  type CopyAccount,
  DEFAULT_COPIER_SETTINGS,
  LOT_RULE_KINDS,
  type LotRule,
  type LotRuleKind,
  STOPS_MODES,
  type StopsMode,
  engineState,
  entryLots,
  newCopyAccount,
  parseSymbolMap,
  symbolMapText,
} from '../../core/models/copier';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { CursorPages } from '../../shared/pager/cursor-pages';
import { PAGE_SIZES, Pager, storedPageSize } from '../../shared/pager/pager';
import { TradeService } from '../trade/trade.service';
import { type CopierLogCursor, CopierService } from './copier.service';

type Notice = { kind: 'ok' | 'error'; text: string };

/** The account being edited, with the form's raw fields. */
interface AccountDraft {
  account: CopyAccount;
  isNew: boolean;
  label: string;
  active: boolean;
  ruleKind: LotRuleKind;
  ruleValue: number;
  maxLots: number;
  maxPositions: number;
  dailyLossPercent: number;
  rulesOk: boolean;
  symbols: string;
}

const RULE_DEFAULTS: Record<LotRuleKind, number> = {
  balance: 0,
  multiplier: 1,
  fixed: 0.01,
  risk: 0.5,
};

const ruleValue = (rule: LotRule): number =>
  rule.kind === 'multiplier'
    ? rule.factor
    : rule.kind === 'fixed'
      ? rule.lots
      : rule.kind === 'risk'
        ? rule.percent
        : 0;

/**
 * `/tools/bot`, the INDAB Bot (Cris, 2026-12-28; 2026-12-29 one bot per person the `bot` flag
 * lets in): copies the trades of one of the person's Operar accounts into their other accounts. Settings, copy
 * accounts, panic buttons and the audit log. The always-on server does the copying; this page
 * only writes what it should do (firestore.rules let only the owner, if the flag lets them in).
 */
@Component({
  selector: 'app-copier',
  imports: [ConfirmDialog, DecimalPipe, LocalDatePipe, Pager, RouterLink],
  templateUrl: './copier.html',
  styleUrls: ['../admin/admin.scss', './copier.scss'],
})
export class Copier {
  private readonly service = inject(CopierService);
  private readonly trade = inject(TradeService);
  protected readonly i18n = inject(I18n);
  private readonly confirmDialog = viewChild.required(ConfirmDialog);

  protected readonly modes = COPIER_MODES;
  protected readonly stopsModes = STOPS_MODES;
  protected readonly ruleKinds = LOT_RULE_KINDS;
  protected readonly limits = COPIER_LIMITS;

  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly notice = signal<Notice | null>(null);
  protected readonly busy = signal(false);

  protected readonly settings = signal<CopierSettings | null>(null);
  protected readonly status = signal<CopierStatus | null>(null);
  protected readonly accounts = signal<CopyAccount[]>([]);
  /** The person's Operar accounts; null until known, 'none' when Operar is not connected. */
  protected readonly available = signal<TradeAccount[] | 'none' | null>(null);
  private readonly now = signal(Date.now());

  // Settings form.
  protected readonly mode = signal<CopierMode>(DEFAULT_COPIER_SETTINGS.mode);
  protected readonly master = signal<number | null>(null);
  protected readonly stops = signal<StopsMode>(DEFAULT_COPIER_SETTINGS.stops);
  protected readonly delay = signal(DEFAULT_COPIER_SETTINGS.maxEntryDelaySec);

  protected readonly draft = signal<AccountDraft | null>(null);

  protected readonly engine = computed(() => engineState(this.status(), this.now()));
  protected readonly paused = computed(() => this.settings()?.paused ?? false);

  /** Accounts that can still be added: not the master, not already a copy. */
  protected readonly addable = computed(() => {
    const list = this.available();
    if (!Array.isArray(list)) return [];
    const taken = new Set(this.accounts().map((a) => a.accountId));
    return list.filter(
      (a) => a.ctidTraderAccountId !== this.master() && !taken.has(a.ctidTraderAccountId),
    );
  });

  protected readonly settingsChanged = computed(() => {
    const s = this.settings() ?? { ...DEFAULT_COPIER_SETTINGS, ownerUid: '' };
    return (
      s.mode !== this.mode() ||
      s.masterAccountId !== this.master() ||
      s.stops !== this.stops() ||
      s.maxEntryDelaySec !== this.delay()
    );
  });

  protected readonly sizes = PAGE_SIZES;
  protected readonly size = storedPageSize('indab.copierLog.pageSize', 20);
  protected readonly log = new CursorPages<CopierLogEntry, CopierLogCursor>((after) =>
    this.service.logPage(this.size(), after),
  );
  protected readonly logFailed = signal(false);

  constructor() {
    const stops: Unsubscribe[] = [];
    const failed = () => this.failed.set(true);
    stops.push(
      this.service.watchSettings((settings) => {
        this.settings.set(settings);
        const s = settings ?? { ...DEFAULT_COPIER_SETTINGS, ownerUid: '' };
        this.mode.set(s.mode);
        this.master.set(s.masterAccountId);
        this.stops.set(s.stops);
        this.delay.set(s.maxEntryDelaySec);
        this.loaded.set(true);
      }, failed),
      this.service.watchStatus((status) => this.status.set(status), failed),
      this.service.watchAccounts((accounts) => this.accounts.set(accounts), failed),
    );
    const tick = setInterval(() => this.now.set(Date.now()), 15_000);
    inject(DestroyRef).onDestroy(() => {
      for (const stop of stops) stop();
      clearInterval(tick);
    });
    void this.trade
      .accounts()
      .then((list) => this.available.set(list.length ? list : 'none'))
      .catch(() => this.available.set('none'));
    void this.showLog(this.log.first());
  }

  protected accountName(id: number | null): string {
    if (id == null) return '—';
    const list = this.available();
    const known = Array.isArray(list) ? list.find((a) => a.ctidTraderAccountId === id) : undefined;
    return known ? this.optionLabel(known) : String(id);
  }

  protected optionLabel(a: TradeAccount): string {
    const t = this.i18n.messages().copier;
    return `${a.brokerName} · ${a.traderLogin ?? a.ctidTraderAccountId} · ${a.isLive ? t.live : t.demo}`;
  }

  protected copyLabel(id: number | null): string {
    return this.accounts().find((a) => a.accountId === id)?.label ?? this.accountName(id);
  }

  private say(kind: Notice['kind'], text: string): void {
    this.notice.set({ kind, text });
  }

  private async attempt(job: () => Promise<void>, ok: string): Promise<boolean> {
    this.busy.set(true);
    try {
      await job();
      this.say('ok', ok);
      return true;
    } catch {
      this.say('error', this.i18n.messages().copier.saveError);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  protected setDelay(value: string): void {
    const n = Math.round(Number(value));
    this.delay.set(
      Number.isFinite(n)
        ? Math.min(COPIER_LIMITS.maxDelay, Math.max(COPIER_LIMITS.minDelay, n))
        : 30,
    );
  }

  protected pickMaster(value: string): void {
    this.master.set(value ? Number(value) : null);
  }

  protected async saveSettings(): Promise<void> {
    const t = this.i18n.messages().copier;
    if (this.mode() !== 'off' && this.master() == null) {
      this.say('error', t.needsMaster);
      return;
    }
    // Real orders: say so plainly before the first one (the plan's pilot is two weeks in demo).
    if (this.mode() === 'live' && this.settings()?.mode !== 'live') {
      const ok = await this.confirmDialog().ask({
        title: t.liveTitle,
        message: t.liveMessage,
        confirm: t.liveConfirm,
        tone: 'danger',
        icon: 'info',
      });
      if (!ok) return;
    }
    await this.attempt(
      () =>
        this.service.saveSettings({
          mode: this.mode(),
          paused: this.paused(),
          masterAccountId: this.master(),
          stops: this.stops(),
          maxEntryDelaySec: this.delay(),
        }),
      t.saved,
    );
  }

  protected async togglePause(): Promise<void> {
    const t = this.i18n.messages().copier;
    const s = this.settings();
    if (!s) return;
    await this.attempt(
      () => this.service.saveSettings({ ...s, paused: !s.paused }),
      s.paused ? t.resumed : t.pausedNow,
    );
  }

  protected async unlinkAll(): Promise<void> {
    const t = this.i18n.messages().copier;
    const ok = await this.confirmDialog().ask({
      title: t.unlinkTitle,
      message: t.unlinkMessage,
      confirm: t.unlink,
      tone: 'danger',
      icon: 'info',
    });
    if (ok) await this.attempt(() => this.service.command('unlinkAll'), t.commandSent);
  }

  protected async closeAll(): Promise<void> {
    const t = this.i18n.messages().copier;
    const ok = await this.confirmDialog().ask({
      title: t.closeAllTitle,
      message: t.closeAllMessage,
      confirm: t.closeAll,
      tone: 'danger',
      icon: 'info',
      typeWord: CLOSE_ALL_WORD,
    });
    if (ok) await this.attempt(() => this.service.command('closeAll'), t.commandSent);
  }

  // Copy accounts.

  protected startAdd(value: string): void {
    const list = this.available();
    const found = Array.isArray(list)
      ? list.find((a) => a.ctidTraderAccountId === Number(value))
      : undefined;
    if (!found) return;
    const label = `${found.brokerName} ${found.traderLogin ?? found.ctidTraderAccountId}`;
    this.edit(newCopyAccount(found.ctidTraderAccountId, label, found.isLive), true);
  }

  protected edit(account: CopyAccount, isNew = false): void {
    this.draft.set({
      account,
      isNew,
      label: account.label,
      active: account.active,
      ruleKind: account.rule.kind,
      ruleValue: ruleValue(account.rule) || RULE_DEFAULTS[account.rule.kind],
      maxLots: account.maxLots,
      maxPositions: account.maxPositions,
      dailyLossPercent: account.dailyLossPercent,
      rulesOk: account.rulesCheckedAt != null,
      symbols: symbolMapText(account.symbols),
    });
  }

  protected patch(change: Partial<AccountDraft>): void {
    const d = this.draft();
    if (!d) return;
    const next = { ...d, ...change };
    if (change.ruleKind && change.ruleKind !== d.ruleKind) {
      next.ruleValue = RULE_DEFAULTS[change.ruleKind];
    }
    this.draft.set(next);
  }

  protected num(value: string): number {
    const n = Number(String(value).replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }

  /** The draft's problem, if any, as the rules would refuse it. */
  protected readonly draftError = computed(() => {
    const d = this.draft();
    const t = this.i18n.messages().copier;
    if (!d) return null;
    const v = d.ruleValue;
    const L = COPIER_LIMITS;
    if (d.ruleKind === 'multiplier' && !(v > 0 && v <= L.factor)) return t.errors.factor;
    if (d.ruleKind === 'fixed' && !(v > 0 && v <= L.fixedLots)) return t.errors.lots;
    if (d.ruleKind === 'risk' && !(v > 0 && v <= L.riskPercent)) return t.errors.risk;
    if (!(d.maxLots > 0 && d.maxLots <= L.maxLots)) return t.errors.maxLots;
    if (!(
      Number.isInteger(d.maxPositions) &&
      d.maxPositions >= 1 &&
      d.maxPositions <= L.maxPositions
    ))
      return t.errors.maxPositions;
    if (!(d.dailyLossPercent >= 0 && d.dailyLossPercent <= L.dailyLossPercent))
      return t.errors.dailyLoss;
    if (d.active && !d.rulesOk) return t.errors.rulesFirst;
    return null;
  });

  protected async saveDraft(): Promise<void> {
    const d = this.draft();
    const t = this.i18n.messages().copier;
    if (!d || this.draftError()) return;
    const rule: LotRule =
      d.ruleKind === 'multiplier'
        ? { kind: 'multiplier', factor: d.ruleValue }
        : d.ruleKind === 'fixed'
          ? { kind: 'fixed', lots: d.ruleValue }
          : d.ruleKind === 'risk'
            ? { kind: 'risk', percent: d.ruleValue }
            : { kind: 'balance' };
    const account: CopyAccount = {
      ...d.account,
      label: d.label.trim() || d.account.label,
      active: d.active,
      rule,
      maxLots: d.maxLots,
      maxPositions: d.maxPositions,
      dailyLossPercent: d.dailyLossPercent,
      symbols: parseSymbolMap(d.symbols),
    };
    const wasChecked = d.account.rulesCheckedAt != null;
    const saved = await this.attempt(
      () =>
        this.service.saveAccount(account, {
          checkRules: d.rulesOk && !wasChecked,
          clearRules: !d.rulesOk && wasChecked,
        }),
      t.accountSaved,
    );
    if (saved) this.draft.set(null);
  }

  protected async remove(account: CopyAccount): Promise<void> {
    const t = this.i18n.messages().copier;
    const ok = await this.confirmDialog().ask({
      title: t.removeTitle(account.label),
      message: t.removeMessage,
      confirm: t.remove,
      tone: 'danger',
    });
    if (ok) await this.attempt(() => this.service.removeAccount(account.accountId), t.removed);
  }

  protected ruleText(rule: LotRule): string {
    const t = this.i18n.messages().copier.rules;
    switch (rule.kind) {
      case 'multiplier':
        return t.multiplierShort(rule.factor);
      case 'fixed':
        return t.fixedShort(rule.lots);
      case 'risk':
        return t.riskShort(rule.percent);
      default:
        return t.balanceShort;
    }
  }

  protected symbolsOf(account: CopyAccount): string {
    return Object.entries(account.symbols)
      .map(([from, to]) => `${from} → ${to}`)
      .join(', ');
  }

  // Log.

  protected lotsOf = entryLots;

  protected refreshLog(): void {
    void this.showLog(this.log.first());
  }

  protected setSize(size: number): void {
    this.size.set(size);
    void this.showLog(this.log.first());
  }

  protected nextLog(): void {
    void this.showLog(this.log.next());
  }

  protected previousLog(): void {
    void this.showLog(this.log.previous());
  }

  private async showLog(load: Promise<void>): Promise<void> {
    try {
      await load;
      this.logFailed.set(false);
    } catch {
      this.logFailed.set(true);
    }
  }
}
