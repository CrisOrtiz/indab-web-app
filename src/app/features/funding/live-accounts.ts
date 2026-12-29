import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../../core/i18n/i18n.service';
import type { FundingAccount, LiveFunding } from '../../core/models/funding';
import { money, tone } from './funding-format';
import type { FundingStreamStatus } from './funding-stream.service';
import { GoalAccountChange, GoalAccountsMenu } from './goal-accounts-menu';

/** One active account on the live card: followed in real time, or typed by hand. */
export interface LiveAccountRow {
  id: string;
  ownerId: string;
  name: string;
  /** Live from cTrader; null while it has not answered yet or when it can't (manual). */
  live: LiveFunding | null;
  /** Typed by hand (no cTrader): its last close is shown, never live. */
  manual: boolean;
  /** The last close, for manual accounts and while the live one hasn't answered. */
  lastBalance: number;
}

/**
 * Fondeos in real time on the list (Cris, 2026-12-29): the accounts connected to cTrader
 * together right now with their open result, then one row per active account with its balance
 * right now, open result and positions. Manual accounts say they are not live and show their last
 * close; they never count in the live total. The three-dot menu picks which accounts show here
 * (and add up); the rows come already filtered.
 */
@Component({
  selector: 'app-live-accounts',
  imports: [RouterLink, GoalAccountsMenu],
  template: `
    @let t = i18n.messages().funding.now;
    <section class="panel live-accounts" [attr.aria-label]="t.total" data-testid="live-accounts">
      <div class="head">
        <span class="muted">{{ t.total }}</span>
        <span class="end">
          <span class="badge" [class.down]="status() !== 'live'">
            <span class="pulse" aria-hidden="true"></span>
            {{ status() === 'live' ? t.badge : t.reconnecting }}
          </span>
          @if (accounts().length) {
            <app-goal-accounts-menu
              field="inLiveTotal"
              [accounts]="accounts()"
              (changed)="changed.emit($event)"
            />
          }
        </span>
      </div>
      <p class="big">{{ money(sum().equity) }}</p>
      <p class="line">
        <span class="muted">{{ t.open }}</span>
        <span [class]="tone(sum().floating)">{{ money(sum().floating, true) }}</span>
      </p>
      @if (!rows().length) {
        <p class="muted small empty">{{ t.noneShown }}</p>
      }
      <ul>
        @for (r of rows(); track r.id) {
          <li>
            <a [routerLink]="['/academy/funding', r.ownerId, r.id]">
              <span class="name">
                <strong>{{ r.name }}</strong>
                @if (r.manual) {
                  <span class="muted small">{{ t.manual }}</span>
                } @else if (r.live) {
                  <span class="live small">● {{ t.positions(r.live.positions.length) }}</span>
                }
              </span>
              @if (!r.manual && r.live; as l) {
                <span class="figures">
                  <span>{{ money(l.balance + l.floating) }}</span>
                  <small [class]="tone(l.floating)">{{ money(l.floating, true) }}</small>
                </span>
              } @else {
                <span class="figures">
                  <span>{{ money(r.lastBalance) }}</span>
                  <small class="muted">{{ t.lastClose }}</small>
                </span>
              }
            </a>
          </li>
        }
      </ul>
    </section>
  `,
  styleUrl: './live-accounts.scss',
})
export class LiveAccounts {
  protected readonly i18n = inject(I18n);
  readonly rows = input.required<LiveAccountRow[]>();
  readonly status = input<FundingStreamStatus>('live');
  /** Every active account, for the three-dot menu that picks which ones show (Cris, 2026-12-29). */
  readonly accounts = input<FundingAccount[]>([]);
  readonly changed = output<GoalAccountChange>();

  protected readonly money = money;
  protected readonly tone = tone;

  /** Only the accounts live right now count in the total. */
  protected readonly sum = computed(() => {
    let equity = 0;
    let floating = 0;
    for (const r of this.rows()) {
      if (r.manual || !r.live) continue;
      equity += r.live.balance + r.live.floating;
      floating += r.live.floating;
    }
    return { equity: Math.round(equity * 100) / 100, floating: Math.round(floating * 100) / 100 };
  });
}
