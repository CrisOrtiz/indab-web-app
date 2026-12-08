import { TestBed } from '@angular/core/testing';
import { BalanceChart } from './balance-chart';

describe('BalanceChart', () => {
  const render = async (
    points: { date: string; balance: number }[],
    goal: number | null = null,
  ) => {
    TestBed.configureTestingModule({ imports: [BalanceChart] });
    const fixture = TestBed.createComponent(BalanceChart);
    fixture.componentRef.setInput('points', points);
    fixture.componentRef.setInput('goal', goal);
    fixture.componentRef.setInput('floor', 9000);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  it('draws the balance with the goal and floor lines and a legend', async () => {
    const { el } = await render(
      [
        { date: '2026-12-01', balance: 10000 },
        { date: '2026-12-02', balance: 10300 },
      ],
      11000,
    );
    const svg = el.querySelector('svg')!;
    expect(svg.getAttribute('aria-label')).toBe('Saldo de $10,000.00 a $10,300.00');
    expect(svg.classList).not.toContain('down');
    expect(el.querySelector('path.line')?.getAttribute('d')).toMatch(/^M[\d.]+,[\d.]+ L/);
    expect(el.querySelector('line.goal')).not.toBeNull();
    expect(el.querySelector('line.floor')).not.toBeNull();
    expect(el.querySelector('.legend')?.textContent).toContain('Meta del mes · $11,000.00');
  });

  it('turns red when the balance went down and reads out a point', async () => {
    const { el, fixture } = await render([
      { date: '2026-12-01', balance: 10000 },
      { date: '2026-12-02', balance: 9500 },
    ]);
    expect(el.querySelector('svg')?.classList).toContain('down');
    (fixture.componentInstance as unknown as { hover: { set(i: number): void } }).hover.set(1);
    await fixture.whenStable();
    expect(el.querySelector('.readout')?.textContent).toContain('$9,500.00');
  });

  it("draws the owner's goal lines and marks the ones reached", async () => {
    const { el, fixture } = await render([
      { date: '2026-12-01', balance: 10000 },
      { date: '2026-12-02', balance: 10300 },
    ]);
    fixture.componentRef.setInput('goals', [
      { id: 'a', label: 'Retorno de Juan', level: 10250, tone: 0 },
      { id: 'b', label: 'Meta inversores', level: 10800, tone: 1 },
    ]);
    await fixture.whenStable();
    expect(el.querySelectorAll('line.target').length).toBe(2);
    expect(el.querySelector('text.target-tag')?.textContent?.trim()).toBe('Retorno de Juan');
    const keys = el.querySelectorAll('.legend .target-key');
    expect(keys[0].textContent).toContain('Retorno de Juan · $10,250.00');
    expect(keys[0].classList).toContain('reached');
    expect(keys[0].textContent).toContain('alcanzada');
    expect(keys[1].classList).not.toContain('reached');
  });

  it('names only the goal lines with room above them', async () => {
    const { el, fixture } = await render([
      { date: '2026-12-01', balance: 10000 },
      { date: '2026-12-02', balance: 10300 },
    ]);
    fixture.componentRef.setInput('goals', [
      { id: 'a', label: 'Uno', level: 11000, tone: 0 },
      { id: 'b', label: 'Dos', level: 10995, tone: 1 },
    ]);
    await fixture.whenStable();
    expect(el.querySelectorAll('line.target').length).toBe(2);
    expect([...el.querySelectorAll('text.target-tag')].map((t) => t.textContent?.trim())).toEqual([
      'Uno',
    ]);
    expect(el.querySelectorAll('.legend .target-key').length).toBe(2);
  });
});
