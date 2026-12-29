import { expect, test } from '@playwright/test';
import { createUser, resetEmulators } from './emulators';
import { signIn, signOut } from './helpers';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD =
  'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const MAC_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15';
// Safari 26 keeps the iOS version at 18_6 and says 26 in Version/.
const IPHONE_26 =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';

/** Fakes Chrome's install prompt, fired only for a served, installable build. */
const fakeInstallPrompt = () =>
  addEventListener('load', () => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: async () => {
        (window as Window & { prompted?: boolean }).prompted = true;
      },
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    });
    dispatchEvent(event);
  });

test.beforeEach(resetEmulators);

test('the site links a manifest for an installable app', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await request.get(`/${href}`)).json();
  expect(manifest).toMatchObject({ short_name: 'INDAB', display: 'standalone', start_url: '/' });
  expect(manifest.icons.map((icon: { purpose: string }) => icon.purpose)).toContain('maskable');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    'apple-touch-icon.png',
  );
  // Browsers without an install prompt (and not iOS) get no option.
  await expect(page.getByRole('button', { name: 'Instalar app' })).toHaveCount(0);
});

// "Install app" in the footer is switched off (INSTALL_OFFER_ENABLED, Cris 2026-10-27). With the
// drawer (phones, tablets in portrait) it offers "Usar INDAB como app" (Cris, 2026-12-10); without
// it (iPad and tablets in landscape, Windows, Mac) the account menu offers "Instalar app" (Cris,
// 2026-12-15).
test.describe('on iPhone', () => {
  test.use({ userAgent: IPHONE, viewport: { width: 390, height: 844 }, hasTouch: true });

  test('visitors get no install option', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('app-footer')).toContainText('Desarrollado por');
    await expect(page.getByRole('button', { name: 'Instalar app' })).toHaveCount(0);
  });

  test('the drawer explains Share > Add to Home Screen with an arrow', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    const drawer = page.getByRole('dialog', { name: 'Menú' });
    await page.waitForTimeout(900);
    await page.screenshot({ path: 'test-results/pwa-drawer/1-menu-iphone.png' });
    await drawer.getByRole('button', { name: 'Usar INDAB como app' }).tap();
    await expect(drawer).toBeHidden();
    const sheet = page.getByRole('dialog', { name: 'Instala la app de INDAB' });
    await expect(sheet).toContainText('Toca el botón Compartir, abajo en el centro.');
    await expect(page.locator('app-install-help .pointer.bottom-center')).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: 'test-results/pwa-drawer/2-guia-iphone-ios18.png' });
    await sheet.getByRole('button', { name: 'Entendido' }).tap();
    await expect(sheet).toBeHidden();
  });
});

test.describe('on iPhone with Safari 26', () => {
  test.use({ userAgent: IPHONE_26, viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the arrow points at the three-line menu left of the address', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    await page.getByRole('button', { name: 'Usar INDAB como app' }).tap();
    await expect(page.getByRole('dialog', { name: 'Instala la app de INDAB' })).toContainText(
      'Toca el ícono de tres rayas a la izquierda de la dirección, abajo, y luego Compartir.',
    );
    await expect(page.getByRole('dialog', { name: 'Instala la app de INDAB' })).toContainText(
      'Abre INDAB desde tu pantalla de inicio y, cuando te lo pida, permite las notificaciones.',
    );
    await expect(page.locator('app-install-help .pointer.bottom-left')).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: 'test-results/pwa-drawer/3-guia-iphone-ios26.png' });
  });
});

test.describe('on Android', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

  test('the drawer installs in one tap', async ({ page }) => {
    await page.addInitScript(fakeInstallPrompt);
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    await page.getByRole('button', { name: 'Usar INDAB como app' }).tap();
    await expect.poll(() => page.evaluate(() => 'prompted' in window)).toBe(true);
    // Installed: the drawer no longer offers it.
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    await expect(page.getByRole('dialog', { name: 'Menú' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Usar INDAB como app' })).toHaveCount(0);
  });

  test('the installed app offers nothing', async ({ page }) => {
    await page.addInitScript(fakeInstallPrompt);
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (query: string) =>
        query === '(display-mode: standalone)'
          ? ({ ...real(query), matches: true } as MediaQueryList)
          : real(query);
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    await expect(page.getByRole('dialog', { name: 'Menú' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Usar INDAB como app' })).toHaveCount(0);
  });
});

test('on a computer the account menu installs in one click', async ({ page }) => {
  await page.addInitScript(fakeInstallPrompt);
  await createUser('Ana Pérez', 'ana@indab.test');
  await signIn(page, 'ana@indab.test');
  await expect(page).toHaveURL('/academy');

  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  await page.getByRole('menuitem', { name: 'Instalar app' }).click();
  await expect.poll(() => page.evaluate(() => 'prompted' in window)).toBe(true);
  await expect(page.getByRole('menu', { name: 'Tu cuenta' })).toBeHidden();
  // Installed: the menu no longer offers it, and the footer never does.
  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  await expect(page.getByRole('menuitem', { name: 'Cerrar sesión' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Instalar app' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Instalar app' })).toHaveCount(0);
});

test.describe('on iPad in landscape (no drawer)', () => {
  test.use({ userAgent: IPAD, viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('the account menu explains Share > Add to Home Screen', async ({ page }) => {
    await createUser('Ana Pérez', 'ana@indab.test');
    await signIn(page, 'ana@indab.test');
    await expect(page).toHaveURL('/academy');
    await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeHidden();

    await page.getByRole('button', { name: 'Tu cuenta' }).tap();
    await page.getByRole('menuitem', { name: 'Instalar app' }).tap();
    const sheet = page.getByRole('dialog', { name: 'Instala la app de INDAB' });
    await expect(sheet).toContainText('Toca el botón Compartir, arriba a la derecha.');
    // iPadOS's share sheet hides «Agregar a inicio» behind «Ver más» (Apple's iPad guide).
    await expect(sheet).toContainText(
      'Toca «Ver más» o desliza hacia abajo, y elige «Agregar a inicio».',
    );
    await expect(page.locator('app-install-help .pointer.top-right')).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot({ path: 'test-results/pwa-drawer/4-guia-ipad.png' });
  });
});

test.describe('in Safari on a Mac', () => {
  test.use({ userAgent: MAC_SAFARI, viewport: { width: 1280, height: 800 } });

  test('the account menu explains File > Add to Dock', async ({ page }) => {
    await createUser('Ana Pérez', 'ana@indab.test');
    await signIn(page, 'ana@indab.test');
    await expect(page).toHaveURL('/academy');

    await page.getByRole('button', { name: 'Tu cuenta' }).click();
    await page.getByRole('menuitem', { name: 'Instalar app' }).click();
    const dialog = page.getByRole('dialog', { name: 'Instala la app de INDAB' });
    await expect(dialog).toContainText(
      'Haz clic en «Archivo» en la barra de menús, o en el botón Compartir de Safari.',
    );
    await expect(dialog).toContainText('Elige «Agregar al Dock…».');
    await expect(page.locator('app-install-help .pointer')).toHaveCount(0);
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'test-results/pwa-drawer/5-guia-mac-safari.png' });
    await dialog.getByRole('button', { name: 'Entendido' }).click();
    await expect(dialog).toBeHidden();
  });
});

/** Makes the page report that it runs as the installed app (display-mode: standalone). */
const asInstalledApp = () => {
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query: string) => {
    const list = original(query);
    if (query === '(display-mode: standalone)') {
      Object.defineProperty(list, 'matches', { value: true });
    }
    return list;
  };
};

// The installed app reopens where it was left, on every device (Cris, 2026-12-17). Opening the
// app loads its start_url, "/", like `page.goto('/')` here.
test.describe('as the installed app', () => {
  test.beforeEach(({ page }) => page.addInitScript(asInstalledApp));

  test('reopens on the page it was left on, until the user signs out', async ({ page }) => {
    await createUser('Ana Pérez', 'ana@indab.test');
    await signIn(page, 'ana@indab.test');
    await expect(page).toHaveURL('/academy');
    await page.goto('/profile');
    await expect(page.getByRole('heading', { name: 'Mi perfil', level: 1 })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('indab.lastPlace')))
      .toContain('"/profile"');

    await page.goto('/');
    await expect(page).toHaveURL('/profile');
    await expect(page.getByRole('heading', { name: 'Mi perfil', level: 1 })).toBeVisible();

    // A link that opens a page of its own is left alone, and becomes the place to go back to.
    await page.goto('/calendar');
    await expect(page).toHaveURL('/calendar');
    // The page is kept once the session is back after the reload: wait for it, as a person would.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('indab.lastPlace')))
      .toContain('"/calendar"');
    await page.goto('/');
    await expect(page).toHaveURL('/calendar');

    await signOut(page);
    await page.goto('/');
    await expect(page).toHaveURL('/');
  });
});

test('a browser tab still opens the home page', async ({ page }) => {
  await createUser('Ana Pérez', 'ana@indab.test');
  await signIn(page, 'ana@indab.test');
  await expect(page).toHaveURL('/academy');
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Mi perfil', level: 1 })).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL('/');
});
