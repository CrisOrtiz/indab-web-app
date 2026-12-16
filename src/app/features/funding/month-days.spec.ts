import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { dayResults } from './funding-metrics';
import { MonthDays, shortResult } from './month-days';
import { fakeBrokerLinkService, fundingAccount } from './testing';

describe('MonthDays', () => {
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

  it('shortens results for the calendar', () => {
    expect(shortResult(120.4)).toBe('+120');
    expect(shortResult(-1250)).toBe('−1.3k');
  });
});
