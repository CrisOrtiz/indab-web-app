import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { dayResults } from './funding-metrics';
import { MonthDays, matchesDayFilter, shortResult } from './month-days';
import { fakeBrokerLinkService, fundingAccount } from './testing';

describe('MonthDays', () => {
  beforeEach(() => localStorage.removeItem('indab.funding.daysPageSize'));

  const render = async (isOwner = true, month = '2026-12') => {
    const account = fundingAccount();
    TestBed.configureTestingModule({ imports: [MonthDays] });
    const fixture = TestBed.createComponent(MonthDays);
    fixture.componentRef.setInput('account', account);
    fixture.componentRef.setInput('results', dayResults(account));
    fixture.componentRef.setInput('today', '2026-12-03');
    fixture.componentRef.setInput('isOwner', isOwner);
    fixture.componentRef.setInput('month', month);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  it('shades the calendar by result and lists the month days, newest first', async () => {
    const { el } = await render();
    expect(el.querySelector('.month-nav strong')?.textContent).toContain('diciembre');
    const day = (n: number) => el.querySelectorAll<HTMLButtonElement>('button.day')[n - 1];
    expect(day(1).classList).toContain('win');
    expect(day(1).textContent).toContain('+300');
    expect(day(2).classList).toContain('loss');
    expect(day(3).classList).toContain('today');
    expect(day(4).disabled).toBe(true);
    const items = el.querySelectorAll('.days li');
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toContain('Otro retiro $500.00');
    expect(items[1].textContent).toContain('Sin plan');
  });

  it('lets the owner pick, edit and delete days', async () => {
    const { fixture, el } = await render();
    const pick = vi.fn();
    const edit = vi.fn();
    const remove = vi.fn();
    fixture.componentInstance.pick.subscribe(pick);
    fixture.componentInstance.edit.subscribe(edit);
    fixture.componentInstance.remove.subscribe(remove);
    el.querySelectorAll<HTMLButtonElement>('button.day')[2].click();
    expect(pick).toHaveBeenCalledWith('2026-12-03');
    el.querySelector<HTMLButtonElement>('[aria-label^="Editar el"]')!.click();
    expect(edit).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-03' }));
    el.querySelector<HTMLButtonElement>('[aria-label^="Borrar el"]')!.click();
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-03' }));
  });

  it('is read-only for staff and moves between months up to the current one', async () => {
    const { fixture, el } = await render(false);
    expect(el.querySelector('[aria-label^="Editar el"]')).toBeNull();
    expect(el.querySelector<HTMLButtonElement>('button.day')!.disabled).toBe(true);
    const next = el.querySelector<HTMLButtonElement>('[aria-label="Mes siguiente"]')!;
    expect(next.disabled).toBe(true);
    el.querySelector<HTMLButtonElement>('[aria-label="Mes anterior"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('.month-nav strong')?.textContent).toContain('noviembre');
    expect(el.querySelector<HTMLButtonElement>('[aria-label="Mes anterior"]')!.disabled).toBe(true);
    expect(el.querySelectorAll('.days li')).toHaveLength(1);
  });

  it("opens a logged day's summary with its eye, for staff too", async () => {
    const { fixture, el } = await render(false);
    const view = vi.fn();
    fixture.componentInstance.view.subscribe(view);
    const eyes = el.querySelectorAll<HTMLButtonElement>('button.peek');
    expect(eyes).toHaveLength(3);
    expect(eyes[1].getAttribute('aria-label')).toContain('Ver el resumen del');
    eyes[1].click();
    expect(view).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-12-02', pnl: -200 }));
    expect(el.textContent).toContain('Toca el ojo de un día');
  });

  it("leaves the eye out where the owner's tap already opens the day (connected)", async () => {
    const { fixture, el } = await render();
    expect(el.querySelectorAll('button.peek')).toHaveLength(3);
    expect(el.textContent).toContain('Toca un día para registrarlo');
    fixture.componentRef.setInput(
      'account',
      fundingAccount({ broker: (await fakeBrokerLinkService().sync())! }),
    );
    await fixture.whenStable();
    expect(el.querySelector('button.peek')).toBeNull();
    expect(el.textContent).toContain('Toca un día para ver sus operaciones');
  });

  it('filters the days and goes a week per page', async () => {
    // Twenty December days: even days win, every third loses, the rest stay flat; one has a note.
    const days: Record<string, { balance: number; note?: string; deposit?: number }> = {
      '2026-11-30': { balance: 10000 },
    };
    let balance = 10000;
    for (let n = 1; n <= 20; n++) {
      balance += n % 2 === 0 ? 100 : n % 3 === 0 ? -50 : 0;
      days[`2026-12-${String(n).padStart(2, '0')}`] = { balance };
    }
    days['2026-12-05'].note = 'Una nota';
    days['2026-12-07'].deposit = 300;
    days['2026-12-07'].balance += 300;
    for (let n = 8; n <= 20; n++) days[`2026-12-${String(n).padStart(2, '0')}`].balance += 300;
    const account = fundingAccount({ startDate: '2026-11-30', days });
    TestBed.configureTestingModule({ imports: [MonthDays] });
    const fixture = TestBed.createComponent(MonthDays);
    fixture.componentRef.setInput('account', account);
    fixture.componentRef.setInput('results', dayResults(account));
    fixture.componentRef.setInput('today', '2026-12-20');
    fixture.componentRef.setInput('isOwner', true);
    fixture.componentRef.setInput('month', '2026-12');
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const dates = () =>
      [...el.querySelectorAll('.days li .day-date strong')].map((s) => s.textContent!.trim());

    // Newest first, ten to a page.
    expect(dates()).toHaveLength(10);
    expect(dates()[0]).toMatch(/20/);
    expect(el.querySelector('app-pager')!.textContent).toContain('Página 1 de 2');
    const pagerButton = (name: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('app-pager button')].find((b) =>
        b.textContent!.includes(name),
      )!;
    pagerButton('Siguiente').click();
    await fixture.whenStable();
    expect(dates()[0]).toMatch(/10/);
    expect(pagerButton('Siguiente').disabled).toBe(true);

    // 5, 10, 15 or 30 days a page; a new size starts on the first page and is kept.
    const size = el.querySelector<HTMLSelectElement>('[data-testid="pager-size"]')!;
    expect([...size.options].map((o) => o.textContent!.trim())).toEqual(['5', '10', '15', '30']);
    size.value = '5';
    size.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(dates()).toHaveLength(5);
    expect(dates()[0]).toMatch(/20/);
    expect(el.querySelector('app-pager')!.textContent).toContain('Página 1 de 4');
    expect(localStorage.getItem('indab.funding.daysPageSize')).toBe('5');
    size.value = '30';
    size.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(dates()).toHaveLength(20);
    size.value = '10';
    size.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    // A filter starts again on its first page and says how many days match.
    const select = el.querySelector<HTMLSelectElement>('[data-testid="days-filter"]')!;
    expect([...select.options].map((o) => o.textContent!.trim())).toEqual([
      'Todos los días',
      'Con ganancia',
      'Con pérdida',
      'Sin ganancia ni pérdida',
      'Con nota',
      'Con depósitos o retiros',
    ]);
    select.value = 'loss';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(dates()).toHaveLength(3);
    expect(el.textContent).toContain('3 días');
    expect(el.querySelector('app-pager nav')).toBeNull();
    select.value = 'note';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(dates()).toHaveLength(1);
    expect(el.querySelector('.days .note')!.textContent).toContain('Una nota');
    select.value = 'moves';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(dates()).toEqual([expect.stringMatching(/7/)]);

    // Another month opens on its first page with nothing that matches.
    fixture.componentRef.setInput('month', '2026-11');
    await fixture.whenStable();
    expect(el.textContent).toContain('Ningún día de este mes coincide con el filtro.');
  });

  it('matches days to each filter', () => {
    const day = { date: '2026-12-01', balance: 0, pct: 0, deposit: 0, withdrawal: 0, trades: null };
    expect(matchesDayFilter({ ...day, pnl: 5, note: '' }, 'win')).toBe(true);
    expect(matchesDayFilter({ ...day, pnl: -5, note: '' }, 'win')).toBe(false);
    expect(matchesDayFilter({ ...day, pnl: -5, note: '' }, 'loss')).toBe(true);
    expect(matchesDayFilter({ ...day, pnl: 0, note: '' }, 'flat')).toBe(true);
    expect(matchesDayFilter({ ...day, pnl: 0, note: '  ' }, 'note')).toBe(false);
    expect(matchesDayFilter({ ...day, pnl: 0, note: 'x' }, 'note')).toBe(true);
    expect(matchesDayFilter({ ...day, pnl: 0, note: '', withdrawal: 10 }, 'moves')).toBe(true);
    expect(matchesDayFilter({ ...day, pnl: 0, note: '' }, 'all')).toBe(true);
  });

  it('shortens results for the calendar', () => {
    expect(shortResult(120.4)).toBe('+120');
    expect(shortResult(-1250)).toBe('−1.3k');
  });
});
