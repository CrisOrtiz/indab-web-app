import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PracticeTrade } from '../../core/models/practice';
import { SessionStatsPanel } from './session-stats';

const closed = (id: string, pnl: number, exitTime: number): PracticeTrade => ({
  id,
  uid: 'u',
  side: 'short',
  orderType: 'market',
  orderPrice: null,
  placedTime: 0,
  quantity: 1,
  entryPrice: 100,
  entryTime: 0,
  stopLoss: null,
  takeProfit: null,
  status: 'closed',
  exitTime,
  pnl,
});

@Component({
  imports: [SessionStatsPanel],
  template: `<app-session-stats [trades]="trades()" [startingBalance]="200" />`,
})
class Host {
  readonly trades = signal<PracticeTrade[]>([]);
}

describe('SessionStatsPanel', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const value = (label: string) =>
      [...el.querySelectorAll('.item')]
        .find((i) => i.querySelector('span')?.firstChild?.textContent?.trim() === label)
        ?.querySelector('strong')
        ?.textContent?.replace(/\s+/g, ' ')
        .trim();
    return { fixture, el, host: fixture.componentInstance, value };
  };

  it('asks for closed trades before drawing the equity curve', async () => {
    const { el, value } = await render();
    expect(value('Acierto')).toBe('—');
    expect(el.querySelector('.curve svg')).toBeNull();
    expect(el.textContent).toContain('Cierra operaciones para ver cómo evoluciona tu saldo.');
  });

  it('shows the statistics and the equity curve of the closed trades', async () => {
    const { fixture, el, host, value } = await render();
    host.trades.set([closed('a', 30, 1), closed('b', -10, 2)]);
    await fixture.whenStable();

    expect(value('Operaciones cerradas')).toBe('2');
    expect(value('Acierto')).toBe('50%');
    expect(value('Factor de beneficio')).toBe('3.00');
    expect(value('Promedio por operación')).toBe('+10.00');
    expect(value('Riesgo por operación')).toBe('—');
    expect(value('Sin stop loss')).toBe('2');
    expect(value('Stop out')).toBe('No');

    expect(value('Drawdown máximo')).toBe('10.00 USD');
    const svg = el.querySelector('.curve svg')!;
    expect(svg.getAttribute('aria-label')).toBe('Saldo de 200 a 220 USD');
    expect(svg.querySelector('polyline')!.getAttribute('points')!.split(' ')).toHaveLength(3);
    expect(svg.querySelector('polyline')!.classList).toContain('up');
  });

  it('shows the risk taken to each stop loss', async () => {
    const { fixture, host, value } = await render();
    // A short risking 4 USD to its stop on 5 units from 200: 10 %, aiming 8 away: 1:2.
    host.trades.set([
      { ...closed('c', -20, 3), quantity: 5, stopLoss: 104, takeProfit: 92, exitReason: 'stopOut' },
    ]);
    await fixture.whenStable();
    expect(value('Riesgo por operación')).toBe('10.0%');
    expect(value('R:R promedio')).toBe('1:2');
    expect(value('Stop out')).toBe('Sí');
  });

  it('lists the discipline faults by trade, and says when there are none', async () => {
    const { fixture, el, host } = await render();
    const clean = { stopLoss: 104, initialStopLoss: 104, takeProfit: 92 };
    host.trades.set([{ ...closed('a', 8, 60), ...clean }]);
    await fixture.whenStable();
    const section = () => el.querySelector('.discipline')!;
    expect(section().textContent).toContain('Sin faltas de disciplina.');

    // The second trade had its stop moved further against it; the first one to break-even.
    host.trades.set([
      { ...closed('a', 8, 60), ...clean, stopLoss: 100 },
      { ...closed('b', -6, 120), ...clean, entryTime: 90, stopLoss: 106 },
    ]);
    await fixture.whenStable();
    const items = [...section().querySelectorAll('li')].map((li) => li.textContent?.trim());
    expect(items).toEqual([
      'Operación 1: movió el stop a breakeven o mejor',
      'Operación 2: alejó el stop loss en contra',
    ]);
    expect(section().querySelector('li.good')?.textContent).toContain('Operación 1');
  });
});
