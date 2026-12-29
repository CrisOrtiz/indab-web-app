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
  await expect(show).toBeHidden({ timeout: 6000 });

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
  await expect(show).toBeHidden({ timeout: 6000 });
});
