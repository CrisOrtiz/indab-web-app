import { Component, ElementRef, inject, input, OnDestroy, signal } from '@angular/core';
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
    <span class="tip" role="tooltip" [id]="id" [class.open]="open()">{{ text() }}</span>
  `,
  styleUrl: './info-tip.scss',
})
export class InfoTip implements OnDestroy {
  protected readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly text = input.required<string>();
  protected readonly open = signal(false);
  protected readonly id = `info-tip-${nextId++}`;
  /** While a tip may show, scrolling anything moves it along with its "i". */
  private following = false;
  private readonly follow = () => {
    if (this.shown()) this.place();
    else this.stopFollowing();
  };

  /**
   * Points the tip at the "i", above it (below when there is no room) and inside the screen. The
   * tip is drawn `position: fixed`, so a panel that scrolls (the order ticket) or hides its
   * overflow never cuts it (Cris, 2026-12-10).
   */
  protected place(): void {
    const rect = this.host.nativeElement.getBoundingClientRect?.();
    const screen = globalThis.innerWidth || 0;
    const tip = this.tip();
    if (!rect || !screen || !tip) return;
    const shown = this.shown();
    // The tip's real size once shown; until then the widest it can be.
    const width = (shown && tip.offsetWidth) || Math.min(260, screen * 0.7);
    const height = (shown && tip.offsetHeight) || 60;
    const margin = 8;
    const center = rect.left + rect.width / 2;
    const half = width / 2;
    let shift = 0;
    if (center - half < margin) shift = margin - (center - half);
    else if (center + half > screen - margin) shift = screen - margin - (center + half);
    shift = Math.round(shift);
    const below = rect.top - margin - height < margin;
    const top = below ? rect.bottom + margin : rect.top - margin;
    tip.classList.toggle('below', below);
    tip.style.setProperty('--shift', `${shift}px`);
    tip.style.left = `${Math.round(center)}px`;
    tip.style.top = `${Math.round(top)}px`;
    if (shown) {
      // A transformed ancestor (a card lifting on hover) moves fixed boxes with it: undo that.
      const box = tip.getBoundingClientRect();
      const dx = box.left - (center - box.width / 2 + shift);
      const dy = box.top - (below ? top : top - box.height);
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        tip.style.left = `${Math.round(center - dx)}px`;
        tip.style.top = `${Math.round(top - dy)}px`;
      }
    }
    // Placed again once drawn, with its real size.
    if (!shown) globalThis.requestAnimationFrame?.(() => this.shown() && this.place());
    if (!this.following) {
      this.following = true;
      globalThis.addEventListener?.('scroll', this.follow, { capture: true, passive: true });
      globalThis.addEventListener?.('resize', this.follow, { passive: true });
    }
  }

  private tip(): HTMLElement | null {
    return this.host.nativeElement.querySelector?.('.tip') ?? null;
  }

  private shown(): boolean {
    const tip = this.tip();
    return !!tip && getComputedStyle(tip).display !== 'none';
  }

  private stopFollowing(): void {
    this.following = false;
    globalThis.removeEventListener?.('scroll', this.follow, { capture: true });
    globalThis.removeEventListener?.('resize', this.follow);
  }

  ngOnDestroy(): void {
    this.stopFollowing();
  }

  protected outside(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}
