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
import { NavigationEnd, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { I18n } from '../i18n/i18n.service';
import { TimeZoneService } from '../time-zone/time-zone.service';
import {
  SEASON_PREVIEW_KEY,
  SeasonKey,
  SeasonTitle,
  greetedYear,
  isSeason,
  seasonsOn,
} from './season';

/** The address flag of a tapped seasonal notice (bell or push): it plays the animation. */
export const CELEBRATE_PARAM = 'celebrate';

/** Wait after opening, so the animation plays once the loader has gone. */
export const CELEBRATE_DELAY_MS = 900;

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
  private readonly preview = signal<SeasonKey[] | 'off' | null>(null);

  /** Today in the user's zone, 'YYYY-MM-DD'. */
  readonly today = computed(() => dateIn(this.zone(), this.now()));

  /** The seasons on now, main one first (a birthday on a holiday shows both). */
  readonly seasons = computed<SeasonKey[]>(() => {
    if (!this.browser) {
      return [];
    }
    const preview = this.preview();
    if (preview) {
      return preview === 'off' ? [] : preview;
    }
    return seasonsOn(this.today(), this.auth.profile()?.birthDate);
  });

  /** The main season on now, or null. */
  readonly season = computed<SeasonKey | null>(() => this.seasons()[0] ?? null);

  /** The year the New Year theme greets (2027 from 27 Dec 2026 to 2 Jan 2027). */
  readonly year = computed(() => {
    const today = this.today();
    return today.slice(5, 7) === '12' || today.slice(5) <= '01-02'
      ? greetedYear(today)
      : Number(today.slice(0, 4)) + 1;
  });

  /** The season's greeting ("Feliz 2027"), under the loader's logo and by page titles. */
  readonly greeting = computed(() => {
    return this.seasons()
      .map((key) => this.greetingOf(key))
      .join(' · ');
  });

  private firstName(): string {
    return this.auth.profile()?.displayName?.trim().split(/\s+/)[0] ?? '';
  }

  private greetingOf(key: SeasonKey): string {
    const greetings = this.i18n.messages().season.greetings;
    switch (key) {
      case 'newYear':
        return greetings.newYear(this.year());
      case 'birthday':
        return greetings.birthday(this.firstName());
      default:
        return greetings[key];
    }
  }

  /**
   * The animation's gold letters: the main season's, a second season's greeting as the second
   * line, and "te desea" before INDAB.
   */
  readonly title = computed<SeasonTitle & { signature: string }>(() => {
    const [main, other] = this.seasons();
    const texts = this.i18n.messages().season;
    if (!main) {
      return { kicker: '', main: '', sub: '', signature: texts.signature };
    }
    const titles = texts.titles;
    const own =
      main === 'newYear'
        ? titles.newYear(this.year())
        : main === 'birthday'
          ? titles.birthday(this.firstName())
          : titles[main];
    const second = other ? this.greetingOf(other) : '';
    return { ...own, sub: second || own.sub, signature: texts.signature };
  });

  private readonly _celebrations = signal(0);
  /** Goes up each time someone taps the season's mark or greeting; `SeasonCelebration` plays. */
  readonly celebrations = this._celebrations.asReadonly();
  /** Where the last tap was (the burst starts there), in CSS px; null = the header's mark. */
  readonly origin = signal<{ x: number; y: number } | null>(null);

  /** Plays the animation, bursting from `from` (the tapped button) when given. */
  celebrate(from?: Element | null): void {
    if (!this.season()) return;
    const box = from?.getBoundingClientRect();
    this.origin.set(box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null);
    this._celebrations.update((n) => n + 1);
  }

  constructor() {
    if (!this.browser) {
      return;
    }
    this.preview.set(this.readPreview());
    const timer = setInterval(() => this.now.set(Date.now()), RECHECK_MS);
    let wait: ReturnType<typeof setTimeout> | undefined;
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      clearTimeout(wait);
    });
    // A tapped seasonal notice opens `/?celebrate=1` (Cris, 2026-12-29): play the animation, then
    // take the flag out of the address so a reload does not play it again.
    const router = inject(Router);
    router.events.subscribe((event) => {
      if (!(event instanceof NavigationEnd)) return;
      const tree = router.parseUrl(event.urlAfterRedirects);
      if (!(CELEBRATE_PARAM in tree.queryParams)) return;
      void router.navigate([], {
        queryParams: { [CELEBRATE_PARAM]: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      clearTimeout(wait);
      wait = setTimeout(() => this.celebrate(), CELEBRATE_DELAY_MS);
    });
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

  /** `?season=<key>[,<key>]` (or `off`) in the address, then kept for this tab. */
  private readPreview(): SeasonKey[] | 'off' | null {
    const parse = (value: string): SeasonKey[] | 'off' => {
      const keys = value.split(',').filter(isSeason).slice(0, 2);
      return keys.length ? keys : 'off';
    };
    try {
      const asked = new URL(this.document.location.href).searchParams.get('season');
      if (asked !== null) {
        sessionStorage.setItem(SEASON_PREVIEW_KEY, asked);
        return parse(asked);
      }
      const kept = sessionStorage.getItem(SEASON_PREVIEW_KEY);
      return kept === null ? null : parse(kept);
    } catch {
      return null;
    }
  }
}
