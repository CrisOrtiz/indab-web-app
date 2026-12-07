import { expect, test } from '@playwright/test';
import { createUser, getDocument, listDocuments, resetEmulators } from './emulators';
import { signIn, signOut } from './helpers';

test.beforeEach(async ({ page }) => {
  await resetEmulators();
  page.on('dialog', (dialog) => dialog.accept());
});

test('an admin turns on funded accounts and the student logs a day toward the goal', async ({
  page,
}) => {
  await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  const uid = await createUser('José Pérez', 'jose@indab.test', { academy: true });

  // Without the tool the header's tools menu has only the calendar.
  await signIn(page, 'jose@indab.test');
  await expect(page).toHaveURL('/academy');
  await expect(page.getByRole('heading', { name: 'Práctica de trading' })).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: 'Herramientas' }).click();
  await expect(page.getByRole('menuitem', { name: /Calendario económico/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Fondeos/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await signOut(page);

  // The admin turns it on for this student only.
  await signIn(page, 'admin@indab.test', '/login?returnUrl=%2Fadmin%2Fusers');
  await expect(page).toHaveURL('/admin/users');
  await page.getByLabel('Fondeos de José Pérez').check();
  await expect(page.getByText('José Pérez ahora puede usar Fondeos.')).toBeVisible();
  expect(await getDocument(`enrollments/${uid}`)).toMatchObject({ academy: true, funding: true });
  await signOut(page);

  // The student adds an account.
  await signIn(page, 'jose@indab.test');
  await expect(page).toHaveURL('/academy');
  // Fondeos lives in the header's tools menu (2026-12-07).
  await page.getByRole('navigation').getByRole('button', { name: 'Herramientas' }).click();
  await page.getByRole('menuitem', { name: /Fondeos/ }).click();
  await expect(page).toHaveURL('/academy/funding');
  await expect(page.getByRole('heading', { name: 'Empieza con tu primera cuenta' })).toBeVisible();
  await page.getByRole('button', { name: 'Agregar mi primera cuenta' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nueva cuenta' });
  await dialog.getByLabel('Nombre o número').fill('FTMO 10K');
  await dialog.getByLabel('Prop firm o broker').fill('FTMO');
  await dialog.getByLabel('Tamaño de la cuenta (USD)').fill('10000');
  await dialog.getByRole('button', { name: 'Crear cuenta' }).click();

  // It opens the account, ready to log the day.
  await expect(page.getByRole('heading', { name: 'FTMO 10K', level: 1 })).toBeVisible();
  await expect(page.getByText('Te falta $1,000.00')).toBeVisible();
  const balance = page.getByLabel('Saldo al cierre (USD)');
  await expect(balance).toHaveValue('10000');
  await balance.fill('10250');
  await expect(page.locator('.preview')).toContainText('+$250.00');
  await page.getByRole('button', { name: 'Guardar día' }).click();
  await expect(page.getByText(/Listo, guardamos el/)).toBeVisible();
  await expect(page.getByText('Te falta $750.00')).toBeVisible();
  await expect(page.locator('.days li')).toHaveCount(1);

  const [account] = await listDocuments(`users/${uid}/fundingAccounts`);
  expect(account).toMatchObject({ name: 'FTMO 10K', size: 10000, monthlyGoalPct: 10 });
  expect(Object.values(account['days'] as object)).toEqual([{ balance: 10250 }]);

  // Back on the list the card says today is logged.
  await page.getByRole('link', { name: '← Fondeos' }).click();
  await expect(page.locator('li.account')).toContainText('Hoy registrado');
  await expect(page.locator('app-goal-band')).toContainText('25%');
});
