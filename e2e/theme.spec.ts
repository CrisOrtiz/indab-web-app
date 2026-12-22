import { Page, expect, test } from '@playwright/test';
import { createUser, resetEmulators } from './emulators';
import { signIn } from './helpers';

const theme = (page: Page) => page.locator('html').getAttribute('data-theme');
const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.beforeEach(resetEmulators);

test('visitors get the theme of their device', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  expect(await theme(page)).toBe('dark');
  expect(await background(page)).toBe('rgb(18, 18, 18)');

  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => theme(page)).toBe('light');
  expect(await background(page)).toBe('rgb(255, 255, 255)');
});

test('a signed-in user picks dark mode in the account menu and it stays', async ({ page }) => {
  await createUser('Ana Pérez', 'ana@indab.test');
  await page.emulateMedia({ colorScheme: 'light' });
  await signIn(page, 'ana@indab.test');
  await expect(page).toHaveURL('/academy');

  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitemradio', { name: 'Sistema' })).toBeChecked();
  await menu.getByRole('menuitemradio', { name: 'Oscuro' }).click();
  await expect(menu.getByRole('menuitemradio', { name: 'Oscuro' })).toBeChecked();
  expect(await theme(page)).toBe('dark');
  expect(await background(page)).toBe('rgb(18, 18, 18)');

  // The choice is set before the app starts, on public pages too, whatever the device says.
  await page.goto('/');
  expect(await theme(page)).toBe('dark');
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.dataset['theme'])).toBe('dark');

  await page.goto('/academy');
  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  await page.getByRole('menuitemradio', { name: 'Claro' }).click();
  expect(await theme(page)).toBe('light');
  expect(await background(page)).toBe('rgb(255, 255, 255)');
});

test('switches look like the new iOS ones, green when on, in light and dark mode', async ({
  page,
}) => {
  await createUser('Marta Ruiz', 'marta@indab.test', { role: 'trainer' });
  await createUser('Luis Díaz', 'luis@indab.test');
  await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await signIn(page, 'marta@indab.test', '/login?returnUrl=%2Fadmin');
  await expect(page).toHaveURL('/admin');
  await page.getByRole('link', { name: /Estudiantes/ }).click();
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  const on = row('José Pérez').getByRole('switch');
  const off = row('Luis Díaz').getByRole('switch');
  await expect(on).toBeChecked();
  await expect(off).not.toBeChecked();
  const knob = (toggle: typeof on) =>
    toggle.evaluate((el) => {
      const style = getComputedStyle(el, '::before');
      return { color: style.backgroundColor, moved: style.transform !== 'none' };
    });

  // Dark mode: a green track, never the near-white one with a white knob of before.
  await expect(on).toHaveCSS('background-color', 'rgb(42, 157, 74)');
  await expect(off).toHaveCSS('background-color', 'rgb(72, 72, 74)');
  expect(await knob(on)).toEqual({ color: 'rgb(255, 255, 255)', moved: true });
  expect(await knob(off)).toEqual({ color: 'rgb(255, 255, 255)', moved: false });

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(on).toHaveCSS('background-color', 'rgb(36, 138, 61)');
  await expect(off).toHaveCSS('background-color', 'rgb(199, 199, 204)');
  expect(await knob(on)).toEqual({ color: 'rgb(255, 255, 255)', moved: true });

  // The knob slides with a spring, unless the device asks for less motion.
  await expect(off).toHaveCSS('transition-duration', '0.25s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(off).toHaveCSS('transition-duration', '0s');
});
