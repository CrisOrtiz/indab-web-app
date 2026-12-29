import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  PLATFORM_ID,
  ViewEncapsulation,
  computed,
  inject,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { SeasonKey } from '../../core/season/season';
import { SeasonService } from '../../core/season/season.service';
import { SEASON_ART, pieceColors, seasonArt } from './season-art';

/** The bulbs' colors of some dates; the rest take the colors of their pieces. */
const BULBS: Partial<Record<SeasonKey, string[]>> = {
  newYear: ['#f6c453', '#ffffff', '#ffb703'],
  wallStreet: ['#26d07c', '#ff4d4d'],
  christmas: ['#ff3b3b', '#2ee66b', '#ffd23f', '#3fa7ff'],
  halloween: ['#ff8c00', '#a64dff'],
  valentine: ['#ff3b5c', '#ff8fab', '#ffffff'],
  carnival: ['#ff3b8d', '#ffd60a', '#3fa7ff', '#34c759', '#bf5af2'],
  birthday: ['#ff5d8f', '#4cc9f0', '#ffd166', '#80ed99'],
};

/** The string's length in its own units: wide enough for any screen at its biggest size. */
export const LIGHTS_LENGTH = 2400;
const STEP = 30;

/** A flag piece of season-art (on a pole) as a small hanging flag without the pole. */
const hangingFlag = (piece: string) =>
  piece
    .replace(/<path d="M0 0V46"[^>]*\/>/, '')
    .replace('translate(-17 -12)', 'translate(-8 1) scale(.47)');

/** What hangs between the bulbs: the date's pennants, and its flags or pieces. */
export function lightItems(keys: SeasonKey[]): string[] {
  const art = seasonArt(keys);
  const pieces = keys.flatMap((key) => SEASON_ART[key].celebration.pieces);
  const flags = pieces.filter((p) => p.includes('V46'));
  const extras = flags.length
    ? flags.map(hangingFlag)
    : [...new Set(pieces)]
        .slice(0, 4)
        .map((p) => `<g transform="translate(0 11) scale(.5)">${p}</g>`);
  const pennants = art.garland.map((g) => `<g transform="scale(.9)">${g}</g>`);
  return Array.from({ length: Math.max(pennants.length, extras.length) * 2 }, (_, i) =>
    i % 2 ? extras[((i - 1) / 2) % extras.length] : pennants[(i / 2) % pennants.length],
  );
}

/** The bulbs' colors for the seasons on. */
export function bulbColors(keys: SeasonKey[]): string[] {
  const own = BULBS[keys[0]];
  if (own) return own;
  const art = seasonArt(keys);
  const found = pieceColors([...art.celebration.pieces, ...art.garland], 4);
  return found.length ? found : ['#f6c453', '#ffffff'];
}

/** The whole string as SVG markup (our constant art only). */
export function lightsSvg(keys: SeasonKey[], still: boolean): string {
  const colors = bulbColors(keys);
  const items = lightItems(keys);
  let wire = 'M0 2';
  let hung = '';
  for (let x = 0, i = 0; x < LIGHTS_LENGTH; x += STEP, i++) {
    wire += ` Q${x + STEP / 2} 12 ${x + STEP} 2`;
    const at = x + STEP / 2;
    if (i % 2 === 0) {
      const color = colors[(i / 2) % colors.length];
      const delay = ((i / 2) % 3) * 0.53;
      hung +=
        `<g transform="translate(${at} 8) rotate(${i % 4 ? 8 : -8})">` +
        `<circle class="glow" style="animation-delay:-${delay}s" cy="9" r="11" fill="${color}" opacity=".5" filter="url(#lights-blur)"/>` +
        `<rect x="-2.5" y="-1" width="5" height="4" rx="1" fill="#6b6b6b"/>` +
        `<ellipse class="glass" style="animation-delay:-${delay}s" cy="9" rx="4.6" ry="6.6" fill="${color}"/>` +
        `<ellipse cx="-1.6" cy="6.5" rx="1.2" ry="2.2" fill="#fff" opacity=".6"/></g>`;
    } else if (items.length) {
      const item = items[((i - 1) / 2) % items.length];
      const swing = still
        ? ''
        : `<animateTransform attributeName="transform" type="rotate" values="-10;10;-10" keyTimes="0;.5;1" calcMode="spline" keySplines=".45 0 .55 1;.45 0 .55 1" dur="2.4s" begin="-${((i * 0.37) % 2.4).toFixed(2)}s" repeatCount="indefinite"/>`;
      hung += `<g transform="translate(${at} 7)"><g>${swing}<path d="M0-1V2" stroke="currentColor" stroke-width="1"/>${item}</g></g>`;
    }
  }
  return (
    `<defs><filter id="lights-blur" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="3"/></filter></defs>` +
    `<path d="${wire}" stroke="currentColor" stroke-width="1.4" fill="none"/>${hung}`
  );
}

/**
 * A string of twinkling lights with the date's pennants and flags (or pieces) swinging between
 * the bulbs (Cris, 2026-12-29): along the header's bottom edge and under the drawer's logo,
 * bigger on wide screens. Decoration only; nothing shows without a season.
 */
@Component({
  selector: 'app-season-lights',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The bulbs come from [innerHTML], which emulated styles don't reach.
  encapsulation: ViewEncapsulation.None,
  template: `
    @if (svg(); as markup) {
      <svg
        class="lights"
        data-testid="season-lights"
        aria-hidden="true"
        [attr.viewBox]="'0 0 ' + length + ' 40'"
        preserveAspectRatio="xMinYMin meet"
        [innerHTML]="markup"
      ></svg>
    }
  `,
  styleUrl: './season-lights.scss',
})
export class SeasonLights {
  private readonly season = inject(SeasonService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly still =
    isPlatformBrowser(inject(PLATFORM_ID)) &&
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  protected readonly length = LIGHTS_LENGTH;

  protected readonly svg = computed<SafeHtml | null>(() => {
    const keys = this.season.seasons();
    // Our own constant drawings (season-art.ts), never user text.
    return keys.length ? this.sanitizer.bypassSecurityTrustHtml(lightsSvg(keys, this.still)) : null;
  });
}
