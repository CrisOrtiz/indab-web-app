import { Component, DestroyRef, ElementRef, computed, effect, inject, signal } from '@angular/core';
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
 *
 * Positions in several symbols (Cris, 2026-12-29): the notice shows how many are open and their
 * total ("4 abiertas · +7.36 USD · Ver"); a tap opens the list by account, one row per symbol
 * with its positions and profit, and each row opens that symbol's chart. The profit never gets
 * cut: the names give way first.
 */
@Component({
  selector: 'app-trade-return',
  imports: [RouterLink, Icon],
  host: { '(document:keydown.escape)': 'listOpen.set(false)' },
  template: `
    @if (shown(); as s) {
      @let t = i18n.messages().trade.kept;
      <div class="space" aria-hidden="true"></div>
      @if (s.rows.length > 1) {
        <div class="trade-return-wrap">
          @if (listOpen()) {
            <div
              class="list"
              id="trade-return-list"
              role="region"
              [attr.aria-label]="t.listLabel"
              data-testid="trade-return-list"
            >
              @if (s.account) {
                <p class="group">{{ s.account }}</p>
              }
              <ul>
                @for (r of s.rows; track r.symbolId) {
                  <li>
                    <a
                      routerLink="/academy/trade"
                      (click)="pick(r.symbolId)"
                      [attr.aria-label]="t.rowLabel(r.name, t.positions(r.count), r.pnl)"
                    >
                      <span class="what">
                        <strong>{{ r.name }}</strong>
                        <span class="muted">· {{ t.positions(r.count) }}</span>
                      </span>
                      <span class="pnl" [class.up]="r.up" [class.down]="r.down">{{ r.pnl }}</span>
                      <app-icon name="chevronRight" [size]="16" />
                    </a>
                  </li>
                }
              </ul>
            </div>
          }
          <button
            type="button"
            class="trade-return"
            aria-controls="trade-return-list"
            [attr.aria-expanded]="listOpen()"
            (click)="listOpen.set(!listOpen())"
            data-testid="trade-return"
          >
            <span class="what">
              <strong>{{ t.open(s.count) }}</strong>
              <span class="muted">·</span>
              <span class="pnl" [class.up]="s.up" [class.down]="s.down">{{ s.pnl }}</span>
            </span>
            <span class="go">
              {{ listOpen() ? t.hide : t.see }}
              <app-icon [name]="listOpen() ? 'chevronDown' : 'chevronUp'" [size]="16" />
            </span>
          </button>
        </div>
      } @else {
        <a
          class="trade-return"
          routerLink="/academy/trade"
          [attr.aria-label]="t.label(s.symbols, t.positions(s.count), s.pnl)"
          data-testid="trade-return"
        >
          <span class="what">
            <strong class="names">{{ s.symbols }}</strong>
            <span class="muted count">· {{ t.positions(s.count) }}</span>
            <span class="muted">·</span>
            <span class="pnl" [class.up]="s.up" [class.down]="s.down">{{ s.pnl }}</span>
          </span>
          <span class="go">
            {{ t.back }}
            <app-icon name="candles" [size]="16" />
          </span>
        </a>
      }
    }
  `,
  styleUrl: './trade-return.scss',
})
export class TradeReturn {
  protected readonly i18n = inject(I18n);
  private readonly keeper = inject(TradeKeeper);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** The list of symbols is open (several symbols only). */
  protected readonly listOpen = signal(false);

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
      account: open.account ?? '',
      rows: (open.bySymbol ?? []).map((r) => ({
        symbolId: r.symbolId,
        name: r.name,
        count: r.count,
        pnl: signedMoney(r.pnl, open.currency),
        up: r.pnl > 0,
        down: r.pnl < 0,
      })),
    };
  });

  constructor() {
    // The list closes when the notice goes (back on Operar, or no positions left) and on a tap
    // anywhere else on the page.
    effect(() => {
      if (!this.shown()) this.listOpen.set(false);
    });
    const outside = (event: Event) => {
      if (!this.listOpen()) return;
      if (!this.host.nativeElement.contains(event.target as Node)) this.listOpen.set(false);
    };
    globalThis.document?.addEventListener('pointerdown', outside);
    inject(DestroyRef).onDestroy(() =>
      globalThis.document?.removeEventListener('pointerdown', outside),
    );
  }

  /** A row of the list: Operar shows that symbol's chart when it comes back. */
  protected pick(symbolId: number): void {
    this.keeper.goTo(symbolId);
    this.listOpen.set(false);
  }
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
