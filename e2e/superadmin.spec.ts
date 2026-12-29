import { expect, test } from '@playwright/test';
import { createUser, listDocuments, resetEmulators } from './emulators';
import { signIn, signOut } from './helpers';

test.beforeEach(async () => {
  await resetEmulators();
  await createUser('Cris Super', 'super@indab.test', { role: 'superadmin' });
  await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  await createUser('José Pérez', 'jose@indab.test', { academy: true });
});

test('only the superadmin opens the panel; admins no longer see the server check', async ({
  page,
}) => {
  await signIn(page, 'admin@indab.test', '/login?returnUrl=%2Fadmin');
  await expect(page).toHaveURL('/admin');
  await expect(page.getByRole('heading', { name: 'Usuarios' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Comprobar servidor' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Panel de superadmin' })).toHaveCount(0);
  await page.goto('/superadmin');
  await expect(page).toHaveURL('/admin');
  await signOut(page);

  await signIn(page, 'super@indab.test', '/login?returnUrl=%2Fadmin');
  await expect(page).toHaveURL('/admin');
  await page.getByRole('heading', { name: 'Panel de superadmin' }).click();
  await expect(page).toHaveURL('/superadmin');
  await page.getByRole('button', { name: 'Comprobar servidor', exact: true }).click();
  await expect(page.getByText('El servidor responde (southamerica-west1).')).toBeVisible();
  // App Check stays off against the emulators.
  await expect(page.getByText(/App Check todavía no verifica/)).toBeVisible();
  // The real-time server and the bot: the bot's heartbeat shows at once (never started here).
  const live = page.getByRole('region', { name: 'Servidor en tiempo real e INDAB Bot' });
  await expect(live.getByText('Nadie encendió un bot todavía.')).toBeVisible();
  await expect(live.getByRole('link', { name: /Abrir INDAB Bot/ })).toHaveAttribute(
    'href',
    '/tools/bot',
  );
  await expect(page.getByRole('link', { name: /Abrir en Google Cloud/ })).toHaveAttribute(
    'href',
    /console\.cloud\.google\.com\/logs/,
  );
});

test('the superadmin keeps a section for admins while it is in development', async ({ page }) => {
  await signIn(page, 'super@indab.test', '/login?returnUrl=%2Fsuperadmin%2Ffeatures');
  await expect(page).toHaveURL('/superadmin/features');
  const ranking = page.getByTestId('feature-ranking');
  await expect(ranking.getByRole('button', { name: 'Todos' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await ranking.getByRole('button', { name: 'Solo admins' }).click();
  await expect(page.getByRole('status')).toContainText('Ranking: ahora lo ve «Solo admins».');
  await signOut(page);

  // The student no longer sees it, not even by its address.
  await signIn(page, 'jose@indab.test');
  await expect(page).toHaveURL('/academy');
  await expect(page.getByRole('heading', { name: 'Práctica de trading' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ranking' })).toHaveCount(0);
  await page.goto('/academy/ranking');
  await expect(page).toHaveURL('/academy');
  await signOut(page);

  // Admins see everything but superadmin-only sections.
  await signIn(page, 'admin@indab.test');
  await expect(page).toHaveURL('/academy');
  await expect(page.getByRole('heading', { name: 'Ranking' })).toBeVisible();
});

test('the superadmin keeps a section for themself and lets picked people test it', async ({
  page,
}) => {
  await createUser('Eva Mamani', 'eva@indab.test', { academy: true });
  await signIn(page, 'super@indab.test', '/login?returnUrl=%2Fsuperadmin%2Ffeatures');
  await expect(page).toHaveURL('/superadmin/features');
  const ranking = page.getByTestId('feature-ranking');
  await ranking.getByRole('button', { name: 'Solo superadmin' }).click();
  await expect(page.getByRole('status')).toContainText('Ranking: ahora lo ve «Solo superadmin».');
  await ranking.getByRole('button', { name: '+ Agregar persona' }).click();
  await ranking.getByRole('searchbox', { name: 'Buscar por nombre o correo' }).fill('jose');
  await ranking.getByRole('button', { name: /José Pérez/ }).click();
  await expect(page.getByRole('status')).toContainText('José Pérez ahora puede probar Ranking.');
  await expect(ranking.getByRole('button', { name: 'Quitar a José Pérez' })).toBeVisible();
  await signOut(page);

  // Other admins don't see a superadmin-only section.
  await signIn(page, 'admin@indab.test');
  await expect(page).toHaveURL('/academy');
  await expect(page.getByRole('heading', { name: 'Práctica de trading' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ranking' })).toHaveCount(0);
  await signOut(page);

  // A student who wasn't picked doesn't either.
  await signIn(page, 'eva@indab.test');
  await expect(page).toHaveURL('/academy');
  await expect(page.getByRole('heading', { name: 'Práctica de trading' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ranking' })).toHaveCount(0);
  await signOut(page);

  // The picked tester does.
  await signIn(page, 'jose@indab.test');
  await expect(page).toHaveURL('/academy');
  await page.getByRole('heading', { name: 'Ranking' }).click();
  await expect(page).toHaveURL('/academy/ranking');
});

test('errors people run into reach the superadmin’s error log', async ({ page }) => {
  await signIn(page, 'jose@indab.test');
  await expect(page).toHaveURL('/academy');
  // An uncaught error in the page, as a bug would throw it.
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('e2e: something broke');
    });
  });
  await expect
    .poll(async () => (await listDocuments('appErrors')).map((e) => e['message']))
    .toContain('e2e: something broke');
  await signOut(page);

  await signIn(page, 'super@indab.test', '/login?returnUrl=%2Fsuperadmin%2Ferrors');
  await expect(page).toHaveURL('/superadmin/errors');
  const entry = page.getByTestId('app-errors').locator('li', { hasText: 'e2e: something broke' });
  await expect(entry).toContainText('José Pérez');
  await expect(entry).toContainText('/academy');
  await entry.getByRole('button', { name: 'Borrar: e2e: something broke' }).click();
  await expect(page.getByRole('status')).toContainText('Se borró 1 error.');
  await expect(page.getByText('No hay errores registrados.')).toBeVisible();
});
