import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DrawingSettings } from './drawing-settings';
import { LayerMove, defaultLevels } from './drawing-style';
import type { ShapeDrawing } from './replay-chart';

@Component({
  imports: [DrawingSettings],
  template: `<app-drawing-settings
    [drawing]="drawing()"
    [moves]="moves()"
    (saved)="saved.push($event)"
    (moved)="moved.push($event)"
    (closed)="closed = closed + 1"
  />`,
})
class Host {
  static start: ShapeDrawing = {
    id: 7,
    kind: 'trend',
    points: [
      { time: 1, price: 100 },
      { time: 2, price: 110 },
    ],
    color: '#2962ff',
  };
  readonly drawing = signal<ShapeDrawing>(Host.start);
  readonly moves = signal<Record<LayerMove, boolean> | null>({
    front: true,
    up: true,
    down: false,
    back: false,
  });
  readonly saved: ShapeDrawing[] = [];
  readonly moved: LayerMove[] = [];
  closed = 0;
}

describe('DrawingSettings', () => {
  const render = async (start?: ShapeDrawing) => {
    const before = Host.start;
    if (start) Host.start = start;
    const fixture = TestBed.createComponent(Host);
    Host.start = before;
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
    const tabs = () => [...el.querySelectorAll('[role="tab"]')].map((t) => t.textContent!.trim());
    const q = <T extends Element = HTMLInputElement>(id: string) =>
      el.querySelector<T>(`[data-testid="${id}"]`)!;
    return { fixture, el, host: fixture.componentInstance, button, click, change, tabs, q };
  };

  it("edits a line's color, width, style, points and label, saving only on OK", async () => {
    const { el, host, click, change, tabs, q } = await render();
    expect(tabs()).toEqual(['Estilo', 'Coordenadas', 'Texto']);
    expect(q('drawing-fill')).toBeNull();

    el.querySelector<HTMLButtonElement>('button[aria-label="Usar el color #f23645"]')!.click();
    await change(q<HTMLSelectElement>('drawing-width'), '4');
    await change(q<HTMLSelectElement>('drawing-dash'), 'dotted');

    await click('Coordenadas');
    expect(q('drawing-point-0').value).toBe('100');
    await change(q('drawing-point-1'), '120.5');

    await click('Texto');
    const label = q('drawing-settings-label');
    label.value = '  Soporte   semanal ';
    label.dispatchEvent(new Event('input'));

    expect(host.saved).toEqual([]);
    await click('Aceptar');
    expect(host.saved).toEqual([
      {
        ...Host.start,
        color: '#f23645',
        width: 4,
        dash: 'dotted',
        label: 'Soporte semanal',
        points: [
          { time: 1, price: 100 },
          { time: 2, price: 120.5 },
        ],
      },
    ]);
  });

  it("puts a line's label on it by default, or above or below it", async () => {
    const { host, click, change, q } = await render({ ...Host.start, label: 'Soporte' });
    await click('Texto');
    const side = q<HTMLSelectElement>('drawing-label-side');
    expect([...side.options].map((o) => o.textContent!.trim())).toEqual([
      'En la línea',
      'Arriba',
      'Abajo',
    ]);
    expect(side.value).toBe('line');
    await change(side, 'below');
    await click('Aceptar');
    expect(host.saved[0]).toEqual({ ...Host.start, label: 'Soporte', labelSide: 'below' });
    await change(q<HTMLSelectElement>('drawing-label-side'), 'line');
    await click('Aceptar');
    expect(host.saved[1]).toEqual({ ...Host.start, label: 'Soporte' });
  });

  it('offers no label position to a drawing that writes its label at its top left', async () => {
    const { click, q } = await render({ ...Host.start, kind: 'rect' });
    await click('Texto');
    expect(q('drawing-label-side')).toBeNull();
  });

  it('moves the drawing at once, only where it can go', async () => {
    const { el, host } = await render();
    const move = (m: LayerMove) =>
      el.querySelector<HTMLButtonElement>(`button.move[data-move="${m}"]`)!;
    expect(move('down').disabled).toBe(true);
    expect(move('back').disabled).toBe(true);
    move('front').click();
    move('up').click();
    expect(host.moved).toEqual(['front', 'up']);
    expect(host.saved).toEqual([]);
  });

  it("sets up a retracement's levels, and resets to the tool's look", async () => {
    const fib: ShapeDrawing = { ...Host.start, kind: 'fib', color: '#ff9800', width: 3 };
    const { el, fixture, host, click, change, tabs, q } = await render(fib);
    expect(tabs()).toEqual(['Estilo', 'Niveles', 'Coordenadas', 'Texto']);
    q('drawing-prices').click();
    await click('Niveles');
    const rows = () => el.querySelectorAll('ul.levels li');
    expect(rows().length).toBe(defaultLevels('fib').length);
    const first = rows()[0];
    first.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await change(first.querySelector<HTMLInputElement>('.ratio')!, '0.1');
    await click('Agregar nivel');
    expect(rows().length).toBe(defaultLevels('fib').length + 1);
    rows()[1].querySelector<HTMLButtonElement>('.remove')!.click();
    await click('Aceptar');

    const saved = host.saved[0];
    expect(saved.prices).toBe(true);
    expect(saved.width).toBe(3);
    expect(saved.levels!.length).toBe(defaultLevels('fib').length);
    expect(saved.levels![0]).toEqual(expect.objectContaining({ ratio: 0.1, on: false }));

    const confirm = () => el.querySelector<HTMLDialogElement>('dialog.confirm')!;
    const answer = async (index: 0 | 1) => {
      confirm().querySelectorAll<HTMLButtonElement>('.actions button')[index].click();
      await fixture.whenStable();
    };
    // It asks first, against a mis-click: "Cancelar" there keeps the levels.
    await click('Restablecer');
    expect(confirm().hasAttribute('open')).toBe(true);
    expect(confirm().textContent).toContain('¿Restablecer el dibujo?');
    expect(confirm().textContent).toContain('vuelve al estilo de su herramienta');
    await answer(0);
    expect(rows().length).toBe(defaultLevels('fib').length);
    expect(rows()[0].querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(
      false,
    );

    await click('Restablecer');
    await answer(1);
    await click('Aceptar');
    expect(host.saved[1]).toEqual({ ...Host.start, kind: 'fib' });
    expect(host.closed).toBe(0);
  });

  it('hides or moves the values and locks the drawing', async () => {
    const fib: ShapeDrawing = { ...Host.start, kind: 'fib' };
    const { host, click, change, q } = await render(fib);
    expect(q('drawing-values').checked).toBe(true);
    expect(q<HTMLSelectElement>('drawing-values-side').value).toBe('left');
    await change(q<HTMLSelectElement>('drawing-values-side'), 'right');
    q('drawing-locked').click();
    await click('Aceptar');
    expect(host.saved[0]).toEqual({ ...fib, valuesSide: 'right', locked: true });

    q('drawing-values').click();
    q('drawing-locked').click();
    await click('Aceptar');
    // Hidden, they are on no side; unlocked, it moves again.
    expect(host.saved[1]).toEqual({ ...fib, valuesHidden: true, valuesSide: 'right' });
  });

  it("offers each kind the places it can write its values at, its tool's own first", async () => {
    const gann: ShapeDrawing = { ...Host.start, kind: 'gann' };
    const { host, click, change, q } = await render(gann);
    const side = q<HTMLSelectElement>('drawing-values-side');
    expect([...side.options].map((o) => o.textContent!.trim())).toEqual([
      'A ambos lados',
      'A la izquierda',
      'A la derecha',
    ]);
    expect(side.value).toBe('both');
    await change(side, 'left');
    await click('Aceptar');
    expect(host.saved[0]).toEqual({ ...gann, valuesSide: 'left' });
  });

  it('offers no values switch to a drawing that writes none', async () => {
    const { q } = await render();
    expect(q('drawing-values')).toBeNull();
    expect(q('drawing-values-side')).toBeNull();
    expect(q('drawing-locked')).not.toBeNull();
  });

  it("keeps a position's colors and edits its entry, target and stop", async () => {
    const long: ShapeDrawing = { ...Host.start, kind: 'long', stop: 95 };
    const { el, host, click, change, tabs, q } = await render(long);
    expect(tabs()).toEqual(['Estilo', 'Coordenadas', 'Texto']);
    expect(el.textContent).toContain('Sus colores son fijos');
    expect(q('drawing-color')).toBeNull();
    await click('Coordenadas');
    expect(el.textContent).toContain('Entrada');
    expect(el.textContent).toContain('Objetivo');
    await change(q('drawing-stop'), '90');
    await click('Aceptar');
    expect(host.saved[0].stop).toBe(90);
  });

  it("sets up a volume profile's inputs and style as TradingView does", async () => {
    const profile: ShapeDrawing = { ...Host.start, kind: 'vprofile' };
    const { fixture, el, host, click, change, tabs, q } = await render(profile);
    const toggle = async (id: string) => {
      q(id).click();
      await fixture.whenStable();
    };
    expect(tabs()).toEqual(['Estilo', 'Entradas de datos', 'Texto']);
    expect(el.textContent).not.toContain('Sus colores son fijos');
    expect(q<HTMLSelectElement>('profile-side').value).toBe('left');
    expect(q('profile-up').value).toBe('#2962ff');
    expect(q('profile-extend').disabled).toBe(false);

    await change(q<HTMLSelectElement>('profile-side'), 'right');
    await change(q('profile-down'), '#00ff00');
    await toggle('profile-poc');
    await toggle('profile-va-lines');
    expect(q('profile-extend').disabled).toBe(true);

    await click('Entradas de datos');
    expect(q('profile-rows').value).toBe('24');
    expect(q('profile-value-area').value).toBe('70');
    await change(q('profile-rows'), '500');
    await change(q('profile-value-area'), '');
    await click('Aceptar');
    // Only what differs from TradingView's defaults is kept, within the limits.
    expect(host.saved[0].profile).toEqual({
      side: 'right',
      down: '#00ff00',
      poc: false,
      vaLines: true,
      rows: 200,
    });
  });

  it('closes without saving', async () => {
    const { el, host, click } = await render();
    await click('Cancelar');
    el.querySelector('dialog')!.click();
    expect(host.closed).toBe(2);
    expect(host.saved).toEqual([]);
  });
});
