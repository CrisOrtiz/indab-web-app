import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { Icon } from '../../shared/icon/icon';
import { ShareImage, TradeShareService } from './trade-share.service';

/**
 * The picture of a closed trade before it goes out (Cris, 2026-12-22): it shows the picture as it
 * is made, then a Share button (the phone's share sheet, which Safari only opens from a tap) and
 * a Download button.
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
      <div class="picture" [attr.aria-busy]="image() === null && !failed()">
        @if (image(); as img) {
          <img [src]="img.url" [alt]="img.title" data-testid="trade-share-image" />
        } @else if (failed()) {
          <p class="muted" role="alert">{{ t.failed }}</p>
        } @else {
          <p class="muted">{{ t.preparing }}</p>
        }
      </div>
      <p class="muted small">{{ t.privacy }}</p>
      <div class="actions">
        <button type="button" class="btn btn-outline" (click)="close()">{{ t.close }}</button>
        @if (image(); as img) {
          <button
            type="button"
            class="btn btn-outline"
            data-testid="trade-share-download"
            (click)="download(img)"
          >
            <app-icon name="download" />
            {{ t.download }}
          </button>
          @if (canShare()) {
            <button type="button" class="btn" data-testid="trade-share-send" (click)="send(img)">
              <app-icon name="share" />
              {{ t.share }}
            </button>
          }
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

  protected readonly image = signal<ShareImage | null>(null);
  protected readonly failed = signal(false);
  protected readonly canShare = signal(false);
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
    try {
      const image = await making;
      if (job !== this.job) {
        this.shares.release(image);
        return;
      }
      this.canShare.set(this.shares.canShare(image));
      this.image.set(image);
    } catch {
      if (job === this.job) this.failed.set(true);
    }
  }

  protected async send(image: ShareImage): Promise<void> {
    await this.shares.share(image);
  }

  protected download(image: ShareImage): void {
    this.shares.download(image);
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
    this.reset();
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  private reset(): void {
    this.shares.release(this.image());
    this.image.set(null);
    this.failed.set(false);
    this.canShare.set(false);
  }
}
