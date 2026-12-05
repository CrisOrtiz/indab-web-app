import { TestBed } from '@angular/core/testing';
import { AccountInsights } from './account-insights';
import { monthHistory, summarize } from './funding-metrics';
import { fundingAccount } from './testing';

describe('AccountInsights', () => {
  const render = async (account = fundingAccount(), today = '2026-12-03') => {
    TestBed.configureTestingModule({ imports: [AccountInsights] });
    const fixture = TestBed.createComponent(AccountInsights);
    fixture.componentRef.setInput('summary', summarize(account, today));
    fixture.componentRef.setInput('history', monthHistory(account, today));
    fixture.componentRef.setInput('today', today);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows the risk meters with their traffic light', async () => {
    const el = await render(fundingAccount({ days: { '2026-12-03': { balance: 9600 } } }));
    const meters = el.querySelectorAll('.meter');
    expect(meters).toHaveLength(3);
    expect(meters[0].getAttribute('data-level')).toBe('danger');
    expect(meters[0].textContent).toContain('$400.00 de $500.00 permitidos');
    expect(meters[1].textContent).toContain('Te quedan $600.00 hasta el piso de $9,000.00');
    expect(meters[2].textContent).toContain('Meta de $1,000.00 de ganancia');
  });

  it('says when no limits are set', async () => {
    const el = await render(
      fundingAccount({ dailyLossPct: null, maxDrawdownPct: null, profitTargetPct: null }),
    );
    expect(el.textContent).toContain('no tiene límites configurados');
  });

  it('lists every month with whether its goal was met', async () => {
    const el = await render(fundingAccount({ monthlyGoalPct: 4 }));
    const months = el.querySelectorAll('.history li');
    expect(months).toHaveLength(2);
    expect(months[0].textContent).toContain('diciembre');
    expect(months[0].textContent).toContain('En curso');
    expect(months[1].textContent).toContain('Cumplida');
  });
});
