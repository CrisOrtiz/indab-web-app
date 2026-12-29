import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Injectable,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { I18n } from '../i18n/i18n.service';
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
 * The seasonal theme showing now (Cris, 2026-12-29), from the date in the user's time zone and,
 * for the birthday, the user's birth date. It puts `data-season` on <html> for styles. Nothing
 * shows while prerendering: the public pages are built once and must not keep a season.
 */
@Injectable({ providedIn: 'root' })
export class SeasonService {
  private readonly document = inject(DOCUMENT);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly zone = inject(TimeZoneService).zone;
  private readonly i18n = inject(I18n);
  private readonly auth = inject(AuthService);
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
    return seasonOn(this.today(), this.auth.profile()?.birthDate);
  });

  /** The year the New Year theme greets (2027 from 27 Dec 2026 to 2 Jan 2027). */
  readonly year = computed(() => {
    const today = this.today();
    return today.slice(5, 7) === '12' || today.slice(5) <= '01-02'
      ? greetedYear(today)
      : Number(today.slice(0, 4)) + 1;
  });

  /** The season's greeting ("Feliz 2027"), under the loader's logo and by page titles. */
  readonly greeting = computed(() => {
    const key = this.season();
    if (!key) {
      return '';
    }
    const greetings = this.i18n.messages().season.greetings;
    switch (key) {
      case 'newYear':
        return greetings.newYear(this.year());
      case 'birthday': {
        const name = this.auth.profile()?.displayName?.trim().split(/\s+/)[0] ?? '';
        return greetings.birthday(name);
      }
      default:
        return greetings[key];
    }
  });

  private readonly _celebrations = signal(0);
  /** Goes up each time someone taps the season's mark or greeting; `SeasonCelebration` plays. */
  readonly celebrations = this._celebrations.asReadonly();

  celebrate(): void {
    if (this.season()) {
      this._celebrations.update((n) => n + 1);
    }
  }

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

  /** `?season=<key>` (or `off`) in the address, then kept for this tab. */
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
