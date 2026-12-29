import { Component, PLATFORM_ID, computed, inject } from '@angular/core';
import { NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { FeatureFlags } from '../../core/features/feature-flags.service';
import { I18n } from '../../core/i18n/i18n.service';
import { Reveal } from '../../shared/reveal/reveal';

type ToolKey = 'funding' | 'trade' | 'bot' | 'calendar';

/**
 * Tools home (`/tools`, "Herramientas" in the header; Cris, 2026-12-07): cards like the academy's,
 * for the tools that are not lessons. The economic calendar is public. The funded accounts card is
 * always listed but locked (no link) until an admin turns the tool on for the user; admins always
 * have it. "Operar" (trading the user's own cTrader account) works the same way. Staff review students' shared accounts from the admin page instead.
 */
@Component({
  selector: 'app-tools',
  imports: [NgTemplateOutlet, RouterLink, Reveal],
  templateUrl: './tools.html',
  styleUrl: './tools.scss',
})
export class Tools {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  private readonly flags = inject(FeatureFlags);

  constructor() {
    // A public, prerendered page: the flags load in the browser once a signed-in user is known.
    if (isPlatformBrowser(inject(PLATFORM_ID))) {
      void this.auth.whenReady().then(() => this.flags.whenReady());
    }
  }

  /** Tools in development (`/superadmin/features`) are left out for who may not see them yet. */
  protected readonly cards = computed(() => {
    const funding = this.auth.isLoggedIn() && this.auth.hasFunding();
    const cards: { key: ToolKey; link: string; locked: boolean }[] = [
      { key: 'funding', link: '/academy/funding', locked: !funding },
      // Trading the user's own cTrader account (Cris, 2026-12-09); same per-user switch idea.
      {
        key: 'trade',
        link: '/academy/trade',
        locked: !(this.auth.isLoggedIn() && this.auth.hasTrading()),
      },
      { key: 'calendar', link: '/calendar', locked: false },
    ];
    // INDAB Bot (Cris, 2026-12-28; 2026-12-29 for whoever the `bot` flag lets in, superadmin only
    // by default): no card at all for the rest, not even a locked one.
    if (this.auth.isLoggedIn() && this.flags.shown('bot')) {
      cards.splice(2, 0, { key: 'bot', link: '/tools/bot', locked: !this.auth.hasTrading() });
    }
    const loggedIn = this.auth.isLoggedIn();
    return cards.filter(
      (card) => card.key === 'calendar' || !loggedIn || this.flags.shown(card.key),
    );
  });
}
