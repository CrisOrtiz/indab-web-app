import { expect, test } from '@playwright/test';

// Seasonal themes (Cris, 2026-12-29) switch on by date; `?season=` previews one in this tab.
test('the season mark in the header plays the date’s animation', async ({ page }) => {
  await page.goto('/?season=carnival');
  const mark = page.getByTestId('season-mark');
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute('aria-label', '¡Feliz Carnaval!: ver la animación');
  await mark.click();
  const show = page.getByTestId('season-celebration');
  await expect(show).toContainText('¡Feliz Carnaval!');
  // It never blocks the page: clicks go through while it plays.
  await expect(show).toHaveCSS('pointer-events', 'none');
  await expect(show).toBeHidden({ timeout: 8000 });

  // `off` hides it again for this tab.
  await page.goto('/?season=off');
  await expect(page.getByTestId('season-mark')).toHaveCount(0);
});

// A tapped seasonal notice (bell or push) opens `/?celebrate=1` and plays the animation once.
test('opening a seasonal notice plays the animation and cleans the address', async ({ page }) => {
  await page.goto('/?season=birthday,valentine&celebrate=1');
  const show = page.getByTestId('season-celebration');
  await expect(show).toContainText('Feliz San Valentín');
  await expect(page).not.toHaveURL(/celebrate/);
  await expect(show).toBeHidden({ timeout: 8000 });
});

// The drawer's lights and button (Cris, 2026-12-29): the button plays the animation and closes it.
test('the drawer’s season button plays the animation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?season=bolivia');
  await expect(page.getByTestId('season-lights')).toHaveCount(1);
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  const button = page.getByTestId('drawer-celebrate');
  await expect(button).toContainText('Toca para ver la animación');
  await button.click();
  await expect(page.locator('#site-drawer')).toHaveCount(0);
  const show = page.getByTestId('season-celebration');
  await expect(show).toContainText('¡Viva Bolivia!');
  await expect(show.locator('canvas')).toBeVisible();
  await expect(show).toBeHidden({ timeout: 8000 });
});
