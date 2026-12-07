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

  it('shows visitors the public calendar card', async () => {
    const el = await render();
    expect(el.querySelector('h1')?.textContent).toBe('Herramientas');
    expect(links(el)).toEqual(['/calendar']);
    expect(el.querySelector('a.card h2')?.textContent).toBe('Calendario económico');
  });

  it('adds funded accounts for users with the tool', async () => {
    auth.isLoggedIn.set(true);
    let el = await render();
    expect(links(el)).toEqual(['/calendar']);
    TestBed.resetTestingModule();
    auth.hasFunding.set(true);
    el = await render();
    expect(links(el)).toEqual(['/academy/funding', '/calendar']);
    expect(el.querySelector('a[href="/academy/funding"] h2')?.textContent).toBe('Fondeos');
  });

  it('adds funded accounts for trainers and admins', async () => {
    auth.isLoggedIn.set(true);
    auth.isStaff.set(true);
    const el = await render();
    expect(links(el)).toEqual(['/academy/funding', '/calendar']);
  });
});
