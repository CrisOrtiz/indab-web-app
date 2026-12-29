import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  acceptedLegal,
  createUser,
  getDocument,
  listDocuments,
  resetEmulators,
  setDocument,
} from './emulators';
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

  // Without the tool its card is locked, with a note that an admin turns it on.
  await signIn(page, 'jose@indab.test');
  await expect(page).toHaveURL('/academy');
  await expect(page.getByRole('heading', { name: 'Práctica de trading' })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Herramientas' }).click();
  await expect(page).toHaveURL('/tools');
  await expect(page.getByRole('heading', { name: 'Calendario económico' })).toBeVisible();
  const lockedCard = page.locator('.card.locked', { hasText: 'Fondeos' });
  await expect(lockedCard).toContainText(
    'Un administrador debe habilitar esta herramienta para ti.',
  );
  await expect(page.getByRole('link', { name: /Fondeos/ })).toHaveCount(0);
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
  // Fondeos lives on the tools page (2026-12-07).
  await page.getByRole('navigation').getByRole('link', { name: 'Herramientas' }).click();
  await page.getByRole('heading', { name: 'Fondeos' }).click();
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

test('a trader connects a funded account through (pretend) cTrader and it syncs', async ({
  page,
}) => {
  const uid = await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  const start = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await setDocument(`users/${uid}/fundingAccounts/pep1`, {
    ownerId: uid,
    ownerName: 'Ana Admin',
    name: 'Pepperstone demo',
    firm: 'Pepperstone',
    kind: 'personal',
    status: 'active',
    // Typed by hand first (Cris, 2026-12-08): cTrader replaces it once connected.
    size: 5000,
    startDate: start,
    monthlyGoalPct: 10,
    profitTargetPct: null,
    dailyLossPct: null,
    maxDrawdownPct: null,
    drawdownMode: 'static',
    days: { [start]: { balance: 5123, note: 'a mano' } },
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  // cTrader's consent page answers at once, as if the trader had allowed read-only access.
  await page.route('https://id.ctrader.com/**', async (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('scope')).toBe('accounts');
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });

  await signIn(page, 'admin@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page).toHaveURL('/academy/funding');
  await page.goto(`/academy/funding/${uid}/pep1`);
  const panel = page.locator('app-broker-panel');
  await expect(panel).toContainText('solo lectura');
  await expect(panel.getByRole('heading')).toHaveText('Conexión con cTrader');
  await panel.getByRole('button', { name: 'Conectar con cTrader' }).click();

  // Back from cTrader on the same account, choosing which cTrader account to follow.
  await expect(page).toHaveURL(`/academy/funding/${uid}/pep1#broker`);
  const select = panel.getByLabel('Elige la cuenta de cTrader');
  await expect(select.locator('option')).toHaveCount(2);
  await panel.getByRole('button', { name: 'Conectar esta cuenta' }).click();
  // The app's own dialog (not the browser's) asks before replacing what was typed by hand.
  const ask = page.getByRole('dialog', { name: '¿Reemplazar tus datos con los de cTrader?' });
  await ask.getByRole('button', { name: 'Conectar y reemplazar' }).click();
  await expect(panel).toContainText('Conectada a Pepperstone #5550001 · Demo');
  await expect(panel).toContainText('Listo, saldo actualizado desde cTrader.');

  const account = await getDocument(`users/${uid}/fundingAccounts/pep1`);
  expect(account['broker']).toMatchObject({ provider: 'ctrader', ctidTraderAccountId: 1001 });
  const days = Object.values(account['days'] as Record<string, { balance: number }>);
  expect(days.map((d) => d.balance)).toContain(10250);
  expect(days.map((d) => d.balance)).not.toContain(5123);
  expect(account['size']).toBe(10000);
  // Each synced day keeps what its closed trades came to, opened with the day's eye.
  type Traded = { trades?: { count: number; symbols: { symbol: string }[] } };
  const traded = Object.values(account['days'] as Record<string, Traded>).filter((d) => d.trades);
  expect(traded).toHaveLength(1);
  expect(traded[0].trades).toMatchObject({ count: 1, symbols: [{ symbol: 'XAUUSD' }] });
  // On a connected account the owner's tap on a day opens its summary (Cris, 2026-12-16).
  await page
    .locator('app-month-days')
    .getByRole('button', { name: /: [+\-−]?\$[\d,.]+$/ })
    .last()
    .click();
  const summary = page.locator('app-day-summary-dialog dialog');
  await expect(summary).toBeVisible();
  await summary.getByRole('button', { name: 'Cerrar' }).last().click();
  await expect(summary).toBeHidden();
  // Live equity counts the (pretend) open position in the risk, and the owner can turn it off.
  const live = page.locator('app-account-insights .live');
  await expect(live).toContainText('$10,129.50');
  await expect(live).toContainText('1 posición abierta');
  await live.getByRole('switch').uncheck();
  await expect(live).toContainText('Apagado');
  await live.getByRole('switch').check();
  await expect(live).toContainText('$10,129.50');
  // The tokens stay on the server, out of the trader's own reach.
  expect(await listDocuments(`users/${uid}/brokerLinks`)).toHaveLength(1);

  // A second sync right away is spaced out: a snackbar says all is synced.
  await panel.getByRole('button', { name: 'Sincronizar ahora' }).click();
  await expect(page.getByText('Todo está sincronizado.')).toBeVisible();

  // Removing access disconnects it; the days stay.
  await panel.getByRole('button', { name: 'Quitar el acceso de INDAB a cTrader' }).click();
  await page
    .getByRole('dialog', { name: '¿Quitar el acceso de INDAB a cTrader?' })
    .getByRole('button', { name: 'Quitar acceso' })
    .click();
  await expect(panel.getByRole('button', { name: 'Conectar con cTrader' })).toBeVisible();
  const after = await getDocument(`users/${uid}/fundingAccounts/pep1`);
  expect(after['broker']).toBeUndefined();
  expect(Object.keys(after['days'] as object).length).toBe(days.length);
});

test('a trader creates a funded account straight from (pretend) cTrader', async ({ page }) => {
  const uid = await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  // cTrader's consent page answers at once, as if the trader had allowed read-only access.
  await page.route('https://id.ctrader.com/**', async (route) => {
    const url = new URL(route.request().url());
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });

  await signIn(page, 'admin@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page).toHaveURL('/academy/funding');
  await page.getByRole('button', { name: 'Agregar mi primera cuenta' }).click();
  const dialog = page.locator('app-account-form dialog');
  await dialog.getByText('Desde cTrader').click();
  await dialog.getByRole('button', { name: 'Conectar con cTrader' }).click();

  // Back from cTrader, the form opens again to pick the cTrader account.
  await expect(page).toHaveURL('/academy/funding');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Elige la cuenta de cTrader').locator('option')).toHaveCount(2);
  await expect(dialog).toContainText('Saldo actual en cTrader: $10,250.00');
  await expect(dialog.getByLabel('Nombre o número')).toHaveValue('Pepperstone #5550001');
  await dialog.getByRole('button', { name: 'Crear cuenta' }).click();

  // The new account opens with its size, start and days from cTrader.
  await expect(page).toHaveURL(new RegExp(`/academy/funding/${uid}/[A-Za-z0-9]+$`));
  await expect(page.locator('app-broker-panel')).toContainText(
    'Conectada a Pepperstone #5550001 · Demo',
  );
  const id = page.url().split('/').at(-1)!;
  const account = await getDocument(`users/${uid}/fundingAccounts/${id}`);
  expect(account['size']).toBe(10000);
  const days = account['days'] as Record<string, { balance: number; deposit?: number }>;
  const first = Object.keys(days).sort()[0];
  expect(account['startDate']).toBe(first);
  // The deposit that opened the account is its size, not a deposit.
  expect(days[first].deposit).toBeUndefined();
  expect(Object.values(days).map((d) => d.balance)).toContain(10250);

  // A connected day is only read on the side; its window edits what each movement was for
  // (Cris, 2026-12-15 and 2026-12-16).
  await expect(page.locator('#registrar input')).toHaveCount(0);
  const month = page.locator('app-month-days');
  const back = month.getByRole('button', { name: 'Mes anterior' });
  while (await back.isEnabled()) await back.click();
  await month
    .getByRole('button', { name: /^Editar el/ })
    .last()
    .click();
  const summary = page.locator('app-day-summary-dialog dialog');
  const flow = summary.locator('.move.flow');
  await expect(flow).toContainText('Depósito de cTrader · $10,000.00');
  await expect(flow).toContainText('Apertura de la cuenta');
  await expect(flow.locator('input')).toHaveCount(0);
  await flow.getByLabel('Categoría').selectOption('own');
  await summary.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText(/Listo, guardamos el/)).toBeVisible();
  const saved = await getDocument(`users/${uid}/fundingAccounts/${id}`);
  const day = (saved['days'] as Record<string, Record<string, unknown>>)[first];
  expect(day['moves']).toEqual([{ type: 'own', amount: 10000, opening: true }]);
  expect(day['flows']).toMatchObject([{ kind: 'deposit', amount: 10000, opening: true }]);
  expect(day['deposit']).toBeUndefined();
});

test('a student shares a funded account with one mentor and an admin only', async ({ page }) => {
  const admin = await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  const luis = await createUser('Luis Mentor', 'luis@indab.test', { role: 'trainer' });
  await createUser('Bea Mentora', 'bea@indab.test', { role: 'trainer' });
  const uid = await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await setDocument(`enrollments/${uid}`, { academy: true, courses: [], funding: true });
  // José's mentorship is Luis's, so Luis comes first as "Tu mentor".
  await setDocument('mentorships/m1', {
    name: 'Grupo 1',
    description: '',
    mentorIds: [luis],
    startDate: '2026-12-01',
    endDate: null,
    active: true,
    createdBy: admin,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await setDocument(`users/${uid}`, {
    uid,
    email: 'jose@indab.test',
    displayName: 'José Pérez',
    role: 'student',
    birthDate: '1990-05-15',
    mentorshipIds: ['m1'],
    createdAt: new Date(),
    legal: acceptedLegal(),
  });
  await setDocument(`users/${uid}/fundingAccounts/f1`, {
    ownerId: uid,
    ownerName: 'José Pérez',
    name: 'FTMO 10K',
    firm: 'FTMO',
    kind: 'evaluation',
    status: 'active',
    size: 10000,
    startDate: '2026-12-01',
    monthlyGoalPct: 10,
    profitTargetPct: 10,
    dailyLossPct: 5,
    maxDrawdownPct: 10,
    drawdownMode: 'static',
    visibleToMentors: true,
    days: {},
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  // Nobody on staff sees it until José picks them, even with the old "visible" switch on.
  await signIn(page, 'admin@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await page.getByRole('tab', { name: 'Compartidas conmigo' }).click();
  await expect(page.getByText('Ningún estudiante compartió una cuenta todavía.')).toBeVisible();
  await signOut(page);

  await signIn(page, 'jose@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page).toHaveURL('/academy/funding');
  await page.goto(`/academy/funding/${uid}/f1`);
  await expect(page.locator('.sharing')).toHaveText('Privada: solo tú la ves.');
  await page.getByRole('button', { name: 'Compartir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Compartir esta cuenta' });
  const people = dialog.locator('.person');
  await expect(people).toHaveCount(3);
  await expect(people.first()).toContainText('Luis Mentor');
  await expect(people.first()).toContainText('Tu mentor');
  await dialog.getByLabel(/Luis Mentor/).check();
  await dialog.getByLabel(/Ana Admin/).check();
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.locator('.sharing')).toHaveText('La ven: Luis Mentor, Ana Admin');
  const account = await getDocument(`users/${uid}/fundingAccounts/f1`);
  expect(account).toMatchObject({ sharedWith: [luis, admin] });
  expect(account?.['visibleToMentors']).toBeUndefined();
  await signOut(page);

  // Luis and the admin see it; Bea does not.
  await signIn(page, 'luis@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page.locator('table.students')).toContainText('José Pérez');
  await signOut(page);
  await signIn(page, 'bea@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page.getByText('Ningún estudiante compartió una cuenta todavía.')).toBeVisible();
  await signOut(page);
  // The admin opens it from the admin page's 'Monitor de fondeos' card, on the students tab.
  await signIn(page, 'admin@indab.test', '/login?returnUrl=%2Fadmin');
  await expect(page).toHaveURL('/admin');
  await page.getByRole('link', { name: /Monitor de fondeos/ }).click();
  await expect(page).toHaveURL('/academy/funding?tab=students');
  await expect(page.getByRole('tab', { name: 'Compartidas conmigo' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('table.students')).toContainText('José Pérez');
  await page.getByRole('link', { name: '← Administración' }).click();
  await expect(page).toHaveURL('/admin');
});

test('a trader exports funded accounts to Excel and a PDF report for investors', async ({
  page,
}) => {
  const uid = await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await setDocument(`enrollments/${uid}`, { academy: true, courses: [], funding: true });
  const account = (name: string, extra: Record<string, unknown> = {}) => ({
    ownerId: uid,
    ownerName: 'José Pérez',
    name,
    firm: 'FTMO',
    kind: 'funded',
    status: 'active',
    size: 10000,
    startDate: '2026-10-01',
    monthlyGoalPct: 10,
    profitTargetPct: null,
    dailyLossPct: null,
    maxDrawdownPct: null,
    drawdownMode: 'static',
    days: {
      '2026-10-01': { balance: 10150 },
      '2026-10-02': { balance: 10420, note: 'NFP' },
      '2026-11-03': { balance: 10700 },
    },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  });
  await setDocument(
    `users/${uid}/fundingAccounts/f1`,
    account('FTMO 10K', {
      sources: [{ id: 's1', name: 'Luis', amount: 4000, mode: 'fixed', pct: 3 }],
    }),
  );
  await setDocument(`users/${uid}/fundingAccounts/f2`, account('Pepperstone propia'));

  await signIn(page, 'jose@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page.locator('li.account')).toHaveCount(2);
  await page.getByRole('button', { name: 'Exportar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Exportar fondeos' });
  await expect(dialog.getByRole('checkbox', { name: /FTMO 10K/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /Pepperstone propia/ })).toBeChecked();

  // The Excel: every account's history, a real .xlsx (a zip).
  const [excel] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Descargar Excel' }).click(),
  ]);
  expect(excel.suggestedFilename()).toMatch(/^indab-fondeos-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const xlsx = readFileSync((await excel.path())!);
  expect(xlsx.subarray(0, 2).toString()).toBe('PK');

  // The PDF: one account, a title for the investor, no daily detail.
  await dialog.getByRole('button', { name: 'Ninguna' }).click();
  // Wait for the boxes to clear, or check() could see the old tick and do nothing.
  await expect(dialog.getByRole('checkbox', { name: /FTMO 10K/ })).not.toBeChecked();
  await dialog.getByRole('checkbox', { name: /FTMO 10K/ }).check();
  await expect(dialog.getByRole('checkbox', { name: /Pepperstone propia/ })).not.toBeChecked();
  await dialog.getByLabel('Preparado para (opcional)').fill('Comité');
  await dialog.getByRole('checkbox', { name: 'Detalle diario' }).uncheck();
  await expect(dialog.getByRole('checkbox', { name: 'Notas de cada día' })).toBeDisabled();
  await dialog.screenshot({ path: 'test-results/funding-export-dialog.png' });
  const [pdf] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Descargar PDF' }).click(),
  ]);
  expect(pdf.suggestedFilename()).toMatch(/^indab-fondeos-ftmo-10k-\d{4}-\d{2}-\d{2}\.pdf$/);
  const report = readFileSync((await pdf.path())!);
  expect(report.subarray(0, 5).toString()).toBe('%PDF-');
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  // A report for Luis alone: his returns and moves, nothing about the account or others.
  await dialog.locator('.segmented label', { hasText: 'Para un inversor' }).click();
  await expect(dialog.getByRole('combobox', { name: /^Inversor/ })).toHaveValue('Luis');
  // What the user wrote in "Preparado para" stays; empty, it would take his name.
  await expect(dialog.getByLabel('Preparado para (opcional)')).toHaveValue('Comité');
  await expect(dialog.getByRole('checkbox', { name: 'Resumen general' })).toHaveCount(0);
  await expect(dialog.getByRole('checkbox', { name: 'Su rendimiento por mes' })).toBeChecked();
  // Only his kinds of money moves can be listed.
  await expect(dialog.getByRole('checkbox', { name: 'Pago de rendimiento' })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'Retiro de mi ganancia' })).toHaveCount(0);
  // Preview first: the pages drawn in the app, then download from there.
  await dialog.getByRole('button', { name: 'Vista previa' }).click();
  const preview = page.getByRole('dialog', { name: 'Vista previa del reporte' });
  await expect(preview.locator('canvas').first()).toBeVisible();
  await expect(preview.getByRole('alert')).toHaveCount(0);
  const [forLuis] = await Promise.all([
    page.waitForEvent('download'),
    preview.getByRole('button', { name: 'Descargar PDF' }).click(),
  ]);
  await preview.getByRole('button', { name: 'Volver' }).click();
  expect(
    readFileSync((await forLuis.path())!)
      .subarray(0, 5)
      .toString(),
  ).toBe('%PDF-');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cerrar' }).first().click();

  // From an account's page only that account is ticked.
  await page.getByRole('link', { name: 'Pepperstone propia' }).first().click();
  await page.getByRole('button', { name: 'Exportar' }).click();
  await expect(dialog.getByRole('checkbox', { name: /Pepperstone propia/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /FTMO 10K/ })).toHaveCount(0);

  // A withdrawal that paid Luis his return shows as paid to him.
  await dialog.getByRole('button', { name: 'Cerrar' }).first().click();
  await page.getByRole('link', { name: '← Fondeos' }).click();
  await page.getByRole('link', { name: 'FTMO 10K' }).first().click();
  await page.getByLabel('¿Hubo retiro o depósito este día?').check();
  const move = page.locator('.moves .move').first();
  await move.locator('select').first().selectOption('payout');
  await expect(move.locator('select').nth(1)).toHaveValue('s1');
  await move.locator('input').fill('120');
  const balance = page.getByLabel('Saldo al cierre (USD)');
  await balance.fill('10580');
  await page.getByRole('button', { name: 'Guardar día' }).click();
  await expect(page.locator('.notice')).toContainText('Listo, guardamos');
  const luis = page.locator('app-sources-panel tbody tr').first();
  await expect(luis).toContainText('Luis');
  await expect(luis.locator('td').nth(3)).toHaveText('$120.00');

  // On a phone nothing runs past the screen: the investors become cards.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('app-sources-panel thead')).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/funding-account-phone.png', fullPage: true });
});

test("a trader marks investors' return goals on the balance chart", async ({ page }) => {
  const uid = await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await setDocument(`enrollments/${uid}`, { academy: true, courses: [], funding: true });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
  await setDocument(`users/${uid}/fundingAccounts/f1`, {
    ownerId: uid,
    ownerName: 'José Pérez',
    name: 'Cuenta Eleva',
    firm: 'Pepperstone',
    kind: 'personal',
    status: 'active',
    size: 10000,
    startDate: `${today.slice(0, 7)}-01`,
    monthlyGoalPct: 10,
    profitTargetPct: null,
    dailyLossPct: null,
    maxDrawdownPct: null,
    drawdownMode: 'static',
    sources: [{ id: 's1', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 }],
    days: { [today]: { balance: 10300 } },
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await signIn(page, 'jose@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page).toHaveURL('/academy/funding');
  await page.goto(`/academy/funding/${uid}/f1`);
  await page.getByRole('button', { name: 'Metas' }).click();
  const dialog = page.getByRole('dialog', { name: 'Líneas de meta' });
  // The first line is Juan's agreed 5% on $5,000.
  const first = dialog.getByRole('group', { name: 'Meta 1' });
  await expect(first.getByLabel('Nombre')).toHaveValue('Retorno de Juan');
  await expect(first.getByLabel('Retorno del inversor (USD)')).toHaveValue('250');
  await expect(first).toContainText('La línea queda en $10,250.00 este mes.');
  await dialog.getByRole('button', { name: 'Añadir meta' }).click();
  const second = dialog.getByRole('group', { name: 'Meta 2' });
  await second.getByLabel('Tipo').selectOption('pct');
  await second.getByLabel('Nombre').fill('Meta inversores');
  await second.getByLabel('Rendimiento (%)').fill('8');
  await dialog.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Listo, guardamos las metas del gráfico.')).toBeVisible();

  const legend = page.locator('app-balance-chart .legend');
  await expect(legend).toContainText('Retorno de Juan · $10,250.00');
  await expect(legend).toContainText('alcanzada');
  await expect(legend).toContainText('Meta inversores · $10,800.00');
  await expect(page.locator('app-balance-chart line.target')).toHaveCount(2);
  // The values at the right edge are plain text: no dashed outline from the lines' styles. The
  // starting balance sits on the left (Cris, 2026-12-28).
  await expect(page.locator('app-balance-chart text.line-value.start')).toHaveCount(1);
  const values = page.locator('app-balance-chart text.line-value');
  await expect(values).toHaveCount(5);
  for (const value of await values.all()) {
    await expect(value).toHaveCSS('stroke', 'none');
  }
  const account = await getDocument(`users/${uid}/fundingAccounts/f1`);
  expect(account?.['goalLines']).toMatchObject([
    { label: 'Retorno de Juan', kind: 'investor', value: 250, sourceId: 's1' },
    { label: 'Meta inversores', kind: 'pct', value: 8 },
  ]);
});

test('a trader filters and pages the logged days and opens a long note', async ({ page }) => {
  const uid = await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await setDocument(`enrollments/${uid}`, { academy: true, courses: [], funding: true });
  // Ten days of last month, which is always whole, so the test passes on any date.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
  const [y, m] = today.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const days: Record<string, { balance: number; note?: string }> = {};
  for (let n = 1; n <= 10; n++) {
    days[`${last}-${String(n).padStart(2, '0')}`] = { balance: 10000 + (n % 2 ? 100 * n : -50) };
  }
  const longNote =
    'En la venta continué con el sentido contrario del día anterior, pero logré ver estructura en ' +
    'temporalidades más grandes y vi una oportunidad buena. Esperé la confirmación, entré con ' +
    'medio lote y cerré en el objetivo sin mover el stop. Mañana repito el mismo plan.';
  days[`${last}-10`].note = longNote;
  await setDocument(`users/${uid}/fundingAccounts/f1`, {
    ownerId: uid,
    ownerName: 'José Pérez',
    name: 'Cuenta diario',
    firm: 'Pepperstone',
    kind: 'personal',
    status: 'active',
    size: 10000,
    startDate: `${last}-01`,
    monthlyGoalPct: 10,
    profitTargetPct: null,
    dailyLossPct: null,
    maxDrawdownPct: null,
    drawdownMode: 'static',
    days,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'jose@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  // Wait for the sign-in to land before opening the account, or the navigation cuts it short.
  await expect(page).toHaveURL('/academy/funding');
  await page.goto(`/academy/funding/${uid}/f1`);
  const month = page.locator('app-month-days');
  await month.getByRole('button', { name: 'Mes anterior' }).click();
  const list = month.locator('.days li');

  // Ten days a page, newest first; 5, 10, 15 or 30 can be picked (Cris, 2026-12-29).
  await expect(list).toHaveCount(10);
  await month.getByTestId('pager-size').selectOption('5');
  await expect(list).toHaveCount(5);
  await expect(month.locator('app-pager')).toContainText('Página 1 de 2');
  await month.locator('app-pager').getByRole('button', { name: 'Siguiente' }).click();
  await expect(list).toHaveCount(5);

  // The long note is cut to three lines and opens on a tap.
  await month.getByLabel('Mostrar').selectOption('note');
  await expect(list).toHaveCount(1);
  await expect(month).toContainText('1 día');
  const note = list.locator('.note');
  await expect(note).toHaveClass(/clamped/);
  const lineHeight = await note.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  expect((await note.boundingBox())!.height).toBeLessThanOrEqual(lineHeight * 3 + 2);
  const more = list.getByRole('button', { name: 'Ver más' });
  await more.click();
  await expect(note).not.toHaveClass(/clamped/);
  await expect(list.getByRole('button', { name: 'Ver menos' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );

  await month.getByLabel('Mostrar').selectOption('loss');
  await expect(list).toHaveCount(5);
  await expect(month.locator('app-pager nav')).toHaveCount(0);
});

test('a trader must type the account name to delete a funded account', async ({ page }) => {
  const uid = await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await setDocument(`enrollments/${uid}`, { academy: true, courses: [], funding: true });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
  await setDocument(`users/${uid}/fundingAccounts/f1`, {
    ownerId: uid,
    ownerName: 'José Pérez',
    name: 'Cuenta Eleva',
    firm: 'Pepperstone',
    kind: 'personal',
    status: 'active',
    size: 10000,
    startDate: `${today.slice(0, 7)}-01`,
    monthlyGoalPct: 10,
    profitTargetPct: null,
    dailyLossPct: null,
    maxDrawdownPct: null,
    drawdownMode: 'static',
    sources: [{ id: 's1', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 }],
    days: { [today]: { balance: 10300 } },
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await signIn(page, 'jose@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page).toHaveURL('/academy/funding');
  await page.goto(`/academy/funding/${uid}/f1`);
  await page.getByRole('button', { name: 'Acciones de la cuenta' }).click();
  await page.getByRole('menuitem', { name: 'Eliminar' }).click();
  const dialog = page.getByRole('dialog', { name: '¿Eliminar esta cuenta para siempre?' });
  await expect(dialog).toContainText('Cuenta Eleva');
  await expect(dialog).toContainText('1 día registrado');
  await expect(dialog).toContainText('1 inversor y lo que se le debe');
  const confirm = dialog.getByRole('button', { name: 'Eliminar para siempre' });
  await expect(confirm).toBeDisabled();

  // Changing their mind keeps it.
  await dialog.getByRole('button', { name: 'No, conservar' }).click();
  await expect(dialog).toBeHidden();
  expect(await listDocuments(`users/${uid}/fundingAccounts`)).toHaveLength(1);

  await page.getByRole('button', { name: 'Acciones de la cuenta' }).click();
  await page.getByRole('menuitem', { name: 'Eliminar' }).click();
  const name = dialog.getByLabel(/escribe el nombre de la cuenta/);
  await name.fill('Cuenta');
  await expect(confirm).toBeDisabled();
  await name.fill('cuenta eleva');
  await confirm.click();
  await expect(page).toHaveURL('/academy/funding');
  expect(await listDocuments(`users/${uid}/fundingAccounts`)).toHaveLength(0);
});

test('a trader drags the account cards into their own order and leaves a demo out of the goal', async ({
  page,
}) => {
  const uid = await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await setDocument(`enrollments/${uid}`, { academy: true, courses: [], funding: true });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
  for (const [id, name, size] of [
    ['f1', 'Cuenta A', 10000],
    ['f2', 'Cuenta B', 20000],
    ['f3', 'Demo C', 100000],
  ] as const) {
    await setDocument(`users/${uid}/fundingAccounts/${id}`, {
      ownerId: uid,
      ownerName: 'José Pérez',
      name,
      firm: 'Pepperstone',
      kind: 'personal',
      status: 'active',
      size,
      startDate: `${today.slice(0, 7)}-01`,
      monthlyGoalPct: 10,
      profitTargetPct: null,
      dailyLossPct: null,
      maxDrawdownPct: null,
      drawdownMode: 'static',
      days: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  // The push prompt would appear above the cards a moment after the page opens and shift them
  // under the pointer, so it is marked as already dismissed.
  await page.addInitScript((id) => localStorage.setItem('indab.pushPrompt', id), uid);
  await signIn(page, 'jose@indab.test', '/login?returnUrl=%2Facademy%2Ffunding');
  await expect(page).toHaveURL('/academy/funding');
  const names = page.locator('li.account h3');
  await expect(names).toHaveText(['Cuenta A', 'Cuenta B', 'Demo C']);

  // The demo's card is dragged by its grip over Cuenta B, then on to the front.
  const card = (name: string) =>
    page.locator('li.account', { has: page.getByRole('heading', { name }) });
  const over = async (name: string) => {
    const box = (await card(name).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  };
  await page.getByRole('button', { name: 'Mover Demo C' }).hover();
  await page.mouse.down();
  await over('Cuenta B');
  await expect(names).toHaveText(['Cuenta A', 'Demo C', 'Cuenta B']);
  await over('Cuenta A');
  await expect(names).toHaveText(['Demo C', 'Cuenta A', 'Cuenta B']);
  await page.mouse.up();
  await expect
    .poll(async () =>
      (await listDocuments(`users/${uid}/fundingAccounts`))
        .sort((a, b) => Number(a['position']) - Number(b['position']))
        .map((a) => a['name']),
    )
    .toEqual(['Demo C', 'Cuenta A', 'Cuenta B']);

  // The order stays after a reload; the arrow keys move a card too.
  await page.reload();
  await expect(names).toHaveText(['Demo C', 'Cuenta A', 'Cuenta B']);
  await page.getByRole('button', { name: 'Mover Cuenta B' }).press('ArrowLeft');
  await expect(names).toHaveText(['Demo C', 'Cuenta B', 'Cuenta A']);

  // The demo is left out of the month's goal.
  const band = page.locator('app-goal-band');
  await expect(band).toContainText('$13,000.00');
  await band.getByRole('button', { name: 'Cuentas en la meta' }).click();
  await page.getByRole('checkbox', { name: /Demo C/ }).uncheck();
  await expect(band).toContainText('2 de 3 cuentas activas');
  await expect(band).toContainText('$3,000.00');
});
