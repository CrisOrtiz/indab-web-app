import { Page, expect } from '@playwright/test';
import { PASSWORD } from './emulators';

export async function signIn(page: Page, email: string, path = '/login'): Promise<void> {
  await page.goto(path);
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Ingresar' }).click();
}

export async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL('/');
}

export const nav = (page: Page) => page.getByRole('navigation');

/**
 * Ends the open practice or evaluation session, confirming in the dialog that asks first.
 * `withoutEntries`: free practice without a single entry, which the dialog warns is not saved.
 */
export async function endSession(page: Page, withoutEntries = false): Promise<void> {
  await page.getByRole('button', { name: 'Terminar sesión' }).click();
  const dialog = page.getByRole('dialog', { name: '¿Terminar la sesión?' });
  await dialog
    .getByRole('button', {
      name: withoutEntries ? 'Sí, terminar sin guardar' : 'Sí, terminar sesión',
    })
    .click();
  await expect(dialog).toBeHidden();
}

/** The chart's timeframe dropdown (Cris, 2026-12-10). */
export const timeframeMenu = (page: Page) => page.getByTestId('timeframe-menu');

/** Picks a timeframe from the chart's dropdown and waits until the button shows it. */
export async function pickTimeframe(page: Page, label: string, tap = false): Promise<void> {
  const trigger = timeframeMenu(page);
  await (tap ? trigger.tap() : trigger.click());
  const item = page.getByRole('menuitemradio', { name: label, exact: true });
  await (tap ? item.tap() : item.click());
  await expect(trigger).toHaveText(new RegExp(`^\\s*${label}\\b`));
}

/** A tool of the chart's drawings window (Cris, 2026-12-11), once the window is open. */
export const drawingTool = (page: Page, name: string) =>
  page.getByTestId('drawings-window').getByRole('button', { name, exact: true });

/** Closes the chart's indicators or drawings window with its ×. */
export async function closeWindow(page: Page): Promise<void> {
  const window = page.locator('app-indicators-window dialog, app-drawings-window dialog');
  await window.getByRole('button', { name: 'Cerrar' }).click();
  await expect(window).toHaveCount(0);
}
