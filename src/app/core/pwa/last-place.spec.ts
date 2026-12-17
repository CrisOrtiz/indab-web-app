import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, Routes, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import {
  LAST_PLACE_KEY,
  LastPlaceService,
  RESUME_WAIT_MS,
  resumeGuard,
  runsAsApp,
} from './last-place';

@Component({ template: '' })
class Page {}

const routes: Routes = [
  { path: '', pathMatch: 'full', canActivate: [resumeGuard], component: Page },
  { path: 'profile', component: Page },
  { path: 'calendar', component: Page },
  { path: 'login', component: Page },
  { path: 'legal', component: Page },
  { path: 'academy/funding/broker', component: Page },
  { path: 'academy/funding/:owner/:id', component: Page },
  { path: 'closed', canActivate: [() => false], component: Page },
  { path: '**', component: Page },
];

describe('LastPlaceService', () => {
  let mode: string | null;
  const auth = {
    user: signal<{ uid: string } | null>(null),
    whenReady: vi.fn(() => Promise.resolve()),
  };

  /** What is kept, once pending saves (after the session check) are done. */
  const kept = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    return JSON.parse(localStorage.getItem(LAST_PLACE_KEY) ?? 'null');
  };
  const keep = (url: string, uid: string | null) =>
    localStorage.setItem(LAST_PLACE_KEY, JSON.stringify({ url, uid }));

  /** Starts the app (the service runs from the app's initializer) and returns its router. */
  function start(): Router {
    TestBed.inject(LastPlaceService);
    return TestBed.inject(Router);
  }

  beforeEach(() => {
    mode = 'standalone';
    localStorage.clear();
    auth.user.set({ uid: 'ana' });
    auth.whenReady.mockReset();
    auth.whenReady.mockImplementation(() => Promise.resolve());
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: mode !== null && query === `(display-mode: ${mode})` })),
    );
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: AuthService, useValue: auth }],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('runsAsApp', () => {
    const win = (query: string | null, standalone?: boolean) =>
      ({
        matchMedia: (q: string) => ({ matches: q === query }),
        navigator: { standalone },
      }) as unknown as Window;

    it('is true for the installed app on phones, tablets and computers', () => {
      expect(runsAsApp(win('(display-mode: standalone)'))).toBe(true);
      expect(runsAsApp(win('(display-mode: fullscreen)'))).toBe(true);
      expect(runsAsApp(win('(display-mode: minimal-ui)'))).toBe(true);
      expect(runsAsApp(win('(display-mode: window-controls-overlay)'))).toBe(true);
      // Older iOS home screen apps only say so through navigator.standalone.
      expect(runsAsApp(win(null, true))).toBe(true);
    });

    it('is false in a browser tab', () => {
      expect(runsAsApp(win('(display-mode: browser)'))).toBe(false);
      expect(runsAsApp(win(null, false))).toBe(false);
    });
  });

  it('keeps each page the installed app reaches, with its account', async () => {
    const router = start();
    await router.navigateByUrl('/profile');
    expect(await kept()).toEqual({ url: '/profile', uid: 'ana' });
    await router.navigateByUrl('/academy/funding/ana/acc1?tab=days');
    expect(await kept()).toEqual({ url: '/academy/funding/ana/acc1?tab=days', uid: 'ana' });
  });

  it('forgets the page on sign-in, setup, legal and cTrader return pages, and on not found', async () => {
    const router = start();
    for (const url of ['/login', '/legal', '/academy/funding/broker?code=x', '/nope']) {
      await router.navigateByUrl('/profile');
      expect((await kept())?.url).toBe('/profile');
      await router.navigateByUrl(url);
      expect(await kept()).toBeNull();
    }
  });

  it('waits for the session before keeping a public page, and keeps only the latest page', async () => {
    let restore!: () => void;
    auth.user.set(null);
    auth.whenReady.mockImplementation(() => new Promise<void>((resolve) => (restore = resolve)));
    const router = start();
    await router.navigateByUrl('/calendar');
    await router.navigateByUrl('/profile');
    expect(await kept()).toBeNull();
    auth.user.set({ uid: 'ana' });
    restore();
    expect(await kept()).toEqual({ url: '/profile', uid: 'ana' });
  });

  it('keeps nothing and reopens nothing in a browser tab', async () => {
    mode = 'browser';
    keep('/profile', 'ana');
    const router = start();
    await router.navigateByUrl('/');
    expect(router.url).toBe('/');
    await router.navigateByUrl('/calendar');
    expect(await kept()).toEqual({ url: '/profile', uid: 'ana' });
  });

  it('reopens the installed app on the page it was left on', async () => {
    keep('/academy/funding/ana/acc1', 'ana');
    const router = start();
    await router.navigateByUrl('/');
    expect(router.url).toBe('/academy/funding/ana/acc1');
  });

  it('reopens on the home page when the page was kept for another account', async () => {
    keep('/profile', 'luis');
    const router = start();
    await router.navigateByUrl('/');
    expect(router.url).toBe('/');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: AuthService, useValue: auth }],
    });
    auth.user.set(null);
    keep('/profile', 'ana');
    const signedOut = start();
    await signedOut.navigateByUrl('/');
    expect(signedOut.url).toBe('/');
  });

  it('reopens a public page kept while signed out', async () => {
    auth.user.set(null);
    keep('/calendar', null);
    const router = start();
    await router.navigateByUrl('/');
    expect(router.url).toBe('/calendar');
  });

  it('leaves a link to a page of its own alone, and the home page with options', async () => {
    keep('/profile', 'ana');
    const router = start();
    await router.navigateByUrl('/calendar');
    expect(router.url).toBe('/calendar');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: AuthService, useValue: auth }],
    });
    keep('/profile', 'ana');
    const withLanguage = start();
    await withLanguage.navigateByUrl('/?lang=en');
    expect(withLanguage.url).toBe('/?lang=en');
  });

  it('only acts on the start: going home later stays home', async () => {
    const router = start();
    await router.navigateByUrl('/profile');
    await router.navigateByUrl('/');
    expect(router.url).toBe('/');
    expect(await kept()).toEqual({ url: '/', uid: 'ana' });
  });

  it('opens the home page when the session takes too long', async () => {
    vi.useFakeTimers();
    keep('/profile', 'ana');
    auth.whenReady.mockImplementation(() => new Promise<void>(() => undefined));
    const router = start();
    const done = router.navigateByUrl('/');
    await vi.advanceTimersByTimeAsync(RESUME_WAIT_MS);
    await done;
    expect(router.url).toBe('/');
  });

  it('forgets a kept page that can no longer open', async () => {
    keep('/closed', 'ana');
    const router = start();
    await router.navigateByUrl('/');
    expect(router.url).not.toBe('/closed');
    expect(await kept()).toBeNull();
  });

  it('ignores a kept address outside the app or a broken entry', async () => {
    keep('//evil.example/x', 'ana');
    let router = start();
    await router.navigateByUrl('/');
    expect(router.url).toBe('/');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: AuthService, useValue: auth }],
    });
    localStorage.setItem(LAST_PLACE_KEY, '{not json');
    router = start();
    await router.navigateByUrl('/');
    expect(router.url).toBe('/');
  });

  it('forgets the page when the user signs out', async () => {
    const router = start();
    TestBed.tick();
    await router.navigateByUrl('/profile');
    expect((await kept())?.url).toBe('/profile');
    auth.user.set(null);
    TestBed.tick();
    expect(await kept()).toBeNull();
  });
});
