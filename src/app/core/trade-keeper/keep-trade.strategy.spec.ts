import { Component, effect, inject, signal, untracked } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  DetachedRouteHandle,
  RouteReuseStrategy,
  provideRouter,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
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

  it('tells the watchers at once when the page leaves and comes back, until they stop', () => {
    const told: boolean[] = [];
    const stop = keeper.watch((away) => told.push(away));
    const handle = {
      componentRef: { destroy: () => undefined },
      route: { value: {} },
    } as unknown as DetachedRouteHandle;
    strategy.store(route({ keepAlive: true }), handle);
    expect(told).toEqual([true]);
    strategy.store(route({ keepAlive: true }), null);
    expect(told).toEqual([true, false]);
    stop();
    strategy.store(route({ keepAlive: true }), handle);
    expect(told).toEqual([true, false]);
    // Expired or signed out: the page is destroyed, not told it is back.
    keeper.drop();
    expect(told).toEqual([true, false]);
  });
});

describe('A kept page under the router', () => {
  const told: string[] = [];

  @Component({ template: 'Operar' })
  class KeptPage {
    constructor() {
      const keeper = inject(TradeKeeper);
      effect(() => {
        const away = keeper.away();
        untracked(() => told.push(`effect ${away}`));
      });
      keeper.watch((away) => told.push(`watch ${away}`));
    }
  }

  @Component({ template: 'Fondeos' })
  class OtherPage {}

  it('is told when it leaves and comes back, which an effect of its own never sees', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
        { provide: RouteReuseStrategy, useClass: KeepTradeStrategy },
        provideRouter([
          { path: 'trade', component: KeptPage, data: { keepAlive: true } },
          { path: 'funding', component: OtherPage },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create('/trade');
    told.length = 0;
    await harness.navigateByUrl('/funding');
    await harness.fixture.whenStable();
    expect(TestBed.inject(TradeKeeper).away()).toBe(true);
    // Off screen, the page's view is not checked: its effects wait (the iPhone bug of
    // 2026-12-22), the keeper's call does not.
    expect(told).toEqual(['watch true']);
    await harness.navigateByUrl('/trade');
    await harness.fixture.whenStable();
    expect(told).toContain('watch false');
    expect(told).not.toContain('effect true');
  });
});
