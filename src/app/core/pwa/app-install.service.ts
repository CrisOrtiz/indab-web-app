import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Injectable,
  InjectionToken,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';

/** Chrome's install prompt (`beforeinstallprompt`), not in the DOM typings yet. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Whether the account menu and the footer offer "Install app". Off (Cris, 2026-10-27); the PWA
 * itself stays, and the phone drawer's "Use INDAB as an app" (Cris, 2026-12-10) ignores this.
 */
export const INSTALL_OFFER_ENABLED = new InjectionToken<boolean>('INSTALL_OFFER_ENABLED', {
  providedIn: 'root',
  factory: () => false,
});

/** Where the early listener in index.html keeps a prompt fired before the app started. */
type InstallWindow = Window & { indabInstallPrompt?: InstallPromptEvent | null };

/** iPhone, iPod or iPad (iPadOS reports itself as a Mac with a touch screen). */
export function isIosDevice(navigator: Navigator): boolean {
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Where the browser's Share button is, for the arrow of the iOS instructions: Safari 26 on iPhone
 * keeps it in the "•••" menu at the bottom right, older Safari in the bottom bar's middle; iPad
 * Safari and the other iOS browsers (Chrome, Edge, Firefox) have it at the top right.
 */
export type ShareSpot = 'bottom-right' | 'bottom-center' | 'top-right';

export function shareSpot(navigator: Navigator): ShareSpot {
  const ua = navigator.userAgent;
  const phone = /iphone|ipod/i.test(ua);
  const otherBrowser = /crios|fxios|edgios|opios/i.test(ua);
  if (!phone || otherBrowser) {
    return 'top-right';
  }
  const safari = Number(/version\/(\d+)/i.exec(ua)?.[1] ?? 0);
  return safari >= 26 ? 'bottom-right' : 'bottom-center';
}

/**
 * "Install app" (PWA). Chrome, Edge and Android hand us an install prompt; iOS has none, so
 * there the option opens instructions for Share > Add to Home Screen. Nothing is offered once
 * the site runs as the installed app, or on browsers that can do neither (Firefox desktop).
 */
@Injectable({ providedIn: 'root' })
export class AppInstall {
  private readonly window = inject(DOCUMENT).defaultView as InstallWindow | null;
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly prompt = signal<InstallPromptEvent | null>(null);
  private readonly installed = signal(false);
  private readonly enabled = inject(INSTALL_OFFER_ENABLED);

  /** True on iPhone and iPad, where installing is done by hand from the Share menu. */
  readonly ios = signal(false);
  /** The iOS instructions dialog. */
  readonly helpOpen = signal(false);
  /** Where the iOS Share button is (see `shareSpot`). */
  readonly spot = signal<ShareSpot>('bottom-center');
  /** Whether this browser can install the site now (one tap, or the iOS instructions). */
  readonly canInstall = computed(() => !this.installed() && (!!this.prompt() || this.ios()));
  /** Whether the account menu and footer show "Install app" (`INSTALL_OFFER_ENABLED`). */
  readonly available = computed(() => this.enabled && this.canInstall());

  constructor() {
    const win = this.window;
    if (!this.browser || !win) {
      return;
    }
    const standalone =
      win.matchMedia?.('(display-mode: standalone)').matches ||
      (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
    this.installed.set(!!standalone);
    this.ios.set(isIosDevice(win.navigator));
    this.spot.set(shareSpot(win.navigator));
    this.prompt.set(win.indabInstallPrompt ?? null);

    const onPrompt = (event: Event) => {
      event.preventDefault();
      this.prompt.set(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      this.installed.set(true);
      this.prompt.set(null);
      win.indabInstallPrompt = null;
    };
    win.addEventListener('beforeinstallprompt', onPrompt);
    win.addEventListener('appinstalled', onInstalled);
    inject(DestroyRef).onDestroy(() => {
      win.removeEventListener('beforeinstallprompt', onPrompt);
      win.removeEventListener('appinstalled', onInstalled);
    });
  }

  /** Opens the browser's install dialog, or the iOS instructions. */
  async install(): Promise<void> {
    const prompt = this.prompt();
    if (!prompt) {
      this.helpOpen.set(this.ios());
      return;
    }
    // A prompt can be shown only once; Chrome fires a new event if the user dismisses it.
    this.prompt.set(null);
    if (this.window) {
      this.window.indabInstallPrompt = null;
    }
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    if (outcome === 'accepted') {
      this.installed.set(true);
    }
  }

  closeHelp(): void {
    this.helpOpen.set(false);
  }
}
