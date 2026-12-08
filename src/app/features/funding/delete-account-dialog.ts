import { Component, ElementRef, computed, inject, output, signal, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount } from '../../core/models/funding';
import { BrokerLinkService } from './broker-link.service';
import { closeDialog, openDialog } from './funding-format';
import { FundingService } from './funding.service';
import { Icon } from '../../shared/icon/icon';

/** Trimmed, single-spaced and lower-cased, so phone keyboards (auto-capitals) still match. */
export function sameName(typed: string, name: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  return norm(typed) !== '' && norm(typed) === norm(name);
}

/** What deleting a funded account takes with it, to list in the dialog. */
export interface DeleteImpact {
  days: number;
  moves: number;
  investors: number;
  goalLines: number;
  broker: string | null;
  sharedWith: string[];
}

export function deleteImpact(account: FundingAccount): DeleteImpact {
  const days = Object.values(account.days ?? {});
  return {
    days: days.length,
    moves: days.reduce((n, d) => n + (d.moves?.length ?? 0), 0),
    investors: account.sources?.length ?? 0,
    goalLines: account.goalLines?.length ?? 0,
    broker: account.broker ? account.broker.brokerName || 'cTrader' : null,
    sharedWith: (account.sharedWith ?? []).map((uid) => account.sharedNames?.[uid] ?? uid),
  };
}

/**
 * Hardened delete of a funded account (Cris, 2026-12-08: avoid deleting one by mistake). It names
 * the account, lists what is lost and only enables the red button once the owner types the
 * account's name. A cTrader-synced account is detached first so the daily job stops looking for it.
 */
@Component({
  selector: 'app-delete-account-dialog',
  imports: [Icon],
  templateUrl: './delete-account-dialog.html',
  styleUrl: './delete-account-dialog.scss',
})
export class DeleteAccountDialog {
  protected readonly i18n = inject(I18n);
  private readonly funding = inject(FundingService);
  private readonly links = inject(BrokerLinkService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** Emits once the account is gone. */
  readonly deleted = output<void>();

  protected readonly account = signal<FundingAccount | null>(null);
  protected readonly typed = signal('');
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  protected readonly impact = computed(() => {
    const a = this.account();
    return a ? deleteImpact(a) : null;
  });
  protected readonly matches = computed(() => sameName(this.typed(), this.account()?.name ?? ''));

  open(account: FundingAccount): void {
    this.account.set(account);
    this.typed.set('');
    this.failed.set(false);
    this.busy.set(false);
    openDialog(this.dialog().nativeElement);
  }

  close(): void {
    if (this.busy()) return;
    closeDialog(this.dialog().nativeElement);
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  protected async confirm(event: Event): Promise<void> {
    event.preventDefault();
    const a = this.account();
    if (!a || !this.matches() || this.busy()) return;
    this.busy.set(true);
    this.failed.set(false);
    try {
      if (a.broker) {
        // Best effort: if it fails the account is still deleted; the daily sync then skips it.
        await this.links.detach(a.id).catch(() => undefined);
      }
      await this.funding.remove(a.id);
      this.busy.set(false);
      this.close();
      this.deleted.emit();
    } catch {
      this.busy.set(false);
      this.failed.set(true);
    }
  }
}
