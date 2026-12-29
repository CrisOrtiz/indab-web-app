import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { AppInstall } from '../../core/pwa/app-install.service';
import { SeasonService } from '../../core/season/season.service';
import { fakeSeason } from '../../core/season/testing';
import { DrawerLink, HeaderDrawer } from './header-drawer';

describe('HeaderDrawer', () => {
  let fixture: ComponentFixture<HeaderDrawer>;
  const isLoggedIn = signal(false);
  const canInstall = signal(false);
  const ios = signal(false);
  const links: DrawerLink[] = [
    { key: 'home', label: 'Inicio', icon: 'home', path: '/', active: true },
    { key: 'contacto', label: 'Contáctanos', icon: 'mail', fragment: 'contacto', active: false },
    { key: 'tools', label: 'Herramientas', icon: 'tools', path: '/tools', active: false },
  ];

  beforeEach(async () => {
    isLoggedIn.set(false);
    canInstall.set(false);
    ios.set(false);
    TestBed.configureTestingModule({
      imports: [HeaderDrawer],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isLoggedIn } },
        { provide: AppInstall, useValue: { canInstall, ios } },
        fakeSeason(),
      ],
    });
    fixture = TestBed.createComponent(HeaderDrawer);
    fixture.componentRef.setInput('links', links);
    await fixture.whenStable();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const anchors = () => [...el().querySelectorAll<HTMLAnchorElement>('nav a')];

  it('lists the links with icons, the current one marked, and the tagline', () => {
    expect(anchors().map((a) => a.getAttribute('href'))).toEqual(['/', '/#contacto', '/tools']);
    expect(anchors().every((a) => a.querySelector('app-icon'))).toBe(true);
    expect(anchors()[0].getAttribute('aria-current')).toBe('page');
    expect(el().querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe('Menú');
    expect(el().querySelector('.drawer-tagline')!.textContent).toContain('Disciplina');
  });

  it('offers sign-in only to visitors', async () => {
    expect(el().querySelector('.drawer-login')!.getAttribute('href')).toBe('/login');
    isLoggedIn.set(true);
    await fixture.whenStable();
    expect(el().querySelector('.drawer-login')).toBeNull();
  });

  it('starts with focus on the close button', () => {
    expect(document.activeElement).toBe(el().querySelector('.drawer-close'));
  });

  it('closes from the backdrop and the close button, not from a click on the panel', () => {
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    el().querySelector<HTMLElement>('.drawer')!.click();
    expect(closed).toBe(0);
    el().click();
    el().querySelector<HTMLButtonElement>('.drawer-close')!.click();
    expect(closed).toBe(2);
  });

  it('reports the home and section links', () => {
    const events: string[] = [];
    fixture.componentInstance.home.subscribe(() => events.push('home'));
    fixture.componentInstance.section.subscribe((id) => events.push(id));
    anchors()[0].click();
    anchors()[1].click();
    expect(events).toEqual(['home', 'contacto']);
  });

  it('offers "Usar INDAB como app" at the bottom only while the app can be installed', async () => {
    const app = () => el().querySelector<HTMLButtonElement>('.drawer-app');
    expect(app()).toBeNull();
    canInstall.set(true);
    await fixture.whenStable();
    expect(app()!.textContent).toContain('Usar INDAB como app');
    let pressed = 0;
    fixture.componentInstance.installApp.subscribe(() => pressed++);
    app()!.click();
    expect(pressed).toBe(1);
  });

  it('keeps Tab inside the drawer', () => {
    const items = [...el().querySelectorAll<HTMLElement>('.drawer a[href], .drawer button')];
    const last = items.at(-1)!;
    last.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    last.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(items[0]);

    const back = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    items[0].dispatchEvent(back);
    expect(document.activeElement).toBe(last);
  });

  it('plays the season’s animation from a button in its empty space, then closes', async () => {
    expect(el().querySelector('[data-testid="drawer-celebrate"]')).toBeNull();
    const season = TestBed.inject(SeasonService) as unknown as {
      season: ReturnType<typeof signal<string | null>>;
      seasons: ReturnType<typeof signal<string[]>>;
      greeting: ReturnType<typeof signal<string>>;
      celebrations: () => number;
    };
    season.season.set('bolivia');
    season.seasons.set(['bolivia']);
    season.greeting.set('¡Viva Bolivia!');
    await fixture.whenStable();
    const button = el().querySelector<HTMLButtonElement>('[data-testid="drawer-celebrate"]')!;
    expect(button.textContent).toContain('¡Viva Bolivia!');
    expect(button.textContent).toContain('Toca para ver la animación');
    expect(el().querySelector('[data-testid="season-lights"]')).not.toBeNull();
    let closed = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    button.click();
    expect(season.celebrations()).toBe(1);
    expect(closed).toBe(1);
  });
});
