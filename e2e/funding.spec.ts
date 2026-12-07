import { expect, test } from '@playwright/test';
import { createUser, getDocument, listDocuments, resetEmulators, setDocument } from './emulators';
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

test('a trader connects a funded account to Pepperstone (pretend cTrader) and it syncs', async ({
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
    size: 10000,
    startDate: start,
    monthlyGoalPct: 10,
    profitTargetPct: null,
    dailyLossPct: null,
    maxDrawdownPct: null,
    drawdownMode: 'static',
    days: {},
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
  await panel.getByRole('button', { name: 'Conectar con cTrader' }).click();

  // Back from cTrader on the same account, choosing which cTrader account to follow.
  await expect(page).toHaveURL(`/academy/funding/${uid}/pep1#broker`);
  const select = panel.getByLabel('Elige la cuenta de cTrader');
  await expect(select.locator('option')).toHaveCount(2);
  await panel.getByRole('button', { name: 'Conectar esta cuenta' }).click();
  await expect(panel).toContainText('Conectada a Pepperstone #5550001 · Demo');
  await expect(panel).toContainText('Listo, saldo actualizado desde cTrader.');

  const account = await getDocument(`users/${uid}/fundingAccounts/pep1`);
  expect(account['broker']).toMatchObject({ provider: 'ctrader', ctidTraderAccountId: 1001 });
  const days = Object.values(account['days'] as Record<string, { balance: number }>);
  expect(days.map((d) => d.balance)).toContain(10250);
  // The tokens stay on the server, out of the trader's own reach.
  expect(await listDocuments(`users/${uid}/brokerLinks`)).toHaveLength(1);

  // A second sync right away is spaced out.
  await panel.getByRole('button', { name: 'Sincronizar ahora' }).click();
  await expect(panel).toContainText('Sincronizaste hace un momento');

  // Removing access disconnects it; the days stay.
  await panel.getByRole('button', { name: 'Quitar el acceso de INDAB a cTrader' }).click();
  await expect(panel.getByRole('button', { name: 'Conectar con cTrader' })).toBeVisible();
  const after = await getDocument(`users/${uid}/fundingAccounts/pep1`);
  expect(after['broker']).toBeUndefined();
  expect(Object.keys(after['days'] as object).length).toBe(days.length);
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
  await page.getByRole('tab', { name: 'Estudiantes' }).click();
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
  await expect(page.getByRole('tab', { name: 'Estudiantes' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.locator('table.students')).toContainText('José Pérez');
  await page.getByRole('link', { name: '← Administración' }).click();
  await expect(page).toHaveURL('/admin');
});
