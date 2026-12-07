import { expect, test } from '@playwright/test';
import { createUser, resetEmulators } from './emulators';
import { nav, signIn } from './helpers';

// Header (Cris, 2026-12-07): "Inicio" goes back to the landing on every screen; on phones and
// tablets the links live in a drawer that slides in from the left.

test.beforeEach(async () => {
  await resetEmulators();
});

test('"Inicio" in the header takes visitors back to the landing', async ({ page }) => {
  await page.goto('/tools');
  await nav(page).getByRole('link', { name: 'Inicio' }).click();
  await expect(page).toHaveURL('/');
  await expect(nav(page).getByRole('link', { name: 'Inicio' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeHidden();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/header-sidebar/desktop-visitor.png' });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('visitors open the side menu and go to the tools page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The links are in the drawer, not in the bar; sign-in stays at hand.
    await expect(page.getByRole('link', { name: 'Herramientas' })).toBeHidden();
    await expect(page.locator('header').getByRole('link', { name: 'Ingresar' })).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: 'test-results/header-sidebar/phone-closed.png' });

    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    const drawer = page.getByRole('dialog', { name: 'Menú' });
    await expect(drawer.getByRole('link', { name: 'Inicio' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(drawer.getByRole('button', { name: 'Cerrar menú' })).toBeFocused();
    await page.waitForTimeout(900);
    await page.screenshot({ path: 'test-results/header-sidebar/phone-visitor.png' });

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    await drawer.getByRole('link', { name: 'Herramientas' }).tap();
    await expect(page).toHaveURL('/tools');
    await expect(drawer).toBeHidden();
  });

  test('admins find the academy and administration in the side menu', async ({ page }) => {
    await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
    await signIn(page, 'admin@indab.test');
    await expect(page).toHaveURL('/academy');
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    const drawer = page.getByRole('dialog', { name: 'Menú' });
    await expect(drawer.getByRole('link', { name: 'Academia' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(drawer.getByRole('link', { name: 'Ingresar' })).toHaveCount(0);
    await page.waitForTimeout(900);
    await page.screenshot({ path: 'test-results/header-sidebar/phone-admin.png' });

    // A tap on the backdrop closes it.
    await page.touchscreen.tap(380, 400);
    await expect(drawer).toBeHidden();
    await page.getByRole('button', { name: 'Abrir menú' }).tap();
    await drawer.getByRole('link', { name: 'Administración' }).tap();
    await expect(page).toHaveURL('/admin');
    await expect(drawer).toBeHidden();
    await page.screenshot({ path: 'test-results/header-sidebar/phone-admin-closed.png' });
  });
});

test('signed-in staff keep every link on one row on desktop', async ({ page }) => {
  await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  await signIn(page, 'admin@indab.test');
  await expect(page).toHaveURL('/academy');
  for (const width of [1280, 1100]) {
    await page.setViewportSize({ width, height: 720 });
    const links = nav(page).getByRole('link');
    await expect(links).toHaveText([
      'Inicio',
      'Nosotros',
      'Contáctanos',
      'Herramientas',
      'Academia',
      'Administración',
    ]);
    const tops = await links.evaluateAll((all) => all.map((a) => a.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `test-results/header-sidebar/desktop-admin-${width}.png` });
  }
  // Tablets (iPad) get the side menu.
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(nav(page)).toBeHidden();
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  await expect(page.getByRole('dialog', { name: 'Menú' })).toBeVisible();
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'test-results/header-sidebar/tablet-admin.png' });
});
