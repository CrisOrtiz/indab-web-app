import { Component, ElementRef, computed, inject, output, signal, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount, MAX_FUNDING_SHARES, MentorChoice } from '../../core/models/funding';
import { closeDialog, openDialog } from './funding-format';
import { FundingService } from './funding.service';

/**
 * Dialog where the owner picks which mentors and admins see a funded account (Cris,
 * 2026-12-07): nobody on staff sees it unless picked here. The list comes from the
 * `fundingMentors` function, the owner's own mentors first.
 */
@Component({
  selector: 'app-share-dialog',
  templateUrl: './share-dialog.html',
  styleUrl: './share-dialog.scss',
})
export class ShareDialog {
  protected readonly i18n = inject(I18n);
  private readonly funding = inject(FundingService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** Emits who the account is now shared with. */
  readonly saved = output<Pick<MentorChoice, 'uid' | 'name'>[]>();

  protected readonly max = MAX_FUNDING_SHARES;
  protected readonly account = signal<FundingAccount | null>(null);
  protected readonly choices = signal<MentorChoice[] | null>(null);
  protected readonly loadFailed = signal(false);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  protected readonly full = computed(() => this.picked().size >= MAX_FUNDING_SHARES);

  open(account: FundingAccount): void {
    this.account.set(account);
    this.picked.set(new Set(account.sharedWith ?? []));
    this.failed.set(false);
    openDialog(this.dialog().nativeElement);
    if (!this.choices()) void this.load();
  }

  close(): void {
    closeDialog(this.dialog().nativeElement);
  }

  protected async load(): Promise<void> {
    this.loadFailed.set(false);
    try {
      this.choices.set(await this.funding.mentorChoices());
    } catch {
      this.loadFailed.set(true);
    }
  }

  protected toggle(uid: string, on: boolean): void {
    const next = new Set(this.picked());
    if (on && next.size < MAX_FUNDING_SHARES) next.add(uid);
    else next.delete(uid);
    this.picked.set(next);
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement && !this.busy()) this.close();
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const account = this.account();
    if (!account || this.busy()) return;
    const known = new Map((this.choices() ?? []).map((c) => [c.uid, c.name]));
    // Someone picked before who is no longer on staff keeps the name saved then.
    const people = [...this.picked()].map((uid) => ({
      uid,
      name: known.get(uid) ?? account.sharedNames?.[uid] ?? '',
    }));
    this.busy.set(true);
    this.failed.set(false);
    try {
      await this.funding.share(account.id, people);
      this.close();
      this.saved.emit(people);
    } catch {
      this.failed.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
