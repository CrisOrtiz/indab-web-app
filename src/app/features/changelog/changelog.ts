import { Component, inject } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { APP_VERSION, RELEASES, Release } from '../../core/version/version';

/** "What's new": the app's milestones, newest first (linked from the version in the footer). */
@Component({
  selector: 'app-changelog',
  imports: [LocalDatePipe],
  templateUrl: './changelog.html',
  styleUrl: './changelog.scss',
})
export class Changelog {
  protected readonly i18n = inject(I18n);
  protected readonly appVersion = APP_VERSION;
  protected readonly releases = RELEASES;

  protected summary(release: Release): string {
    const items: Record<string, string> = this.i18n.messages().changelog.items;
    return items[release.version] ?? '';
  }
}
