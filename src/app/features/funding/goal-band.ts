import { Component, computed, inject, input } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { money } from './funding-format';
import { ProgressRing } from './progress-ring';

/**
 * The black band with this month's goal: a ring, what is left and how much per trading day.
 * A cushion carried from earlier months shows as the ring's muted part, with both parts named.
 * Extra figures go in the content.
 */
@Component({
  selector: 'app-goal-band',
  imports: [ProgressRing],
  template: `
    @let t = i18n.messages().funding.month;
    <app-progress-ring [ratio]="ratio()" [base]="baseRatio()" class="ring">
      <strong class="ring-pct">{{ (Math.min(9.99, ratio()) * 100).toFixed(0) }}%</strong>
      <span class="ring-sub">{{ t.ofGoal }}</span>
    </app-progress-ring>
    <div class="body">
      <p class="eyebrow">{{ eyebrow() }}</p>
      @if (ratio() >= 1) {
        <h2>{{ t.reached }}</h2>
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
      @if (carried() > 0) {
        <p class="carry">
          <span
            ><i class="swatch base"></i>{{ t.fromCushion }} <b>{{ money(carried()) }}</b></span
          >
          <span
            ><i class="swatch month"></i>{{ t.thisMonth }} <b>{{ money(pnl(), true) }}</b></span
          >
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
  protected readonly money = money;
  protected readonly Math = Math;

  readonly ratio = input.required<number>();
  readonly eyebrow = input.required<string>();
  readonly remaining = input.required<number>();
  readonly perDay = input.required<number>();
  readonly daysLeft = input.required<number>();
  /** The cushion from earlier months counted toward the goal (Cris, 2026-12-26), and the goal. */
  readonly carried = input(0);
  readonly goal = input(0);
  /** This month's own result, shown beside the cushion. */
  readonly pnl = input(0);

  /** The cushion's part of the ring. */
  protected readonly baseRatio = computed(() =>
    this.goal() > 0 ? Math.min(this.ratio(), this.carried() / this.goal()) : 0,
  );
}
