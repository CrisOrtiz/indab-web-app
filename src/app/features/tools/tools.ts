import { Component, computed, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { Reveal } from '../../shared/reveal/reveal';

type ToolKey = 'funding' | 'trade' | 'calendar';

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
    return cards;
  });
}
