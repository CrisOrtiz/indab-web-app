import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../../core/i18n/i18n.service';
import { TradeKeeper } from '../../core/trade-keeper/trade-keeper';
import { Icon } from '../icon/icon';

/** Symbols named on the notice; more are counted ("XAUUSD, NAS100 +1"). */
const SHOWN_SYMBOLS = 2;

/**
 * "Volver al gráfico" (Cris, 2026-12-16): while Operar is kept off screen with positions open,
 * a small notice on every other page shows them with their live profit and leads back to the
 * chart in one tap. The space under the page keeps it from covering the last lines.
 */
@Component({
  selector: 'app-trade-return',
  imports: [RouterLink, Icon],
  template: `
    @if (shown(); as s) {
      @let t = i18n.messages().trade.kept;
      <div class="space" aria-hidden="true"></div>
      <a
        class="trade-return"
        routerLink="/academy/trade"
        [attr.aria-label]="t.label(s.symbols, t.positions(s.count), s.pnl)"
        data-testid="trade-return"
      >
        <span class="what">
          <strong>{{ s.symbols }}</strong>
          <span class="muted">· {{ t.positions(s.count) }} ·</span>
          <span class="pnl" [class.up]="s.up" [class.down]="s.down">{{ s.pnl }}</span>
        </span>
        <span class="go">
          {{ t.back }}
          <app-icon name="candles" [size]="16" />
        </span>
      </a>
    }
  `,
  styleUrl: './trade-return.scss',
})
export class TradeReturn {
  protected readonly i18n = inject(I18n);
  private readonly keeper = inject(TradeKeeper);

  protected readonly shown = computed(() => {
    const open = this.keeper.open();
    if (!this.keeper.away() || !open?.count) return null;
    const names = open.symbols.slice(0, SHOWN_SYMBOLS).join(', ');
    const more = open.symbols.length - SHOWN_SYMBOLS;
    return {
      symbols: more > 0 ? `${names} +${more}` : names,
      count: open.count,
      pnl: signedMoney(open.pnl, open.currency),
      up: open.pnl > 0,
      down: open.pnl < 0,
    };
  });
}

/** "+45.20 USD", "-3.10 USD": numbers stay en-US across the app. */
export function signedMoney(value: number, currency: string): string {
  const text = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${sign}${text} ${currency}`.trim();
}
