import { DomSanitizer } from '@angular/platform-browser';
import { SeasonService } from '../../core/season/season.service';
import { SEASON_ART } from '../season/season-art';
import { SeasonLights } from '../season/season-lights';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterEveryRender,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  NavigationStart,
  Router,
  RouterLink,
  RouterLinkActive,
} from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { I18n } from '../../core/i18n/i18n.service';
import { AppInstall } from '../../core/pwa/app-install.service';
import { NotificationBell } from '../../features/notifications/notification-bell';
import { Avatar } from '../avatar/avatar';
import { LanguageSwitcher } from '../language/language-switcher';
import { ThemeOptions } from '../theme/theme-options';
import { DrawerLink, HeaderDrawer } from './header-drawer';
import { LandingSections } from './landing-sections';

/** Up to this width (px) the header's links live in the side drawer; keep `header.scss` in step. */
export const DRAWER_BREAKPOINT = 1080;

@Component({
  selector: 'app-header',
  imports: [
    SeasonLights,
    RouterLink,
    RouterLinkActive,
    Avatar,
    HeaderDrawer,
    LanguageSwitcher,
    NotificationBell,
    ThemeOptions,
  ],
  templateUrl: './header.html',
  styleUrl: './header.scss',
  host: {
    '(document:click)': 'closeOnOutsideClick($event)',
    '(document:keydown.escape)': 'onEscape()',
    '[class.scrolled]': 'scrolled()',
  },
})
export class Header {
  protected readonly auth = inject(AuthService);
  protected readonly i18n = inject(I18n);
  protected readonly season = inject(SeasonService);
  private readonly sanitizer = inject(DomSanitizer);
  /** The season's own piece on the header's mark (a glass, a heart…); our constant art. */
  protected readonly seasonIcon = computed(() => {
    const key = this.season.season();
    return key ? this.sanitizer.bypassSecurityTrustHtml(SEASON_ART[key].celebration.pieces[0]) : '';
  });
  protected readonly install = inject(AppInstall);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly landingSections = inject(LandingSections);

  /** Links to sections of the landing page; their ids stay Spanish in every language. */
  protected readonly sectionLinks = computed(() => {
    const t = this.i18n.messages().header;
    return [
      { id: 'nosotros', label: t.about },
      { id: 'contacto', label: t.contact },
    ];
  });
  /** The landing section on screen, underlined like the current page. */
  protected readonly currentSection = this.landingSections.current;

  private readonly url = signal('');
  /** The academy, except the tools that live under it (funded accounts). */
  protected readonly academyActive = computed(
    () => /^\/academy(?=[/?#]|$)/.test(this.url()) && !this.toolsActive(),
  );
  /** The landing without a hash, and above (or outside) the sections the header links to. */
  protected readonly homeActive = computed(() => {
    const section = this.currentSection();
    return (
      /^\/(?=[?#]|$)/.test(this.url()) && !this.sectionLinks().some((link) => link.id === section)
    );
  });
  /** The drawer's links (phones and tablets): the header's, with an icon each. */
  protected readonly drawerLinks = computed(() => {
    const t = this.i18n.messages().header;
    const url = this.url().split(/[?#]/)[0];
    const section = this.currentSection();
    const links: DrawerLink[] = [
      { key: 'home', label: t.home, icon: 'home', path: '/', active: this.homeActive() },
      ...this.sectionLinks().map((link) => ({
        key: link.id,
        label: link.label,
        icon: link.id === 'nosotros' ? ('users' as const) : ('mail' as const),
        fragment: link.id,
        active: section === link.id,
      })),
    ];
    if (this.auth.isLoggedIn()) {
      links.push({
        key: 'academy',
        label: t.academy,
        icon: 'academy',
        path: '/academy',
        active: this.academyActive(),
      });
    }
    links.push({
      key: 'tools',
      label: t.tools,
      icon: 'tools',
      path: '/tools',
      active: this.toolsActive(),
    });
    if (this.auth.isLoggedIn() && this.auth.isStaff()) {
      links.push({
        key: 'admin',
        label: t.admin,
        icon: 'shield',
        path: '/admin',
        active: /^\/(admin|superadmin)(?=\/|$)/.test(url),
      });
    }
    return links;
  });
  /** The tools link is underlined on its page and on the tools' own pages. */
  protected readonly toolsActive = computed(() =>
    /^\/(tools|calendar|academy\/(funding|trade))(?=[/?#]|$)/.test(this.url()),
  );

  /** The uploaded photo wins over the Google one; without either, initials. */
  protected readonly photo = computed(
    () => this.auth.profile()?.photoURL || this.auth.user()?.photoURL || null,
  );
  protected readonly name = computed(
    () =>
      this.auth.profile()?.displayName ||
      this.auth.user()?.displayName ||
      this.auth.user()?.email ||
      '',
  );
  protected readonly menuOpen = signal(false);
  /** The side drawer with the links, on phones and tablets. */
  protected readonly drawerOpen = signal(false);
  /** Wider than `DRAWER_BREAKPOINT`: no drawer (and no "Use INDAB as an app" in it). */
  protected readonly wide = signal(false);
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');
  /** Set once the page is scrolled: the sticky header gets thinner and casts a shadow. */
  protected readonly scrolled = signal(false);
  private readonly nav = viewChild.required<ElementRef<HTMLElement>>('nav');

  constructor() {
    this.url.set(this.router.url);
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.closeMenu();
        this.closeDrawer(false);
      }
      if (event instanceof NavigationEnd) {
        this.url.set(event.urlAfterRedirects);
      }
    });

    // While the drawer is open the page behind it does not scroll.
    effect(() => {
      const open = this.drawerOpen();
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('drawer-open', open);
      }
    });

    // Browser only: neither callback runs while prerendering.
    afterEveryRender(() => this.placeIndicator());
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      // Different thresholds on and off, so the header shrinking near the top (which shortens
      // the page) cannot flip it back and forth.
      const onScroll = () =>
        this.scrolled.set(this.scrolled() ? window.scrollY > 8 : window.scrollY > 32);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
      // Link widths change when the web font arrives or the window is resized.
      // The header's height is published as `--header-height`, so anchored sections stop below it.
      // The work runs in the next frame, not inside the observer callback: changing layout there
      // makes the browser report "ResizeObserver loop completed with undelivered notifications".
      let frame = 0;
      let headerHeight = '';
      const resize =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(() => {
              if (frame) return;
              frame = requestAnimationFrame(() => {
                frame = 0;
                this.placeIndicator();
                const height = `${this.host.nativeElement.offsetHeight}px`;
                if (height !== headerHeight) {
                  headerHeight = height;
                  document.documentElement.style.setProperty('--header-height', height);
                }
              });
            });
      // The drawer is for narrow screens: it closes if the window grows past them.
      const wide = window.matchMedia?.(`(min-width: ${DRAWER_BREAKPOINT + 1}px)`);
      this.wide.set(!!wide?.matches);
      const onWide = (event: MediaQueryListEvent) => {
        this.wide.set(event.matches);
        if (event.matches) {
          this.closeDrawer(false);
        }
      };
      wide?.addEventListener?.('change', onWide);
      destroyRef.onDestroy(() => {
        wide?.removeEventListener?.('change', onWide);
        document.documentElement.classList.remove('drawer-open');
      });
      resize?.observe(this.nav().nativeElement);
      resize?.observe(this.host.nativeElement);
      destroyRef.onDestroy(() => {
        window.removeEventListener('scroll', onScroll);
        resize?.disconnect();
        cancelAnimationFrame(frame);
      });
    });
  }

  /**
   * Moves the underline under the link of the current section; CSS slides it from the previous
   * one. It shows once it has a place, so it does not slide in from the left on the first page.
   */
  private placeIndicator(): void {
    const nav = this.nav().nativeElement;
    const active = nav.querySelector<HTMLElement>('.active');
    nav.classList.toggle('has-active', !!active);
    if (active) {
      nav.style.setProperty('--indicator-x', `${active.offsetLeft}px`);
      nav.style.setProperty('--indicator-width', `${active.offsetWidth}px`);
      requestAnimationFrame(() => nav.classList.add('indicator-ready'));
    }
  }

  /**
   * On the landing the link only scrolls (the router skips a fragment that is already in the URL);
   * from other pages the router opens the landing and it scrolls there itself.
   */
  protected goToSection(id: string): void {
    this.closeDrawer(false);
    this.landingSections.scrollTo(id);
  }

  /** On the landing the link scrolls back to the top; elsewhere the router opens it. */
  protected goHome(): void {
    this.closeDrawer(false);
    if (/^\/(?=[?#]|$)/.test(this.url()) && typeof window !== 'undefined') {
      window.scrollTo({ top: 0 });
    }
  }

  protected toggleDrawer(): void {
    if (this.drawerOpen()) {
      this.closeDrawer();
    } else {
      this.menuOpen.set(false);
      this.drawerOpen.set(true);
    }
  }

  /** Closes the drawer; `restoreFocus` puts focus back on the menu button (not on navigation). */
  protected closeDrawer(restoreFocus = true): void {
    if (!this.drawerOpen()) return;
    this.drawerOpen.set(false);
    if (restoreFocus) {
      this.menuButton()?.nativeElement.focus();
    }
  }

  protected onEscape(): void {
    this.closeMenu();
    this.closeDrawer();
  }

  protected toggleMenu(): void {
    this.menuOpen.update((open) => !open);
  }

  protected closeMenu(): void {
    this.menuOpen.set(false);
  }

  protected closeOnOutsideClick(event: Event): void {
    const target = event.target as Node;
    const host = this.host.nativeElement;
    if (this.menuOpen() && !host.querySelector('.account')?.contains(target)) {
      this.menuOpen.set(false);
    }
  }

  /** The drawer's "Use INDAB as an app": one tap on Android, the iOS sheet on iPhone. */
  protected installFromDrawer(): void {
    this.closeDrawer();
    void this.install.install();
  }

  protected installApp(): void {
    this.closeMenu();
    void this.install.install();
  }

  protected async signOut(): Promise<void> {
    this.closeMenu();
    await this.auth.signOut();
    await this.router.navigateByUrl('/');
  }
}
