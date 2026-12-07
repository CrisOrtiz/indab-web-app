import { TestBed } from '@angular/core/testing';
import { SourcesPanel } from './sources-panel';
import { fundingAccount } from './testing';

describe('SourcesPanel', () => {
  const render = (monthPnl: number, monthGoal = 1000) => {
    TestBed.configureTestingModule({ imports: [SourcesPanel] });
    const fixture = TestBed.createComponent(SourcesPanel);
    fixture.componentRef.setInput(
      'account',
      fundingAccount({
        sources: [
          { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 },
          { id: 'b', name: 'María', amount: 3000, mode: 'profit', pct: 50 },
        ],
      }),
    );
    fixture.componentRef.setInput('monthPnl', monthPnl);
    fixture.componentRef.setInput('monthGoal', monthGoal);
    fixture.componentRef.setInput('monthLabel', 'diciembre 2026');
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
});
