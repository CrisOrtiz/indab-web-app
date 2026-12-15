import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../../core/i18n/i18n.service';
import { AppInstall } from '../../core/pwa/app-install.service';
import { APP_VERSION } from '../../core/version/version';
import { Icon } from '../icon/icon';

/**
 * Copyright and developer credit, at the bottom of every page, plus "Install app" where the
 * browser can install the site (visitors have no account menu, which also offers it), the
 * link to the legal texts, and the app's version, which opens "What's new".
 */
@Component({
  selector: 'app-footer',
  imports: [Icon, RouterLink],
  template: `
    @let t = i18n.messages().footer;
    <footer class="container">
      <span>{{ t.rights(year) }}</span>
      @if (install.available()) {
        <button type="button" class="install" (click)="install.install()">
          <app-icon name="download" [size]="14" />{{ i18n.messages().pwa.install }}
        </button>
      }
      <span>
        {{ t.builtBy }}
        <a href="https://crisortiz.github.io" target="_blank" rel="noopener">crisortizdev</a>
        ·
        <a routerLink="/legal">{{ t.legal }}</a>
        ·
        <a class="version" routerLink="/changelog" [title]="t.whatsNew">v{{ version }}</a>
      </span>
    </footer>
  `,
  styleUrl: './footer.scss',
})
export class Footer {
  protected readonly i18n = inject(I18n);
  protected readonly install = inject(AppInstall);
  protected readonly year = new Date().getFullYear();
  protected readonly version = APP_VERSION;
}
