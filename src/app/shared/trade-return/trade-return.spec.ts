import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { TradeKeeper } from '../../core/trade-keeper/trade-keeper';
import { TradeReturn, signedMoney } from './trade-return';

describe('TradeReturn', () => {
  const render = async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
      ],
    });
    const keeper = TestBed.inject(TradeKeeper);
    const fixture = TestBed.createComponent(TradeReturn);
    await fixture.whenStable();
    return { fixture, keeper, el: fixture.nativeElement as HTMLElement };
  };
  const link = (el: HTMLElement) =>
    el.querySelector<HTMLAnchorElement>('[data-testid="trade-return"]');

  it('leads back to the chart while Operar is kept with positions open', async () => {
    const { fixture, keeper, el } = await render();
    keeper.open.set({
      symbols: ['XAUUSD', 'NAS100', 'EURUSD'],
      count: 3,
      pnl: -8.35,
      currency: 'USD',
    });
    await fixture.whenStable();
    // On Operar itself there is nothing to go back to.
    expect(link(el)).toBeNull();

    keeper.away.set(true);
    await fixture.whenStable();
    const a = link(el)!;
    expect(a.getAttribute('href')).toBe('/academy/trade');
    expect(a.textContent!.replace(/\s+/g, ' ')).toContain('XAUUSD, NAS100 +1');
    expect(a.textContent).toContain('3 posiciones');
    expect(a.querySelector('.pnl')!.textContent).toBe('-8.35 USD');
    expect(a.querySelector('.pnl')!.classList).toContain('down');
    expect(a.textContent).toContain('Volver al gráfico');

    // No positions: no notice.
    keeper.open.set({ symbols: [], count: 0, pnl: 0, currency: 'USD' });
    await fixture.whenStable();
    expect(link(el)).toBeNull();
  });

  it('signs money', () => {
    expect(signedMoney(45.2, 'USD')).toBe('+45.20 USD');
    expect(signedMoney(-1234.5, 'USD')).toBe('-1,234.50 USD');
    expect(signedMoney(0, 'USD')).toBe('0.00 USD');
  });
});
