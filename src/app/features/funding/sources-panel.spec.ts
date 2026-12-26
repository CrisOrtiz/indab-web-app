import { TestBed } from '@angular/core/testing';
import { SourcesPanel } from './sources-panel';
import { FundingAccount } from '../../core/models/funding';
import { fundingAccount } from './testing';

describe('SourcesPanel', () => {
  const render = (
    monthPnl: number,
    monthGoal = 1000,
    days?: FundingAccount['days'],
    extra: Partial<FundingAccount> = {},
    today = '2026-12-04',
  ) => {
    TestBed.configureTestingModule({ imports: [SourcesPanel] });
    const fixture = TestBed.createComponent(SourcesPanel);
    fixture.componentRef.setInput(
      'account',
      fundingAccount({
        sources: [
          { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 },
          { id: 'b', name: 'María', amount: 3000, mode: 'profit', pct: 50 },
        ],
        ...(days ? { days } : {}),
        ...extra,
      }),
    );
    fixture.componentRef.setInput('monthPnl', monthPnl);
    fixture.componentRef.setInput('monthGoal', monthGoal);
    fixture.componentRef.setInput('monthLabel', 'diciembre 2026');
    fixture.componentRef.setInput('today', today);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it("shows each investor's part of the month and what the trader keeps", () => {
    const el = render(1000);
    expect(el.textContent).toContain('Reparto de diciembre 2026');
    const rows = [...el.querySelectorAll('tbody tr')].map((r) =>
      r.textContent!.replace(/\s+/g, ' '),
    );
    expect(rows[0]).toContain('Juan');
    expect(rows[0]).toContain('5% fijo mensual');
    expect(rows[0]).toContain('$250.00');
    expect(rows[1]).toContain('50% de la ganancia');
    expect(rows[1]).toContain('$150.00');
    expect(rows[2]).toContain('Tu capital');
    expect(rows[2]).toContain('20.00% del capital');
    expect(el.querySelector('tfoot')!.textContent).toContain('$400.00');
    expect(el.querySelector('.keeps')!.textContent).toContain('+$600.00');
    expect(el.querySelector('.warn')).toBeNull();
  });

  it('warns when the goal does not cover the fixed returns', () => {
    const el = render(-100, 200);
    expect(el.querySelector('.keeps')!.textContent).toContain('-$350.00');
    expect(el.querySelector('.warn')!.textContent).toContain('$250.00');
  });

  it('shows what was paid, what is pending from closed months and the own withdrawals', () => {
    const el = render(
      -100,
      1000,
      {
        '2026-11-27': { balance: 10500 },
        '2026-12-03': {
          balance: 10000,
          withdrawal: 500,
          moves: [
            { type: 'payout', amount: 250, sourceId: 'a' },
            { type: 'profit', amount: 250 },
          ],
        },
      },
      {
        sources: [
          { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5, reinvest: false },
          { id: 'b', name: 'María', amount: 3000, mode: 'profit', pct: 50, reinvest: false },
        ],
      },
    );
    const rows = [...el.querySelectorAll('tbody tr')].map((r) =>
      [...r.querySelectorAll('td')].map((c) => c.textContent!.trim()),
    );
    // November owed Juan $250 (fixed) and María $75 (50% of her 30% of +$500).
    expect(rows[0].slice(-2)).toEqual(['$250.00', '$0.00']);
    expect(rows[1].slice(-2)).toEqual(['$0.00', '$75.00']);
    expect(el.querySelector('tfoot')!.textContent).toContain('Retiraste de tu ganancia este mes');
  });

  it('shows reinvested capital, what joins it at the close and the cushion carried in', () => {
    const el = render(
      40,
      220,
      { '2026-12-31': { balance: 2200 }, '2027-01-15': { balance: 2240 } },
      {
        size: 2000,
        startDate: '2026-12-01',
        sources: [{ id: 'a', name: 'Juan', amount: 1000, mode: 'fixed', pct: 5 }],
      },
      '2027-01-15',
    );
    const text = el.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('$1,050.00');
    expect(text).toContain('incluye $50.00 reinvertidos');
    expect(text).toContain('Al cierre');
    expect(text).toContain('se reinvierten $52.50');
    const cushion = [...el.querySelectorAll('tfoot .cushion, tfoot .cushion-out')].map((r) => [
      r.querySelector('th')!.childNodes[0].textContent!.trim(),
      r.querySelector('td')!.textContent!.trim(),
    ]);
    expect(cushion).toEqual([
      ['Colchón que traes del mes pasado', '$150.00'],
      ['Cubre lo de tus inversores', '-$52.50'],
      ['Cuenta para tu meta del mes', '$97.50'],
      ['Colchón si el mes cierra hoy', '$137.50'],
    ]);
  });
});
