import { Component, inject, input } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { SeasonService } from '../../core/season/season.service';
import { money } from './funding-format';
import { ProgressRing } from './progress-ring';

/**
 * The black band with this month's goal: a ring, what is left and how much per trading day.
 * Extra figures go in the content.
 */
@Component({
  selector: 'app-goal-band',
  imports: [ProgressRing],
  template: `
    @let t = i18n.messages().funding.month;
    <app-progress-ring [ratio]="ratio()" class="ring">
      <strong class="ring-pct">{{ (Math.min(9.99, ratio()) * 100).toFixed(0) }}%</strong>
      <span class="ring-sub">{{ t.ofGoal }}</span>
    </app-progress-ring>
    <div class="body">
      <p class="eyebrow">{{ eyebrow() }}</p>
      @if (ratio() >= 1) {
        <h2>
          {{ t.reached }}
          @if (season.season() === 'newYear') {
            <span class="season-spark" aria-hidden="true">✦</span>
          }
        </h2>
        <p class="sub">{{ t.reachedText }}</p>
      } @else {
        <h2>
          {{ t.remaining }} <span class="nowrap">{{ money(remaining()) }}</span>
        </h2>
        <p class="sub">
          @if (daysLeft()) {
            <strong>{{ money(perDay()) }}</strong>
            {{ t.perDay(daysLeft()) }}
          } @else {
            {{ t.noDaysLeft }}
          }
        </p>
      }
      <ng-content />
    </div>
  `,
  styleUrl: './goal-band.scss',
  host: { '[class.reached]': 'ratio() >= 1' },
})
export class GoalBand {
  protected readonly i18n = inject(I18n);
  protected readonly season = inject(SeasonService);
  protected readonly money = money;
  protected readonly Math = Math;

  readonly ratio = input.required<number>();
  readonly eyebrow = input.required<string>();
  readonly remaining = input.required<number>();
  readonly perDay = input.required<number>();
  readonly daysLeft = input.required<number>();
}
