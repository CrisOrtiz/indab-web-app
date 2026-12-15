import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import {
  AppInstall,
  INSTALL_OFFER_ENABLED,
  InstallPromptEvent,
  isIosDevice,
  isMacSafari,
  shareSpot,
} from './app-install.service';

type TestWindow = Window & { indabInstallPrompt?: InstallPromptEvent | null };

/** A Chrome install prompt whose dialog answers `outcome`. */
const promptEvent = (outcome: 'accepted' | 'dismissed' = 'accepted') => {
  const event = new Event('beforeinstallprompt', { cancelable: true }) as InstallPromptEvent;
  Object.assign(event, {
    prompt: vi.fn(async () => undefined),
    userChoice: Promise.resolve({ outcome }),
  });
  return event;
};

describe('AppInstall', () => {
  const win = window as TestWindow;
  let standalone = false;

  beforeEach(() => {
    standalone = false;
    TestBed.configureTestingModule({
      providers: [{ provide: INSTALL_OFFER_ENABLED, useValue: true }],
    });
    win.indabInstallPrompt = null;
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(display-mode: standalone)' && standalone,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete win.indabInstallPrompt;
  });

  it('keeps the menu and footer option off by default, not the drawer one', () => {
    TestBed.resetTestingModule();
    win.indabInstallPrompt = promptEvent();
    const install = TestBed.inject(AppInstall);
    expect(install.available()).toBe(false);
    expect(install.canInstall()).toBe(true);
  });

  it('offers nothing on browsers without an install prompt', () => {
    const install = TestBed.inject(AppInstall);
    expect(install.available()).toBe(false);
  });

  it('uses a prompt caught by index.html before the app started', async () => {
    const event = promptEvent();
    win.indabInstallPrompt = event;
    const install = TestBed.inject(AppInstall);
    expect(install.available()).toBe(true);

    await install.install();
    expect(event.prompt).toHaveBeenCalled();
    expect(install.available()).toBe(false);
    expect(win.indabInstallPrompt).toBeNull();
  });

  it('keeps a prompt fired later, and offers again after a dismissed one', async () => {
    const install = TestBed.inject(AppInstall);
    const first = promptEvent('dismissed');
    window.dispatchEvent(first);
    expect(first.defaultPrevented).toBe(true);
    expect(install.available()).toBe(true);

    await install.install();
    expect(install.available()).toBe(false);
    window.dispatchEvent(promptEvent());
    expect(install.available()).toBe(true);
  });

  it('hides the option once the app is installed', () => {
    const install = TestBed.inject(AppInstall);
    window.dispatchEvent(promptEvent());
    window.dispatchEvent(new Event('appinstalled'));
    expect(install.available()).toBe(false);
  });

  it('offers nothing inside the installed app', () => {
    standalone = true;
    win.indabInstallPrompt = promptEvent();
    const install = TestBed.inject(AppInstall);
    expect(install.available()).toBe(false);
    expect(install.canInstall()).toBe(false);
  });

  it('offers nothing in the app opened from the iPhone home screen', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone)');
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
    try {
      expect(TestBed.inject(AppInstall).canInstall()).toBe(false);
    } finally {
      delete (navigator as Navigator & { standalone?: boolean }).standalone;
    }
  });

  it('shows the instructions on iPhone, which has no prompt', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1',
    );
    const install = TestBed.inject(AppInstall);
    expect(install.ios()).toBe(true);
    expect(install.available()).toBe(true);

    await install.install();
    expect(install.helpOpen()).toBe(true);
    install.closeHelp();
    expect(install.helpOpen()).toBe(false);
  });

  it('shows the File > Add to Dock instructions in Safari on a Mac', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
    );
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    vi.spyOn(navigator, 'maxTouchPoints', 'get').mockReturnValue(0);
    const install = TestBed.inject(AppInstall);
    expect(install.mac()).toBe(true);
    expect(install.ios()).toBe(false);
    expect(install.canInstall()).toBe(true);

    await install.install();
    expect(install.helpOpen()).toBe(true);
  });

  it('recognizes Safari 17+ on a Mac, not Chrome, Edge, Firefox or an iPad', () => {
    const nav = (userAgent: string, maxTouchPoints = 0) =>
      ({ userAgent, platform: 'MacIntel', maxTouchPoints }) as Navigator;
    const mac =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
    expect(isMacSafari(nav(`${mac} Version/17.4 Safari/605.1.15`))).toBe(true);
    expect(isMacSafari(nav(`${mac} Version/26.0 Safari/605.1.15`))).toBe(true);
    expect(isMacSafari(nav(`${mac} Version/16.6 Safari/605.1.15`))).toBe(false);
    expect(isMacSafari(nav(`${mac} Version/18.2 Safari/605.1.15`, 5))).toBe(false);
    expect(isMacSafari(nav(`${mac} Chrome/131.0.0.0 Safari/537.36`))).toBe(false);
    expect(isMacSafari(nav(`${mac} Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0`))).toBe(false);
    const firefox =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:133.0) Gecko/20100101 Firefox/133.0';
    expect(isMacSafari(nav(firefox))).toBe(false);
    const windows =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    expect(isMacSafari(nav(windows))).toBe(false);
  });

  it('recognizes iPhone and iPad (which reports a Mac with touch)', () => {
    const nav = (userAgent: string, platform = '', maxTouchPoints = 0) =>
      ({ userAgent, platform, maxTouchPoints }) as Navigator;
    expect(isIosDevice(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)'))).toBe(true);
    expect(isIosDevice(nav('Mozilla/5.0 (Macintosh)', 'MacIntel', 5))).toBe(true);
    expect(isIosDevice(nav('Mozilla/5.0 (Macintosh)', 'MacIntel', 0))).toBe(false);
    expect(isIosDevice(nav('Mozilla/5.0 (Linux; Android 15)', 'Linux armv8l', 5))).toBe(false);
  });

  it('finds the Share button of each iOS browser', () => {
    const nav = (userAgent: string) => ({ userAgent }) as Navigator;
    const safari = (os: string, version: string) =>
      `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Mobile/15E148 Safari/604.1`;
    expect(shareSpot(nav(safari('18_6', '26.1')))).toBe('bottom-right');
    expect(shareSpot(nav(safari('18_0', '18.0')))).toBe('bottom-center');
    expect(
      shareSpot(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_6) CriOS/131.0 Mobile Safari/604.1')),
    ).toBe('top-right');
    expect(shareSpot(nav('Mozilla/5.0 (iPad; CPU OS 18_0) Version/18.0 Safari/604.1'))).toBe(
      'top-right',
    );
  });
});
