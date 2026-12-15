import { Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { AppInstall } from '../../core/pwa/app-install.service';
import { Icon } from '../icon/icon';

/**
 * iPhone and iPad have no install prompt: this sheet explains Share > Add to Home Screen, with a
 * bouncing arrow at the browser's Share button (`AppInstall.spot`). Safari on a Mac has none
 * either: there it explains File > Add to Dock, centered and without the arrow (the menu bar is
 * outside the page).
 */
@Component({
  selector: 'app-install-help',
  imports: [Icon],
  host: { '(document:keydown.escape)': 'install.closeHelp()' },
  template: `
    @if (install.helpOpen()) {
      @let t = i18n.messages().pwa;
      @let spot = install.spot();
      @let mac = install.mac();
      <div class="backdrop" (click)="install.closeHelp()"></div>
      @if (!mac) {
        <div class="pointer" [class]="spot" aria-hidden="true">
          <span>{{ t.arrowHint }}</span>
          <app-icon name="arrowDown" [size]="34" />
        </div>
      }
      <div
        class="dialog"
        [class.raised]="!mac && spot !== 'top-right'"
        [class.desktop]="mac"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-help-title"
        tabindex="-1"
        #dialog
      >
        <div class="head">
          <img src="icon-192.png" alt="" width="48" height="48" />
          <div>
            <h2 id="install-help-title">{{ t.iosTitle }}</h2>
            <p>{{ mac ? t.macIntro : t.iosIntro }}</p>
          </div>
        </div>
        @if (mac) {
          <ol>
            <li>
              <span class="num">1</span>
              <app-icon name="monitor" [size]="22" />
              <span>{{ t.macStepFile }}</span>
            </li>
            <li>
              <span class="num">2</span>
              <app-icon name="addSquare" [size]="22" />
              <span>{{ t.macStepDock }}</span>
            </li>
            <li>
              <span class="num">3</span>
              <app-icon name="check" [size]="22" />
              <span>{{ t.macStepConfirm }}</span>
            </li>
            <li>
              <span class="num">4</span>
              <app-icon name="bell" [size]="22" />
              <span>{{ t.macStepNotify }}</span>
            </li>
          </ol>
        } @else {
          <ol>
            <li>
              <span class="num">1</span>
              <app-icon [name]="spot === 'bottom-left' ? 'menuLines' : 'share'" [size]="22" />
              <span>{{ t.iosStepShare[spot] }}</span>
            </li>
            <li>
              <span class="num">2</span>
              <app-icon name="addSquare" [size]="22" />
              <span>{{ t.iosStepAdd }}</span>
            </li>
            <li>
              <span class="num">3</span>
              <app-icon name="check" [size]="22" />
              <span>{{ t.iosStepConfirm }}</span>
            </li>
            <li>
              <span class="num">4</span>
              <app-icon name="bell" [size]="22" />
              <span>{{ t.iosStepNotify }}</span>
            </li>
          </ol>
        }
        <button type="button" class="btn" (click)="install.closeHelp()">{{ t.gotIt }}</button>
      </div>
    }
  `,
  styleUrl: './install-help.scss',
})
export class InstallHelp {
  protected readonly i18n = inject(I18n);
  protected readonly install = inject(AppInstall);
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');

  constructor() {
    // Screen readers start on the dialog.
    effect(() => this.dialog()?.nativeElement.focus());
  }
}
