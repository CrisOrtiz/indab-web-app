import { Component, computed, inject, input } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import type { LiveFunding } from '../../core/models/funding';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { money, tone } from './funding-format';
import type { FundingStreamStatus } from './funding-stream.service';

/**
 * Fondeos in real time, inside an account (Cris, 2026-12-29): the balance right now with the
 * open positions, cTrader's closed balance, the open result and each position with its profit,
 * moving about once a second. What is open never counts as closed.
 */
@Component({
  selector: 'app-live-now',
  imports: [InfoTip],
  template: `
    @let t = i18n.messages().funding.now;
    @let l = live();
    <section class="panel live-now" [attr.aria-label]="t.title" data-testid="live-now">
      <div class="head">
        <span class="muted">{{ t.title }} <app-info-tip [text]="t.tip" /></span>
        <span class="badge" [class.down]="status() !== 'live'">
          <span class="pulse" aria-hidden="true"></span>
          {{ status() === 'live' ? t.badge : t.reconnecting }}
        </span>
      </div>
      <p class="big">{{ money(equity()) }}</p>
      <dl>
        <div>
          <dt>{{ t.closed }}</dt>
          <dd>{{ money(l.balance) }}</dd>
        </div>
        <div>
          <dt>{{ t.open }}</dt>
          <dd [class]="tone(l.floating)">{{ money(l.floating, true) }}</dd>
        </div>
      </dl>
      @if (l.positions.length) {
        <ul class="positions">
          @for (p of l.positions; track p.id) {
            <li>
              <span>
                <strong>{{ p.symbol }}</strong>
                <span class="muted">
                  · {{ p.side === 'sell' ? t.sell : t.buy }} {{ p.lots ? p.lots : '' }}</span
                >
              </span>
              <span [class]="tone(p.pnl)">{{ money(p.pnl, true) }}</span>
            </li>
          }
        </ul>
      } @else {
        <p class="muted none">{{ t.none }}</p>
      }
    </section>
  `,
  styleUrl: './live-now.scss',
})
export class LiveNow {
  protected readonly i18n = inject(I18n);
  readonly live = input.required<LiveFunding>();
  readonly status = input<FundingStreamStatus>('live');

  protected readonly money = money;
  protected readonly tone = tone;
  protected readonly equity = computed(
    () => Math.round((this.live().balance + this.live().floating) * 100) / 100,
  );
}
