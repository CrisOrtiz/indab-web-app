import { Locator, expect, test } from '@playwright/test';
import { createUser, getDocument, resetEmulators } from './emulators';
import { drawingTool, pickTimeframe, signIn, signOut, timeframeMenu } from './helpers';

test.beforeEach(async () => {
  await resetEmulators();
});

// The pretend cTrader (CTRADER_FAKE=1) is always open, so this never depends on market hours.
test('a student enabled by an admin connects cTrader with consent and trades a demo account', async ({
  page,
}) => {
  // The whole journey, from the admin's switch to a closed trade, runs 20-30 s on CI: past the
  // default 30 s now and then, so it gets the slow test's longer limit.
  test.slow();
  await createUser('Ana Admin', 'admin@indab.test', { role: 'admin' });
  await createUser('Cris Super', 'super@indab.test', { role: 'superadmin' });
  const uid = await createUser('José Pérez', 'jose@indab.test', { academy: true });

  // The admin turns the tool on for this student.
  await signIn(page, 'admin@indab.test', '/login?returnUrl=%2Fadmin%2Fusers');
  await expect(page).toHaveURL('/admin/users');
  await page.getByLabel('Operar de José Pérez').check();
  await expect(
    page.getByText('José Pérez ahora puede operar su cTrader desde INDAB.'),
  ).toBeVisible();
  expect(await getDocument(`enrollments/${uid}`)).toMatchObject({ trading: true });
  await signOut(page);

  // cTrader's consent page answers at once, as if the student allowed trading.
  await page.route('https://id.ctrader.com/**', async (route) => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('scope')).toBe('trading');
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });

  await signIn(page, 'jose@indab.test');
  await expect(page).toHaveURL('/academy');
  await page.getByRole('navigation').getByRole('link', { name: 'Herramientas' }).click();
  await page.getByRole('heading', { name: 'Operar' }).click();
  await expect(page).toHaveURL('/academy/trade');

  // Nothing goes to cTrader until the student agrees.
  const connect = page.getByRole('button', { name: 'Conectar cTrader para operar' });
  await expect(connect).toBeDisabled();
  await page.getByLabel(/Entiendo los riesgos/).check();
  await connect.click();

  // Back on the page with the demo account and gold.
  await expect(page).toHaveURL('/academy/trade');
  await expect(page.getByTestId('trade-account')).toHaveValue('1001');
  await expect(page.getByTestId('trade-symbol')).toContainText('XAUUSD');
  await expect(page.getByTestId('market-status')).toContainText('Mercado abierto');

  // Hovering the status shows the market's hours, like TradingView (Cris, 2026-12-12).
  const marketTip = page.getByTestId('market-tip');
  await expect(marketTip).toBeHidden();
  await page.getByTestId('market-status').locator('.trigger').hover();
  await expect(marketTip).toBeVisible();
  await expect(marketTip).toContainText('Este mercado está abierto.');
  await expect(marketTip).toContainText('Zona horaria:');
  await expect(marketTip.getByTestId('market-day')).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(marketTip).toBeHidden();

  // The symbol search: EURUSD starred shows up as a quick button, then back to gold.
  await page.getByTestId('trade-symbol').click();
  const picker = page.getByTestId('symbol-picker');
  // Every category tab fits in the window (they wrap), none cut at the edge (Cris, 2026-12-10).
  const pickerBox = (await picker.boundingBox())!;
  for (const tab of await picker.getByRole('tab').all()) {
    const box = (await tab.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(pickerBox.x + pickerBox.width);
  }
  await picker.getByRole('searchbox').fill('eur');
  await picker.getByRole('button', { name: 'Agregar EURUSD a favoritos' }).click();
  await picker.getByRole('option', { name: /EURUSD/ }).click();
  await expect(page.getByTestId('trade-symbol')).toContainText('EURUSD');
  // No row of favourites on the page (Cris, 2026-12-10: too much room); they're in the search.
  await expect(page.getByTestId('trade-favorites')).toHaveCount(0);
  expect(await getDocument(`users/${uid}/settings/trade`)).toMatchObject({
    favorites: ['EURUSD'],
  });
  await page.getByTestId('trade-symbol').click();
  await picker.getByRole('tab', { name: 'Recientes' }).click();
  await picker.getByRole('option', { name: /XAUUSD/ }).click();
  await expect(page.getByTestId('trade-symbol')).toContainText('XAUUSD');
  // The chart's Sell/Buy and lots show only with one-click trading on (Cris, 2026-12-16).
  await expect(page.locator('.quick')).toHaveCount(0);

  // Chart types (Cris, 2026-12-11): picked in the chart's toolbar and kept per user.
  await page.getByTestId('chart-type').click();
  await page.getByRole('menuitemradio', { name: 'Heikin Ashi' }).click();
  await expect(page.getByTestId('chart-type')).toContainText('Heikin Ashi');
  await expect
    .poll(() => getDocument(`users/${uid}/settings/chart`))
    .toMatchObject({ chartType: 'heikin' });
  await page.getByTestId('chart-type').click();
  await page.getByRole('menuitemradio', { name: 'Velas', exact: true }).click();
  await expect(page.getByTestId('chart-type')).toContainText('Velas');
  expect(await getDocument(`users/${uid}/brokerLinks/ctraderTrading`)).toMatchObject({
    provider: 'ctrader',
  });

  // What the student draws stays with the symbol, and the timeframe with the user, after leaving
  // the chart (Cris, 2026-12-11).
  const stage = page.locator('app-replay-chart .stage');
  const clips = stage.locator('svg.shapes svg.pane-clip');
  const frames = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  await page
    .locator('app-replay-chart')
    .getByRole('button', { name: 'Herramientas de dibujo' })
    .click();
  await drawingTool(page, 'Línea de tendencia').click();
  await expect(page.getByTestId('drawings-window')).toHaveCount(0);
  await expect(page.locator('app-replay-chart .tool-hint')).toBeVisible();
  await stage.scrollIntoViewIfNeeded();
  for (const [fx, fy] of [
    [0.3, 0.6],
    [0.6, 0.4],
  ]) {
    await frames();
    const pane = await stage.evaluate((el) => {
      const r = [...el.querySelectorAll('td')]
        .map((td) => td.getBoundingClientRect())
        .filter((b) => b.width > 100 && b.height > 50)
        .sort((a, b) => a.y - b.y)[0];
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    const x = pane.x + pane.width * fx;
    const y = pane.y + pane.height * fy;
    await page.mouse.move(x, y);
    await frames();
    await page.mouse.click(x, y);
  }
  await expect(clips).toHaveCount(1);
  await expect
    .poll(async () => (await getDocument(`users/${uid}/chartDrawings/XAUUSD`))?.['drawings'])
    .toHaveLength(1);
  await pickTimeframe(page, '1h');
  await expect
    .poll(() => getDocument(`users/${uid}/settings/trade`))
    .toMatchObject({ period: 'H1' });
  // Another symbol has its own (none); back on gold, the line is there.
  await page.getByTestId('trade-symbol').click();
  await picker.getByRole('tab', { name: 'Recientes' }).click();
  await picker.getByRole('option', { name: /EURUSD/ }).click();
  await expect(page.getByTestId('trade-symbol')).toContainText('EURUSD');
  await expect(clips).toHaveCount(0);
  await page.getByTestId('trade-symbol').click();
  await picker.getByRole('tab', { name: 'Recientes' }).click();
  await picker.getByRole('option', { name: /XAUUSD/ }).click();
  await expect(page.getByTestId('trade-symbol')).toContainText('XAUUSD');
  await expect(clips).toHaveCount(1);
  // Leaving the page and coming back.
  await page.getByRole('navigation').getByRole('link', { name: 'Herramientas' }).click();
  await page.getByRole('heading', { name: 'Operar' }).click();
  await expect(page.getByTestId('trade-symbol')).toContainText('XAUUSD');
  await expect(timeframeMenu(page)).toHaveText(/^\s*1h\b/);
  await expect(clips).toHaveCount(1);
  await pickTimeframe(page, '15m');

  // A market buy with a stop loss from the ticket.
  const ticket = page.getByRole('complementary', { name: 'Ticket de orden' });
  // The pretend broker: 1:100 on a USD account, so 0.01 lots of gold holds about 26 USD.
  await expect(ticket.getByTestId('trade-margin')).toContainText(/2\d\.\d\d USD de margen/);
  await expect(ticket.getByTestId('trade-pip-value')).toHaveText('0.10 USD');
  await expect(ticket.getByTestId('trade-no-stop')).toBeVisible();
  // Even with the no stop loss warning (one line) the ticket needs no scroll (Cris, 2026-12-10).
  expect(await ticket.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await ticket.getByRole('switch', { name: 'Stop loss' }).check();
  await expect(ticket.getByTestId('trade-no-stop')).toBeHidden();
  // The stop loss line's label says how much of the account it risks.
  await expect(page.locator('.line-label.level', { hasText: 'SL' })).toContainText(
    /SL -0\.\d\d% \(-\d+\.\d\d USD\)/,
  );
  // An "i" tip in the ticket shows whole, inside the screen (Cris, 2026-12-10); the lots tip also
  // tells the lot size, which no longer takes a line of its own.
  const pipTip = ticket.locator('label[for="trade-lots"] app-info-tip');
  await pipTip.getByRole('button').hover();
  const tipBox = (await pipTip.getByRole('tooltip').boundingBox())!;
  expect(tipBox.x).toBeGreaterThanOrEqual(0);
  expect(tipBox.x + tipBox.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  // Wider than the ticket's edge, yet drawn: the scrolling ticket doesn't cut it.
  expect(tipBox.x).toBeLessThan((await ticket.boundingBox())!.x);
  await expect(pipTip.getByRole('tooltip')).toHaveCSS('position', 'fixed');
  await expect(pipTip.getByRole('tooltip')).toContainText('1 lote = 100 unidades');
  if (process.env['TRADE_SHOTS']) {
    await page.waitForTimeout(300); // the fade-in
    await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/operar-tip.png` });
  }
  await page.mouse.move(0, 0);
  // The order types' tip, at the ticket's right edge, shows whole in the page's top layer: the
  // ticket no longer cuts it (Cris, 2026-12-15).
  const kindTip = ticket.locator('app-info-tip.tabs-tip');
  await kindTip.getByRole('button').hover();
  const kindTooltip = kindTip.getByRole('tooltip');
  await expect(kindTooltip).toBeVisible();
  expect(await kindTooltip.evaluate((el) => el.matches(':popover-open'))).toBe(true);
  const kindBox = (await kindTooltip.boundingBox())!;
  expect(kindBox.y).toBeGreaterThanOrEqual(0);
  expect(kindBox.x).toBeGreaterThanOrEqual(0);
  expect(kindBox.x + kindBox.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.mouse.move(0, 0);
  await expect(kindTooltip).toBeHidden();
  // Hidden, it leaves the top layer too (the role query skips hidden elements, so by its role).
  await expect
    .poll(() => kindTip.locator('[role="tooltip"]').evaluate((el) => el.matches(':popover-open')))
    .toBe(false);
  // The Lotes / Stop loss buttons keep a little room from the risk buttons under them.
  const modeBox = (await ticket.getByTestId('trade-risk-mode-lots').boundingBox())!;
  const riskBox = (await ticket.getByTestId('trade-risk-1').boundingBox())!;
  expect(riskBox.y - (modeBox.y + modeBox.height)).toBeGreaterThanOrEqual(2);

  // Beside the chart the ticket is as tall as the chart and scrolls inside (Cris, 2026-12-10).
  // The chart has a fixed height, 40 px more than Práctica's for the ticket (Cris, 2026-12-10),
  // and 34 px more for the Operar/IA tabs over the ticket (Cris, 2026-12-12).
  const chart = page.locator('app-replay-chart');
  expect(await chart.evaluate((el) => getComputedStyle(el).resize)).toBe('none');
  const chartBox = await chart.boundingBox();
  expect(Math.round(chartBox!.height)).toBe(534);
  const ticketBox = await ticket.boundingBox();
  expect(Math.abs(ticketBox!.height - chartBox!.height)).toBeLessThan(2);
  // With both a take profit and a stop loss it still needs no scrolling (Cris, 2026-12-10).
  await ticket.getByRole('switch', { name: 'Take profit' }).check();
  await expect(ticket.getByRole('spinbutton', { name: 'Take profit' })).toBeVisible();
  expect(await ticket.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await ticket.getByRole('switch', { name: 'Take profit' }).uncheck();
  await expect(ticket.getByRole('spinbutton', { name: 'Take profit' })).toBeHidden();
  // Compact enough that a market order with a stop loss needs no scrolling (Cris, 2026-12-10).
  expect(await ticket.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  // The order button stays in sight at the ticket's bottom.
  const submitBox = await ticket.getByTestId('trade-submit').boundingBox();
  expect(submitBox!.y + submitBox!.height).toBeLessThanOrEqual(ticketBox!.y + ticketBox!.height);
  if (process.env['TRADE_SHOTS']) {
    const shot = (name: string) =>
      page.screenshot({ path: `${process.env['TRADE_SHOTS']}/${name}.png`, fullPage: true });
    await ticket.evaluate((el) => (el.scrollTop = 0));
    await shot('operar-panel-fit');
    await ticket.getByTestId('trade-risk-1').hover();
    await page.screenshot({
      path: `${process.env['TRADE_SHOTS']}/operar-panel-desktop.png`,
      fullPage: true,
    });
  }
  // Full screen and back (the browser's own full screen is refused headless: the layer stays).
  await page.getByTestId('chart-fullscreen').click();
  await expect(page.locator('app-replay-chart')).toHaveClass(/expanded/);
  // The order ticket stays at the chart's right in full screen (Cris, 2026-12-10).
  const fullChart = (await page.locator('app-replay-chart').boundingBox())!;
  const fullTicket = (await ticket.boundingBox())!;
  expect(fullTicket.x).toBeGreaterThanOrEqual(fullChart.x + fullChart.width - 1);
  expect(Math.round(fullTicket.x + fullTicket.width)).toBe(page.viewportSize()!.width);
  await expect(ticket.getByTestId('trade-submit')).toBeInViewport();
  // The account, the symbol and the market status come along into the chart's
  // toolbar (Cris, 2026-12-10), and the symbol search opens over the full screen.
  const fullTools = page.locator('app-replay-chart.expanded .full-controls');
  await expect(fullTools.getByTestId('trade-account')).toBeInViewport();
  await expect(fullTools.getByTestId('market-status')).toContainText('Mercado abierto');
  await fullTools.getByTestId('trade-symbol').click();
  await expect(picker).toBeInViewport();
  await picker.getByRole('button', { name: 'Cerrar' }).click();
  await expect(picker).toBeHidden();
  await expect(page.locator('app-replay-chart')).toHaveClass(/expanded/);
  // The form sits right under the Operar/IA tabs, with no gap (Cris, 2026-12-14: "no quiero ese
  // espacio entre los botones y el form y las pestañas"), and its text keeps off the edges.
  const top = (await ticket.locator('.ticket-switch').boundingBox())!;
  const form = (await ticket.locator('.ticket-fields').boundingBox())!;
  expect(form.y - (top.y + top.height)).toBeLessThan(16);
  expect(form.x - fullTicket.x).toBeGreaterThanOrEqual(16);
  expect(fullTicket.x + fullTicket.width - (form.x + form.width)).toBeGreaterThanOrEqual(16);
  if (process.env['TRADE_SHOTS']) {
    await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/operar-fullscreen.png` });
  }
  // No × at the screen's corner (Cris, 2026-12-16): the toolbar's button leaves full screen.
  await expect(page.getByRole('button', { name: 'Cerrar pantalla completa' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Salir de pantalla completa' }).click();
  await expect(page.locator('app-replay-chart')).not.toHaveClass(/expanded/);
  if (process.env['TRADE_SHOTS']) {
    await ticket.screenshot({ path: `${process.env['TRADE_SHOTS']}/operar-ticket.png` });
  }
  // On a computer the order panel folds into a thin strip and the chart takes the width
  // (Alejandro Peredo via Cris, 2026-12-16), also in full screen; the strip opens it again.
  const chartArea = async () => (await page.locator('app-replay-chart').boundingBox())!;
  const openWidth = (await chartArea()).width;
  await page.getByTestId('ticket-panel-toggle').click();
  await expect(ticket).toHaveClass(/collapsed/);
  await expect(ticket.getByTestId('trade-submit')).toBeHidden();
  // The column slides, so wait for the strip's width and only then measure the chart.
  await expect
    .poll(async () => Math.round((await ticket.boundingBox())!.width))
    .toBeLessThanOrEqual(32);
  expect((await chartArea()).width).toBeGreaterThan(openWidth + 200);
  if (process.env['TRADE_SHOTS']) {
    await page.waitForTimeout(300); // the column's slide
    await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/operar-panel-folded.png` });
  }
  await page.getByTestId('chart-fullscreen').click();
  await expect
    .poll(async () => {
      const full = await chartArea();
      return Math.round(full.x + full.width);
    })
    .toBe(page.viewportSize()!.width - 32);
  if (process.env['TRADE_SHOTS']) {
    await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/operar-fullscreen-folded.png` });
  }
  await page.getByRole('button', { name: 'Salir de pantalla completa' }).click();
  await page.getByTestId('ticket-panel-rail').click();
  await expect(ticket).not.toHaveClass(/collapsed/);
  await expect(ticket.getByTestId('trade-submit')).toBeVisible();
  // On a phone, full screen puts the account and the symbol in a strip on top, and the tools in
  // one row at the bottom that needs no sideways scrolling, without the × (Cris, 2026-12-10).
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('chart-fullscreen').click();
  const strip = page.locator('app-replay-chart.expanded .full-controls');
  for (const id of ['trade-account', 'trade-symbol', 'market-status']) {
    const box = (await strip.getByTestId(id).boundingBox())!;
    expect(box.y).toBeLessThan(60);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  await expect(page.getByRole('button', { name: 'Cerrar pantalla completa' })).toBeHidden();
  const tools = page.locator('app-replay-chart.expanded .tools');
  expect(await tools.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('sheet-toggle')).toBeInViewport();
  await page.getByTestId('sheet-toggle').click();
  await expect(ticket.getByTestId('trade-submit')).toBeInViewport();
  if (process.env['TRADE_SHOTS']) {
    await page.waitForTimeout(400); // the sheet's slide
    await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/operar-phone-sheet.png` });
  }
  // A tap on the sheet's bar puts it away, uncovering the toolbar.
  await ticket.locator('.sheet-handle').click();
  await expect(ticket.getByTestId('trade-submit')).not.toBeInViewport();
  if (process.env['TRADE_SHOTS']) {
    await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/operar-phone.png` });
  }
  // Wider, the account takes only what it needs and the market status shows its text (Cris,
  // 2026-12-10); on the narrow phone it was only the dot.
  await expect(strip.locator('app-market-dot .label')).toBeHidden();
  // (A window in the browser's full screen can't be resized: out, resize, back in.)
  await page.getByRole('button', { name: 'Salir de pantalla completa' }).click();
  await page.setViewportSize({ width: 760, height: 844 });
  await page.getByTestId('chart-fullscreen').click();
  await expect(strip.locator('app-market-dot .label')).toBeVisible();
  const accountBox = (await strip.getByTestId('trade-account').boundingBox())!;
  expect(accountBox.width).toBeLessThan(330);
  if (process.env['TRADE_SHOTS']) {
    await page.screenshot({ path: `${process.env['TRADE_SHOTS']}/operar-strip-wide.png` });
  }
  await page.getByRole('button', { name: 'Salir de pantalla completa' }).click();
  await page.setViewportSize(desktop);

  await ticket.getByTestId('trade-submit').click();
  await expect(
    page.getByText(/Orden ejecutada: Compra mercado de 0.01 lotes de XAUUSD/),
  ).toBeVisible();
  const row = page.getByTestId('trade-positions').locator('tbody tr', { hasText: 'XAUUSD' }).last();
  await expect(row).toContainText('Compra');
  // Tapping a row's symbol puts its chart on screen (Cris, 2026-12-14).
  await page.getByTestId('trade-symbol').click();
  await picker.getByRole('tab', { name: 'Recientes' }).click();
  await picker.getByRole('option', { name: /EURUSD/ }).click();
  await expect(page.getByTestId('trade-symbol')).toContainText('EURUSD');
  await row.getByRole('button', { name: 'Ver gráfico de XAUUSD' }).click();
  // Quick switches can pass the server's read limit: the symbol is read again after 3 s.
  await expect(page.getByTestId('trade-symbol')).toContainText('XAUUSD', { timeout: 10_000 });

  // A click on a position's label leaves its levels alone: it used to pull a take profit out of
  // the line (Cris, 2026-12-16).
  const sizeChip = page.getByTestId('chart-trade-edit').first();
  const positionLabel = page.locator('.line-label', { has: sizeChip });
  // Clicked through the label itself, so a label still moving into place right after the switch
  // isn't missed (a click at its old spot once landed outside Operar).
  const labelBox = (await positionLabel.boundingBox())!;
  await positionLabel.click({ position: { x: 2, y: labelBox.height / 2 } });
  await expect(page.locator('.line-label button.confirm')).toHaveCount(0);
  // A click on its size opens its edit in the ticket: its take profit and stop loss, never its
  // size, with no scrolling.
  await sizeChip.click();
  const edit = ticket.getByTestId('trade-edit');
  await expect(edit).toContainText('Editar posición');
  await expect(ticket.getByTestId('trade-submit')).toBeHidden();
  await edit.getByTestId('trade-edit-takeProfit-on').check();
  await expect(edit.getByTestId('trade-edit-takeProfit')).toBeVisible();
  expect(await ticket.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  await edit.getByTestId('trade-edit-save').click();
  await expect(page.getByText('Cambios guardados en cTrader.')).toBeVisible();
  await expect(edit).toBeHidden();
  await expect(ticket.getByTestId('trade-submit')).toBeVisible();

  // A limit order waits in the orders tab and can be cancelled.
  await ticket.getByRole('button', { name: 'Límite' }).click();
  await ticket.getByRole('switch', { name: 'Stop loss' }).uncheck();
  await ticket.getByTestId('trade-submit').click();
  await expect(page.getByText(/Orden pendiente colocada/)).toBeVisible();
  const orders = page.getByTestId('trade-orders');
  await expect(orders.locator('tbody tr').first()).toContainText('Compra límite');
  // Until it fills, a tap on its size edits its lots too (Cris, 2026-12-20).
  await page
    .locator('.line-label', { hasText: 'Límite' })
    .getByTestId('chart-trade-edit')
    .first()
    .click();
  await expect(edit).toContainText('Editar orden');
  const editLots = edit.getByTestId('trade-edit-lots');
  await expect(editLots).toHaveValue('0.01');
  await editLots.fill('0.02');
  await editLots.press('Tab');
  await edit.getByTestId('trade-edit-save').click();
  await expect(page.getByText('Cambios guardados en cTrader.')).toBeVisible();
  await expect(orders.locator('tbody tr').first()).toContainText('0.02');
  await orders.getByRole('button', { name: 'Cancelar' }).first().click();
  await expect(page.getByText('Orden cancelada.')).toBeVisible();

  // Closing the position from its row.
  await page.getByRole('button', { name: /Posiciones/ }).click();
  await page.getByRole('button', { name: 'Cerrar compra de XAUUSD' }).first().click();
  await expect(page.getByText('Posición de XAUUSD cerrada.')).toBeVisible();

  // The closed trade shows in the history tab (cTrader's closing deals).
  await page.getByTestId('trade-history-tab').click();
  const history = page.getByTestId('trade-history').locator('tbody tr', { hasText: 'XAUUSD' });
  await expect(history.first()).toContainText('Compra');
  await page.getByRole('button', { name: '30 días' }).click();
  await expect(history.first()).toBeVisible();
  // Each closed trade shows its gross, cTrader's commission and swap, and the net (Cris,
  // 2026-12-22). The fake broker charges nothing, so both read zero.
  await expect(history.first().getByTestId('trade-history-commission')).toHaveText('0.00');
  await expect(history.first().getByTestId('trade-history-swap')).toHaveText('0.00');
  await expect(page.getByTestId('trade-history-note')).toContainText('no INDAB');

  // Its picture goes out from its row (Cris, 2026-12-22): made in the page, then shared, or
  // downloaded where the browser has no share sheet (desktop Chromium on Linux).
  await history.first().getByRole('button', { name: 'Compartir imagen de XAUUSD' }).click();
  const share = page.getByTestId('trade-share-dialog');
  const picture = share.getByTestId('trade-share-image');
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBe(1080);
  // Amount, percent or both (Cris, 2026-12-28): the picture is drawn again.
  const first = await picture.getAttribute('src');
  await share.getByTestId('trade-share-mode-percent').click();
  await expect(share.getByTestId('trade-share-mode-percent')).toHaveAttribute('aria-pressed', 'true');
  await expect(picture).not.toHaveAttribute('src', first ?? '');
  // Share is the only way out; without a share sheet it downloads the picture.
  await expect(share.getByRole('button', { name: 'Descargar' })).toHaveCount(0);
  const download = page.waitForEvent('download');
  await share.getByTestId('trade-share-send').click();
  expect((await download).suggestedFilename()).toMatch(/^indab-XAUUSD-\d{8}-\d{4}\.png$/);
  await share.getByRole('button', { name: 'Cerrar' }).click();
  await expect(share).toBeHidden();

  // Students trade live accounts too (Cris, 2026-12-15): the ticket shows, and the chart flags the
  // account under its Sell/Buy (the red banner went, 2026-12-16).
  await page.getByTestId('trade-account').selectOption('1002');
  const tag = page.getByTestId('trade-one-click-tag');
  // The switch right after the trades above can pass the server's read limit: the account's
  // symbols are read again every 3 s until accepted.
  await expect(tag).toHaveText('Cuenta real', { timeout: 15_000 });
  await expect(page.getByText(/Cuenta real en modo solo lectura/)).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Ticket de orden' })).toBeVisible();

  // One-click trading (Cris, 2026-12-16): off until turned on, which asks once; kept on reload.
  const oneClick = page.getByRole('switch', { name: 'Operar con un toque' });
  await expect(oneClick).not.toBeChecked();
  await oneClick.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Activar', exact: true }).click();
  await expect(oneClick).toBeChecked();
  await expect(tag).toHaveText('Un toque · cuenta real');
  await expect(page.locator('.quick-buy')).toContainText('COMPRAR');
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Operar con un toque' })).toBeChecked();
  await expect(page.locator('.quick-buy')).toContainText('COMPRAR');
  await oneClick.click();
  await expect(tag).toHaveText('Cuenta real');
  await expect(page.locator('.quick')).toHaveCount(0);

  // The superadmin sees every action in the order log (Cris, 2026-12-09).
  await signOut(page);
  await signIn(page, 'super@indab.test', '/login?returnUrl=%2Fadmin');
  await expect(page).toHaveURL('/admin');
  await page.getByRole('heading', { name: 'Panel de superadmin' }).click();
  await expect(page).toHaveURL('/superadmin');
  await page.getByRole('heading', { name: 'Registro de órdenes' }).click();
  await expect(page).toHaveURL('/superadmin/trade-log');
  const log = page.getByTestId('trade-log').locator('tbody tr');
  // The take profit saved from the position's edit is logged too, and the order's new size.
  await expect(log).toHaveCount(6);
  await expect(log.filter({ hasText: 'Cambio de SL/TP' })).toHaveCount(1);
  await expect(log.filter({ hasText: 'Cambio de orden pendiente' })).toHaveCount(1);
  await expect(log.first()).toContainText('Cierre');
  await expect(log.first()).toContainText('XAUUSD');
  await expect(log.last()).toContainText('Nueva orden');
  await expect(log.last()).toContainText('0.01 lotes');
  await expect(log.last()).toContainText('Ejecutada');
});

// cTrader and brokers run scheduled maintenance (Pepperstone's are short and at weekends); the
// pretend cTrader never does, so the trade function's answer is swapped for cTrader's code.
test('tells the user when cTrader or the broker is under maintenance, then retries', async ({
  page,
}) => {
  await createUser('Ana Admin', 'ana@indab.test', { role: 'admin' });
  let down = true;
  await page.route(/\/southamerica-west1\/trade$/, async (route) => {
    const request = route.request();
    const body = request.method() === 'POST' ? request.postDataJSON() : null;
    if (!down || body?.data?.action !== 'accounts') return route.continue();
    const response = await route.fetch();
    await route.fulfill({
      response,
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          status: 'UNAVAILABLE',
          message: 'SERVER_IS_UNDER_MAINTENANCE: Server is under maintenance.',
          details: { code: 'SERVER_IS_UNDER_MAINTENANCE' },
        },
      }),
    });
  });

  await signIn(page, 'ana@indab.test', '/login?returnUrl=%2Facademy%2Ftrade');
  await expect(page).toHaveURL('/academy/trade');
  await expect(page.getByText('cTrader o tu broker están en mantenimiento')).toBeVisible();
  await expect(page.getByText('No se pudo conectar con cTrader')).toHaveCount(0);

  // Once it is over, one click reads the accounts again.
  down = false;
  await page.getByRole('button', { name: 'Intentar de nuevo' }).click();
  await expect(page.getByRole('heading', { name: 'Conecta tu cTrader para operar' })).toBeVisible();
  await expect(page.getByText('cTrader o tu broker están en mantenimiento')).toHaveCount(0);
});

// From the chart to Fondeos and back in one tap each, with a trade open: the chart comes back as
// it was, and while away a notice shows the open positions (Cris, 2026-12-16).
test('switches between Operar and Fondeos with a trade open', async ({ page }) => {
  test.slow();
  await createUser('Ana Admin', 'ana@indab.test', { role: 'admin' });
  await page.route('https://id.ctrader.com/**', async (route) => {
    const url = new URL(route.request().url());
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });

  await signIn(page, 'ana@indab.test', '/login?returnUrl=%2Facademy%2Ftrade');
  await expect(page).toHaveURL('/academy/trade');
  await page.getByLabel(/Entiendo los riesgos/).check();
  await page.getByRole('button', { name: 'Conectar cTrader para operar' }).click();
  await expect(page.getByTestId('trade-account')).toHaveValue('1001');
  const ticket = page.getByRole('complementary', { name: 'Ticket de orden' });
  await ticket.getByTestId('trade-submit').click();
  await expect(page.getByText(/Orden ejecutada: Compra mercado/)).toBeVisible();

  // Fondeos is one tap away; with no Fondeo on this cTrader account, its list opens.
  await page.getByTestId('trade-to-funding').click();
  await expect(page).toHaveURL('/academy/funding');
  await expect(page.getByRole('heading', { name: 'Fondeos', level: 1 })).toBeVisible();
  const back = page.getByTestId('trade-return');
  await expect(back).toContainText('XAUUSD');
  await expect(back).toContainText('Volver al gráfico');

  // The notice leads back to the same chart, which shows at once.
  await back.click();
  await expect(page).toHaveURL('/academy/trade');
  await expect(page.getByTestId('trade-symbol')).toContainText('XAUUSD');
  await expect(page.getByTestId('trade-return')).toHaveCount(0);

  // And from Fondeos' own button too.
  await page.getByTestId('trade-to-funding').click();
  await expect(page).toHaveURL('/academy/funding');
  await page.getByTestId('funding-to-trade').click();
  await expect(page).toHaveURL('/academy/trade');
  await expect(page.getByTestId('trade-account')).toHaveValue('1001');

  // Left from the chart's full screen on a phone, Fondeos still scrolls (Cris, 2026-12-22: on
  // the iPhone it didn't until the app was closed). Headless, as on the iPhone, the browser's
  // own full screen is refused and only the chart's layer, which locks the page, is used.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('chart-fullscreen').click();
  await expect(page.locator('app-replay-chart')).toHaveClass(/expanded/);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden');
  await page
    .locator('app-replay-chart.expanded .full-controls')
    .getByTestId('trade-to-funding')
    .click();
  await expect(page).toHaveURL('/academy/funding');
  await expect(page.getByRole('heading', { name: 'Fondeos', level: 1 })).toBeVisible();
  const locks = await page.evaluate(() => [
    getComputedStyle(document.body).overflow,
    getComputedStyle(document.documentElement).overflow,
  ]);
  expect(locks).not.toContain('hidden');
  // Back from the notice, the chart is out of full screen and the page scrolls as before.
  await page.getByTestId('trade-return').click();
  await expect(page).toHaveURL('/academy/trade');
  await expect(page.locator('app-replay-chart')).not.toHaveClass(/expanded/);
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
});

test('splits an order into partial take profits that cTrader closes part by part', async ({
  page,
}) => {
  test.slow();
  await createUser('Ana Admin', 'ana@indab.test', { role: 'admin' });
  await page.route('https://id.ctrader.com/**', async (route) => {
    const url = new URL(route.request().url());
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });
  await signIn(page, 'ana@indab.test', '/login?returnUrl=%2Facademy%2Ftrade');
  await page.getByLabel(/Entiendo los riesgos/).check();
  await page.getByRole('button', { name: 'Conectar cTrader para operar' }).click();
  await expect(page.getByTestId('trade-account')).toHaveValue('1001');
  const ticket = page.getByRole('complementary', { name: 'Ticket de orden' });

  // 0.03 lots in 3 TP: 0.01 each, spread from the entry, one stop loss for all.
  await ticket.getByTestId('trade-lots').fill('0.03');
  await ticket.getByTestId('trade-lots').dispatchEvent('change');
  await ticket.getByLabel('Stop loss', { exact: true }).first().check();
  await ticket.getByTestId('trade-tp-count-3').click();
  await expect(ticket.locator('.tp-lots')).toHaveText(['0.01 lotes', '0.01 lotes', '0.01 lotes']);
  // The TP rows fit the ticket: no sideways scroll (Cris, 2026-12-21).
  expect(await ticket.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await ticket.getByTestId('trade-submit').click();
  await expect(page.getByText(/Orden ejecutada: .* en 3 TP/)).toBeVisible();

  // One row for the three positions cTrader holds, which opens to show each part.
  const book = page.getByTestId('trade-positions');
  const group = book.getByTestId('trade-position-group');
  await expect(group).toContainText('0.03');
  await expect(group).toContainText('3 TP');
  await group.getByTestId('trade-parts-toggle').click();
  const parts = book.getByTestId('trade-position-part');
  await expect(parts).toHaveCount(3);
  await expect(parts.first()).toContainText('TP1 de 3');

  // TP1 closes (here by its own button, as cTrader does at its price): two parts are left.
  await parts.first().getByRole('button', { name: 'Cerrar solo el TP1' }).click();
  await expect(group).toContainText('2 TP');
  await expect(group).toContainText('0.02');

  // The row's Close closes what is left.
  await group
    .getByRole('button', { name: /Cerrar/ })
    .first()
    .click();
  // (The pretend account keeps other tests' positions, so the list need not be empty.)
  await expect(group).toHaveCount(0);
  await expect(parts).toHaveCount(0);
});

test('marks the labels of each open operation with its own color (Cris, 2026-12-21)', async ({
  page,
}) => {
  test.slow();
  await createUser('Ana Admin', 'ana@indab.test', { role: 'admin' });
  await page.route('https://id.ctrader.com/**', async (route) => {
    const url = new URL(route.request().url());
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });
  await signIn(page, 'ana@indab.test', '/login?returnUrl=%2Facademy%2Ftrade');
  await page.getByLabel(/Entiendo los riesgos/).check();
  await page.getByRole('button', { name: 'Conectar cTrader para operar' }).click();
  await expect(page.getByTestId('trade-account')).toHaveValue('1001');
  const ticket = page.getByRole('complementary', { name: 'Ticket de orden' });
  const color = (label: Locator) =>
    label.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--operation-color').trim());

  // A buy with one TP and a stop loss, then one in 2 TP: two operations on the chart.
  await ticket.getByRole('switch', { name: 'Stop loss' }).check();
  await ticket.getByRole('switch', { name: 'Take profit' }).check();
  await ticket.getByTestId('trade-submit').click();
  await expect(page.getByText(/Orden ejecutada: Compra mercado/)).toBeVisible();
  await ticket.getByTestId('trade-lots').fill('0.02');
  await ticket.getByTestId('trade-lots').dispatchEvent('change');
  await ticket.getByTestId('trade-tp-count-2').click();
  await ticket.getByTestId('trade-submit').click();
  await expect(page.getByText(/Orden ejecutada: .* en 2 TP/)).toBeVisible();

  // Every label of each operation (entry, TPs, SL) has its corner; TP1 and TP2 share theirs.
  const marked = page.locator('.line-label.marked');
  const tp1 = marked.filter({ hasText: /TP1/ }).last();
  const tp2 = marked.filter({ hasText: /TP2/ }).last();
  await expect(tp1).toBeVisible();
  await expect(tp2).toBeVisible();
  const split = await color(tp1);
  expect(split).not.toBe('');
  expect(await color(tp2)).toBe(split);
  const colors = new Set(
    await marked.evaluateAll((els) =>
      els.map((el) => (el as HTMLElement).style.getPropertyValue('--operation-color').trim()),
    ),
  );
  expect(colors.size).toBeGreaterThanOrEqual(2);
  await expect(marked.filter({ hasText: /^\s*SL/ })).not.toHaveCount(0);
  if (process.env['TRADE_SHOTS']) {
    await page.locator('app-replay-chart').screenshot({
      path: `${process.env['TRADE_SHOTS']}/operar-operation-colors.png`,
    });
  }
});
