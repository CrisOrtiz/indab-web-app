import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { Icon, IconName } from '../icon/icon';

/** What a confirmation asks. */
export interface ConfirmOptions {
  title: string;
  message: string;
  /** The button that goes ahead. */
  confirm: string;
  /** Defaults to the shared "Cancel". */
  cancel?: string;
  /** Danger paints the button red (deleting, removing access). */
  tone?: 'danger' | 'default';
  icon?: IconName;
}

/**
 * The app's own confirmation dialog, in place of the browser's `confirm()` (Cris, 2026-12-08:
 * "indab-academy.web.app dice…" looked foreign). Put one in a template and await `ask()`:
 * true when the user goes ahead, false when they cancel, press Escape or click outside.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [Icon],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.scss',
})
export class ConfirmDialog {
  protected readonly i18n = inject(I18n);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly options = signal<ConfirmOptions | null>(null);
  private resolve: ((ok: boolean) => void) | null = null;

  ask(options: ConfirmOptions): Promise<boolean> {
    this.settle(false);
    this.options.set(options);
    const dialog = this.dialog().nativeElement;
    if (dialog.showModal) {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    return new Promise((resolve) => (this.resolve = resolve));
  }

  protected answer(ok: boolean): void {
    const dialog = this.dialog().nativeElement;
    if (dialog.close) dialog.close();
    else dialog.removeAttribute('open');
    this.settle(ok);
  }

  /** Escape closes the dialog without an answer: that is a no. */
  protected closed(): void {
    this.settle(false);
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.answer(false);
  }

  private settle(ok: boolean): void {
    const resolve = this.resolve;
    this.resolve = null;
    resolve?.(ok);
  }
}
