import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DrawingsWindow } from './drawings-window';
import { TOOL_GROUPS, Tool } from './replay-chart';

@Component({
  imports: [DrawingsWindow],
  template: `<app-drawings-window
    [groups]="groups"
    [tool]="tool()"
    [favorites]="favorites()"
    [hasDrawings]="hasDrawings()"
    (picked)="picked.push($event)"
    (favoriteToggled)="starred.push($event)"
    (cleared)="cleared = cleared + 1"
    (closed)="closed = closed + 1"
  />`,
})
class Host {
  readonly groups = TOOL_GROUPS;
  readonly tool = signal<Tool | null>('rect');
  readonly favorites = signal<readonly Tool[]>([]);
  readonly hasDrawings = signal(false);
  readonly picked: Tool[] = [];
  readonly starred: Tool[] = [];
  cleared = 0;
  closed = 0;
}

describe('DrawingsWindow', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const names = () => [...el.querySelectorAll('.item')].map((b) => b.textContent!.trim());
    return { fixture, el, host: fixture.componentInstance, names };
  };

  it('lists every tool by group, the one on marked, and picks one', async () => {
    const { el, host, names } = await render();
    expect(names()).toHaveLength(TOOL_GROUPS.flatMap((g) => g.tools).length);
    expect(el.querySelector('.row.on .item')!.textContent!.trim()).toBe('Rectángulo');
    expect(el.querySelectorAll('.list-heading')).toHaveLength(TOOL_GROUPS.length);
    [...el.querySelectorAll<HTMLButtonElement>('.item')]
      .find((b) => b.textContent!.trim() === 'Patrón Cypher')!
      .click();
    expect(host.picked).toEqual(['cypher']);
  });

  it('filters by group and by search, stars tools and clears drawings', async () => {
    const { fixture, el, host, names } = await render();
    [...el.querySelectorAll<HTMLButtonElement>('.sections button')]
      .find((b) => b.textContent!.trim() === 'Gann')!
      .click();
    await fixture.whenStable();
    expect(names()).toEqual([
      'Cuadrícula de Gann',
      'Cuadrado de Gann fijo',
      'Cuadrado de Gann',
      'Abanico de Gann',
    ]);
    el.querySelector<HTMLButtonElement>(
      'button[aria-label="Agregar Abanico de Gann a favoritos"]',
    )!.click();
    expect(host.starred).toEqual(['gannfan']);

    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'elliott triangul';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(names()).toEqual(['Onda triangular de Elliott (ABCDE)']);

    // TradingView's English name finds the volume profile in Spanish too.
    for (const words of ['fixed range', 'FRVP', 'volume profile']) {
      search.value = words;
      search.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(names()).toEqual(['Perfil de volumen de rango fijo (FRVP)']);
    }

    const clear = el.querySelector<HTMLButtonElement>('footer button')!;
    expect(clear.disabled).toBe(true);
    host.hasDrawings.set(true);
    await fixture.whenStable();
    clear.click();
    expect(host.cleared).toBe(1);
  });

  it('opens on the favourites once there are some', async () => {
    const { fixture, el, host, names } = await render();
    host.favorites.set(['fib', 'trend']);
    await fixture.whenStable();
    expect(names()).toEqual(['Retroceso de Fibonacci', 'Línea de tendencia']);
    expect(el.querySelector('.sections .on')!.textContent).toContain('Favoritos');
  });
});
