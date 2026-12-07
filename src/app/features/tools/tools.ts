import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { Reveal } from '../../shared/reveal/reveal';

type ToolKey = 'funding' | 'calendar';

/**
 * Tools home (`/tools`, "Herramientas" in the header; Cris, 2026-12-07): cards like the academy's,
 * for the tools that are not lessons. The economic calendar is public; funded accounts only show
 * to users an admin turned them on for, admins and trainers (as `fundingGuard` lets them in).
 */
@Component({
  selector: 'app-tools',
  imports: [RouterLink, Reveal],
  templateUrl: './tools.html',
  styleUrl: './tools.scss',
})
export class Tools {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);

  protected readonly cards = computed(() => {
    const cards: { key: ToolKey; link: string }[] = [];
    if (this.auth.isLoggedIn() && (this.auth.hasFunding() || this.auth.isStaff())) {
      cards.push({ key: 'funding', link: '/academy/funding' });
    }
    cards.push({ key: 'calendar', link: '/calendar' });
    return cards;
  });
}
