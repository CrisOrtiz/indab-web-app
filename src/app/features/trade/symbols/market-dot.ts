import { Component, computed, inject, input } from '@angular/core';
import { TradeMarketStatus } from '../../../core/models/broker-trading';
import { I18n } from '../../../core/i18n/i18n.service';

/** "1 h 20 min", "3 d 4 h", "12 min": how long until `at`, rounded to the minute. */
export function waitText(at: number, now: number): { d: number; h: number; m: number } {
  const minutes = Math.max(1, Math.round((at - now) / 60_000));
  return { d: Math.floor(minutes / 1440), h: Math.floor((minutes % 1440) / 60), m: minutes % 60 };
}

/**
 * The market status dot by the symbol, like TradingView's: green open, red closed, orange close
 * only, grey disabled or unknown. Its label says when that changes. `now` comes from the page's
 * polling, so the text stays fresh without timers of its own.
 */
@Component({
  selector: 'app-market-dot',
  template: `
    <span class="dot" aria-hidden="true"></span>
    <span class="label">{{ label() }}</span>
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.8rem;
      color: var(--color-muted, #777);
      white-space: nowrap;
    }

    .dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #9e9e9e;
    }

    :host(.open) .dot {
      position: relative;
      background: #22ab94;
      box-shadow: 0 0 0 3px rgb(34 171 148 / 25%);
    }

    /* Open market: a sonar ring pulses out of the dot (Cris, 2026-12-10). */
    :host(.open) .dot::after {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: 50%;
      background: #22ab94;
      animation: sonar 1.8s ease-out infinite;
    }

    @keyframes sonar {
      from {
        transform: scale(1);
        opacity: 0.7;
      }
      to {
        transform: scale(3.2);
        opacity: 0;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      :host(.open) .dot::after {
        animation: none;
        opacity: 0;
      }
    }

    :host(.closed) .dot {
      background: #f23645;
    }

    :host(.closeOnly) .dot {
      background: #ff9800;
    }
  `,
  host: {
    role: 'status',
    '[class]': 'status()?.state ?? "unknown"',
    '[attr.title]': 'label()',
    '[attr.data-testid]': '"market-status"',
  },
})
export class MarketDot {
  private readonly i18n = inject(I18n);
  readonly status = input<TradeMarketStatus | null>(null);
  readonly now = input(Date.now());

  protected readonly label = computed(() => {
    const t = this.i18n.messages().trade.market;
    const s = this.status();
    if (!s) return t.unknown;
    const wait = s.changeAt ? t.wait(waitText(s.changeAt, this.now())) : null;
    switch (s.state) {
      case 'open':
        return wait ? t.openUntil(wait) : t.open;
      case 'closed':
        return s.holiday ? t.holiday : wait ? t.closedUntil(wait) : t.closed;
      case 'closeOnly':
        return t.closeOnly;
      default:
        return t.disabled;
    }
  });
}
