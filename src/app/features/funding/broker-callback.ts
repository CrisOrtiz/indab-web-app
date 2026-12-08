import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { I18n } from '../../core/i18n/i18n.service';
import {
  BROKER_NEW_ACCOUNT_PATH,
  BROKER_RETURN_KEY,
  BrokerLinkService,
  brokerErrorKind,
} from './broker-link.service';

/** Only paths of the user's own funded accounts are returned to. */
const RETURN_PATH = /^\/academy\/funding\/[A-Za-z0-9]{1,128}\/[A-Za-z0-9]{1,40}$/;

/**
 * Where cTrader sends the user back after they grant (or refuse) read-only access: hands the
 * code to the server, then returns to the funded account that started it, where the panel
 * offers the linked cTrader accounts, or to the new-account form when that started it.
 */
@Component({
  selector: 'app-broker-callback',
  imports: [RouterLink],
  template: `
    @let t = i18n.messages().funding.broker;
    <section class="container callback">
      @if (error(); as e) {
        <p class="message" role="alert">{{ t.errors[e] }}</p>
        <a class="btn" [routerLink]="back">{{ t.callback.back }}</a>
      } @else {
        <p class="muted" role="status">{{ t.callback.working }}</p>
      }
    </section>
  `,
  styles: `
    .callback {
      display: grid;
      justify-items: start;
      gap: 16px;
      padding-block: 48px;
    }
    .muted {
      color: var(--color-muted);
    }
  `,
})
export class BrokerCallback {
  protected readonly i18n = inject(I18n);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly links = inject(BrokerLinkService);

  protected readonly error = signal<
    'denied' | 'tooSoon' | 'expired' | 'unavailable' | 'failed' | null
  >(null);
  protected readonly back = this.returnPath();

  constructor() {
    void this.finish();
  }

  private returnPath(): string {
    const saved = sessionStorage.getItem(BROKER_RETURN_KEY) ?? '';
    return RETURN_PATH.test(saved) || saved === BROKER_NEW_ACCOUNT_PATH
      ? saved
      : '/academy/funding';
  }

  private async finish(): Promise<void> {
    const params = this.route.snapshot.queryParamMap;
    const code = params.get('code');
    const state = params.get('state');
    if (params.get('error') || !code || !state) {
      this.error.set(params.get('error') ? 'denied' : 'failed');
      return;
    }
    try {
      await this.links.complete(code, state);
      sessionStorage.removeItem(BROKER_RETURN_KEY);
      // The new-account form opens again on its own; an account page scrolls to its panel.
      const target = this.back === BROKER_NEW_ACCOUNT_PATH ? this.back : `${this.back}#broker`;
      await this.router.navigateByUrl(target, { replaceUrl: true });
    } catch (error) {
      this.error.set(brokerErrorKind(error));
    }
  }
}
