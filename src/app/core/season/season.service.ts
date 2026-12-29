import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { DestroyRef, Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { TimeZoneService } from '../time-zone/time-zone.service';
import { SEASON_PREVIEW_KEY, SeasonKey, greetedYear, isSeason, seasonOn } from './season';

/** How often the date is read again, so a season starts and ends without a reload. */
const RECHECK_MS = 10 * 60 * 1000;

const dateIn = (zone: string, time: number) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(time));

/**
 * The seasonal theme showing now (Cris, 2026-12-29), from the date in the user's time zone. It
 * puts `data-season` on <html> so styles anywhere (the loader included) can decorate. Nothing
 * shows while prerendering: the public pages are built once and must not keep a season.
 */
@Injectable({ providedIn: 'root' })
export class SeasonService {
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly zone = inject(TimeZoneService).zone;
  private readonly now = signal(Date.now());
  private readonly preview = signal<SeasonKey | 'off' | null>(null);

  /** Today in the user's zone, 'YYYY-MM-DD'. */
  readonly today = computed(() => dateIn(this.zone(), this.now()));

  readonly season = computed<SeasonKey | null>(() => {
    if (!this.browser) {
      return null;
    }
    const preview = this.preview();
    if (preview) {
      return preview === 'off' ? null : preview;
    }
    return seasonOn(this.today());
  });

  /** The year the New Year theme greets (2027 from 27 Dec 2026 to 2 Jan 2027). */
  readonly year = computed(() => {
    const today = this.today();
    return seasonOn(today) === 'newYear' ? greetedYear(today) : Number(today.slice(0, 4)) + 1;
  });

  constructor() {
    if (!this.browser) {
      return;
    }
    this.preview.set(this.readPreview());
    const timer = setInterval(() => this.now.set(Date.now()), RECHECK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => {
      const season = this.season();
      const root = this.document.documentElement;
      if (season) {
        root.dataset['season'] = season;
      } else {
        delete root.dataset['season'];
      }
    });
  }

  /** `?season=newYear` (or `off`) in the address, then kept for this tab. */
  private readPreview(): SeasonKey | 'off' | null {
    try {
      const asked = new URL(this.document.location.href).searchParams.get('season');
      if (asked !== null) {
        const value = isSeason(asked) ? asked : 'off';
        sessionStorage.setItem(SEASON_PREVIEW_KEY, value);
        return value;
      }
      const kept = sessionStorage.getItem(SEASON_PREVIEW_KEY);
      return isSeason(kept) || kept === 'off' ? kept : null;
    } catch {
      return null;
    }
  }
}
