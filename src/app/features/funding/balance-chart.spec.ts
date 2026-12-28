import { TestBed } from '@angular/core/testing';
import { BalanceChart, spreadValues } from './balance-chart';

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
    // Each dashed line shows its value at its right end.
    expect(el.querySelector('text.line-value.goal')?.textContent?.trim()).toBe('$11.0k');
    expect(el.querySelector('text.line-value.floor')?.textContent?.trim()).toBe('$9.0k');
    const end = Number(el.querySelector('line.goal')!.getAttribute('x2'));
    expect(Number(el.querySelector('text.line-value.goal')!.getAttribute('x'))).toBeGreaterThan(
      end,
    );
  });

  it('shows the current balance in green at the end of the line', async () => {
    const { el } = await render(
      [
        { date: '2026-12-01', balance: 10000 },
        { date: '2026-12-02', balance: 10300 },
      ],
      11000,
    );
    const value = el.querySelector('text.line-value.balance')!;
    expect(value.textContent?.trim()).toBe('$10.3k');
    const end = Number(el.querySelector('line.goal')!.getAttribute('x2'));
    expect(Number(value.getAttribute('x'))).toBeGreaterThan(end);
    // Level with the last point of the line.
    const dots = el.querySelectorAll('circle.dot');
    const lastY = Number(dots[dots.length - 1].getAttribute('cy'));
    expect(Number(value.getAttribute('y'))).toBeCloseTo(lastY + 4, 1);
  });

  it('shows the starting balance on the left, level with the start of the line', async () => {
    const { el } = await render(
      [
        { date: '2026-12-01', balance: 10000 },
        { date: '2026-12-02', balance: 10300 },
      ],
      11000,
    );
    const value = el.querySelector('text.line-value.start')!;
    expect(value.textContent?.trim()).toBe('$10.0k');
    expect(value.getAttribute('text-anchor')).toBe('end');
    const start = Number(el.querySelector('line.goal')!.getAttribute('x1'));
    expect(Number(value.getAttribute('x'))).toBeLessThan(start);
    const firstY = Number(el.querySelector('circle.dot')!.getAttribute('cy'));
    expect(Number(value.getAttribute('y'))).toBeCloseTo(firstY + 4, 1);
    // No axis value sits on top of it.
    for (const tick of el.querySelectorAll('text.tick[text-anchor="end"]')) {
      const y = Number(tick.getAttribute('y'));
      if (Number(tick.getAttribute('x')) === 64) {
        expect(Math.abs(y - (firstY + 4))).toBeGreaterThanOrEqual(16);
      }
    }
  });

  it('keeps the balance next to its line and moves close values away from it', () => {
    const spread = spreadValues([
      { kind: 'goal', y: 60, text: 'goal' },
      { kind: 'balance', y: 64, text: 'balance' },
      { kind: 'floor', y: 70, text: 'floor' },
    ]);
    expect(spread.map((v) => [v.text, v.y])).toEqual([
      ['goal', 48],
      ['balance', 64],
      ['floor', 80],
    ]);
  });

  it('pushes the balance down when the top of the chart has no room above it', () => {
    const spread = spreadValues(
      [
        { kind: 'goal', y: 14, text: 'goal' },
        { kind: 'balance', y: 16, text: 'balance' },
      ],
      16,
      10,
    );
    expect(spread.map((v) => [v.text, v.y])).toEqual([
      ['goal', 10],
      ['balance', 26],
    ]);
  });

  it('keeps line values apart when two lines are close', () => {
    const spread = spreadValues([
      { kind: 'goal', y: 50, text: 'a' },
      { kind: 'floor', y: 120, text: 'c' },
      { kind: 'target', tone: 0, y: 55, text: 'b' },
    ]);
    expect(spread.map((v) => [v.text, v.y])).toEqual([
      ['a', 50],
      ['b', 66],
      ['c', 120],
    ]);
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

  it("marks the month's goal as reached when the parent says it is met", async () => {
    const { el, fixture } = await render(
      [
        { date: '2026-12-01', balance: 250 },
        { date: '2026-12-28', balance: 303 },
      ],
      275,
    );
    const key = () => el.querySelector('.legend .goal-key')!;
    expect(key().textContent).toContain('Meta del mes · $275.00');
    expect(key().classList).not.toContain('reached');
    expect(key().textContent).not.toContain('alcanzada');

    fixture.componentRef.setInput('goalReached', true);
    await fixture.whenStable();
    expect(key().classList).toContain('reached');
    expect(key().querySelector('.reached-mark')?.textContent).toContain('alcanzada');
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
