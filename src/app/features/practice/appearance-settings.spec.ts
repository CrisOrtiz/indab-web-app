import { TestBed } from '@angular/core/testing';
import { AppearanceSettings } from './appearance-settings';

describe('AppearanceSettings', () => {
  const render = async (background = '#ffffff', countdown = false, trades = false) => {
    const fixture = TestBed.createComponent(AppearanceSettings);
    fixture.componentRef.setInput('countdown', countdown);
    fixture.componentRef.setInput('tradeMarks', trades);
    fixture.componentRef.setInput('appearance', { candleUp: '#00ff00' });
    fixture.componentRef.setInput('defaults', {
      candleUp: '#089981',
      candleDown: '#f23645',
      borderUp: '#089981',
      borderDown: '#f23645',
      wickUp: '#089981',
      wickDown: '#f23645',
      background,
      alert: background === '#ffffff' ? '#000000' : '#ffffff',
    });
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    /** The colour input labelled `name`. */
    const color = (name: string) =>
      [...el.querySelectorAll<HTMLLabelElement>('.row')]
        .find((row) => row.textContent!.trim() === name)!
        .querySelector<HTMLInputElement>('input[type="color"]')!;
    return { fixture, el, color };
  };

  it('edits colours, presets and the grid, and saves only on OK', async () => {
    const { fixture, el, color } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    expect(color('Vela alcista').value).toBe('#00ff00');
    expect(color('Fondo').value).toBe('#ffffff');
    color('Fondo').value = '#000000';
    color('Fondo').dispatchEvent(new Event('input'));
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    expect(saved).not.toHaveBeenCalled();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenCalledWith({ candleUp: '#00ff00', background: '#000000', grid: false });
  });

  it("offers the bar countdown's switch only where the chart shows it", async () => {
    const plain = await render();
    expect(plain.el.querySelector('[data-testid="appearance-countdown"]')).toBeNull();
    const { fixture, el } = await render('#ffffff', true);
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const box = el.querySelector<HTMLInputElement>('[data-testid="appearance-countdown"]')!;
    expect(box.checked).toBe(true);
    box.click();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenCalledWith({ candleUp: '#00ff00', countdown: false });
  });

  it("switches the order's TP and SL bands off and on", async () => {
    const { fixture, el } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const box = el.querySelector<HTMLInputElement>('[data-testid="appearance-zones"]')!;
    expect(box.checked).toBe(true);
    expect(box.parentElement!.textContent!.trim()).toBe(
      'Colorear las zonas de TP y SL de la orden',
    );
    box.click();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenCalledWith({ candleUp: '#00ff00', zones: false });
  });

  it('picks what the SL/TP labels and the entry show, kept when a preset is applied', async () => {
    const { fixture, el } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const levels = el.querySelector<HTMLSelectElement>('[data-testid="appearance-levelLabel"]')!;
    const entry = el.querySelector<HTMLSelectElement>('[data-testid="appearance-entryLabel"]')!;
    expect(levels.parentElement!.textContent).toContain('Etiquetas de TP y SL');
    expect(entry.parentElement!.textContent).toContain('Ganancia o pérdida en la entrada');
    expect(levels.value).toBe('equal');
    expect(entry.value).toBe('money');
    expect([...levels.options].map((o) => o.textContent!.trim())).toEqual([
      '% y monto (como antes)',
      'Monto grande, % chico',
      '% grande, monto chico',
      'Solo monto',
      'Solo %',
    ]);
    levels.value = 'moneyFirst';
    levels.dispatchEvent(new Event('change'));
    entry.value = 'percentFirst';
    entry.dispatchEvent(new Event('change'));
    el.querySelector<HTMLButtonElement>('.preset')!.click();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenCalledWith({ levelLabel: 'moneyFirst', entryLabel: 'percentFirst' });
  });

  it('picks where the crosshair goes, free by default and kept when a preset is applied', async () => {
    const { fixture, el } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const snap = el.querySelector<HTMLSelectElement>('[data-testid="appearance-crosshair"]')!;
    expect(snap.parentElement!.textContent).toContain('Cursor del gráfico');
    expect(snap.value).toBe('free');
    expect([...snap.options].map((o) => o.textContent!.trim())).toEqual([
      'Libre, donde apuntas',
      'Pegado al cierre de la vela',
      'Pegado al precio más cercano de la vela',
    ]);
    snap.value = 'ohlc';
    snap.dispatchEvent(new Event('change'));
    el.querySelector<HTMLButtonElement>('.preset')!.click();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenCalledWith({ crosshair: 'ohlc' });
  });

  it("offers the closed trades' marks only where the chart draws them (Operar)", async () => {
    const { el: practice } = await render();
    expect(practice.querySelector('[data-testid="appearance-trades"]')).toBeNull();
    const { fixture, el } = await render('#ffffff', false, true);
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    expect(el.querySelector('[data-testid="appearance-trades"]')!.textContent).toContain(
      'Operaciones cerradas',
    );
    const box = (key: string) =>
      el.querySelector<HTMLInputElement>(`[data-testid="appearance-${key}"]`)!;
    expect(box('tradeArrows').checked).toBe(true);
    expect(box('tradeAmounts').checked).toBe(true);
    expect(box('tradePath').checked).toBe(true);
    expect(box('tradeBoxes').checked).toBe(false);
    box('tradeArrows').click();
    box('tradeBoxes').click();
    const filter = el.querySelector<HTMLSelectElement>('[data-testid="appearance-tradeFilter"]')!;
    expect([...filter.options].map((o) => o.textContent!.trim())).toEqual([
      'Todas',
      'Solo las ganadoras',
      'Solo las perdedoras',
    ]);
    filter.value = 'wins';
    filter.dispatchEvent(new Event('change'));
    // A ready-made look keeps how trades are marked.
    el.querySelector<HTMLButtonElement>('.preset')!.click();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenCalledWith({
      tradeArrows: false,
      tradeBoxes: true,
      tradeFilter: 'wins',
    });
  });

  it('applies a preset and resets to the site look', async () => {
    const { fixture, el } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const presets = [...el.querySelectorAll<HTMLButtonElement>('.preset')];
    presets.find((b) => b.textContent!.includes('MetaTrader'))!.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenLastCalledWith(
      expect.objectContaining({ background: '#000000', grid: false }),
    );
    el.querySelector<HTMLButtonElement>('.reset')!.click();
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenLastCalledWith({});
  });

  it('picks the alert colour: white on a dark chart, black on a light one, back after reset', async () => {
    const { fixture, el, color } = await render('#121212');
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    const alert = () => color('Alertas');
    expect(alert().value).toBe('#ffffff');
    // A light background picked here turns the default alert black.
    const background = color('Fondo');
    background.value = '#eeeeee';
    background.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(alert().value).toBe('#000000');
    alert().value = '#FF0000';
    alert().dispatchEvent(new Event('input'));
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenLastCalledWith(
      expect.objectContaining({ background: '#eeeeee', alert: '#ff0000' }),
    );
    el.querySelector<HTMLButtonElement>('.reset')!.click();
    fixture.detectChanges();
    expect(alert().value).toBe('#ffffff');
  });

  it('outlines the bodies in their own colour until a border colour is picked', async () => {
    const { fixture, el, color } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    // The borders follow the bodies, the one picked here included.
    expect(color('Borde alcista').value).toBe('#00ff00');
    expect(color('Borde bajista').value).toBe('#f23645');
    color('Vela bajista').value = '#000000';
    color('Vela bajista').dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(color('Borde bajista').value).toBe('#000000');
    color('Borde bajista').value = '#00E676';
    color('Borde bajista').dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(color('Borde bajista').value).toBe('#00e676');
    [...el.querySelectorAll<HTMLButtonElement>('footer button')].at(-1)!.click();
    expect(saved).toHaveBeenCalledWith({
      candleUp: '#00ff00',
      candleDown: '#000000',
      borderDown: '#00e676',
    });
  });
});
