import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DetachedRouteHandle } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import { KEEP_MS, TradeKeeper } from './trade-keeper';

/** A kept page as the router hands it over: destroying it destroys its component. */
function page() {
  const destroy = vi.fn();
  const handle = { componentRef: { destroy }, route: { value: {} } };
  return { destroy, handle: handle as unknown as DetachedRouteHandle };
}

describe('TradeKeeper', () => {
  const user = signal<{ uid: string } | null>({ uid: 'ana' });
  let keeper: TradeKeeper;

  beforeEach(() => {
    user.set({ uid: 'ana' });
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: { user } }] });
    keeper = TestBed.inject(TradeKeeper);
    TestBed.tick();
  });

  afterEach(() => vi.useRealTimers());

  it('keeps Operar while away and gives it back', () => {
    const { handle, destroy } = page();
    expect(keeper.has()).toBe(false);
    keeper.keep(handle);
    expect(keeper.away()).toBe(true);
    expect(keeper.has()).toBe(true);
    expect(keeper.take()).toBe(handle);
    // The router puts it back on screen.
    keeper.keep(null);
    expect(keeper.away()).toBe(false);
    expect(keeper.has()).toBe(false);
    expect(destroy).not.toHaveBeenCalled();
  });

  it('lets the kept page go after a while, so it opens fresh', () => {
    vi.useFakeTimers();
    const { handle, destroy } = page();
    keeper.keep(handle);
    keeper.open.set({ symbols: ['XAUUSD'], count: 1, pnl: 12, currency: 'USD' });
    vi.advanceTimersByTime(KEEP_MS);
    expect(destroy).toHaveBeenCalledOnce();
    expect(keeper.has()).toBe(false);
    expect(keeper.away()).toBe(false);
    expect(keeper.open()).toBeNull();
  });

  it('keeps only one page', () => {
    const first = page();
    const second = page();
    keeper.keep(first.handle);
    keeper.keep(second.handle);
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(keeper.take()).toBe(second.handle);
  });

  it('drops the page when another user signs in', () => {
    const { handle, destroy } = page();
    keeper.keep(handle);
    TestBed.tick();
    expect(destroy).not.toHaveBeenCalled();
    user.set(null);
    TestBed.tick();
    expect(destroy).toHaveBeenCalledOnce();
    expect(keeper.away()).toBe(false);
  });
});
