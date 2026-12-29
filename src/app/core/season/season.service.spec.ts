import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { SEASON_PREVIEW_KEY } from './season';
import { SeasonService } from './season.service';

describe('SeasonService', () => {
  afterEach(() => {
    sessionStorage.removeItem(SEASON_PREVIEW_KEY);
    delete document.documentElement.dataset['season'];
  });

  const make = (profile: { birthDate?: string; displayName?: string } | null = null) => {
    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: { profile: signal(profile) } }],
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

  it('counts a tap only while a season is on', () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, 'off');
    const season = make();
    expect(season.season()).toBeNull();
    season.celebrate();
    expect(season.celebrations()).toBe(0);
  });
});
