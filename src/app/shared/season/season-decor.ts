import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { SeasonService } from '../../core/season/season.service';
import { garlandTile, seasonArt } from './season-art';

let garlands = 0;

/**
 * The season's garland under a page header (Fondeos): bulbs, pennants or the date's pieces on a
 * thin wire, repeated across the width. Decoration only: hidden from screen readers, never over
 * data, still with reduced motion.
 */
@Component({
  selector: 'app-season-garland',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (tile(); as t) {
      <svg class="garland" aria-hidden="true" data-testid="season-garland">
        <defs>
          <pattern
            [attr.id]="id"
            [attr.width]="t.width"
            height="26"
            patternUnits="userSpaceOnUse"
            [innerHTML]="t.svg"
          ></pattern>
        </defs>
        <rect width="100%" height="26" [attr.fill]="'url(#' + id + ')'" />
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
      height: 26px;
      margin: 4px 0 8px;
      animation: twinkle 2.4s ease-in-out infinite alternate;
    }

    @keyframes twinkle {
      from {
        opacity: 0.75;
      }
      to {
        opacity: 1;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .garland {
        animation: none;
      }
    }
  `,
})
export class SeasonGarland {
  private readonly season = inject(SeasonService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly id = `season-garland-${++garlands}`;
  protected readonly tile = computed(() => {
    const keys = this.season.seasons();
    if (!keys.length) {
      return null;
    }
    const { width, svg } = garlandTile(seasonArt(keys));
    // Our own constant drawings (season-art.ts), never user text.
    return { width, svg: this.sanitizer.bypassSecurityTrustHtml(svg) };
  });
}
