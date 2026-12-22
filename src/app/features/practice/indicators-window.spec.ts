import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { INDICATORS, Indicator } from './indicators';
import { IndicatorRow, IndicatorsWindow } from './indicators-window';

@Component({
  imports: [IndicatorsWindow],
  template: `<app-indicators-window
    [rows]="rows"
    [active]="active()"
    [favorites]="favorites()"
    [newsSwitch]="true"
    [newsOn]="false"
    (toggled)="toggled.push($event)"
    (favoriteToggled)="starred.push($event)"
    (settings)="settings.push($event)"
    (newsToggled)="news = news + 1"
    (closed)="closed = closed + 1"
  />`,
})
class Host {
  readonly rows: IndicatorRow[] = INDICATORS.map((indicator) => ({
    indicator,
    name: indicator.id.toUpperCase(),
    detail: null,
    label: indicator.id,
  }));
  readonly active = signal<ReadonlySet<string>>(new Set(['rsi14']));
  readonly favorites = signal<readonly string[]>([]);
  readonly toggled: string[] = [];
  readonly starred: string[] = [];
  readonly settings: Indicator[] = [];
  news = 0;
  closed = 0;
}

describe('IndicatorsWindow', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const names = () =>
      [...el.querySelectorAll('[role="checkbox"]')].map((b) =>
        b.textContent!.replace('✓', '').trim(),
      );
    const section = async (name: string) => {
      [...el.querySelectorAll<HTMLButtonElement>('.sections button')]
        .find((b) => b.textContent!.includes(name))!
        .click();
      await fixture.whenStable();
    };
    return { fixture, el, host: fixture.componentInstance, names, section };
  };

  it('opens on all indicators, with the news switch, and sorts them by category', async () => {
    const { el, names, section } = await render();
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(true);
    expect(names()).toHaveLength(INDICATORS.length + 1);
    expect(names().at(-1)).toBe('Noticias');
    await section('Volatilidad');
    expect(names()).toEqual(['BOLLINGER', 'ATR']);
    await section('Smart Money (ICT)');
    expect(names()).toEqual([
      'SESSIONS',
      'PIVOTS',
      'FVG',
      'STRUCTURE',
      'PREVLEVELS',
      'ORDERBLOCKS',
      'LIQUIDITY',
      'PREMIUMDISCOUNT',
      'SMCSTRUCTURES',
    ]);
    await section('En el gráfico');
    expect(names()).toEqual(['RSI14']);
  });

  it('puts the star on the right, between the check and the gear (Cris, 2026-12-17)', async () => {
    const { el } = await render();
    const parts = (row: Element) =>
      [...row.children].map((c) =>
        c.getAttribute('role') === 'checkbox' ? 'item' : c.classList[0],
      );
    const rows = [...el.querySelectorAll('.list .row')];
    expect(parts(rows[0])).toEqual(['item', 'star', 'gear']);
    expect(parts(rows.at(-1)!)).toEqual(['item', 'star-gap', 'star-gap']);
    expect(rows[0].querySelector('.item > :last-child')!.classList).toContain('check');
  });

  it('switches, stars and sets up indicators, and searches them', async () => {
    const { fixture, el, host, names, section } = await render();
    el.querySelector<HTMLButtonElement>('[role="checkbox"]')!.click();
    el.querySelector<HTMLButtonElement>('button[aria-label="Agregar MACD a favoritos"]')!.click();
    el.querySelector<HTMLButtonElement>('button[aria-label="Ajustes de ATR"]')!.click();
    expect(host.toggled).toEqual(['ema20']);
    expect(host.starred).toEqual(['macd']);
    expect(host.settings.map((i) => i.id)).toEqual(['atr']);

    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'oscil';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(names()).toEqual(['RSI14', 'MACD', 'STOCHASTIC']);
    search.value = 'zzz';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(el.querySelector('.empty')!.textContent).toContain('Nada coincide con «zzz»');

    host.favorites.set(['macd']);
    await section('Favoritos');
    expect(names()).toEqual(['MACD']);
    expect(
      el
        .querySelector('button[aria-label="Quitar MACD de favoritos"]')!
        .getAttribute('aria-pressed'),
    ).toBe('true');
    host.favorites.set([]);
    await fixture.whenStable();
    expect(el.querySelector('.empty')!.textContent).toContain('estrella');

    el.querySelector<HTMLButtonElement>('.close')!.click();
    expect(host.closed).toBe(1);
  });
});
