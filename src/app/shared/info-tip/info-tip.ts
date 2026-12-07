import { Component, ElementRef, inject, input, signal } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { Icon } from '../icon/icon';

let nextId = 0;

/**
 * A small "i" next to a label that explains it: shows on hover or focus, and on tap for
 * phones (tap again, tap elsewhere or Escape closes it).
 */
@Component({
  selector: 'app-info-tip',
  imports: [Icon],
  host: {
    '(document:click)': 'outside($event)',
    '(document:keydown.escape)': 'open.set(false)',
  },
  template: `
    <button
      type="button"
      class="tip-button"
      [attr.aria-label]="i18n.messages().infoTip.label"
      [attr.aria-describedby]="id"
      [attr.aria-expanded]="open()"
      (click)="place(); open.set(!open())"
      (mouseenter)="place()"
      (focus)="place()"
    >
      <app-icon name="info" [size]="15" />
    </button>
    <span class="tip" role="tooltip" [id]="id" [class.open]="open()" [style.--shift.px]="shift()">{{
      text()
    }}</span>
  `,
  styleUrl: './info-tip.scss',
})
export class InfoTip {
  protected readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly text = input.required<string>();
  protected readonly open = signal(false);
  /** How far to move the tip sideways so it fits on the screen. */
  protected readonly shift = signal(0);
  protected readonly id = `info-tip-${nextId++}`;

  /** Moves the tip back inside the screen when the "i" sits near an edge. */
  protected place(): void {
    const rect = this.host.nativeElement.getBoundingClientRect?.();
    const screen = globalThis.innerWidth || 0;
    if (!rect || !screen) return;
    const half = Math.min(260, screen * 0.7) / 2;
    const center = rect.left + rect.width / 2;
    const margin = 8;
    let shift = 0;
    if (center - half < margin) shift = margin - (center - half);
    else if (center + half > screen - margin) shift = screen - margin - (center + half);
    this.shift.set(Math.round(shift));
  }

  protected outside(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}
