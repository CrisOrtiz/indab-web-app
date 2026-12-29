import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { AppInstall } from '../../core/pwa/app-install.service';
import { Icon, IconName } from '../icon/icon';
import { SeasonService } from '../../core/season/season.service';
import { SEASON_ART } from '../season/season-art';
import { SeasonLights } from '../season/season-lights';
import { DomSanitizer } from '@angular/platform-browser';

/** A link of the drawer: a page (`path`) or a landing section (`fragment`). */
export interface DrawerLink {
  key: string;
  label: string;
  icon: IconName;
  path?: string;
  fragment?: string;
  active: boolean;
}

/**
 * The header's side drawer on phones and tablets (Cris, 2026-12-07): the host is the backdrop and
 * the panel slides in from the left with the header's links. The header renders it only while it
 * is open and closes it on `closed`, navigation and Escape.
 */
@Component({
  selector: 'app-header-drawer',
  imports: [RouterLink, Icon, SeasonLights],
  templateUrl: './header-drawer.html',
  styleUrl: './header-drawer.scss',
  host: { '(click)': 'closed.emit()' },
})
export class HeaderDrawer {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  /** "Use INDAB as an app" at the bottom (Cris, 2026-12-10): hidden once installed. */
  protected readonly install = inject(AppInstall);

  protected readonly season = inject(SeasonService);
  private readonly sanitizer = inject(DomSanitizer);
  /** The season's own piece on the drawer's animation button; our constant art. */
  protected readonly seasonIcon = computed(() => {
    const key = this.season.season();
    return key ? this.sanitizer.bypassSecurityTrustHtml(SEASON_ART[key].celebration.pieces[0]) : '';
  });

  readonly links = input.required<readonly DrawerLink[]>();
  /** The backdrop or the close button was pressed. */
  readonly closed = output<void>();
  /** A link to the landing was followed. */
  readonly home = output<void>();
  /** A landing section's link was followed. */
  readonly section = output<string>();
  /** "Use INDAB as an app" was pressed. */
  readonly installApp = output<void>();

  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');

  constructor() {
    // Focus starts inside, as in any modal dialog.
    afterNextRender(() => this.closeButton().nativeElement.focus());
  }

  /** Plays the season's animation from the button, and closes the drawer to show it. */
  protected celebrate(event: Event): void {
    this.season.celebrate(event.currentTarget as Element);
    this.closed.emit();
  }

  /** Keeps Tab inside the open drawer. */
  protected trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const items = this.panel().nativeElement.querySelectorAll<HTMLElement>('a[href], button');
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
