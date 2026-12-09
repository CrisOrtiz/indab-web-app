import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { Reveal } from '../../shared/reveal/reveal';
import { ServerCheck } from './server-check/server-check';

type AdminCard =
  | 'mentor'
  | 'users'
  | 'students'
  | 'mentorships'
  | 'material'
  | 'exams'
  | 'evaluations'
  | 'practice'
  | 'news'
  | 'funding'
  | 'reviews'
  | 'tradeLog';

// Admin home: a card per tool, each opening its own page.
@Component({
  selector: 'app-admin',
  imports: [NgTemplateOutlet, Reveal, RouterLink, ServerCheck],
  templateUrl: './admin.html',
  styleUrl: './admin-home.scss',
})
export class Admin {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);

  /**
   * A card per admin tool, the mentor dashboard first. Trainers get the users page as
   * "Estudiantes" (only students, access and mentorships, no roles) and no reviews card. The
   * funded accounts card opens the funding page on the tab of accounts shared with this person.
   */
  protected readonly cards = computed<
    { key: AdminCard; link: string; art?: AdminCard; query?: Record<string, string> }[]
  >(() => [
    { key: 'mentor', link: '/admin/mentor' },
    this.auth.isAdmin()
      ? { key: 'users', link: '/admin/users' }
      : { key: 'students', link: '/admin/users', art: 'users' },
    { key: 'mentorships', link: '/admin/mentorships' },
    { key: 'material', link: '/admin/material' },
    { key: 'exams', link: '/admin/forms' },
    { key: 'evaluations', link: '/admin/evaluations' },
    { key: 'practice', link: '/admin/practice' },
    { key: 'news', link: '/admin/news' },
    { key: 'funding', link: '/academy/funding', query: { tab: 'students' } },
    ...(this.auth.isAdmin() ? [{ key: 'reviews' as const, link: '/admin/reviews' }] : []),
    // The order log is for the superadmin only (Cris, 2026-12-09).
    ...(this.auth.isSuperAdmin() ? [{ key: 'tradeLog' as const, link: '/admin/trade-log' }] : []),
  ]);
}
