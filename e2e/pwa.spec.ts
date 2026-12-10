import { expect, test } from '@playwright/test';
import { createUser, resetEmulators } from './emulators';
import { signIn } from './helpers';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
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

// "Install app" in the account menu and footer is switched off (INSTALL_OFFER_ENABLED, Cris
// 2026-10-27); on phones the drawer offers "Usar INDAB como app" instead (Cris, 2026-12-10).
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

  test('the arrow points at the "•••" button', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    await page.getByRole('button', { name: 'Usar INDAB como app' }).tap();
    await expect(page.getByRole('dialog', { name: 'Instala la app de INDAB' })).toContainText(
      'Toca «•••» abajo a la derecha y luego Compartir.',
    );
    await expect(page.locator('app-install-help .pointer.bottom-right')).toBeVisible();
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

test('signed-in users get no install option in the account menu', async ({ page }) => {
  await page.addInitScript(fakeInstallPrompt);
  await createUser('Ana Pérez', 'ana@indab.test');
  await signIn(page, 'ana@indab.test');
  await expect(page).toHaveURL('/academy');

  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  await expect(page.getByRole('menuitem', { name: 'Cerrar sesión' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Instalar app' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Instalar app' })).toHaveCount(0);
});
