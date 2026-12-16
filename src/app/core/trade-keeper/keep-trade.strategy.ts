import { Injectable, inject } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  BaseRouteReuseStrategy,
  DetachedRouteHandle,
} from '@angular/router';
import { TradeKeeper } from './trade-keeper';

/** Route data that marks the page `TradeKeeper` keeps (Operar). */
export const KEEP_ROUTE = 'keepAlive';

/**
 * Angular's default reuse, plus one page kept alive when left: the route whose data has
 * `keepAlive: true` (Operar). Only one is kept, for `KEEP_MS`; see `TradeKeeper`.
 */
@Injectable()
export class KeepTradeStrategy extends BaseRouteReuseStrategy {
  private readonly keeper = inject(TradeKeeper);

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return route.routeConfig?.data?.[KEEP_ROUTE] === true;
  }

  override store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    if (this.shouldDetach(route)) this.keeper.keep(handle);
  }

  override shouldAttach(route: ActivatedRouteSnapshot): boolean {
    return this.shouldDetach(route) && this.keeper.has();
  }

  override retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    return this.shouldDetach(route) ? this.keeper.take() : null;
  }
}
