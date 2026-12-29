import { Provider, signal } from '@angular/core';
import { SeasonKey } from './season';
import { SeasonService } from './season.service';

/**
 * A `SeasonService` for specs that don't build the real one (it needs `AuthService` for the
 * birthday): no season unless one is given.
 */
export function fakeSeason(key: SeasonKey | null = null, greeting = ''): Provider {
  const celebrations = signal(0);
  return {
    provide: SeasonService,
    useValue: {
      season: signal(key),
      seasons: signal(key ? [key] : []),
      greeting: signal(greeting),
      year: signal(2027),
      today: signal('2026-12-29'),
      title: signal({ kicker: 'Feliz', main: '2027', sub: '', signature: 'te desea' }),
      origin: signal(null),
      celebrations,
      celebrate: () => celebrations.update((n) => n + 1),
    },
  };
}
