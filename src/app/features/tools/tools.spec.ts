import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { Tools } from './tools';

describe('Tools', () => {
  const auth = {
    isLoggedIn: signal(false),
    hasFunding: signal(false),
    isStaff: signal(false),
  };

  const render = async () => {
    TestBed.configureTestingModule({
      imports: [Tools],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    const fixture = TestBed.createComponent(Tools);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  };
  const links = (el: HTMLElement) =>
    [...el.querySelectorAll('a.card')].map((a) => a.getAttribute('href'));

  beforeEach(() => {
    auth.isLoggedIn.set(false);
    auth.hasFunding.set(false);
    auth.isStaff.set(false);
  });

  const locked = (el: HTMLElement) =>
    [...el.querySelectorAll('.card.locked h2')].map((h) => h.textContent);

  it('shows visitors the public calendar and a locked funded accounts card', async () => {
    const el = await render();
    expect(el.querySelector('h1')?.textContent).toBe('Herramientas');
    expect(links(el)).toEqual(['/calendar']);
    expect(el.querySelector('a.card h2')?.textContent).toBe('Calendario económico');
    expect(locked(el)).toEqual(['Fondeos']);
    expect(el.querySelector('.card.locked .cta')?.textContent).toContain(
      'Un administrador debe habilitar esta herramienta para ti.',
    );
  });

  it('unlocks funded accounts once an admin turns the tool on', async () => {
    auth.isLoggedIn.set(true);
    let el = await render();
    expect(links(el)).toEqual(['/calendar']);
    expect(locked(el)).toEqual(['Fondeos']);
    TestBed.resetTestingModule();
    auth.hasFunding.set(true);
    el = await render();
    expect(links(el)).toEqual(['/academy/funding', '/calendar']);
    expect(locked(el)).toEqual([]);
    expect(el.querySelector('a[href="/academy/funding"] h2')?.textContent).toBe('Fondeos');
  });

  it('keeps the tool locked for trainers without it (they review from admin)', async () => {
    auth.isLoggedIn.set(true);
    auth.isStaff.set(true);
    const el = await render();
    expect(links(el)).toEqual(['/calendar']);
    expect(locked(el)).toEqual(['Fondeos']);
  });
});
