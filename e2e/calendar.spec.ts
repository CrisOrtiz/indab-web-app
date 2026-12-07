import { Page, expect, test } from '@playwright/test';
import { createUser, resetEmulators } from './emulators';
import { signIn } from './helpers';

const WIDGET = 'https://s3.tradingview.com/external-embedding/embed-widget-events.js';

test.beforeEach(async ({ page }) => {
  await resetEmulators();
  // Stand-in for TradingView's script, which tests must not download.
  await page.route(WIDGET, (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
});

const widgetSettings = (page: Page) =>
  page.locator(`script[src="${WIDGET}"]`).evaluate((s) => JSON.parse(s.textContent ?? ''));

const openFromTools = async (page: Page) => {
  await page.getByRole('navigation').getByRole('button', { name: 'Herramientas' }).click();
  await page
    .getByRole('menu', { name: 'Herramientas' })
    .getByRole('menuitem', { name: /Calendario económico/ })
    .click();
};

test('visitors open the economic calendar from the header tools, without a way back', async ({
  page,
}) => {
  await page.goto('/');
  await openFromTools(page);
  await expect(page).toHaveURL('/calendar');
  await expect(page.getByRole('heading', { name: 'Calendario económico', level: 1 })).toBeVisible();
  await expect
    .poll(() => widgetSettings(page))
    .toMatchObject({ countryFilter: 'us,jp', importanceFilter: '1', locale: 'es' });
  await expect(page.getByRole('link', { name: '← Academia' })).toHaveCount(0);
});

test('students open the calendar from the header tools and filter it', async ({ page }) => {
  await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await signIn(page, 'jose@indab.test');
  await expect(page).toHaveURL('/academy');
  // The academy no longer has a calendar card: it moved to the header (2026-12-07).
  await expect(page.getByRole('link', { name: /Calendario económico/ })).toHaveCount(0);
  await openFromTools(page);
  await expect(page).toHaveURL('/calendar');
  await expect(page.getByRole('heading', { name: 'Calendario económico', level: 1 })).toBeVisible();
  await expect
    .poll(() => widgetSettings(page))
    .toMatchObject({ countryFilter: 'us,jp', locale: 'es' });

  await page.getByLabel('China').check();
  await page.getByLabel('Medio', { exact: true }).check();
  await page.getByLabel('Bajo', { exact: true }).check();
  // The widget is rebuilt on the next render, not during the click.
  await expect
    .poll(() => widgetSettings(page))
    .toMatchObject({ countryFilter: 'us,jp,cn', importanceFilter: '-1,0,1' });
  await expect(page.getByRole('heading', { name: 'USD/JPY' })).toBeVisible();
});

test('old academy calendar links open the public calendar', async ({ page }) => {
  await createUser('Luis Díaz', 'luis@indab.test');
  await signIn(page, 'luis@indab.test');
  await expect(page).toHaveURL('/academy');
  await page.goto('/academy/calendar');
  await expect(page).toHaveURL('/calendar');
  await expect(page.getByRole('heading', { name: 'Calendario económico', level: 1 })).toBeVisible();
});
