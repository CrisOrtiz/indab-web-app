import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { SeasonService } from '../../core/season/season.service';

/**
 * "✦ Feliz 2027" while the New Year theme is on (core/season, Cris 2026-12-29); nothing otherwise.
 * Sits by a page title (Fondeos, Operar); a button that plays the season's animation. Styles: `.season-pill` in styles.scss.
 */
@Component({
  selector: 'app-season-pill',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (season.season()) {
      <!-- Tapping it plays the date's animation, like the header's mark (Cris, 2026-12-29). -->
      <button
        type="button"
        class="season-pill"
        data-testid="season-pill"
        [attr.aria-label]="i18n.messages().season.celebrate(season.greeting())"
        (click)="season.celebrate()"
      >
        <span class="spark season-spark" aria-hidden="true">✦</span>
        {{ season.greeting() }}
      </button>
    }
  `,
  styles: ':host { display: contents; }',
})
export class SeasonPill {
  protected readonly i18n = inject(I18n);
  protected readonly season = inject(SeasonService);
}

let garlands = 0;

/**
 * A thin string of lights under a page header while the New Year theme is on (Fondeos). It is
 * decoration only: hidden from screen readers, never over data, still with reduced motion.
 */
@Component({
  selector: 'app-season-garland',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (season.season()) {
      <!-- A 120 px tile (one sag of wire, a gold and a white bulb) repeated across the width. -->
      <svg class="garland" aria-hidden="true" data-testid="season-garland">
        <defs>
          <pattern [attr.id]="id" width="120" height="18" patternUnits="userSpaceOnUse">
            <path class="wire" d="M0 3Q30 15 60 3T120 3" />
            <g class="bulb gold"><path d="M29 9v1.5" /><ellipse cx="29" cy="13" rx="2.4" ry="3.2" /></g>
            <g class="bulb late"><path d="M90 3v1" /><ellipse cx="90" cy="6.6" rx="2.4" ry="3.2" /></g>
          </pattern>
        </defs>
        <rect width="100%" height="18" [attr.fill]="'url(#' + id + ')'" />
      </svg>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .garland {
      display: block;
      width: 100%;
      height: 18px;
      margin: 4px 0 8px;
    }

    .wire {
      fill: none;
      stroke: var(--color-border);
      stroke-width: 1.5;
    }

    .bulb {
      fill: var(--color-muted);
      stroke: var(--color-border);
      animation: twinkle 2.4s ease-in-out infinite alternate;

      &.gold {
        fill: var(--color-season-gold);
      }

      &.late {
        animation-delay: 1.2s;
      }
    }

    @keyframes twinkle {
      from {
        opacity: 0.3;
      }
      to {
        opacity: 1;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .bulb {
        animation: none;
      }
    }
  `,
})
export class SeasonGarland {
  protected readonly season = inject(SeasonService);
  protected readonly id = `season-garland-${++garlands}`;
}
