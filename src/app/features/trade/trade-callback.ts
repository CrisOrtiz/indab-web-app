import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { I18n } from '../../core/i18n/i18n.service';
import { TradeKeeper } from '../../core/trade-keeper/trade-keeper';
import { TradeService, tradeErrorCode } from './trade.service';

/**
 * Where cTrader sends the user back after they grant (or refuse) trading access: hands the code
 * to the server, then opens the trading page.
 */
@Component({
  selector: 'app-trade-callback',
  imports: [RouterLink],
  template: `
    @let t = i18n.messages().trade;
    <section class="container callback">
      @if (error(); as message) {
        <p class="message error" role="alert">{{ message }}</p>
        <a class="btn" routerLink="/academy/trade">{{ t.callback.back }}</a>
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
export class TradeCallback {
  protected readonly i18n = inject(I18n);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly trade = inject(TradeService);
  private readonly keeper = inject(TradeKeeper);

  protected readonly error = signal<string | null>(null);

  constructor() {
    void this.finish();
  }

  private async finish(): Promise<void> {
    const t = this.i18n.messages().trade;
    const params = this.route.snapshot.queryParamMap;
    const code = params.get('code');
    const state = params.get('state');
    if (params.get('error') || !code || !state) {
      this.error.set(params.get('error') ? t.callback.denied : t.errors.codes.FAILED);
      return;
    }
    try {
      await this.trade.complete(code, state);
      // A page kept from before the link would show the old accounts.
      this.keeper.drop();
      await this.router.navigateByUrl('/academy/trade', { replaceUrl: true });
    } catch (error) {
      const codes = t.errors.codes as Record<string, string>;
      const c = tradeErrorCode(error);
      this.error.set(codes[c] ?? t.errors.other);
    }
  }
}
