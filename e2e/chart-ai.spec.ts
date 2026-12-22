import { expect, test, type Page } from '@playwright/test';
import { createUser, getDocument, resetEmulators } from './emulators';
import { signIn } from './helpers';

test.beforeEach(async () => {
  await resetEmulators();
});

/** Connects the pretend cTrader (CTRADER_FAKE=1) and opens Operar on gold. */
async function openOperar(page: Page): Promise<void> {
  await page.route('https://id.ctrader.com/**', async (route) => {
    const url = new URL(route.request().url());
    const back = new URL(url.searchParams.get('redirect_uri')!);
    back.searchParams.set('code', 'fake-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    await route.fulfill({ status: 302, headers: { location: back.toString() } });
  });
  await page.getByRole('navigation').getByRole('link', { name: 'Herramientas' }).click();
  await expect(page).toHaveURL('/tools');
  await page.getByRole('link', { name: /Operar/ }).click();
  await expect(page).toHaveURL('/academy/trade');
  await page.getByLabel(/Entiendo los riesgos/).check();
  await page.getByRole('button', { name: 'Conectar cTrader para operar' }).click();
  await expect(page.getByTestId('trade-symbol')).toContainText('XAUUSD');
}

// The pretend AI (AI_FAKE=1) repeats the task it got, so this needs no Gemini or Groq key.
test('asks the AI about a range of the Operar chart', async ({ page }) => {
  // Admins always have Operar (and 60 questions a day).
  const uid = await createUser('Ana Admin', 'ana@indab.test', { role: 'admin' });
  await signIn(page, 'ana@indab.test');
  await expect(page).not.toHaveURL(/login/);
  await openOperar(page);

  // The button picks a range of bars: two clicks on the chart.
  await page.getByTestId('trade-ai-tab').click();
  await expect(page.getByText('Marca la primera vela del rango.')).toBeVisible();
  const box = (await page.locator('app-replay-chart .canvas').boundingBox())!;
  const y = box.y + box.height * 0.4;
  await page.mouse.click(box.x + box.width * 0.35, y);
  await expect(page.getByText('Marca la última vela del rango.')).toBeVisible();
  await page.mouse.click(box.x + box.width * 0.55, y);

  // The card opens in the order ticket's AI tab, beside the chart, not over it (Cris,
  // 2026-12-12: it covered the drawings it suggests).
  const card = page.getByTestId('chart-ai');
  const ticket = page.locator('aside.ticket');
  await expect(ticket.getByTestId('chart-ai')).toBeVisible();
  await expect(ticket.getByTestId('trade-ai-tab')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('trade-submit')).toBeHidden();
  // The AI tab is the chat alone: the prices and order types wait in the other tab.
  await expect(ticket.locator('.sides')).toBeHidden();
  await expect(ticket.getByRole('button', { name: 'Límite' })).toBeHidden();
  await expect(page.locator('app-replay-chart').getByTestId('chart-ai')).toHaveCount(0);
  await expect(page.locator('.ai-range')).toHaveCount(1);
  // Each action says what it does in its "i" (Cris, 2026-12-15), shown whole over the page.
  const actionTip = card
    .locator('.ai-action-row', { has: page.getByTestId('chart-ai-technicals') })
    .locator('app-info-tip');
  await actionTip.getByRole('button').hover();
  const actionTooltip = actionTip.getByRole('tooltip');
  await expect(actionTooltip).toBeVisible();
  await expect(actionTooltip).toContainText('EMA 100 y 200');
  expect(await actionTooltip.evaluate((el) => el.matches(':popover-open'))).toBe(true);
  const actionTipBox = (await actionTooltip.boundingBox())!;
  expect(actionTipBox.x).toBeGreaterThanOrEqual(0);
  expect(actionTipBox.x + actionTipBox.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.mouse.move(0, 0);
  await expect(actionTooltip).toBeHidden();
  await card.getByRole('button', { name: 'Analizar los técnicos de esta zona' }).click();
  await expect(card.getByTestId('chart-ai-answer')).toContainText('Fake AI answer.');
  await expect(card.getByTestId('chart-ai-answer')).toContainText('Analyze the technicals in this area');
  await expect(card).toContainText('Te quedan 59 de 60 preguntas hoy.');
  // A long answer scrolls in the ticket's tab, which leaves the chart uncovered.
  const pane = (await page.locator('app-replay-chart .stage').boundingBox())!;
  const cardBox = (await card.boundingBox())!;
  expect(cardBox.x).toBeGreaterThanOrEqual(pane.x + pane.width - 1);
  const ticketBox = (await ticket.boundingBox())!;
  expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(ticketBox.y + ticketBox.height + 1);
  const answerEnd = card.getByText('Fake answer end.');
  await answerEnd.scrollIntoViewIfNeeded();
  const endBox = (await answerEnd.boundingBox())!;
  expect(endBox.y + endBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height);
  expect(await getDocument(`aiUsage/${uid}`)).toMatchObject({ count: 1 });

  // Its own question.
  await card.getByTestId('chart-ai-question').fill('¿Por qué subió aquí?');
  await card.getByRole('button', { name: 'Enviar pregunta' }).click();
  await expect(card.getByTestId('chart-ai-answer')).toContainText('¿Por qué subió aquí?');
  await expect(card).toContainText('Te quedan 58 de 60 preguntas hoy.');
  if (process.env['AI_SHOTS']) {
    await page
      .locator('app-replay-chart')
      .screenshot({ path: `${process.env['AI_SHOTS']}/operar-ia.png` });
  }

  // The other tab brings the whole order form back; the answer waits in the AI tab, its range on
  // the chart.
  await ticket.getByTestId('trade-order-tab').click();
  await expect(page.getByTestId('trade-submit')).toBeVisible();
  await expect(ticket.locator('.sides')).toBeVisible();
  await expect(card).toBeHidden();
  await expect(page.locator('.ai-range')).toHaveCount(1);
  await ticket.getByTestId('trade-ai-tab').click();
  await expect(card.getByTestId('chart-ai-answer')).toContainText('¿Por qué subió aquí?');

  // Escape closes the card and the range, and the ticket shows the order again.
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(page.locator('.ai-range')).toHaveCount(0);
  await expect(page.getByTestId('trade-submit')).toBeVisible();

  // The ticket's AI tab starts a range too.
  await ticket.getByTestId('trade-ai-tab').click();
  await expect(page.getByText('Marca la primera vela del rango.')).toBeVisible();
  await expect(ticket.getByTestId('trade-ai-panel')).toContainText(
    'Marca en el gráfico la primera y la última vela',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('trade-submit')).toBeVisible();

  // The history (Cris, 2026-12-11): from the range hint, without picking a range.
  await page.getByTestId('trade-ai-tab').click();
  await page.getByTestId('chart-ai-open-history').click();
  await expect(card).toContainText('Mis preguntas a la IA');
  const entries = card.getByTestId('chart-ai-entry');
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText('¿Por qué subió aquí?');
  await expect(entries.first()).toContainText('XAUUSD');
  await expect(entries.nth(1)).toContainText('Analizar los técnicos de esta zona');
  if (process.env['AI_SHOTS']) {
    await page
      .locator('app-replay-chart')
      .screenshot({ path: `${process.env['AI_SHOTS']}/historial.png` });
  }
  // Picking one marks its range again and shows the saved answer, with a box to keep asking.
  await entries.first().click();
  await expect(page.locator('.ai-range')).toHaveCount(1);
  await expect(card.getByTestId('chart-ai-answer')).toContainText('¿Por qué subió aquí? · Hoy');
  await expect(card.getByTestId('chart-ai-answer')).toContainText('Fake AI answer.');
  await expect(card.getByTestId('chart-ai-question')).toHaveAttribute(
    'placeholder',
    'Seguir preguntando sobre este rango…',
  );
  if (process.env['AI_SHOTS']) {
    await page
      .locator('app-replay-chart')
      .screenshot({ path: `${process.env['AI_SHOTS']}/historial-respuesta.png` });
  }
  // Deleting one.
  await card.getByTestId('chart-ai-back').click();
  await entries.nth(1).getByTestId('chart-ai-delete').click();
  await expect(entries).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();

  if (process.env['AI_SHOTS']) {
    // Screenshots for the pull request: a phone, before and after a question.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('trade-ai-tab').click();
    const phone = (await page.locator('app-replay-chart .canvas').boundingBox())!;
    await page.mouse.click(phone.x + phone.width * 0.3, phone.y + 100);
    await page.mouse.click(phone.x + phone.width * 0.5, phone.y + 100);
    await page.locator('app-replay-chart').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env['AI_SHOTS']}/operar-ia-celular.png` });
    await card.getByRole('button', { name: 'Analizar los técnicos de esta zona' }).click();
    await expect(card.getByTestId('chart-ai-answer')).toBeVisible();
    await page.screenshot({ path: `${process.env['AI_SHOTS']}/operar-ia-celular-respuesta.png` });
    await card.getByTestId('chart-ai-history').click();
    await expect(card.getByTestId('chart-ai-entry').first()).toBeVisible();
    await page.screenshot({ path: `${process.env['AI_SHOTS']}/historial-celular.png` });
  }
});

// Cris, 2026-12-14: switching between the ticket's Operar and IA tabs moved the chart beside it
// and, in full screen, moved the tabs themselves.
test("the ticket's two tabs take the same room, beside the chart and in full screen", async ({
  page,
}) => {
  await createUser('Ana Admin', 'ana@indab.test', { role: 'admin' });
  await signIn(page, 'ana@indab.test');
  await expect(page).not.toHaveURL(/login/);
  await openOperar(page);

  const ticket = page.locator('aside.ticket');
  const tabs = ticket.locator('.ticket-switch');
  const chart = page.locator('app-replay-chart');
  const order = (await ticket.boundingBox())!;
  const chartWidth = (await chart.boundingBox())!.width;
  await ticket.getByTestId('trade-ai-tab').click();
  await expect(ticket.getByTestId('trade-ai-panel')).toBeVisible();
  expect((await ticket.boundingBox())!.width).toBe(order.width);
  expect((await chart.boundingBox())!.width).toBe(chartWidth);
  await ticket.getByTestId('trade-order-tab').click();
  await expect(page.getByTestId('trade-submit')).toBeVisible();

  await page.getByTestId('chart-fullscreen').click();
  await expect(chart).toHaveClass(/expanded/);
  const fullOrder = (await tabs.boundingBox())!;
  const form = (await ticket.locator('.ticket-fields').boundingBox())!;
  await ticket.getByTestId('trade-ai-tab').click();
  await expect(ticket.getByTestId('trade-ai-panel')).toBeVisible();
  const fullAi = (await tabs.boundingBox())!;
  expect(Math.abs(fullAi.y - fullOrder.y)).toBeLessThan(1);
  expect(fullAi.width).toBe(fullOrder.width);
  // There the AI takes the whole height under the tabs, in a wider panel (Cris, 2026-12-14: "se
  // ve muy apretado en pantalla completa"), while the form stays centred.
  // Measured once its entrance (it slides in from the side) has finished.
  await ticket
    .getByTestId('trade-ai-panel')
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const panel = (await ticket.getByTestId('trade-ai-panel').boundingBox())!;
  expect(panel.y - (fullAi.y + fullAi.height)).toBeLessThan(12);
  expect(panel.height).toBeGreaterThan(form.height);
  expect(panel.width).toBeGreaterThanOrEqual(300);
  // Its text keeps the panel's margins, lined up with the tabs (Cris, 2026-12-14).
  expect(Math.abs(panel.x - fullAi.x)).toBeLessThan(1);
  expect(Math.abs(panel.width - fullAi.width)).toBeLessThan(1);
  expect(fullOrder.y).toBeGreaterThan(5);
});

// "Mi estrategia" (Cris, 2026-12-12): a source of one's own, the plan checklist with citations,
// and drawings the AI suggests, kept one by one.
test('answers from my strategy and draws suggestions I can keep', async ({ page }) => {
  await createUser('Ana Admin', 'ana@indab.test', { role: 'admin' });
  await signIn(page, 'ana@indab.test');
  await expect(page).not.toHaveURL(/login/);
  await openOperar(page);

  await page.getByTestId('trade-ai-tab').click();
  await page.getByTestId('chart-ai-open-strategy').click();
  const win = page.getByTestId('strategy-window');
  await expect(win).toBeVisible();
  await win.getByTestId('strategy-add-note').click();
  await win.getByLabel('Título').fill('Mi plan de trading');
  await win.getByLabel('Texto', { exact: true }).fill('Solo opero Nueva York. Riesgo 1%.');
  await win.getByRole('button', { name: 'Guardar fuente' }).click();
  // The pretend AI reads it: a summary and two rules.
  await expect(win.getByTestId('strategy-summary')).toContainText('Fake summary of the strategy.');
  await expect(win.locator('.rule')).toHaveCount(2);
  await expect(win.getByTestId('strategy-source')).toContainText('2 reglas');
  if (process.env['AI_SHOTS']) {
    await page.screenshot({ path: `${process.env['AI_SHOTS']}/mi-estrategia.png` });
  }
  await win.getByRole('button', { name: 'Cerrar' }).click();
  await expect(win).toBeHidden();

  // A range, then "¿Cumple mi plan?".
  const box = (await page.locator('app-replay-chart .canvas').boundingBox())!;
  const y = box.y + box.height * 0.4;
  await page.mouse.click(box.x + box.width * 0.35, y);
  await page.mouse.click(box.x + box.width * 0.55, y);
  const card = page.getByTestId('chart-ai');
  await expect(card.getByTestId('chart-ai-strategy')).toContainText('Mi estrategia · 1');
  await card.getByRole('button', { name: '¿Cumple mi plan?' }).click();
  await expect(card.getByTestId('chart-ai-checklist')).toContainText('Fake rule met');
  await expect(card.getByTestId('chart-ai-verdict')).toContainText('1 de 2');
  await expect(card.locator('.ai-sources')).toContainText('Mi plan de trading');
  await expect(card.getByTestId('chart-ai-answer').locator('.ai-cite').first()).toHaveText('1');
  // Its level shows dashed on the chart until it is kept.
  await expect(page.locator('svg.shapes g.suggested')).toHaveCount(1);
  await expect(card.getByTestId('chart-ai-suggestion')).toContainText('Fake level');
  if (process.env['AI_SHOTS']) {
    await page
      .locator('app-replay-chart')
      .screenshot({ path: `${process.env['AI_SHOTS']}/plan.png` });
  }
  await card.getByTestId('chart-ai-suggestion').getByRole('button', { name: 'Quedarme' }).click();
  await expect(page.locator('svg.shapes g.suggested')).toHaveCount(0);
  await expect(card.getByTestId('chart-ai-suggestion')).toHaveCount(0);
  await expect(card).toContainText('1 dibujo');

  // Now there is a drawing to review.
  await card.getByRole('button', { name: 'Revisar mis dibujos' }).click();
  await expect(card.getByTestId('chart-ai-review')).toContainText('Rayo horizontal');
  await expect(card.getByTestId('chart-ai-review')).toContainText('Fake review note.');
});

// Cris, 2026-12-12: on an iPhone the "Texto" of a note took no text. "Mi estrategia" opens from
// the AI's range hint with the AI tool still on, and the chart held back the touches on its fields.
test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('writes a note in my strategy with a finger', async ({ page }) => {
    await createUser('Ana Admin', 'ana@indab.test', { role: 'admin' });
    await signIn(page, 'ana@indab.test');
    await expect(page).not.toHaveURL(/login/);
    await openOperar(page);

    await page.getByTestId('trade-ai-tab').tap();
    // The range hint is one thin bar over the chart (Cris, 2026-12-12: it covered half of it).
    const hint = (await page.getByTestId('tool-hint').boundingBox())!;
    const stage = (await page.locator('app-replay-chart .stage').boundingBox())!;
    expect(hint.height).toBeLessThanOrEqual(60);
    expect(hint.height).toBeLessThan(stage.height * 0.15);
    await page.getByTestId('chart-ai-open-strategy').tap();
    const win = page.getByTestId('strategy-window');
    await expect(win).toBeVisible();
    await win.getByTestId('strategy-add-note').tap();
    const title = win.getByLabel('Título');
    await title.tap();
    await expect(title).toBeFocused();
    await page.keyboard.type('Mi plan de trading');
    const text = win.getByLabel('Texto', { exact: true });
    await text.tap();
    await expect(text).toBeFocused();
    await page.keyboard.type('Solo opero Nueva York.');
    await expect(text).toHaveValue('Solo opero Nueva York.');
    await win.getByRole('button', { name: 'Guardar fuente' }).tap();
    await expect(win.getByTestId('strategy-summary')).toContainText(
      'Fake summary of the strategy.',
    );
  });
});
