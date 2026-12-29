import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { DetachedRouteHandle, destroyDetachedRouteHandle } from '@angular/router';
import { AuthService } from '../auth/auth.service';

/** How long Operar is kept after leaving it; later it opens fresh, as before (Cris, 2026-12-16). */
export const KEEP_MS = 15 * 60_000;
/** While kept with positions open, the account is read this often (not every 2 s). */
export const AWAY_POLL_MS = 5_000;

/** A chart the notice's list opens: a symbol, on an account (Operar's own when not given). */
export interface TradeTarget {
  symbolId: number;
  account?: number;
}

/** One symbol's open positions, for the notice's list. */
export interface OpenSymbol {
  symbolId: number;
  name: string;
  count: number;
  /** Their profit or loss together, in the account's currency. */
  pnl: number;
}

/** The open positions Operar last read, for the "back to the chart" notice. */
export interface OpenTrades {
  /** Symbols with open positions, by name. */
  symbols: string[];
  count: number;
  /** Their profit or loss together, in the account's currency. */
  pnl: number;
  currency: string;
  /** The account they are on ("Pepperstone · 1234567"), the list's heading. */
  account?: string;
  /** Its cTrader id. */
  accountId?: number;
  /** Per symbol, in the order Operar lists them (Cris, 2026-12-29: the list under the notice). */
  bySymbol?: OpenSymbol[];
}

/**
 * Keeps the Operar page alive for a while after the user leaves it (to Fondeos, mostly), so
 * coming back shows the same chart, zoom, drawings and ticket at once (Cris, 2026-12-16: "acceder
 * rápido... cuando una operación está abierta y quiero ver fondeos y volver al gráfico").
 * `KeepTradeStrategy` stores the page here; Operar reads `away` to slow its polling, and publishes
 * its open positions for `TradeReturn`, the notice that leads back.
 */
@Injectable({ providedIn: 'root' })
export class TradeKeeper {
  private handle: DetachedRouteHandle | null = null;
  private keptAt = 0;
  private expiry?: ReturnType<typeof setTimeout>;
  private uid: string | null = null;
  private readonly watchers = new Set<(away: boolean) => void>();

  /** Operar is kept off screen. */
  readonly away = signal(false);
  /** Operar's open positions (null when it is not running or has none read yet). */
  readonly open = signal<OpenTrades | null>(null);
  /** Operar's linked cTrader accounts, for the notice's list of the other accounts' positions. */
  readonly accounts = signal<{ id: number; label: string }[]>([]);
  /** A chart picked in the notice's list, for Operar to show when it comes back. */
  private target: TradeTarget | null = null;

  constructor() {
    // Another user (or none) after a sign-out: the kept page was theirs. (Specs that stub the
    // AuthService without a user have nothing to watch.)
    const user = inject(AuthService).user as AuthService['user'] | undefined;
    if (!user) return;
    effect(() => {
      const uid = user()?.uid ?? null;
      untracked(() => {
        if (uid !== this.uid) this.drop();
        this.uid = uid;
      });
    });
  }

  /**
   * Calls `fn` as soon as Operar goes off screen (`true`) or comes back (`false`), during the
   * navigation itself. Operar can't watch `away` with an effect: a component's effects run with
   * its view, and a kept page's view is not checked while it is off screen, so they only woke up
   * once it was back (Cris, 2026-12-22: after Operar's full screen, Fondeos didn't scroll on the
   * iPhone until the app was closed). Returns the function that stops the calls.
   */
  watch(fn: (away: boolean) => void): () => void {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  }

  /**
   * The notice's list asks Operar for this symbol's chart: Operar takes it (`takeTarget`) as it
   * comes back on screen (Cris, 2026-12-29).
   */
  goTo(target: TradeTarget | null): void {
    this.target = target;
  }

  /** The chart asked for by the notice, once; null when none was. */
  takeTarget(): TradeTarget | null {
    const target = this.target;
    this.target = null;
    return target;
  }

  /** Whether a kept page can come back now. */
  has(): boolean {
    if (this.handle && Date.now() - this.keptAt >= KEEP_MS) this.drop();
    return !!this.handle;
  }

  /** Called by the router when it leaves Operar (a handle) or puts it back (null). */
  keep(handle: DetachedRouteHandle | null): void {
    clearTimeout(this.expiry);
    if (!handle) {
      // Back on screen: the router attached the page it was given.
      this.handle = null;
      this.away.set(false);
      this.tell(false);
      return;
    }
    if (this.handle && this.handle !== handle) destroyDetachedRouteHandle(this.handle);
    this.handle = handle;
    this.keptAt = Date.now();
    this.away.set(true);
    this.expiry = setTimeout(() => this.drop(), KEEP_MS);
    this.tell(true);
  }

  /** The kept page, for the router to put back (`has()` was true). */
  take(): DetachedRouteHandle | null {
    return this.handle;
  }

  private tell(away: boolean): void {
    for (const fn of [...this.watchers]) fn(away);
  }

  /** Forgets the kept page and destroys it (expired, signed out, cTrader linked again). */
  drop(): void {
    clearTimeout(this.expiry);
    const handle = this.handle;
    this.handle = null;
    this.away.set(false);
    this.open.set(null);
    this.accounts.set([]);
    this.target = null;
    if (handle) destroyDetachedRouteHandle(handle);
  }
}
