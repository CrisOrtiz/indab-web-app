import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IndicatorSettings } from './indicator-settings';
import { IndicatorConfig, defaultConfig, findIndicator } from './indicators';

@Component({
  imports: [IndicatorSettings],
  template: `<app-indicator-settings
    [indicator]="indicator()"
    [config]="config()"
    (saved)="saved.push($event)"
    (closed)="closed = closed + 1"
  />`,
})
class Host {
  static start = 'supertrend';
  readonly indicator = signal(findIndicator(Host.start)!);
  readonly config = signal(defaultConfig(findIndicator(Host.start)!));
  readonly saved: IndicatorConfig[] = [];
  closed = 0;
}

describe('IndicatorSettings', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const button = (name: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)!;
    const click = async (name: string) => {
      button(name).click();
      await fixture.whenStable();
    };
    const change = async (input: HTMLInputElement | HTMLSelectElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('change'));
      await fixture.whenStable();
    };
    return { fixture, el, host: fixture.componentInstance, button, click, change };
  };

  it('sets the killzones as New York clock times', async () => {
    Host.start = 'sessions';
    const { el, host, click, change } = await render().finally(() => (Host.start = 'supertrend'));
    expect(el.textContent).toContain('Horas de Nueva York');
    const times = el.querySelectorAll<HTMLInputElement>('input[type="time"]');
    expect([...times].map((t) => t.value)).toEqual([
      '20:00',
      '00:00',
      '02:00',
      '05:00',
      '07:00',
      '10:00',
    ]);
    await change(times[4], '08:30');
    await click('Aceptar');
    expect(host.saved[0].inputs['newYorkStart']).toBe(8 * 60 + 30);
    expect(host.saved[0].inputs['asiaStart']).toBe(20 * 60);
  });

  it('edits inputs, style and visibility in tabs, and saves them on OK', async () => {
    const { el, host, click, change } = await render();
    expect(el.querySelector('h2')!.textContent).toBe('SuperTrend 10 3');
    expect([...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent!.trim())).toEqual([
      'Entradas de datos',
      'Estilo',
      'Visibilidad',
    ]);
    const [length, factor] = el.querySelectorAll<HTMLInputElement>('input[type="number"]');
    await change(length, '7');
    // Out of bounds: kept at the most it allows.
    await change(factor, '50');
    const signals = el.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    signals.checked = false;
    signals.dispatchEvent(new Event('change'));
    expect(el.querySelector('h2')!.textContent).toBe('SuperTrend 7 20');

    await click('Estilo');
    expect(el.textContent).toContain('Tendencia alcista');
    await change(el.querySelector<HTMLInputElement>('input[type="color"]')!, '#00FF00');
    await change(el.querySelector('select')!, '4');
    // Its name on the chart, on until switched off (Cris, 2026-12-15).
    const label = el.querySelector<HTMLInputElement>('[data-testid="indicator-label"]')!;
    expect(label.closest('label')!.textContent!.trim()).toBe('Mostrar su nombre en el gráfico');
    expect(label.checked).toBe(true);
    label.checked = false;
    label.dispatchEvent(new Event('change'));
    // Its last value on the price scale, off on the candles until switched on.
    const values = el.querySelector<HTMLInputElement>('[data-testid="indicator-values"]')!;
    expect(values.closest('label')!.textContent!.trim()).toBe(
      'Mostrar su valor en la escala de precios',
    );
    expect(values.checked).toBe(false);
    values.checked = true;
    values.dispatchEvent(new Event('change'));

    await click('Visibilidad');
    const timeframes = el.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect([...timeframes].map((t) => t.checked)).toEqual([true, true, true, true, true, true]);
    timeframes[0].checked = false;
    timeframes[0].dispatchEvent(new Event('change'));

    expect(host.saved).toEqual([]);
    await click('Aceptar');
    expect(host.saved).toEqual([
      {
        inputs: { atrLength: 7, factor: 20, signals: false },
        colors: { up: '#00ff00', down: '#f23645' },
        widths: { up: 4 },
        hidden: [60],
        label: false,
        values: true,
      },
    ]);
  });

  it('puts the defaults back once confirmed, and closes without saving', async () => {
    const { el, host, fixture, click, change } = await render();
    await change(el.querySelector<HTMLInputElement>('input[type="number"]')!, '5');
    const custom = {
      ...defaultConfig(host.indicator()),
      inputs: { ...defaultConfig(host.indicator()).inputs, atrLength: 5 },
    };
    const confirm = () => el.querySelector<HTMLDialogElement>('dialog.confirm')!;
    const answer = async (index: 0 | 1) => {
      confirm().querySelectorAll<HTMLButtonElement>('.actions button')[index].click();
      await fixture.whenStable();
    };

    // A mis-click on "Restablecer" asks first; "Cancelar" there keeps the changes.
    await click('Restablecer');
    expect(confirm().hasAttribute('open')).toBe(true);
    expect(confirm().textContent).toContain('¿Restablecer los ajustes?');
    expect(confirm().textContent).toContain('vuelve a sus ajustes de origen');
    await answer(0);
    expect(confirm().hasAttribute('open')).toBe(false);
    await click('Aceptar');
    expect(host.saved.at(-1)).toEqual(custom);

    await click('Restablecer');
    await answer(1);
    await click('Aceptar');
    expect(host.saved.at(-1)).toEqual(defaultConfig(host.indicator()));

    await click('Cancelar');
    // A click on the backdrop lands on the dialog itself.
    el.querySelector('dialog')!.click();
    // Escape: the dialog's cancel.
    el.querySelector('dialog')!.dispatchEvent(new Event('cancel'));
    expect(host.closed).toBe(3);
    expect(host.saved).toHaveLength(2);
  });

  it('says when an indicator has nothing to set', async () => {
    const { el, host, fixture, click } = await render();
    host.indicator.set(findIndicator('volume')!);
    host.config.set(defaultConfig(findIndicator('volume')!));
    await fixture.whenStable();
    expect(el.querySelector('h2')!.textContent).toBe('Volumen');
    expect(el.textContent).toContain('Este indicador no tiene entradas.');
    await click('Estilo');
    expect(el.textContent).toContain('Las barras toman el color de su vela.');
    // Its bars say what they are: no name to show.
    expect(el.querySelector('[data-testid="indicator-label"]')).toBeNull();
  });

  it('moves between tabs with the arrow keys', async () => {
    const { el, fixture } = await render();
    const tabs = () => [...el.querySelectorAll<HTMLElement>('[role="tab"]')];
    tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await fixture.whenStable();
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs()[2]);
  });
});
