import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SEASON_PREVIEW_KEY } from './season';
import { Router, provideRouter } from '@angular/router';
import { CELEBRATE_DELAY_MS, SeasonService } from './season.service';

describe('SeasonService', () => {
  afterEach(() => {
    sessionStorage.removeItem(SEASON_PREVIEW_KEY);
    delete document.documentElement.dataset['season'];
  });

  const make = (profile: { birthDate?: string; displayName?: string } | null = null) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { profile: signal(profile) } },
      ],
    });
    return TestBed.inject(SeasonService);
  };

  it('previews a season from the address and greets in the current language', () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, 'newYear');
    const season = make();
    expect(season.season()).toBe('newYear');
    expect(season.greeting()).toMatch(/^Feliz \d{4}$/);
    TestBed.tick();
    expect(document.documentElement.dataset['season']).toBe('newYear');
  });

  it('greets the user by first name on their birthday preview', () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, 'birthday');
    const season = make({ displayName: 'Ana María Pérez' });
    expect(season.greeting()).toBe('¡Feliz cumpleaños, Ana!');
  });

  it('shows a birthday on a holiday together, both greetings', () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, 'birthday,valentine');
    const season = make({ displayName: 'Cris Ortiz' });
    expect(season.seasons()).toEqual(['birthday', 'valentine']);
    expect(season.greeting()).toBe('¡Feliz cumpleaños, Cris! · Feliz San Valentín');
  });

  it('splits the greeting into gold letters, a second season as the second line', () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, 'birthday,valentine');
    const season = make({ displayName: 'Cris Ortiz' });
    expect(season.title()).toEqual({
      kicker: '¡Feliz cumpleaños!',
      main: 'Cris',
      sub: 'Feliz San Valentín',
      signature: 'te desea',
    });
  });

  it('keeps a date’s own second line ("y Pando")', () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, 'santaCruz');
    expect(make().title()).toMatchObject({
      kicker: '¡Feliz día,',
      main: 'Santa Cruz',
      sub: 'y Pando',
    });
  });

  it('bursts from the tapped button', () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, 'christmas');
    const season = make();
    const button = document.createElement('button');
    button.getBoundingClientRect = () => ({ left: 10, top: 20, width: 40, height: 20 }) as DOMRect;
    season.celebrate(button);
    expect(season.origin()).toEqual({ x: 30, y: 30 });
    season.celebrate();
    expect(season.origin()).toBeNull();
  });

  it('plays the animation when a seasonal notice opens the site, and drops the flag', async () => {
    vi.useFakeTimers();
    try {
      sessionStorage.setItem(SEASON_PREVIEW_KEY, 'christmas');
      const season = make();
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/?celebrate=1');
      await vi.advanceTimersByTimeAsync(CELEBRATE_DELAY_MS);
      expect(season.celebrations()).toBe(1);
      expect(router.url).toBe('/');
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts a tap only while a season is on', () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, 'off');
    const season = make();
    expect(season.season()).toBeNull();
    season.celebrate();
    expect(season.celebrations()).toBe(0);
  });
});
