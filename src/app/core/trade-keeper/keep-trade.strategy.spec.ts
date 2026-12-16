import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, DetachedRouteHandle } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { KeepTradeStrategy } from './keep-trade.strategy';
import { TradeKeeper } from './trade-keeper';

const route = (data?: Record<string, unknown>) =>
  ({ routeConfig: { path: 'x', data } }) as unknown as ActivatedRouteSnapshot;

describe('KeepTradeStrategy', () => {
  let strategy: KeepTradeStrategy;
  let keeper: TradeKeeper;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        KeepTradeStrategy,
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
      ],
    });
    strategy = TestBed.inject(KeepTradeStrategy);
    keeper = TestBed.inject(TradeKeeper);
  });

  it('keeps only the page marked keepAlive (Operar)', () => {
    const trade = route({ keepAlive: true });
    const funding = route();
    expect(strategy.shouldDetach(trade)).toBe(true);
    expect(strategy.shouldDetach(funding)).toBe(false);
    expect(strategy.shouldAttach(trade)).toBe(false);

    const handle = {
      componentRef: { destroy: () => undefined },
      route: { value: {} },
    } as unknown as DetachedRouteHandle;
    strategy.store(funding, handle);
    expect(keeper.has()).toBe(false);
    strategy.store(trade, handle);
    expect(keeper.away()).toBe(true);
    expect(strategy.shouldAttach(trade)).toBe(true);
    expect(strategy.retrieve(trade)).toBe(handle);
    expect(strategy.retrieve(funding)).toBeNull();
    // Attached again: nothing is kept any more.
    strategy.store(trade, null);
    expect(keeper.away()).toBe(false);
    expect(strategy.shouldAttach(trade)).toBe(false);
  });
});
