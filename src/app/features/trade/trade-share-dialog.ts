import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { Icon } from '../../shared/icon/icon';
import { SHARE_MODES, ShareMode } from './trade-share';
import { ShareImage, TradeShareService } from './trade-share.service';

/**
 * The picture of a closed trade before it goes out (Cris, 2026-12-22): it shows the picture as it
 * is made, lets the user show money as the amount, a share of the balance or both (2026-12-28),
 * and sends it with the phone's share sheet, which Safari only opens from a tap. Where the browser
 * has no share sheet, Share downloads the picture (the Download button went, 2026-12-28: the
 * sheet already offers saving it).
 */
@Component({
  selector: 'app-trade-share-dialog',
  imports: [Icon],
  template: `
    @let t = i18n.messages().trade.share;
    <dialog
      #dialog
      class="share"
      aria-labelledby="trade-share-title"
      data-testid="trade-share-dialog"
      (close)="closed()"
      (click)="backdropClick($event)"
    >
      <h2 id="trade-share-title">{{ t.title }}</h2>
      <div class="modes" role="group" [attr.aria-label]="t.show">
        <span class="muted small">{{ t.show }}</span>
        @for (m of modes; track m) {
          <button
            type="button"
            class="mode"
            [class.selected]="mode() === m"
            [attr.aria-pressed]="mode() === m"
            [attr.data-testid]="'trade-share-mode-' + m"
            [disabled]="image() === null || busy() || (m !== 'money' && !hasBalance())"
            (click)="pick(m)"
          >
            {{ t.modes[m] }}
          </button>
        }
      </div>
      @if (image() && !hasBalance()) {
        <p class="muted small">{{ t.noBalance }}</p>
      }
      <div class="picture" [attr.aria-busy]="image() === null && !failed()">
        @if (image(); as img) {
          <img [src]="img.url" [alt]="img.title" data-testid="trade-share-image" />
        } @else if (failed()) {
          <p class="muted" role="alert">{{ t.failed }}</p>
        } @else {
          <p class="muted">{{ t.preparing }}</p>
        }
      </div>
      <p class="muted small">{{ mode() === 'both' ? t.privacyBoth : t.privacy }}</p>
      <div class="actions">
        <button type="button" class="btn btn-outline" (click)="close()">{{ t.close }}</button>
        @if (image(); as img) {
          <button
            type="button"
            class="btn"
            data-testid="trade-share-send"
            [disabled]="busy()"
            (click)="send(img)"
          >
            <app-icon name="share" />
            {{ t.share }}
          </button>
        }
      </div>
    </dialog>
  `,
  styleUrl: './trade-share-dialog.scss',
})
export class TradeShareDialog {
  protected readonly i18n = inject(I18n);
  private readonly shares = inject(TradeShareService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly modes = SHARE_MODES;
  protected readonly image = signal<ShareImage | null>(null);
  protected readonly failed = signal(false);
  /** A redraw in another mode is running. */
  protected readonly busy = signal(false);
  protected readonly mode = computed<ShareMode>(() => this.image()?.card.mode ?? 'money');
  protected readonly hasBalance = computed(() => (this.image()?.card.balance ?? 0) > 0);
  /** Counts the pictures asked for, so a late one from an earlier tap is dropped. */
  private job = 0;

  /** Opens the dialog at once and shows the picture when `making` gives it. */
  async open(making: Promise<ShareImage>): Promise<void> {
    const job = ++this.job;
    this.reset();
    const dialog = this.dialog().nativeElement;
    if (dialog.showModal) {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    await this.show(job, making);
  }

  /** Draws the picture again with money shown as `mode`, and keeps the pick for next time. */
  protected async pick(mode: ShareMode): Promise<void> {
    const image = this.image();
    if (!image || image.card.mode === mode) return;
    this.shares.saveMode(mode);
    this.busy.set(true);
    await this.show(this.job, this.shares.redraw(image, mode));
    this.busy.set(false);
  }

  protected async send(image: ShareImage): Promise<void> {
    await this.shares.share(image);
  }

  protected close(): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.close) dialog.close();
    else dialog.removeAttribute('open');
    this.closed();
  }

  /** Escape or the close button: the picture is let go. */
  protected closed(): void {
    this.job++;
    this.busy.set(false);
    this.reset();
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  private async show(job: number, making: Promise<ShareImage>): Promise<void> {
    try {
      const image = await making;
      if (job !== this.job) {
        this.shares.release(image);
        return;
      }
      this.shares.release(this.image());
      this.image.set(image);
    } catch {
      if (job === this.job && this.image() === null) this.failed.set(true);
    }
  }

  private reset(): void {
    this.shares.release(this.image());
    this.image.set(null);
    this.failed.set(false);
  }
}
