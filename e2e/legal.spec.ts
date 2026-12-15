import { expect, test } from '@playwright/test';
import { LEGAL_VERSION } from '../src/app/core/legal/legal';
import { createUser, getDocument, resetEmulators } from './emulators';
import { signIn } from './helpers';

test.beforeEach(resetEmulators);

test('anyone reads the risk notice, terms and privacy note from the footer', async ({ page }) => {
  await page.goto('/calendar');
  await page.locator('app-footer').getByRole('link', { name: 'Términos y privacidad' }).click();
  await expect(page).toHaveURL('/legal');
  await expect(page).toHaveTitle('Términos y privacidad | INDAB');
  for (const name of ['Aviso de riesgo', 'Términos de uso', 'Nota de privacidad']) {
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
  }
  await expect(page.getByText('No son asesoría financiera')).toBeVisible();
});

test('a user who accepted an older version accepts the new one before going on', async ({
  page,
}) => {
  const uid = await createUser('Ana', 'ana@indab.test', { academy: true, legal: '2000-01-01' });
  await page.goto('/profile');
  await signIn(page, 'ana@indab.test', page.url());
  await expect(page).toHaveURL('/account-setup?returnUrl=%2Fprofile');
  await expect(page.getByRole('heading', { name: 'Antes de seguir' })).toBeVisible();

  // The other pages wait until they accept.
  await page.goto('/academy');
  await expect(page).toHaveURL('/account-setup?returnUrl=%2Facademy');

  await page.getByText('Nota de privacidad', { exact: true }).click();
  await expect(page.getByText('Santiago de Chile')).toBeVisible();
  await page.getByLabel('Leí y acepto el aviso de riesgo').check();
  await page.getByRole('button', { name: 'Aceptar y continuar' }).click();
  await expect(page).toHaveURL('/academy');
  expect(await getDocument(`users/${uid}`)).toMatchObject({ legal: { version: LEGAL_VERSION } });

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hola, Ana' })).toBeVisible();
});

test('a user who never accepted is asked once', async ({ page }) => {
  await createUser('Ana', 'ana@indab.test', { legal: null });
  await signIn(page, 'ana@indab.test');
  await expect(page).toHaveURL('/account-setup?returnUrl=%2Facademy');
  await page.getByLabel('Leí y acepto el aviso de riesgo').check();
  await page.getByRole('button', { name: 'Aceptar y continuar' }).click();
  await expect(page).toHaveURL('/academy');

  await page.goto('/profile');
  await expect(page).toHaveURL('/profile');
});
