import { Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { Icon } from '../../shared/icon/icon';
import { closeDialog, openDialog } from './funding-format';

/** Where the pdf.js worker is served from (copied by angular.json from pdfjs-dist). */
export const PDF_WORKER_URL = '/pdfjs/pdf.worker.min.mjs';

/**
 * Shows a PDF before it is downloaded (Cris, 2026-12-07): each page drawn on a canvas with
 * pdf.js, loaded only when a preview is asked for, so it works the same on iPhone, where a PDF
 * in a frame shows only its first page.
 */
@Component({
  selector: 'app-pdf-preview',
  imports: [Icon],
  templateUrl: './pdf-preview.html',
  styleUrl: './pdf-preview.scss',
})
export class PdfPreview {
  protected readonly i18n = inject(I18n);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly pages = viewChild.required<ElementRef<HTMLElement>>('pages');

  /** The user wants the file. */
  readonly download = output<void>();

  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly count = signal(0);
  private run = 0;

  async open(bytes: Uint8Array): Promise<void> {
    const run = ++this.run;
    this.state.set('loading');
    this.count.set(0);
    const host = this.pages().nativeElement;
    host.replaceChildren();
    openDialog(this.dialog().nativeElement);
    try {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
      // pdf.js takes ownership of the buffer it reads, so give it a copy.
      const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      if (run !== this.run) return;
      this.count.set(pdf.numPages);
      const width = Math.max(280, host.clientWidth || 600);
      const ratio = Math.min(2, globalThis.devicePixelRatio || 1);
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        if (run !== this.run) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (width / base.width) * ratio });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.setAttribute('role', 'img');
        canvas.setAttribute(
          'aria-label',
          this.i18n.messages().funding.export.preview.page(n, pdf.numPages),
        );
        host.appendChild(canvas);
        await page.render({ canvas, viewport }).promise;
        if (n === 1) this.state.set('ready');
      }
      this.state.set('ready');
    } catch (error) {
      console.error(error);
      if (run === this.run) this.state.set('failed');
    }
  }

  close(): void {
    this.run++;
    closeDialog(this.dialog().nativeElement);
  }

  protected save(): void {
    this.download.emit();
  }

  protected backdropClick(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }
}
