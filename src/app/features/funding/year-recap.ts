import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { FundingAccount } from '../../core/models/funding';
import { money, percent } from './funding-format';
import { yearRecap } from './funding-metrics';

/**
 * "Tu 2026" (New Year theme, Cris 2026-12-29): how the account's year closed, from its recorded
 * days. Hidden when the year has too few traded days to say anything. A losing year reads as a
 * fresh start, never as a celebration.
 */
@Component({
  selector: 'app-year-recap',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (recap(); as r) {
      @let t = i18n.messages().season.newYear;
      <section class="recap" [attr.data-tone]="tone()" data-testid="year-recap">
        <div>
          <h2>
            @if (tone() === 'up') {
              <span class="season-spark" aria-hidden="true">✦</span>
            }
            {{ t.yearTitle(r.year) }}
          </h2>
          <p>
            {{
              tone() === 'up' ? t.yearUp(r.year) : tone() === 'down' ? t.yearDown(r.year) : t.yearFlat(r.year)
            }}
          </p>
          <small>{{ t.yearStats(r.monthsMet, r.months, r.daysTraded) }}</small>
        </div>
        <div class="figures">
          <strong>{{ percent(r.pct) }}</strong>
          <small>{{ money(r.pnl, true) }}</small>
        </div>
      </section>
    }
  `,
  styles: `
    .recap {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin: 16px 0;
      padding: 14px 16px;
      border: 1px solid var(--color-border);
      border-left: 3px solid var(--color-season-gold);
      border-radius: 12px;
      background: var(--color-surface);
    }

    h2 {
      margin: 0 0 2px;
      font-size: 1.05rem;
    }

    p {
      margin: 0 0 4px;
    }

    small {
      color: var(--color-muted);
    }

    .figures {
      display: flex;
      flex: none;
      flex-direction: column;
      align-items: flex-end;

      strong {
        font-size: 1.4rem;
      }
    }

    [data-tone='up'] .figures strong {
      color: var(--color-up);
    }

    [data-tone='down'] .figures strong {
      color: var(--color-down);
    }
  `,
})
export class YearRecap {
  protected readonly i18n = inject(I18n);
  protected readonly money = money;
  protected readonly percent = percent;

  readonly account = input.required<FundingAccount>();
  readonly year = input.required<number>();

  protected readonly recap = computed(() => yearRecap(this.account(), this.year()));
  protected readonly tone = computed(() => {
    const pnl = this.recap()?.pnl ?? 0;
    return pnl > 0 ? 'up' : pnl < 0 ? 'down' : 'flat';
  });
}
