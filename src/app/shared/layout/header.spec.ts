import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { INSTALL_OFFER_ENABLED } from '../../core/pwa/app-install.service';
import { Header } from './header';
import { LandingSections } from './landing-sections';
import { quietNotifications } from '../../features/notifications/testing';

describe('Header', () => {
  let fixture: ComponentFixture<Header>;
  const auth = {
    user: signal<{ email: string; displayName?: string; photoURL?: string } | null>(null),
    profile: signal<{ displayName: string; photoURL?: string } | null>(null),
    isLoggedIn: signal(false),
    hasAcademyAccess: signal(false),
    isAdmin: signal(false),
    isStaff: signal(false),
    hasFunding: signal(false),
    signOut: vi.fn(async () => undefined),
  };

  beforeEach(async () => {
    auth.user.set(null);
    auth.profile.set(null);
    auth.isLoggedIn.set(false);
    auth.hasAcademyAccess.set(false);
    auth.isAdmin.set(false);
    auth.isStaff.set(false);
    auth.hasFunding.set(false);
    TestBed.configureTestingModule({
      imports: [Header],
      providers: [
        ...quietNotifications().providers,
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        // The option is off on the site for now; these tests cover it switched on.
        { provide: INSTALL_OFFER_ENABLED, useValue: true },
      ],
    });
    fixture = TestBed.createComponent(Header);
    await fixture.whenStable();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const links = () => [...el().querySelectorAll('nav a')].map((a) => a.getAttribute('href'));
  const avatarButton = () => el().querySelector<HTMLButtonElement>('.avatar-button');
  const menu = () => el().querySelector('[role="menu"]');
  const tools = () => el().querySelector<HTMLAnchorElement>('nav a.tools')!;
  const as = async (state: { academy?: boolean; admin?: boolean; trainer?: boolean } = {}) => {
    auth.isLoggedIn.set(true);
    auth.user.set({ email: 'ana@indab.co' });
    auth.profile.set({ displayName: 'Ana Pérez' });
    auth.hasAcademyAccess.set(!!state.academy);
    auth.isAdmin.set(!!state.admin);
    auth.isStaff.set(!!state.admin || !!state.trainer);
    await fixture.whenStable();
  };
  const openMenu = async () => {
    avatarButton()!.click();
    await fixture.whenStable();
  };

  it('shows the login link to visitors, and no account menu', () => {
    expect(links()).toEqual(['/', '/#nosotros', '/#contacto', '/tools', '/login']);
    expect(avatarButton()).toBeNull();
  });

  it('shows the academy to students, without a separate material link', async () => {
    await as({});
    expect(links()).toEqual(['/', '/#nosotros', '/#contacto', '/academy', '/tools']);
    await as({ academy: true });
    expect(links()).toEqual(['/', '/#nosotros', '/#contacto', '/academy', '/tools']);
  });

  it('shows the admin link to admins', async () => {
    await as({ academy: true, admin: true });
    expect(links()).toEqual(['/', '/#nosotros', '/#contacto', '/academy', '/tools', '/admin']);
  });

  it('links everyone to the tools page', () => {
    expect(tools().getAttribute('href')).toBe('/tools');
    expect(tools().textContent?.trim()).toBe('Herramientas');
  });

  it('underlines the tools on their page and on each tool', async () => {
    const router = TestBed.inject(Router);
    router.resetConfig([
      { path: 'tools', children: [] },
      { path: 'calendar', children: [] },
      { path: 'academy/funding', children: [] },
      { path: 'academy/trade', children: [] },
      { path: 'academy', children: [] },
    ]);
    await as({ academy: true, admin: true });
    for (const url of ['/tools', '/calendar', '/academy/funding', '/academy/trade']) {
      await router.navigateByUrl(url);
      await fixture.whenStable();
      expect(tools().classList).toContain('active');
      expect(tools().getAttribute('aria-current')).toBe('page');
      // Only one link is underlined, even under /academy.
      expect(el().querySelectorAll('nav a.active').length).toBe(1);
    }
    await router.navigateByUrl('/academy');
    await fixture.whenStable();
    expect(tools().classList).not.toContain('active');
  });

  it('marks the current section for the underline and screen readers', async () => {
    const router = TestBed.inject(Router);
    router.resetConfig([
      { path: 'academy', children: [] },
      { path: 'profile', children: [] },
    ]);
    await as({ academy: true });
    const nav = el().querySelector('nav')!;
    // On the landing, "Inicio".
    expect(el().querySelector('nav a[aria-current]')!.getAttribute('href')).toBe('/');

    await router.navigateByUrl('/academy');
    await fixture.whenStable();
    const current = el().querySelector('nav a[aria-current="page"]')!;
    expect(current.getAttribute('href')).toBe('/academy');
    expect(current.classList).toContain('active');
    expect(nav.classList).toContain('has-active');
    expect(nav.querySelector('.indicator')!.getAttribute('aria-hidden')).toBe('true');

    await router.navigateByUrl('/profile');
    await fixture.whenStable();
    expect(el().querySelector('nav a[aria-current]')).toBeNull();
    expect(nav.classList).not.toContain('has-active');
  });

  it('links to the about and contact sections of the landing, without Eleva', () => {
    const names = [...el().querySelectorAll('nav a')].map((a) => a.textContent?.trim());
    expect(names).toEqual(['Inicio', 'Nosotros', 'Contáctanos', 'Herramientas', 'Ingresar']);
    expect(el().querySelector('nav a[href="/eleva"]')).toBeNull();
  });

  it('underlines the landing section on screen', async () => {
    const sections = TestBed.inject(LandingSections);
    const nav = el().querySelector('nav')!;
    sections.current.set('contacto');
    await fixture.whenStable();
    const current = el().querySelector('nav a[aria-current="location"]')!;
    expect(current.getAttribute('href')).toBe('/#contacto');
    expect(current.classList).toContain('active');
    expect(nav.classList).toContain('has-active');

    // Other landing sections count as the landing itself.
    sections.current.set('programas');
    await fixture.whenStable();
    expect(el().querySelectorAll('nav a[aria-current]').length).toBe(1);
    expect(el().querySelector('nav a[aria-current]')!.getAttribute('href')).toBe('/');
    sections.current.set(null);
  });

  it('scrolls to a section already on the page, as the router skips the same fragment', async () => {
    const section = document.createElement('section');
    section.id = 'contacto';
    section.scrollIntoView = vi.fn();
    document.body.append(section);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    el().querySelector<HTMLAnchorElement>('nav a[href="/#contacto"]')!.click();
    expect(section.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    section.remove();
  });

  it('gets thinner with a shadow once the page scrolls, and back at the top', async () => {
    const scrollTo = async (y: number) => {
      Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
      window.dispatchEvent(new Event('scroll'));
      await fixture.whenStable();
    };
    const host = fixture.nativeElement as HTMLElement;
    expect(host.classList).not.toContain('scrolled');
    await scrollTo(20);
    expect(host.classList).not.toContain('scrolled');
    await scrollTo(200);
    expect(host.classList).toContain('scrolled');
    await scrollTo(20);
    expect(host.classList).toContain('scrolled');
    await scrollTo(0);
    expect(host.classList).not.toContain('scrolled');
  });

  it('shows the admin link to trainers', async () => {
    await as({ academy: true, trainer: true });
    expect(links()).toEqual(['/', '/#nosotros', '/#contacto', '/academy', '/tools', '/admin']);
  });

  it('shows the initials, the Google photo or the uploaded photo', async () => {
    await as();
    expect(avatarButton()!.getAttribute('aria-label')).toBe('Tu cuenta');
    expect(avatarButton()!.querySelector('img')).toBeNull();
    expect(avatarButton()!.textContent?.trim()).toBe('AP');

    auth.user.set({ email: 'ana@indab.co', photoURL: 'https://google.test/ana.jpg' });
    await fixture.whenStable();
    expect(avatarButton()!.querySelector('img')!.getAttribute('src')).toBe(
      'https://google.test/ana.jpg',
    );

    auth.profile.set({ displayName: 'Ana Pérez', photoURL: 'data:image/jpeg;base64,AAAA' });
    await fixture.whenStable();
    expect(avatarButton()!.querySelector('img')!.getAttribute('src')).toBe(
      'data:image/jpeg;base64,AAAA',
    );
  });

  it('opens a menu with the profile link and sign-out', async () => {
    await as();
    expect(menu()).toBeNull();
    await openMenu();
    expect(avatarButton()!.getAttribute('aria-expanded')).toBe('true');
    expect(menu()!.textContent).toContain('Ana Pérez');
    expect(menu()!.textContent).toContain('ana@indab.co');
    const items = [...menu()!.querySelectorAll('[role="menuitem"]')];
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Mi perfil', 'Cerrar sesión']);
    expect(items[0].getAttribute('href')).toBe('/profile');
  });

  it('switches light and dark mode from the menu, keeping it open', async () => {
    localStorage.clear();
    await as();
    await openMenu();
    const options = [...menu()!.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(options.map((o) => o.textContent?.trim())).toEqual(['Sistema', 'Claro', 'Oscuro']);
    options[2].click();
    await fixture.whenStable();
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(menu()).not.toBeNull();
    options[1].click();
    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it('closes the menu on Escape, an outside click or a second click', async () => {
    await as();
    await openMenu();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(menu()).toBeNull();

    await openMenu();
    document.body.click();
    await fixture.whenStable();
    expect(menu()).toBeNull();

    await openMenu();
    menu()!.querySelector<HTMLElement>('.who')!.click();
    await fixture.whenStable();
    expect(menu()).not.toBeNull();
    await openMenu();
    expect(menu()).toBeNull();
  });

  it('signs out from the menu and goes home', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await as();
    await openMenu();
    menu()!.querySelector<HTMLButtonElement>('button[role="menuitem"]')!.click();
    await fixture.whenStable();
    expect(auth.signOut).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/');
    expect(menu()).toBeNull();
  });

  it('offers "Install app" in the account menu when there is no drawer', async () => {
    // iPad and tablets in landscape, Windows and Mac: wider than the drawer breakpoint.
    TestBed.resetTestingModule();
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(min-width: 1081px)',
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );
    try {
      TestBed.configureTestingModule({
        imports: [Header],
        providers: [
          ...quietNotifications().providers,
          provideRouter([]),
          { provide: AuthService, useValue: auth },
          { provide: INSTALL_OFFER_ENABLED, useValue: false },
        ],
      });
      fixture = TestBed.createComponent(Header);
      await fixture.whenStable();
      await as();
      const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: vi.fn(async () => undefined),
        userChoice: Promise.resolve({ outcome: 'accepted' as const }),
      });
      window.dispatchEvent(event);
      await openMenu();
      const items = [...menu()!.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      expect(items.map((i) => i.textContent?.trim())).toEqual([
        'Mi perfil',
        'Instalar app',
        'Cerrar sesión',
      ]);
      items[1].click();
      await fixture.whenStable();
      expect(event.prompt).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('leaves "Install app" out of the account menu when the drawer offers it', async () => {
    // Narrow screens (no matchMedia here): the drawer's "Usar INDAB como app" is the one place.
    await as();
    window.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: vi.fn(async () => undefined),
        userChoice: Promise.resolve({ outcome: 'accepted' as const }),
      }),
    );
    await openMenu();
    const items = [...menu()!.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((i) => i.textContent?.trim())).toEqual(['Mi perfil', 'Cerrar sesión']);
  });

  describe('home link and side drawer', () => {
    const menuButton = () => el().querySelector<HTMLButtonElement>('.menu-button')!;
    const drawer = () => el().querySelector<HTMLElement>('[role="dialog"]');
    const drawerLinks = () =>
      [...el().querySelectorAll('.drawer-nav a')].map((a) => a.textContent?.trim());
    const openDrawer = async () => {
      menuButton().click();
      await fixture.whenStable();
    };

    it('underlines "Inicio" on the landing above its sections', async () => {
      const router = TestBed.inject(Router);
      router.resetConfig([
        { path: '', children: [] },
        { path: 'tools', children: [] },
      ]);
      await router.navigateByUrl('/');
      await fixture.whenStable();
      const home = el().querySelector('nav a[href="/"]')!;
      expect(home.textContent?.trim()).toBe('Inicio');
      expect(home.getAttribute('aria-current')).toBe('page');

      TestBed.inject(LandingSections).current.set('nosotros');
      await fixture.whenStable();
      expect(home.getAttribute('aria-current')).toBeNull();
      TestBed.inject(LandingSections).current.set(null);

      await router.navigateByUrl('/tools');
      await fixture.whenStable();
      expect(home.getAttribute('aria-current')).toBeNull();
    });

    it('opens the drawer from the menu button with every header link', async () => {
      expect(drawer()).toBeNull();
      expect(menuButton().getAttribute('aria-expanded')).toBe('false');
      expect(menuButton().getAttribute('aria-label')).toBe('Abrir menú');
      await openDrawer();
      expect(drawer()!.getAttribute('aria-modal')).toBe('true');
      expect(menuButton().getAttribute('aria-expanded')).toBe('true');
      expect(menuButton().getAttribute('aria-label')).toBe('Cerrar menú');
      expect(drawerLinks()).toEqual(['Inicio', 'Nosotros', 'Contáctanos', 'Herramientas']);
      expect(drawer()!.querySelector('.drawer-login')?.getAttribute('href')).toBe('/login');
      expect(document.documentElement.classList).toContain('drawer-open');
    });

    it('lists the academy and admin in the drawer by permission', async () => {
      await as({ academy: true });
      await openDrawer();
      expect(drawerLinks()).toEqual([
        'Inicio',
        'Nosotros',
        'Contáctanos',
        'Academia',
        'Herramientas',
      ]);
      expect(drawer()!.querySelector('.drawer-login')).toBeNull();
      await as({ academy: true, trainer: true });
      expect(drawerLinks().at(-1)).toBe('Administración');
    });

    it('closes the drawer on Escape, the backdrop, the close button and navigation', async () => {
      const router = TestBed.inject(Router);
      router.resetConfig([{ path: 'tools', children: [] }]);
      const closed = async () => {
        await fixture.whenStable();
        expect(menuButton().getAttribute('aria-expanded')).toBe('false');
      };

      await openDrawer();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await closed();
      expect(document.documentElement.classList).not.toContain('drawer-open');

      await openDrawer();
      el().querySelector<HTMLElement>('app-header-drawer')!.click();
      await closed();

      await openDrawer();
      drawer()!.click();
      await fixture.whenStable();
      expect(menuButton().getAttribute('aria-expanded')).toBe('true');
      el().querySelector<HTMLButtonElement>('.drawer-close')!.click();
      await closed();

      await openDrawer();
      await router.navigateByUrl('/tools');
      await closed();
    });

    it('translates the drawer', async () => {
      const { I18n } = await import('../../core/i18n/i18n.service');
      await TestBed.inject(I18n).use('pt-BR', false);
      await fixture.whenStable();
      expect(menuButton().getAttribute('aria-label')).toBe('Abrir menu');
      await openDrawer();
      expect(drawerLinks()[0]).toBe('Início');
      await TestBed.inject(I18n).use('es-419', false);
    });
  });
});
