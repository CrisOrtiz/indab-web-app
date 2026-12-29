import { signal } from '@angular/core';
import { quietFeatureFlags } from '../../core/features/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { Tools } from './tools';

describe('Tools', () => {
  const auth = {
    isLoggedIn: signal(false),
    hasFunding: signal(false),
    hasTrading: signal(false),
    isStaff: signal(false),
    isSuperAdmin: signal(false),
    whenReady: async () => undefined,
  };
  let flags = quietFeatureFlags();

  const render = async () => {
    TestBed.configureTestingModule({
      imports: [Tools],
      providers: [...flags.providers, provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    const fixture = TestBed.createComponent(Tools);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  };
  const links = (el: HTMLElement) =>
    [...el.querySelectorAll('a.card')].map((a) => a.getAttribute('href'));

  beforeEach(() => {
    flags = quietFeatureFlags();
    auth.isLoggedIn.set(false);
    auth.hasFunding.set(false);
    auth.hasTrading.set(false);
    auth.isStaff.set(false);
    auth.isSuperAdmin.set(false);
  });

  const locked = (el: HTMLElement) =>
    [...el.querySelectorAll('.card.locked h2')].map((h) => h.textContent);

  it('shows visitors the public calendar and a locked funded accounts card', async () => {
    const el = await render();
    expect(el.querySelector('h1')?.textContent).toBe('Herramientas');
    expect(links(el)).toEqual(['/calendar']);
    expect(el.querySelector('a.card h2')?.textContent).toBe('Calendario económico');
    expect(locked(el)).toEqual(['Fondeos', 'Operar']);
    expect(el.querySelector('.card.locked .cta')?.textContent).toContain(
      'Un administrador debe habilitar esta herramienta para ti.',
    );
  });

  it('unlocks funded accounts once an admin turns the tool on', async () => {
    auth.isLoggedIn.set(true);
    let el = await render();
    expect(links(el)).toEqual(['/calendar']);
    expect(locked(el)).toEqual(['Fondeos', 'Operar']);
    TestBed.resetTestingModule();
    auth.hasFunding.set(true);
    el = await render();
    expect(links(el)).toEqual(['/academy/funding', '/calendar']);
    expect(locked(el)).toEqual(['Operar']);
    expect(el.querySelector('a[href="/academy/funding"] h2')?.textContent).toBe('Fondeos');
  });

  it('keeps the tool locked for trainers without it (they review from admin)', async () => {
    auth.isLoggedIn.set(true);
    auth.isStaff.set(true);
    const el = await render();
    expect(links(el)).toEqual(['/calendar']);
    expect(locked(el)).toEqual(['Fondeos', 'Operar']);
  });

  it('unlocks trading once an admin turns it on', async () => {
    auth.isLoggedIn.set(true);
    auth.hasTrading.set(true);
    const el = await render();
    expect(links(el)).toEqual(['/academy/trade', '/calendar']);
    expect(el.querySelector('a[href="/academy/trade"] h2')?.textContent).toBe('Operar');
  });

  it('leaves out tools in development for who may not see them yet', async () => {
    auth.isLoggedIn.set(true);
    auth.hasFunding.set(true);
    flags.flags.set({ funding: 'admins', trade: 'staff' });
    const el = await render();
    expect(links(el)).toEqual(['/calendar']);
    expect(locked(el)).toEqual([]);
  });

  it('shows the INDAB Bot card to whoever the bot flag lets in (superadmin by default)', async () => {
    auth.isLoggedIn.set(true);
    auth.hasFunding.set(true);
    auth.hasTrading.set(true);
    let el = await render();
    expect(links(el)).not.toContain('/tools/bot');
    TestBed.resetTestingModule();
    flags.testers.set({ bot: ['me'] });
    el = await render();
    expect(links(el)).toEqual(['/academy/funding', '/academy/trade', '/tools/bot', '/calendar']);
    expect(el.querySelector('a[href="/tools/bot"] h2')?.textContent).toBe('INDAB Bot');
  });

  it('locks the INDAB Bot card without Operar', async () => {
    auth.isLoggedIn.set(true);
    flags.flags.set({ bot: 'on' });
    const el = await render();
    expect(locked(el)).toContain('INDAB Bot');
  });
});
