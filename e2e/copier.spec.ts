import { expect, test } from '@playwright/test';
import { createUser, getDocument, listDocuments, resetEmulators, setDocument } from './emulators';
import { signIn, signOut } from './helpers';

test.beforeEach(async () => {
  await resetEmulators();
});

// INDAB Bot (Cris, 2026-12-28): the superadmin only. The pretend cTrader (CTRADER_FAKE=1) gives
// a demo account (1001) and a live one (1002). The always-on server is not part of the e2e run,
// so this checks what the page stores for it.
test('the superadmin sets up the INDAB Bot in simulation; admins never see it', async ({
  page,
}) => {
  test.slow();
  await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  const uid = await createUser('Cris Super', 'super@indab.test', { role: 'superadmin' });

  // An admin has no card and no page.
  await signIn(page, 'admin@indab.test', '/login?returnUrl=%2Ftools');
  await expect(page).toHaveURL('/tools');
  await expect(page.getByRole('heading', { name: 'Operar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'INDAB Bot' })).toHaveCount(0);
  await signOut(page);

  // The superadmin connects cTrader in Operar first (the bot uses those accounts).
  await page.route('https://id.ctrader.com/**', async (route) => {
    const url = new URL(route.request().url());
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });
  await signIn(page, 'super@indab.test', '/login?returnUrl=%2Facademy%2Ftrade');
  await expect(page).toHaveURL('/academy/trade');
  await page.getByLabel(/Entiendo los riesgos/).check();
  await page.getByRole('button', { name: 'Conectar cTrader para operar' }).click();
  await expect(page.getByTestId('trade-account')).toHaveValue('1001');

  await page.getByRole('navigation').getByRole('link', { name: 'Herramientas' }).click();
  await page.getByRole('heading', { name: 'INDAB Bot' }).click();
  await expect(page).toHaveURL('/tools/bot');
  await expect(page.getByTestId('copier-status')).toContainText('El bot aún no se ha encendido');

  // Simulation with the demo account as the master.
  await page.getByText('Simulación', { exact: true }).click();
  await page.getByTestId('copier-master').selectOption('1001');
  await page.getByRole('button', { name: 'Guardar configuración' }).click();
  await expect(page.getByText('Configuración guardada.')).toBeVisible();
  expect(await getDocument(`copiers/${uid}`)).toMatchObject({
    mode: 'dryRun',
    masterAccountId: 1001,
    ownerUid: uid,
    stops: 'distance',
  });

  // The live account as a copy: warned, and on only after the firm rules check.
  await page.getByTestId('copier-add').selectOption('1002');
  const editor = page.getByTestId('copier-editor');
  await expect(editor).toContainText('Esta es una cuenta real');
  await editor.getByLabel('Copiar en esta cuenta').check();
  await expect(editor.getByRole('button', { name: 'Guardar cuenta' })).toBeDisabled();
  await editor.getByLabel(/Revisé las reglas de esta firma/).check();
  await editor.getByLabel('Nombres de símbolos distintos').fill('XAUUSD = GOLD');
  await editor.getByRole('button', { name: 'Guardar cuenta' }).click();
  await expect(page.getByText('Cuenta guardada.')).toBeVisible();
  await expect(page.getByTestId('copy-1002')).toContainText('XAUUSD → GOLD');
  expect(await getDocument(`copiers/${uid}/copierAccounts/1002`)).toMatchObject({
    accountId: 1002,
    isLive: true,
    active: true,
    rule: { kind: 'balance' },
    rulesCheckedBy: uid,
    symbols: { XAUUSD: 'GOLD' },
  });

  // "Cerrar todo" waits for the typed word.
  await page.getByRole('button', { name: 'Cerrar todo' }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Cerrar todo' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel('Escribe CERRAR para confirmar').fill('CERRAR');
  await confirm.click();
  await expect(page.getByText('Listo. El bot lo hará apenas reciba la orden.')).toBeVisible();
  expect(await listDocuments(`copiers/${uid}/copierCommands`)).toEqual([
    expect.objectContaining({ kind: 'closeAll', confirm: 'CERRAR', by: uid }),
  ]);
});

// 2026-12-29 (Cris): a bot for each person the `bot` flag lets in, here a tester picked in
// /superadmin/features. Their bot lives under their own uid, never anyone else's.
test('a bot tester gets their own INDAB Bot', async ({ page }) => {
  const uid = await createUser('Miki Tester', 'miki@indab.test', { academy: true });
  await setDocument(`enrollments/${uid}`, {
    academy: true,
    trading: true,
    courses: [],
    updatedAt: new Date(),
  });
  await setDocument('config/features', { flags: {}, testers: { bot: [uid] } });
  await signIn(page, 'miki@indab.test', '/login?returnUrl=%2Ftools');
  await expect(page).toHaveURL('/tools');
  await page.getByRole('heading', { name: 'INDAB Bot' }).click();
  await expect(page).toHaveURL('/tools/bot');
  await expect(page.getByTestId('copier-status')).toContainText('El bot aún no se ha encendido');
});
