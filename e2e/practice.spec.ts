import { Locator, WebSocketRoute, expect, test } from '@playwright/test';
import { createUser, listDocuments, resetEmulators, setDocument } from './emulators';
import {
  closeWindow,
  drawingTool,
  endSession,
  nav,
  pickTimeframe,
  signIn,
  signOut,
  timeframeMenu,
} from './helpers';
import { goldClosed } from '../src/app/features/practice/market-hours';
import { mockMarket, mockWavyMarket } from './market';

let studentUid: string;

/**
 * Waits until `target` stops moving: once the page scrolls, the sticky header shrinks with an
 * animation and moves everything under it for a moment, so clicks and touches would miss.
 */
async function settled(target: Locator): Promise<void> {
  let last: number | undefined;
  await expect
    .poll(async () => {
      const y = (await target.boundingBox())!.y;
      const still = y === last;
      last = y;
      return still;
    })
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await resetEmulators();
  await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  studentUid = await createUser('José Pérez', 'jose@indab.test', { academy: true });
  await createUser('Luis Díaz', 'luis@indab.test');
  await mockMarket(page);
});

test('students without access cannot open the practice', async ({ page }) => {
  await signIn(page, 'luis@indab.test');
  await expect(page).toHaveURL('/academy');
  await page.goto('/academy/practice');
  await expect(page).toHaveURL('/academy');
});

test('a reload picks the practice up where it was left', async ({ page }) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await page.getByRole('button', { name: 'Comprar 0.01 lotes a mercado' }).click();
  await expect(page.getByRole('button', { name: 'Posiciones (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente vela' }).click();
  await page.getByRole('button', { name: 'Siguiente vela' }).click();
  await expect(page.locator('.market .price')).toHaveText('102.000');
  await pickTimeframe(page, '1h');

  await page.reload();
  await expect(page.getByText('Retomaste tu sesión donde la dejaste')).toBeVisible();
  await expect(page.locator('.market .price')).toHaveText('102.000');
  await expect(page.getByRole('button', { name: 'Posiciones (1)' })).toBeVisible();
  await expect(timeframeMenu(page)).toHaveText(/1h/);
  // Only one session: the same one goes on.
  expect(await listDocuments('practiceSessions')).toHaveLength(1);
  // Ending asks first; "Seguir operando" keeps the session going.
  await page.getByRole('button', { name: 'Terminar sesión' }).click();
  const confirm = page.getByRole('dialog', { name: '¿Terminar la sesión?' });
  await confirm.getByRole('button', { name: 'Seguir operando' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByRole('button', { name: 'Posiciones (1)' })).toBeVisible();
  await endSession(page);
  await expect(page.getByRole('heading', { name: 'Sesión terminada' })).toBeVisible();
  await expect
    .poll(async () => (await listDocuments('practiceSessions'))[0]?.['status'])
    .toBe('finished');

  // A finished session is not picked up again.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Comenzar práctica' })).toBeVisible();
});

test('a practice stays open until the student closes it, wherever they go', async ({ page }) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await page.getByRole('button', { name: 'Comprar 0.01 lotes a mercado' }).click();
  await expect(page.getByRole('button', { name: 'Posiciones (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente vela' }).click();
  await expect(page.locator('.market .price')).toHaveText('101.000');

  // Leaving for another page keeps it open, and the academy leads back to it.
  await page.getByRole('link', { name: '← Academia' }).click();
  await expect(page).toHaveURL('/academy');
  await expect(page.getByText('Tienes una práctica abierta')).toBeVisible();
  expect((await listDocuments('practiceSessions'))[0]?.['status']).toBe('active');
  await page.getByRole('link', { name: /Continuar práctica/ }).click();
  await expect(page.getByText('Retomaste tu sesión donde la dejaste')).toBeVisible();
  await expect(page.locator('.market .price')).toHaveText('101.000');
  await expect(page.getByRole('button', { name: 'Posiciones (1)' })).toBeVisible();

  // Back to the list without closing it: it waits there, and no other free practice starts.
  await page.getByRole('button', { name: 'Salir sin cerrar' }).click();
  const open = page.locator('.open-session');
  await expect(open).toContainText('Práctica libre');
  await expect(page.getByRole('button', { name: 'Comenzar práctica' })).toHaveCount(0);
  await open.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.locator('.market .price')).toHaveText('101.000');

  // Closing it is the student's call.
  await page.getByRole('button', { name: 'Salir sin cerrar' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await open.getByRole('button', { name: 'Cerrar' }).click();
  await expect(page.getByRole('button', { name: 'Comenzar práctica' })).toBeVisible();
  await expect
    .poll(async () => (await listDocuments('practiceSessions'))[0]?.['status'])
    .toBe('finished');
  expect(await listDocuments('practiceSessions')).toHaveLength(1);
});

test('an evaluation left open is handed in once its time is up', async ({ page }) => {
  const replayStart = Date.UTC(2026, 1, 2, 8);
  const id = `ev1_${studentUid}`;
  await setDocument(`practiceSessions/${id}`, {
    uid: studentUid,
    userName: 'José Pérez',
    symbol: 'XAUUSDT',
    interval: '15m',
    replayStart,
    startingBalance: 200,
    balance: 200,
    pnl: 0,
    tradeCount: 1,
    status: 'active',
    startedAt: new Date(Date.now() - 45 * 60_000),
    evaluationId: 'ev1',
    durationMinutes: 20,
  });
  await setDocument(`practiceSessions/${id}/trades/t1`, {
    uid: studentUid,
    side: 'long',
    orderType: 'market',
    orderPrice: null,
    placedTime: replayStart / 1000,
    quantity: 0.01,
    entryPrice: 100,
    entryTime: replayStart / 1000,
    stopLoss: null,
    takeProfit: null,
    status: 'open',
    openedAt: new Date(),
  });
  await signIn(page, 'jose@indab.test');
  // Its time is up, so the academy no longer offers to go back to it...
  await expect(page.getByRole('link', { name: 'Práctica de trading' })).toBeVisible();
  await expect(page.getByText('Tienes una práctica abierta')).toHaveCount(0);
  // ...and the practice page closes it where it was left.
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await expect(page.getByRole('button', { name: 'Comenzar práctica' })).toBeVisible();
  await expect
    .poll(async () => (await listDocuments('practiceSessions'))[0]?.['status'])
    .toBe('finished');
  expect(await listDocuments(`practiceSessions/${id}/trades`)).toEqual([
    expect.objectContaining({ status: 'closed', exitReason: 'sessionEnd' }),
  ]);
});

test('a student practises on a replay and an admin reviews the trades', async ({ page }) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await expect(page).toHaveURL('/academy/practice');
  await expect(page.getByText('Aún no has hecho ninguna práctica.')).toBeVisible();

  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('100.000');
  await expect(page.getByRole('contentinfo')).toContainText('Desarrollado por crisortizdev');

  // Buy 0.01 lots (1 oz) at 100 with a stop loss, then let two 15-minute candles pass.
  const lots = page.getByRole('spinbutton', { name: /Lotes \(tamaño/ });
  await lots.fill('0.01');
  await page.getByRole('switch', { name: 'Stop loss' }).check();
  await page.getByLabel('Precio del stop loss').fill('95');
  await expect(page.locator('.bracket .field')).toContainText('-5.00 USD');
  await page.getByRole('button', { name: 'Comprar 0.01 XAUUSDT MERCADO' }).click();
  await expect(page.getByRole('button', { name: 'Posiciones (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente vela' }).click();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.market .price')).toHaveText('102.000');
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('button', { name: 'Historial (1)' }).click();
  await expect(page.getByRole('cell', { name: 'Manual' })).toBeVisible();
  // The closed trade is drawn as a position box on the live chart.
  await expect(page.locator('.workspace .positions .position')).toHaveCount(1);

  // Sell 0.03 lots in one click from the chart and leave it open until the session ends.
  await lots.fill('0.03');
  await page.getByRole('button', { name: 'Vender 0.03 lotes a mercado' }).click();
  await expect(page.getByRole('button', { name: 'Cerrar', exact: true })).toBeVisible();

  // A sell limit at 110 waits above the market, never fills and expires with the session.
  await page.getByRole('button', { name: 'Vender 102.000' }).click();
  await page.getByRole('button', { name: 'Límite' }).click();
  await expect(page.getByLabel('Precio de la orden')).toHaveValue('102.51');
  await page.getByLabel('Precio de la orden').fill('110');
  await page.getByRole('button', { name: 'Vender 0.03 XAUUSDT LÍMITE 110.000' }).click();
  await expect(page.getByRole('cell', { name: 'Venta límite', exact: true })).toBeVisible();

  // Switching to 1 hour keeps the replay where it is.
  await pickTimeframe(page, '1h');
  await expect(page.locator('.market .price')).toHaveText('102.000');
  await pickTimeframe(page, '15m');
  await page.getByRole('button', { name: 'Siguiente vela' }).click();
  await expect(page.locator('.market .price')).toHaveText('103.000');
  await endSession(page);
  await expect(page.getByRole('heading', { name: 'Sesión terminada' })).toBeVisible();
  await expect(page.locator('.stat strong').first()).toHaveText('199.00');
  await expect(page.getByRole('img', { name: 'Saldo de 200 a 199 USD' })).toBeVisible();
  // Both filled trades are boxes on the chart, and the navigator steps through them.
  await expect(page.locator('.result .positions .position')).toHaveCount(2);
  await expect(page.locator('.result .replay-start-text')).toHaveText('Inicio del replay');
  const steps = page.getByRole('navigation', { name: 'Recorrer operaciones' });
  await steps.getByRole('button', { name: 'Siguiente ›' }).click();
  await expect(steps).toContainText('Operación 1 de 2');
  await expect(page.locator('.result .positions .position.focused')).toHaveCount(1);

  // Everything is logged under the student's account.
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect
    .poll(async () => (await listDocuments('practiceSessions'))[0]?.['status'])
    .toBe('finished');
  const [session] = await listDocuments('practiceSessions');
  expect(session).toMatchObject({
    uid: studentUid,
    userName: 'José Pérez',
    symbol: 'XAUUSDT',
    interval: '15m',
    status: 'finished',
    tradeCount: 2,
    pnl: -1,
  });
  const trades = await listDocuments(`practiceSessions/${session['id']}/trades`);
  const summary = trades.map((t) => [t['side'], t['orderType'], t['status'], t['pnl'] ?? null]);
  expect(summary.sort()).toEqual([
    ['long', 'market', 'closed', 2],
    ['short', 'limit', 'cancelled', null],
    ['short', 'market', 'closed', -3],
  ]);

  await page.getByRole('button', { name: 'Nueva práctica' }).click();
  await expect(page.getByRole('cell', { name: 'XAUUSDT · 15m' })).toBeVisible();
  // The student reviews the session again from the list.
  await page.getByRole('button', { name: 'Ver práctica' }).click();
  await expect(steps).toContainText('Operación 1 de 2');
  await expect(page.locator('app-session-review .positions .position')).toHaveCount(2);

  // An admin sees the session and its trades.
  await signOut(page);
  await signIn(page, 'admin@indab.test');
  await nav(page).getByRole('link', { name: 'Administración' }).click();
  await page.getByRole('link', { name: 'Revisar prácticas de trading' }).click();
  await expect(page).toHaveURL('/admin/practice');
  await expect(page.getByRole('cell', { name: 'José Pérez', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ver práctica' }).click();
  await expect(page.locator('.detail app-replay-chart canvas').first()).toBeVisible();
  await expect(page.locator('.detail app-session-stats')).toContainText('Acierto');
  await expect(page.getByRole('cell', { name: 'Fin de sesión', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Manual', exact: true })).toBeVisible();
  // The trades are position boxes, stepped through with the navigator.
  await expect(page.locator('.detail .positions .position')).toHaveCount(2);
  await expect(steps).toContainText('Operación 1 de 2');
  await expect(steps).toContainText('Manual');
  await steps.getByRole('button', { name: 'Siguiente ›' }).click();
  await expect(steps).toContainText('Operación 2 de 2');
  await expect(steps).toContainText('Fin de sesión');
  await expect(steps).toContainText('-3.00 USD');

  // ...and can delete it with its trades.
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Eliminar práctica de José Pérez' }).click();
  await expect(page.getByText('No hay prácticas registradas.')).toBeVisible();
  expect(await listDocuments('practiceSessions')).toEqual([]);
  expect(await listDocuments(`practiceSessions/${session['id']}/trades`)).toEqual([]);
});

test('a student adds an order from the chart menu and sets it up on its line', async ({ page }) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('100.000');

  // Nothing is on the chart until an order is added from the "+" next to the price scale.
  const stage = page.locator('.workspace app-replay-chart .stage');
  await expect(stage.locator('.line-label')).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await stage.scrollIntoViewIfNeeded();
  await settled(stage);
  const box = (await stage.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.7);
  await page.getByRole('button', { name: 'Opciones en este precio' }).click();
  // Below the market (100) the menu offers a buy limit and a sell stop.
  await page.getByRole('menuitem', { name: /^Comprar 0\.01 XAUUSDT @ [\d.]+ límite$/ }).click();
  await expect(page.getByRole('button', { name: 'Comprar', exact: true })).toBeVisible();

  // The lots on the line open the quantity pad.
  await page.getByRole('button', { name: 'Lotes de la orden: 0.01' }).click();
  await page
    .getByRole('dialog', { name: 'Cantidad (lotes)' })
    .getByRole('button', { name: '0.05' })
    .click();
  await expect(page.getByRole('button', { name: 'Lotes de la orden: 0.05' })).toBeVisible();

  // The order type menu: as a stop below the market it cannot be placed, as a limit it can.
  await page.getByRole('button', { name: 'Tipo de orden: Límite' }).click();
  await page.getByRole('menuitemradio', { name: 'Stop' }).click();
  await expect(
    page.getByRole('button', { name: /compra stop debe tener su precio por encima/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Comprar', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Tipo de orden: Stop' }).click();
  await page.getByRole('menuitemradio', { name: 'Límite' }).click();
  await expect(page.getByRole('button', { name: 'Comprar', exact: true })).toBeEnabled();

  // A click on the TP tab adds a take profit, shaded from the entry, to drag where wanted.
  await page.getByRole('button', { name: 'Añadir take profit' }).click();
  await expect(stage.locator('.line-label', { hasText: 'TP 0.05' })).toBeVisible();
  await expect(stage.locator('.zone.profit')).toBeVisible();
  await page.screenshot({ path: 'test-results/order-line.png' });

  // Its Buy button places it as a pending order, and the line leaves the chart.
  await page.getByRole('button', { name: 'Comprar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Órdenes (1)' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Compra límite', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Descartar orden' })).toHaveCount(0);

  // An order added and then discarded with its × places nothing. (Placing it may have scrolled
  // the page, so the chart is brought back into view first.)
  await stage.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await settled(stage);
  const top = (await stage.boundingBox())!;
  await page.mouse.move(top.x + top.width * 0.3, top.y + top.height * 0.15);
  await page.getByRole('button', { name: 'Opciones en este precio' }).click();
  await page.getByRole('menuitem', { name: /^Vender 0\.05 XAUUSDT @ [\d.]+ límite$/ }).click();
  await page.getByRole('button', { name: 'Descartar orden' }).click();
  await expect(page.getByRole('button', { name: 'Vender', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Órdenes (1)' })).toBeVisible();

  // The order is logged as it is placed...
  const [session] = await listDocuments('practiceSessions');
  await expect
    .poll(() => listDocuments(`practiceSessions/${session['id']}/trades`))
    .toEqual([
      expect.objectContaining({
        side: 'long',
        orderType: 'limit',
        quantity: 5,
        stopLoss: null,
        takeProfit: expect.any(Number),
        status: 'pending',
      }),
    ]);

  // ...but it never filled: without a single entry, ending warns and keeps nothing.
  await page.getByRole('button', { name: 'Terminar sesión' }).click();
  await expect(page.getByRole('dialog', { name: '¿Terminar la sesión?' })).toContainText(
    'Aún no hiciste ninguna entrada. Si terminas ahora, esta sesión no se guardará',
  );
  await page.getByRole('button', { name: 'Seguir operando' }).click();
  await endSession(page, true);
  await expect(
    page.getByText('La sesión no se guardó porque no hiciste ninguna entrada.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Comenzar práctica' })).toBeVisible();
  await expect.poll(() => listDocuments('practiceSessions')).toEqual([]);
  expect(await listDocuments(`practiceSessions/${session['id']}/trades`)).toEqual([]);
});

test('a student holds several positions and orders at gold prices, up to the margin', async ({
  page,
}) => {
  // Gold near 4,000 USD at 1:200: 0.02 lots (2 oz) tie up 40 USD of the 200, so four orders fit.
  await page.unrouteAll();
  await mockMarket(page, 4000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('4,000.00');
  await page.getByRole('spinbutton', { name: /Lotes \(tamaño/ }).fill('0.02');

  await page.getByRole('button', { name: 'Comprar 0.02 XAUUSDT MERCADO' }).click();
  await page.getByRole('button', { name: 'Vender 0.02 lotes a mercado' }).click();
  // A one-click order has no stop loss: the box under it warns, without stopping it.
  await expect(
    page.getByRole('group', { name: 'Operación rápida a mercado' }).getByRole('alert'),
  ).toContainText('Esta orden no tiene stop loss.');
  await page.getByRole('button', { name: 'Comprar 0.02 lotes a mercado' }).click();
  await expect(page.getByRole('button', { name: 'Posiciones (3)' })).toBeVisible();
  // A sell limit at 4,100 (41 USD of margin) waits next to them.
  await page.getByRole('button', { name: 'Vender 4,000.00' }).click();
  await page.getByRole('button', { name: 'Límite' }).click();
  await page.getByLabel('Precio de la orden').fill('4100');
  await page.getByRole('button', { name: 'Vender 0.02 XAUUSDT LÍMITE 4,100.00' }).click();
  await expect(page.getByRole('button', { name: 'Órdenes (1)' })).toBeVisible();

  // 39 USD are left, so a fifth does not fit: the chart's one-click box says why, right under it.
  await page.getByRole('button', { name: 'Vender 0.02 lotes a mercado' }).click();
  const refusal = page
    .getByRole('group', { name: 'Operación rápida a mercado' })
    .getByRole('alert');
  await expect(refusal).toBeVisible();
  await expect(refusal).toContainText('Margen insuficiente: la orden necesita 40.00 USD');
  await expect(refusal).toContainText('Con ese margen puedes abrir hasta 0.01 lotes.');
  await expect(page.getByRole('button', { name: 'Posiciones (3)' })).toBeVisible();
  // The chart counts them, and their labels, all at 4,000, are stacked so each can be read.
  const chart = page.locator('.workspace app-replay-chart');
  await expect(chart.locator('.open-count')).toContainText('3 posiciones · 1 orden');
  const tops = await chart
    .locator('.line-label', { has: page.locator('.qty') })
    .evaluateAll((labels) => labels.map((l) => l.getBoundingClientRect().top).filter((y) => y > 0));
  // (The limit at 4,100 is off the price scale, so its label waits at the top edge of the pane.)
  expect(tops).toHaveLength(4);
  expect(new Set(tops).size).toBe(4);
  await expect(chart.locator('.leader')).toHaveCount(2);

  // The tabs under the chart: a bar slides under the picked one, and picking a tab changes no
  // tab's width (Cris, 2026-12-14).
  const book = page.locator('.panel-tabs');
  await expect(book).toHaveClass(/tab-slider-ready/);
  const widths = () =>
    book.locator('button').evaluateAll((tabs) => tabs.map((t) => (t as HTMLElement).offsetWidth));
  const markerUnderPicked = () =>
    book.evaluate((row) => {
      const picked = row.querySelector<HTMLElement>('button.selected')!;
      const at = (name: string) => row.style.getPropertyValue(name);
      return (
        at('--tab-x') === `${picked.offsetLeft}px` && at('--tab-w') === `${picked.offsetWidth}px`
      );
    });
  const before = await widths();
  await page.getByRole('button', { name: 'Órdenes (1)' }).click();
  expect(await widths()).toEqual(before);
  await expect.poll(markerUnderPicked).toBe(true);

  // Closing one position frees room for another.
  await page.getByRole('button', { name: 'Posiciones (3)' }).click();
  await expect.poll(markerUnderPicked).toBe(true);
  await page.getByRole('button', { name: 'Cerrar', exact: true }).first().click();
  await page.getByRole('button', { name: 'Vender 0.02 lotes a mercado' }).click();
  await expect(page.getByRole('button', { name: 'Posiciones (3)' })).toBeVisible();
  // No refusal now, only the warning that it has no stop loss.
  await expect(refusal).not.toContainText('Margen insuficiente');
  await expect(refusal).toContainText('Esta orden no tiene stop loss.');
  await expect(page.getByRole('button', { name: 'Historial (1)' })).toBeVisible();

  await endSession(page);
  await expect(page.getByRole('heading', { name: 'Sesión terminada' })).toBeVisible();
  await expect
    .poll(async () => (await listDocuments('practiceSessions'))[0]?.['status'])
    .toBe('finished');
  const [session] = await listDocuments('practiceSessions');
  const trades = await listDocuments(`practiceSessions/${session['id']}/trades`);
  expect(trades).toHaveLength(5);
});

test('a student edits a placed order and a position from the order panel', async ({ page }) => {
  await page.unrouteAll();
  await mockMarket(page, 4000);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('4,000.00');

  // A buy limit at 3,900 waits below the market.
  await page.getByRole('button', { name: 'Límite' }).click();
  await page.getByLabel('Precio de la orden').fill('3900');
  await page.getByRole('button', { name: 'Comprar 0.01 XAUUSDT LÍMITE 3,900.00' }).click();
  await expect(page.getByRole('button', { name: 'Órdenes (1)' })).toBeVisible();

  // "Editar" loads it into the ticket: new price, lots and a stop loss, then save.
  await page.getByRole('button', { name: 'Editar compra límite' }).click();
  const ticket = page.getByRole('complementary', { name: 'Panel de órdenes' });
  await expect(ticket.getByRole('status')).toContainText('Editando: Compra límite');
  await page.getByLabel('Precio de la orden').fill('3950');
  await page.getByRole('spinbutton', { name: /Lotes \(tamaño/ }).fill('0.03');
  await ticket.getByRole('switch', { name: 'Stop loss' }).check();
  await page.getByLabel('Precio del stop loss').fill('3900');
  await ticket.screenshot({ path: 'test-results/edit-order-ticket.png' });
  await page.screenshot({ path: 'test-results/edit-order-desk.png' });
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(ticket.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('cell', { name: '3,950.00' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '0.03' })).toBeVisible();

  // An open position only changes its exits.
  await page.getByRole('button', { name: 'Comprar 0.01 lotes a mercado' }).click();
  await page.getByRole('button', { name: 'Posiciones (1)' }).click();
  await page.getByRole('button', { name: 'Editar posición de compra' }).click();
  await expect(ticket.getByRole('status')).toContainText('Editando posición de compra');
  await expect(page.getByLabel('Precio de la orden')).toHaveCount(0);
  await expect(page.getByRole('spinbutton', { name: /Lotes \(tamaño/ })).toBeDisabled();
  await ticket.getByRole('switch', { name: 'Take profit' }).check();
  await page.getByLabel('Precio del take profit').fill('4100');
  await page.screenshot({ path: 'test-results/edit-position-desk.png' });
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByRole('cell', { name: '4,100.00' })).toBeVisible();
  // (The one-click box only warns that its order had no stop loss.)
  await expect(ticket.getByRole('alert')).toHaveCount(0);

  const [session] = await listDocuments('practiceSessions');
  await expect
    .poll(async () => {
      const trades = await listDocuments(`practiceSessions/${session['id']}/trades`);
      return trades
        .map((t) => [t['status'], t['orderPrice'], t['quantity'], t['stopLoss'], t['takeProfit']])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    })
    .toEqual([
      ['open', null, 1, null, 4100],
      ['pending', 3950, 3, 3900, null],
    ]);

  // On a phone the ticket comes into view when "Editar" is tapped.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Órdenes (1)' }).click();
  await page.getByRole('button', { name: 'Editar compra límite' }).click();
  await expect(ticket.getByRole('status')).toBeInViewport();
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'test-results/edit-order-phone.png' });
  await page.getByRole('button', { name: 'Descartar cambios' }).click();
  await expect(ticket.getByRole('status')).toHaveCount(0);
});

test.describe('on a tablet turned sideways', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('full screen is the phone one: tools at the bottom, the order as a sheet, no ×', async ({
    page,
  }) => {
    await signIn(page, 'jose@indab.test');
    await page.getByRole('link', { name: 'Práctica de trading' }).click();
    await page.getByRole('button', { name: 'Comenzar práctica' }).click();
    await expect(page.locator('.market .price')).toHaveText('100.000');

    // Only a computer gets the side panel (Cris, 2026-12-10).
    const chart = page.locator('.workspace app-replay-chart');
    await chart.getByTestId('chart-fullscreen').tap();
    await expect(chart).toHaveClass(/expanded/);
    const tools = chart.getByRole('toolbar', { name: 'Herramientas del gráfico' });
    const toolsBox = (await tools.boundingBox())!;
    expect(Math.round(toolsBox.y + toolsBox.height)).toBe(820);
    await expect(page.getByRole('button', { name: 'Cerrar pantalla completa' })).toBeHidden();
    const ticket = page.locator('.workspace > aside.ticket');
    await expect(ticket).not.toBeInViewport();
    await tools.getByTestId('sheet-toggle').tap();
    await expect(ticket).toBeInViewport();
    await expect(ticket.locator('button.submit')).toBeInViewport();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('full screen works as in TradingView: tools at the bottom, the order as a sheet', async ({
    page,
  }) => {
    await signIn(page, 'jose@indab.test');
    await page.getByRole('link', { name: 'Práctica de trading' }).click();
    await page.getByRole('button', { name: 'Comenzar práctica' }).click();
    await expect(page.locator('.market .price')).toHaveText('100.000');

    const chart = page.locator('.workspace app-replay-chart');
    await chart.getByTestId('chart-fullscreen').tap();
    await expect(chart).toHaveClass(/expanded/);
    // The toolbar sits at the bottom of the screen, under the thumb (Cris, 2026-12-10).
    const tools = chart.getByRole('toolbar', { name: 'Herramientas del gráfico' });
    const toolsBox = (await tools.boundingBox())!;
    const stageBox = (await chart.locator('.stage').boundingBox())!;
    expect(toolsBox.y).toBeGreaterThan(stageBox.y);
    expect(Math.round(toolsBox.y + toolsBox.height)).toBe(844);
    // Its timeframe menu opens upwards, on screen.
    await timeframeMenu(page).tap();
    const menu = page.getByRole('menu', { name: 'Temporalidad' });
    await expect(menu).toBeInViewport();
    await page.getByRole('menuitemradio', { name: '1h', exact: true }).tap();
    await expect(timeframeMenu(page)).toHaveText(/1h/);

    // The order ticket waits off screen and slides up when asked.
    const ticket = page.locator('.workspace > aside.ticket');
    await expect(ticket).not.toBeInViewport();
    await tools.getByTestId('sheet-toggle').tap();
    await expect(ticket).toBeInViewport();
    await expect(ticket.locator('button.submit')).toBeVisible();
    if (process.env['TRADE_SHOTS']) {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/phone-fullscreen-sheet.png` });
    }
    // A tap on its bar slides it away.
    await ticket.getByRole('button', { name: 'Ocultar el panel de orden' }).tap();
    await expect(ticket).not.toBeInViewport();
    if (process.env['TRADE_SHOTS']) {
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/phone-fullscreen.png` });
    }
  });

  test('a student draws on the chart with a finger, as in TradingView', async ({ page }) => {
    await signIn(page, 'jose@indab.test');
    await page.getByRole('link', { name: 'Práctica de trading' }).click();
    await page.getByRole('button', { name: 'Comenzar práctica' }).click();
    await expect(page.locator('.market .price')).toHaveText('100.000');

    // The timeframes sit on top of the chart, next to the indicators and drawings menus.
    const chart = page.locator('.workspace app-replay-chart');
    const tools = chart.getByRole('toolbar', { name: 'Herramientas del gráfico' });
    await expect(tools.getByTestId('timeframe-menu')).toHaveText(/15m/);
    await pickTimeframe(page, '1h', true);

    // The chart fills the screen under the header, as when practising on a phone.
    const stage = chart.locator('.stage');
    const fitChart = async () => {
      await page.evaluate(() => {
        const chart = document.querySelector('.workspace app-replay-chart')!;
        window.scrollBy({ top: chart.getBoundingClientRect().top - 100, behavior: 'instant' });
      });
      await settled(stage);
    };
    let box = (await stage.boundingBox())!;
    // Real touches, so the chart gets pointer events of a finger.
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, x?: number, y?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: x === undefined ? [] : [{ x: box.x + x, y: box.y + y! }],
      });
    const drag = async (from: [number, number], to: [number, number]) => {
      await fitChart();
      box = (await stage.boundingBox())!;
      await touch('touchStart', ...from);
      for (let i = 1; i <= 5; i++) {
        const at = (k: 0 | 1) => from[k] + ((to[k] - from[k]) * i) / 5;
        await touch('touchMove', at(0), at(1));
      }
      await touch('touchEnd');
    };
    // A tap anywhere on the chart sets the point where the cursor is (TradingView's app).
    const confirm = async () => {
      await fitChart();
      box = (await stage.boundingBox())!;
      await page.touchscreen.tap(box.x + 200, box.y + 250);
    };

    // Fibonacci: the cursor shows at once; drag it to the start of the move from anywhere, tap,
    // then to its end and tap again.
    await tools.getByRole('button', { name: 'Herramientas de dibujo' }).tap();
    await drawingTool(page, 'Retroceso de Fibonacci').tap();
    await expect(page.getByRole('status')).toContainText('Marca el inicio del movimiento.');
    await expect(stage.locator('svg.shapes .crosshair')).toHaveCount(2);
    await expect(chart.getByTestId('tool-hint').locator('.step')).toHaveText('1/2');
    await drag([150, 150], [120, 100]);
    // Letting go only moved the cursor.
    await expect(page.getByRole('status')).toContainText('Marca el inicio del movimiento.');
    await page.screenshot({ path: 'test-results/phone-cursor.png' });
    await confirm();
    await expect(page.getByRole('status')).toContainText('Marca el final del movimiento.');
    await expect(chart.getByTestId('tool-hint').locator('.step')).toHaveText('2/2');
    await drag([200, 200], [230, 260]);
    await confirm();
    await expect(stage.locator('svg.shapes .fib')).toHaveCount(19);
    await expect(stage.locator('.handle')).toHaveCount(2);
    // Its ends moved with the finger: 50 px down from the first point to the second.
    const [start, end] = await stage
      .locator('.handle')
      .evaluateAll((handles) => handles.map((h) => parseFloat((h as HTMLElement).style.top)));
    expect(end - start).toBeGreaterThan(40);
    // The finger neither scrolled the page nor panned the chart.
    expect((await stage.boundingBox())!.y).toBe(box.y);
    await page.screenshot({ path: 'test-results/phone-fibonacci.png' });

    // Selected, it can be recolored from its settings (the bar's gear) and deleted from its bar.
    const bar = page.getByRole('toolbar', { name: 'Opciones del dibujo' });
    await bar.getByRole('button', { name: 'Configuración del dibujo' }).tap();
    const settings = page.getByTestId('drawing-settings');
    await settings.getByRole('button', { name: 'Usar el color #f23645' }).tap();
    await settings.getByRole('button', { name: 'Aceptar' }).tap();
    await expect(settings).toBeHidden();
    await expect(stage.locator('svg.shapes g').first()).toHaveAttribute('stroke', '#f23645');
    // Its look saved as a template of its kind (Alejandro Peredo via Cris, 2026-12-17).
    await bar.getByRole('button', { name: 'Configuración del dibujo' }).tap();
    await settings.getByRole('button', { name: 'Plantilla', exact: true }).tap();
    await settings.getByTestId('template-name').fill('Roja');
    await settings.getByRole('button', { name: 'Guardar como plantilla' }).tap();
    await expect(settings.getByRole('button', { name: 'Aplicar la plantilla Roja' })).toBeVisible();
    await settings.getByRole('button', { name: 'Cancelar', exact: true }).tap();
    await expect(settings).toBeHidden();
    await bar.getByRole('button', { name: 'Borrar dibujo' }).tap();
    await expect(stage.locator('svg.shapes .fib')).toHaveCount(0);

    // A rectangle: a tap where the cursor starts, a drag, a tap; then stretched by a handle.
    await tools.getByRole('button', { name: 'Herramientas de dibujo' }).tap();
    await drawingTool(page, 'Rectángulo').tap();
    await confirm();
    await drag([100, 120], [160, 180]);
    await confirm();
    const rect = stage.locator('svg.shapes rect.rect');
    await expect(rect).toBeVisible();
    await expect(stage.locator('.handle')).toHaveCount(8);
    const before = Number(await rect.getAttribute('height'));
    const corner = (await stage.locator('.handle').nth(4).boundingBox())!;
    const cx = corner.x - box.x + corner.width / 2;
    const cy = corner.y - box.y + corner.height / 2;
    await drag([cx, cy], [cx + 20, cy + 40]);
    await expect
      .poll(async () => Number(await rect.getAttribute('height')))
      .toBeGreaterThan(before + 30);

    // A tap elsewhere puts the selection down.
    await page.touchscreen.tap(box.x + 40, box.y + 300);
    await expect(stage.locator('.handle')).toHaveCount(0);
    await expect(rect).toBeVisible();

    // A long position: the second point, above the entry, is its target.
    await tools.getByRole('button', { name: 'Herramientas de dibujo' }).tap();
    await drawingTool(page, 'Posición larga').tap();
    await confirm();
    await drag([120, 220], [220, 170]);
    await confirm();
    // The part before a candle reached the target or stop (any part after it is faded).
    await expect(stage.locator('svg.shapes rect.profit:not(.faded)')).toBeVisible();
    await expect(stage.locator('svg.shapes rect.loss:not(.faded)')).toBeVisible();
    await expect(stage.locator('svg.shapes .measure-text').last()).toHaveText(
      'Riesgo/beneficio: 1.00',
    );

    // A Gann box: drag the crosshair to one corner, let go, then drag it to the opposite one.
    await bar.getByRole('button', { name: 'Borrar dibujo' }).tap();
    await tools.getByRole('button', { name: 'Herramientas de dibujo' }).tap();
    await drawingTool(page, 'Cuadrícula de Gann').tap();
    await expect(page.getByRole('status')).toContainText('Marca una esquina de la cuadrícula.');
    await drag([60, 240], [40, 240]);
    await confirm();
    await expect(page.getByRole('status')).toContainText('Marca la esquina opuesta.');
    // The crosshair moves as much as the finger, from the first corner.
    await drag([100, 240], [200, 160]);
    await confirm();
    // Five levels (0, 0.25, 0.5, 0.75, 1) and a handle on each corner to reshape it.
    await expect(stage.locator('svg.shapes line.gann')).toHaveCount(5);
    await expect(stage.locator('.handle')).toHaveCount(4);
    expect((await stage.boundingBox())!.y).toBe(box.y);
    await page.screenshot({ path: 'test-results/phone-gann.png' });

    // The banner's bin puts the tool down with a tap.
    await tools.getByRole('button', { name: 'Herramientas de dibujo' }).tap();
    await drawingTool(page, 'Rectángulo').tap();
    await chart.getByTestId('tool-hint').getByRole('button', { name: 'Cancelar' }).tap();
    await expect(chart.getByTestId('tool-hint')).toHaveCount(0);
    await expect(stage.locator('svg.shapes .crosshair')).toHaveCount(0);
  });

  test('a student sets up an indicator on a full-screen sheet', async ({ page }) => {
    await mockWavyMarket(page);
    await signIn(page, 'jose@indab.test');
    await page.getByRole('link', { name: 'Práctica de trading' }).click();
    await page.getByRole('button', { name: 'Comenzar práctica' }).click();
    await expect(page.getByRole('button', { name: 'Terminar sesión' })).toBeVisible();

    const chart = page.locator('.workspace app-replay-chart');
    await chart.getByRole('button', { name: 'Indicadores' }).tap();
    const window = page.getByTestId('indicators-window');
    // The window covers the phone's screen, as in TradingView's app.
    await expect(window).toBeVisible();
    await expect.poll(async () => (await window.boundingBox())!.width).toBe(390);
    await page.screenshot({ path: 'test-results/phone-indicators-window.png' });
    await window.getByRole('checkbox', { name: 'SuperTrend 10 3' }).tap();
    await window.getByRole('button', { name: 'Ajustes de SuperTrend' }).tap();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading')).toHaveText('SuperTrend 10 3');
    // The sheet covers the screen, as in TradingView's app, and the page stays phone-wide at
    // gold prices.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const box = (await dialog.boundingBox())!;
    expect([box.x, box.y, box.width]).toEqual([0, 0, 390]);
    await expect(dialog.getByLabel('Mostrar etiquetas BUY/SELL')).toBeChecked();
    await dialog.getByLabel('Factor').fill('2');
    await dialog.getByLabel('Factor').blur();
    await expect(dialog.getByRole('heading')).toHaveText('SuperTrend 10 2');
    await page.screenshot({ path: 'test-results/phone-indicator-settings.png' });
    await dialog.getByRole('button', { name: 'Aceptar' }).tap();
    await expect(dialog).toBeHidden();
    await page.evaluate(() => {
      const top = document
        .querySelector('.workspace app-replay-chart')!
        .getBoundingClientRect().top;
      window.scrollBy({ top: top - 100, behavior: 'instant' });
    });
    await page.screenshot({ path: 'test-results/phone-indicators.png' });
  });
});

test('a student draws a Gann box with the mouse and reshapes it', async ({ page }) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('100.000');

  const chart = page.locator('.workspace app-replay-chart');
  const stage = chart.locator('.stage');
  await chart.getByRole('button', { name: 'Herramientas de dibujo' }).click();
  await expect(drawingTool(page, 'Cuadrícula de Gann')).toBeVisible();
  await page.screenshot({ path: 'test-results/desk-gann-menu.png' });
  await drawingTool(page, 'Cuadrícula de Gann').click();
  await expect(page.getByTestId('drawings-window')).toHaveCount(0);
  await stage.scrollIntoViewIfNeeded();
  await settled(stage);
  const box = (await stage.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.7);
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.25);
  const gann = stage.locator('svg.shapes line.gann');
  await expect(gann).toHaveCount(5);
  await expect(stage.locator('.handle')).toHaveCount(4);

  // Its top right corner drags further right, and the levels stretch with it.
  const right = (await stage.locator('.handle').nth(1).boundingBox())!;
  const x = right.x + right.width / 2;
  const y = right.y + right.height / 2;
  const lastColumn = () => gann.last().getAttribute('x2').then(Number);
  const before = await lastColumn();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(lastColumn).toBeGreaterThan(before + 30);
  await page.screenshot({ path: 'test-results/desk-gann.png' });
});

test('a student draws in the RSI pane and past the last candle, and a reload keeps it', async ({
  page,
}) => {
  // Tall enough for the whole chart, RSI pane included.
  await page.setViewportSize({ width: 1280, height: 1200 });
  await mockWavyMarket(page);
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.getByRole('button', { name: 'Terminar sesión' })).toBeVisible();

  const chart = page.locator('.workspace app-replay-chart');
  const stage = chart.locator('.stage');
  // Waits for the menu to close and the tool's hint to show, or a slow browser takes the first
  // click on the chart before the tool is ready.
  const pick = async (tool: string) => {
    await chart.getByRole('button', { name: 'Herramientas de dibujo' }).click();
    await drawingTool(page, tool).click();
    await expect(page.getByTestId('drawings-window')).toHaveCount(0);
    await expect(chart.locator('.tool-hint')).toBeVisible();
  };
  // Lets the chart draw what changed, then hovers before clicking, as a hand does: on a slow
  // browser an instant click could land before the chart caught up and be lost.
  const frames = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  const tap = async (x: number, y: number) => {
    await frames();
    await page.mouse.move(x, y);
    await frames();
    await page.mouse.click(x, y);
  };
  await pick('Línea de tendencia');
  await stage.scrollIntoViewIfNeeded();
  await settled(stage);
  // The chart's panes as drawn (candles, then RSI), so the clicks below miss the price scale
  // however wide its labels come out in this browser's fonts. Measured again before each
  // drawing: the chart can still grow as the order panel beside it fills in, which moved the
  // RSI pane down and sent a click meant for it onto the candles (flaky on CI).
  const panes = async () => {
    await frames();
    const box = (await stage.boundingBox())!;
    const [main, rsi] = await stage.evaluate((el) =>
      [...el.querySelectorAll('td')]
        .map((td) => td.getBoundingClientRect())
        .filter((r) => r.width > 100 && r.height > 50)
        .sort((a, b) => a.y - b.y)
        .map(({ x, y, width, height }) => ({ x, y, width, height })),
    );
    return { box, main, rsi };
  };
  // In the RSI pane's upper half, clear of the tool's hint at the foot of the chart.
  let { box, main, rsi } = await panes();
  await tap(main.x + main.width * 0.3, rsi.y + 45);
  ({ box, main, rsi } = await panes());
  await tap(main.x + main.width * 0.7, rsi.y + 15);
  const clips = stage.locator('svg.shapes svg.pane-clip');
  await expect(clips).toHaveCount(1);
  expect(Number(await clips.first().getAttribute('y'))).toBeGreaterThan(box.height / 2);
  // A horizontal line there runs across the RSI pane.
  await pick('Línea horizontal');
  ({ box, main, rsi } = await panes());
  await tap(main.x + main.width * 0.2, rsi.y + 30);
  await expect(clips).toHaveCount(2);

  // A trend line from a candle out into the empty space right of the last one ends where
  // clicked. The chart leaves 8 empty bars there, before the price scale.
  await pick('Línea de tendencia');
  ({ box, main, rsi } = await panes());
  const futureX = main.x + main.width - 15 - box.x;
  await tap(main.x + main.width * 0.4, main.y + main.height * 0.5);
  ({ box, main, rsi } = await panes());
  await tap(box.x + futureX, main.y + main.height * 0.25);
  await expect(clips).toHaveCount(3);
  const tip = () => clips.last().locator('line.trend').getAttribute('x2').then(Number);
  await expect.poll(tip).toBeGreaterThan(futureX - 6);
  await stage.screenshot({ path: 'test-results/drawings-desk.png' });

  // A reload puts them all back where they were.
  await page.reload();
  await expect(clips).toHaveCount(3);
  await expect.poll(tip).toBeGreaterThan(futureX - 6);
  expect(Number(await clips.first().getAttribute('y'))).toBeGreaterThan(box.height / 2);
});

test('a student draws Fibonacci, Gann, pattern and Elliott figures, and a reload keeps them', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await mockWavyMarket(page);
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.getByRole('button', { name: 'Terminar sesión' })).toBeVisible();

  const chart = page.locator('.workspace app-replay-chart');
  const stage = chart.locator('.stage');
  const pick = async (tool: string) => {
    await chart.getByRole('button', { name: 'Herramientas de dibujo' }).click();
    await drawingTool(page, tool).click();
    await expect(page.getByTestId('drawings-window')).toHaveCount(0);
    await expect(chart.locator('.tool-hint')).toBeVisible();
  };
  const frames = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  await stage.scrollIntoViewIfNeeded();
  await settled(stage);
  // The candles' pane, so clicks miss the price scale and the RSI.
  const main = async () => {
    await frames();
    return stage.evaluate((el) => {
      const pane = [...el.querySelectorAll('td')]
        .map((td) => td.getBoundingClientRect())
        .filter((r) => r.width > 100 && r.height > 50)
        .sort((a, b) => a.y - b.y)[0];
      return { x: pane.x, y: pane.y, width: pane.width, height: pane.height };
    });
  };
  /** Places a figure through points given as shares of the candles' pane. */
  const draw = async (tool: string, points: [number, number][]) => {
    await pick(tool);
    for (const [fx, fy] of points) {
      const pane = await main();
      const x = pane.x + pane.width * fx;
      const y = pane.y + pane.height * fy;
      await page.mouse.move(x, y);
      await frames();
      await page.mouse.click(x, y);
    }
    await expect(chart.locator('.tool-hint')).toHaveCount(0);
    await expect(stage.locator('.handle')).toHaveCount(points.length);
  };
  const clips = stage.locator('svg.shapes svg.pane-clip');

  await draw('Patrón XABCD', [
    [0.08, 0.75],
    [0.18, 0.25],
    [0.26, 0.55],
    [0.33, 0.38],
    [0.42, 0.68],
  ]);
  await expect(clips.last().locator('.fig-text.strong')).toHaveText(['X', 'A', 'B', 'C', 'D']);
  await draw('Extensión de Fibonacci basada en tendencia', [
    [0.5, 0.8],
    [0.58, 0.45],
    [0.64, 0.65],
  ]);
  await expect(clips.last().locator('.fig-text').first()).toHaveText(/^\s*0 \([\d,]+\.\d{2}\)\s*$/);
  await draw('Abanico de Gann', [
    [0.68, 0.85],
    [0.76, 0.6],
  ]);
  await expect(clips.last().locator('.fig-text')).toContainText(['8x1', '1x1', '1x8']);
  await draw('Onda triangular de Elliott (ABCDE)', [
    [0.78, 0.15],
    [0.81, 0.45],
    [0.84, 0.2],
    [0.87, 0.4],
    [0.9, 0.25],
    [0.93, 0.35],
  ]);
  await expect(clips.last().locator('.wave-text')).toHaveText(['(A)', '(B)', '(C)', '(D)', '(E)']);
  await expect(clips).toHaveCount(4);
  await stage.screenshot({ path: 'test-results/figures-desk.png' });

  // A reload puts them all back.
  await page.reload();
  await expect(clips).toHaveCount(4);
  await expect(clips.first().locator('.fig-text.strong')).toHaveText(['X', 'A', 'B', 'C', 'D']);
});

test('a student stars drawing tools and indicators, kept for the next sessions', async ({
  page,
}) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('100.000');
  const chart = page.locator('.workspace app-replay-chart');
  const bar = chart.getByTestId('favorite-tools');
  await expect(bar).toHaveCount(0);

  // The drawings window: search, sections and a star per tool.
  await chart.getByRole('button', { name: 'Herramientas de dibujo' }).click();
  const drawings = page.getByTestId('drawings-window');
  await drawings.getByRole('button', { name: 'Fibonacci', exact: true }).click();
  await drawings
    .getByRole('button', { name: 'Agregar Retroceso de Fibonacci a favoritos' })
    .click();
  await drawings.getByRole('searchbox').fill('abanico gann');
  await expect(drawings.locator('.item')).toHaveText(['Abanico de Gann']);
  await drawings.getByRole('button', { name: 'Agregar Abanico de Gann a favoritos' }).click();
  await page.screenshot({ path: 'test-results/desk-drawings-window.png' });
  await closeWindow(page);
  await expect(bar.locator('.fav-tool')).toHaveCount(2);
  await bar.getByRole('button', { name: 'Abanico de Gann' }).click();
  await expect(bar.getByRole('button', { name: 'Abanico de Gann' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(chart.locator('.tool-hint')).toBeVisible();
  await page.keyboard.press('Escape');

  // The indicators window: a star keeps the indicator under Favoritos; a row switches it on.
  await chart.getByRole('button', { name: 'Indicadores' }).click();
  const indicators = page.getByTestId('indicators-window');
  await indicators.getByRole('button', { name: 'Osciladores' }).click();
  await indicators.getByRole('button', { name: 'Agregar MACD a favoritos' }).click();
  await indicators.getByRole('checkbox', { name: 'MACD 12 26 9' }).click();
  await expect(indicators.getByRole('checkbox', { name: 'MACD 12 26 9' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.screenshot({ path: 'test-results/desk-indicators-window.png' });
  await closeWindow(page);
  await expect(chart.getByRole('button', { name: 'Indicadores favoritos' })).toHaveCount(0);
  await expect
    .poll(async () => {
      const saved = (await listDocuments(`users/${studentUid}/settings`))[0];
      return [saved?.['favoriteTools'], saved?.['favoriteIndicators'], saved?.['indicators']];
    })
    .toEqual([['fib', 'gannfan'], ['macd'], ['rsi14', 'macd']]);

  // The next visit opens with them.
  await page.reload();
  await expect(bar.locator('.fav-tool')).toHaveCount(2);
  await chart.getByRole('button', { name: 'Herramientas de dibujo' }).click();
  await expect(drawings.locator('.item')).toHaveText(['Retroceso de Fibonacci', 'Abanico de Gann']);
});

test("the chart keeps each student's indicators for their next sessions", async ({ page }) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('100.000');

  // The RSI is on from the start, the averages are not.
  const chart = page.locator('.workspace app-replay-chart');
  await chart.getByRole('button', { name: 'Indicadores' }).click();
  const item = (name: string) => page.getByRole('checkbox', { name });
  await expect(item('RSI 14')).toHaveAttribute('aria-checked', 'true');
  await expect(item('EMA 100')).toHaveAttribute('aria-checked', 'false');
  await item('EMA 100').click();
  await item('EMA 200').click();
  await item('Volumen').click();
  await expect(item('EMA 200')).toHaveAttribute('aria-checked', 'true');
  await expect
    .poll(async () => (await listDocuments(`users/${studentUid}/settings`))[0]?.['indicators'])
    .toEqual(['ema100', 'ema200', 'rsi14', 'volume']);
  await closeWindow(page);

  // The next session opens with them.
  // No entries were made, so the session is not kept.
  await endSession(page, true);
  await expect.poll(() => listDocuments('practiceSessions')).toEqual([]);
  await page.reload();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.getByRole('button', { name: 'Terminar sesión' })).toBeVisible();
  await chart.getByRole('button', { name: 'Indicadores' }).click();
  for (const name of ['EMA 100', 'EMA 200', 'RSI 14', 'Volumen']) {
    await expect(item(name)).toHaveAttribute('aria-checked', 'true');
  }
});

test('the RSI pane keeps the height the student dragged it to', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('100.000');
  const stage = page.locator('.workspace app-replay-chart .stage');
  await stage.scrollIntoViewIfNeeded();
  await settled(stage);
  // The candles' and the RSI's panes, from the top.
  const panes = () =>
    stage.evaluate((el) =>
      [...el.querySelectorAll('td')]
        .map((td) => td.getBoundingClientRect())
        .filter((r) => r.width > 100 && r.height > 30)
        .sort((a, b) => a.y - b.y)
        .map(({ x, y, width, height }) => ({ x, y, width, height })),
    );
  const [main, rsi] = await panes();
  const before = rsi.height;
  // Drags the separator between them 150 px up.
  const x = main.x + main.width / 2;
  const y = rsi.y - 1;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 75, { steps: 5 });
  await page.mouse.move(x, y - 150, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await panes())[1].height).toBeGreaterThan(before + 100);
  const share = async () =>
    (await listDocuments(`users/${studentUid}/settings`))[0]?.['paneSizes']?.['rsi14'];
  await expect.poll(share).toBeGreaterThan(0.2);

  // Back on the chart after a reload, the RSI is as tall as it was left.
  const dragged = (await panes())[1].height;
  await page.reload();
  await expect(page.locator('.market .price')).toHaveText('100.000');
  await stage.scrollIntoViewIfNeeded();
  await settled(stage);
  await expect.poll(async () => Math.abs((await panes())[1].height - dragged)).toBeLessThan(20);
});

test("INDAB's own ICT indicators go on the chart and keep their killzone hours", async ({
  page,
}) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('100.000');

  const chart = page.locator('.workspace app-replay-chart');
  await chart.getByRole('button', { name: 'Indicadores' }).click();
  const window = page.getByTestId('indicators-window');
  await window.getByRole('button', { name: 'Smart Money (ICT)' }).click();
  const item = (name: string) => page.getByRole('checkbox', { name });
  for (const name of [
    'Sesiones / Killzones',
    'Puntos pivote',
    'Fair Value Gaps',
    'Estructura de mercado',
  ]) {
    await item(name).click();
    await expect(item(name)).toHaveAttribute('aria-checked', 'true');
  }
  await expect
    .poll(async () => (await listDocuments(`users/${studentUid}/settings`))[0]?.['indicators'])
    .toEqual(['rsi14', 'sessions', 'pivots', 'fvg', 'structure']);

  // The killzones are New York hours, editable as clock times.
  await window.getByRole('button', { name: 'Ajustes de Sesiones / Killzones (ICT)' }).click();
  const dialog = page.locator('app-indicator-settings > dialog');
  await expect(dialog).toContainText('Horas de Nueva York');
  await dialog.getByLabel('Inicio de Nueva York').fill('08:30');
  await dialog.getByRole('button', { name: 'Aceptar' }).click();
  await expect
    .poll(
      async () =>
        (await listDocuments(`users/${studentUid}/settings`))[0]?.['configs']?.['sessions']?.[
          'inputs'
        ]?.['newYorkStart'],
    )
    .toBe(8 * 60 + 30);

  // Previous highs and lows, order blocks and liquidity sit in the same section.
  await chart.getByRole('button', { name: 'Indicadores' }).click();
  await window.getByRole('button', { name: 'Smart Money (ICT)' }).click();
  for (const name of ['Máximos y mínimos anteriores', 'Order Blocks', 'Liquidez']) {
    await item(name).click();
  }
  await expect
    .poll(async () => (await listDocuments(`users/${studentUid}/settings`))[0]?.['indicators'])
    .toEqual([
      'rsi14',
      'sessions',
      'pivots',
      'fvg',
      'structure',
      'prevLevels',
      'orderBlocks',
      'liquidity',
    ]);
});

test('a student adds classic indicators and sets one up as in TradingView', async ({ page }) => {
  await mockWavyMarket(page);
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.getByRole('button', { name: 'Terminar sesión' })).toBeVisible();

  const chart = page.locator('.workspace app-replay-chart');
  const menu = () => chart.getByRole('button', { name: 'Indicadores' }).click();
  const item = (name: string) => page.getByRole('checkbox', { name });
  await page.evaluate(() => {
    const top = document.querySelector('.workspace app-replay-chart')!.getBoundingClientRect().top;
    window.scrollBy({ top: top - 80, behavior: 'instant' });
  });
  await menu();
  await item('EMA 100').click();
  await item('Bandas de Bollinger 20 2').click();
  await item('MACD 12 26 9').click();
  await item('SuperTrend 10 3').click();
  await expect(item('MACD 12 26 9')).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: 'test-results/desk-indicators-menu.png' });

  // The gear next to EMA 100 opens its settings: inputs, style and visibility.
  await page.getByRole('button', { name: 'Ajustes de EMA 100' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText('EMA 100');
  await expect(dialog.getByRole('tab', { name: 'Entradas de datos' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await dialog.getByLabel('Longitud').fill('50');
  await dialog.getByLabel('Longitud').blur();
  await expect(dialog.getByRole('heading')).toHaveText('EMA 50');
  await page.screenshot({ path: 'test-results/desk-indicator-settings.png' });
  await dialog.getByRole('tab', { name: 'Estilo' }).click();
  await dialog.getByLabel('Grosor de Línea').selectOption('3');
  await dialog.getByRole('tab', { name: 'Visibilidad' }).click();
  await expect(dialog.getByLabel('4h')).toBeChecked();
  await dialog.getByRole('button', { name: 'Aceptar' }).click();
  await expect(dialog).toBeHidden();

  // Kept for the next sessions, with the indicators on.
  await expect
    .poll(async () => (await listDocuments(`users/${studentUid}/settings`))[0]?.['configs'])
    .toEqual({
      ema100: {
        inputs: { length: 50 },
        colors: { ema: '#ff9800' },
        widths: { ema: 3 },
        hidden: [],
        label: true,
        values: false,
      },
    });
  await menu();
  // The EMA 100 set to 50 is on; INDAB's own EMA 50 is still off.
  await expect(page.getByRole('checkbox', { name: 'EMA 50', checked: true })).toHaveCount(1);
  await expect(page.getByRole('checkbox', { name: 'EMA 50', checked: false })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await chart.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/desk-indicators.png' });
});

test('a student adds the PRISM with its defaults and sets it up', async ({ page }) => {
  await mockWavyMarket(page);
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.getByRole('button', { name: 'Terminar sesión' })).toBeVisible();

  const chart = page.locator('.workspace app-replay-chart');
  await page.evaluate(() => {
    const top = document.querySelector('.workspace app-replay-chart')!.getBoundingClientRect().top;
    window.scrollBy({ top: top - 80, behavior: 'instant' });
  });
  await chart.getByRole('button', { name: 'Indicadores' }).click();
  const item = page.getByRole('checkbox', { name: 'PRISM (trailing por volatilidad) 12 3' });
  await item.click();
  await expect(item).toHaveAttribute('aria-checked', 'true');

  // Cris's TradingView settings are the defaults.
  await page.getByRole('button', { name: 'Ajustes de PRISM (trailing por volatilidad)' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText('PRISM 12 3');
  await expect(dialog.getByLabel('Multiplicador base del trailing')).toHaveValue('3');
  await expect(dialog.getByLabel('Refracción por volatilidad')).toHaveValue('0.35');
  await expect(dialog.getByLabel('Checks necesarios (de 3)')).toHaveValue('2');
  await expect(dialog.getByLabel('Mostrar el panel PRISM')).toBeChecked();
  await dialog.getByLabel('Multiplicador base del trailing').fill('2');
  await dialog.getByLabel('Multiplicador base del trailing').blur();
  await expect(dialog.getByRole('heading')).toHaveText('PRISM 12 2');
  await dialog.getByRole('button', { name: 'Aceptar' }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(async () => (await listDocuments(`users/${studentUid}/settings`))[0]?.['indicators'])
    .toContain('prism');
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await chart.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/desk-prism.png' });
});

test('the replay plays, pauses and changes speed from its controls', async ({ page }) => {
  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();

  const controls = page.getByRole('group', { name: 'Controles de reproducción' });
  await controls.getByRole('radio', { name: '1 velas/s' }).click();
  await expect(controls.getByRole('radio', { name: '1 velas/s' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await controls.getByRole('button', { name: 'Reproducir' }).click();
  await expect(controls.getByRole('button', { name: 'Pausar' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Space pauses, unless a button has the focus (it presses that button instead).
  await page.locator('h1').click();
  await page.keyboard.press('Space');
  await expect(controls.getByRole('button', { name: 'Reproducir' })).toBeVisible();
});

test('the chart shows the economic news of the replayed days, revealing them on time with hidden dates', async ({
  page,
}) => {
  const release = async (id: string, iso: string, name: string, impact: string) =>
    setDocument(`marketNews/${id}`, {
      time: Date.parse(iso) / 1000,
      name,
      country: 'US',
      impact,
      actual: '151K',
      forecast: '160K',
      previous: '125K',
      updatedBy: 'seed',
      updatedAt: new Date(),
    });
  await release('nfp', '2026-03-03T20:00:00Z', 'Nonfarm Payrolls', 'high');
  await release('cpi', '2026-03-04T00:30:00Z', 'CPI m/m', 'medium');

  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByLabel('Elegir fecha').check();
  await page.getByLabel('Fecha de inicio', { exact: true }).fill('2026-03-04');
  await page.getByLabel('Ocultar fechas durante la práctica').uncheck();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await expect(page.locator('.market .price')).toHaveText('100.000');

  // A release the replay passed shows its figures; one still to come does not.
  const chart = page.locator('.workspace app-replay-chart');
  await chart.getByRole('button', { name: '1 noticia, impacto alto' }).click();
  const card = chart.getByRole('dialog', { name: 'Noticias económicas' });
  await expect(card).toContainText('Nonfarm Payrolls');
  await expect(card).toContainText('151K');
  await expect(card.getByRole('link')).toHaveCount(0);
  await card.getByRole('button', { name: 'Cerrar' }).click();
  await chart.getByRole('button', { name: '1 noticia, impacto medio' }).click();
  await expect(card).toContainText('CPI m/m');
  await expect(card).toContainText('Por publicarse');
  await expect(card).not.toContainText('151K');

  // Switched off, they stay off for the next sessions.
  await chart.getByRole('button', { name: 'Indicadores' }).click();
  await page.getByRole('checkbox', { name: 'Noticias' }).click();
  await closeWindow(page);
  await expect(chart.locator('.news-mark')).toHaveCount(0);
  await expect
    .poll(async () => (await listDocuments(`users/${studentUid}/settings`))[0]?.['news'])
    .toBe(false);
  await chart.getByRole('button', { name: 'Indicadores' }).click();
  await page.getByRole('checkbox', { name: 'Noticias' }).click();
  await closeWindow(page);
  await expect(chart.locator('.news-mark')).toHaveCount(2);

  // With the dates hidden, a release shows only its impact until the replay reaches it.
  // No entries were made, so the session is not kept.
  await endSession(page, true);
  await expect.poll(() => listDocuments('practiceSessions')).toEqual([]);
  await page.reload();
  await page.getByLabel('Elegir fecha').check();
  await page.getByLabel('Fecha de inicio', { exact: true }).fill('2026-03-04');
  await page.getByLabel('Ocultar fechas durante la práctica').check();
  await page.getByRole('button', { name: 'Comenzar práctica' }).click();
  await chart.getByRole('button', { name: '1 noticia, impacto medio' }).click();
  await expect(card).toContainText('Noticia de impacto medio');
  await expect(card).not.toContainText('CPI');
  await expect(card).toContainText('el nombre y las cifras de cada noticia se revelan');
  await card.getByRole('button', { name: 'Cerrar' }).click();
  await chart.getByRole('button', { name: '1 noticia, impacto alto' }).click();
  await expect(card).toContainText('Nonfarm Payrolls');
  await expect(card).toContainText('151K');
});

test('a student trades gold live on the candles as they form', async ({ page }) => {
  // Binance as of now: flat at 4000 up to the minute still forming, and its stream on demand.
  const minute = Math.floor(Date.now() / 60_000) * 60;
  await page.route(/fapi\.binance\.com\/fapi\/v1\/klines/, (route) => {
    const params = new URL(route.request().url()).searchParams;
    const seconds = { '1m': 60, '15m': 900, '1h': 3600, '4h': 14400 }[params.get('interval')!]!;
    const limit = Number(params.get('limit'));
    const times = params.has('endTime')
      ? Array.from(
          { length: limit },
          (_, i) =>
            Math.ceil((Number(params.get('endTime')) + 1) / 1000 / seconds) * seconds -
            (limit - i) * seconds,
        )
      : Array.from(
          { length: limit },
          (_, i) =>
            Math.ceil(Number(params.get('startTime')) / 1000 / seconds) * seconds + i * seconds,
        ).filter((time) => time <= minute);
    const json = times.map((time) => [time * 1000, '4000', '4000', '4000', '4000', '1', 0, '1', 5]);
    return route.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  let stream: WebSocketRoute | null = null;
  await page.routeWebSocket(/fstream\.binance\.com\/market\/ws\/xauusdt@kline_1m/, (ws) => {
    stream = ws;
  });
  const send = (price: number) =>
    stream!.send(
      JSON.stringify({
        e: 'kline',
        s: 'XAUUSDT',
        k: {
          t: minute * 1000,
          i: '1m',
          o: '4000',
          h: `${price}`,
          l: '4000',
          c: `${price}`,
          v: '3',
          n: 9,
          x: false,
        },
      }),
    );

  await signIn(page, 'jose@indab.test');
  await page.getByRole('link', { name: 'Práctica de trading' }).click();
  await page.getByLabel(/En vivo: el mercado de ahora/).check();
  const start = page.getByRole('button', { name: 'Empezar en vivo' });
  // Gold's weekend or daily break: live trading waits for the market. The rules only take a
  // live session that starts at the real time, so the rest needs gold open. Decided by the
  // clock, not by whether the notice is on screen yet (it shows once the page checks the time).
  if (goldClosed(Date.now())) {
    await expect(page.getByText('El mercado del oro está cerrado ahora')).toBeVisible();
    await expect(start).toBeDisabled();
    return;
  }
  await start.click();
  await expect(page.getByText('Velas del mercado en tiempo real.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Siguiente vela' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Comprar 0.01 lotes a mercado' }).click();
  await expect(page.getByRole('button', { name: 'Posiciones (1)' })).toBeVisible();

  send(4010);
  await expect(page.locator('.market .price')).toHaveText('4,010.00');
  await expect(page.locator('.open-count .pnl')).toHaveText('+10.00 USD');
  const [session] = await listDocuments('practiceSessions');
  expect(session?.['live']).toBe(true);

  // A reload picks it up live, with the position still open.
  await page.reload();
  await expect(page.getByText('Retomaste tu sesión donde la dejaste')).toBeVisible();
  await expect(page.getByText('Velas del mercado en tiempo real.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Posiciones (1)' })).toBeVisible();
  send(4005);
  await expect(page.locator('.market .price')).toHaveText('4,005.00');

  await endSession(page);
  await expect(page.getByRole('heading', { name: 'Sesión terminada' })).toBeVisible();
  await expect(page.getByText('operado en vivo')).toBeVisible();
  await page.getByRole('button', { name: 'Nueva práctica' }).click();
  await expect(page.locator('table.trades .live-badge')).toHaveText('En vivo');
  await expect
    .poll(async () => (await listDocuments('practiceSessions'))[0]?.['status'])
    .toBe('finished');
});
