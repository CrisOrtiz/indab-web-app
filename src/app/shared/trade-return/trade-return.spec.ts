import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { TradeKeeper } from '../../core/trade-keeper/trade-keeper';
import { TradeReturn, signedMoney } from './trade-return';
import { AwayTrades } from './away-trades';
import type { LiveFunding } from '../../core/models/funding';
import { type Mock, vi } from 'vitest';

describe('TradeReturn', () => {
  let others: { live: ReturnType<typeof signal<ReadonlyMap<number, LiveFunding>>>; follow: Mock };
  beforeEach(() => {
    others = { live: signal<ReadonlyMap<number, LiveFunding>>(new Map()), follow: vi.fn() };
  });
  const render = async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
        { provide: AwayTrades, useValue: others },
      ],
    });
    const keeper = TestBed.inject(TradeKeeper);
    const fixture = TestBed.createComponent(TradeReturn);
    await fixture.whenStable();
    return { fixture, keeper, el: fixture.nativeElement as HTMLElement };
  };
  const link = (el: HTMLElement) =>
    el.querySelector<HTMLAnchorElement>('a[data-testid="trade-return"]');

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

  it('with one symbol keeps the shortcut back to the chart', async () => {
    const { fixture, keeper, el } = await render();
    keeper.away.set(true);
    keeper.open.set({
      symbols: ['XAUUSD'],
      count: 1,
      pnl: 1.76,
      currency: 'USD',
      account: 'Pepperstone · 123',
      bySymbol: [{ symbolId: 41, name: 'XAUUSD', count: 1, pnl: 1.76 }],
    });
    await fixture.whenStable();
    const a = link(el)!;
    expect(a.getAttribute('href')).toBe('/academy/trade');
    expect(a.querySelector('.pnl')!.textContent).toBe('+1.76 USD');
    expect(el.querySelector('[data-testid="trade-return-list"]')).toBeNull();
  });

  it('with several symbols shows the total and a list that opens each chart', async () => {
    const { fixture, keeper, el } = await render();
    keeper.away.set(true);
    keeper.open.set({
      symbols: ['XAUUSD', 'NAS100'],
      count: 3,
      pnl: 4.4,
      currency: 'USD',
      account: 'Pepperstone · 123',
      bySymbol: [
        { symbolId: 41, name: 'XAUUSD', count: 2, pnl: 5.6 },
        { symbolId: 7, name: 'NAS100', count: 1, pnl: -1.2 },
      ],
    });
    await fixture.whenStable();
    expect(link(el)).toBeNull();
    const button = el.querySelector<HTMLButtonElement>('button[data-testid="trade-return"]')!;
    expect(button.textContent!.replace(/\s+/g, ' ')).toContain('3 abiertas');
    expect(button.querySelector('.pnl')!.textContent).toBe('+4.40 USD');
    expect(button.getAttribute('aria-expanded')).toBe('false');

    button.click();
    await fixture.whenStable();
    const list = el.querySelector('[data-testid="trade-return-list"]')!;
    expect(list.textContent).toContain('Pepperstone · 123');
    const rows = [...list.querySelectorAll('a')];
    expect(rows.map((r) => r.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'XAUUSD· 2 posiciones+5.60 USD',
      'NAS100· 1 posición-1.20 USD',
    ]);
    expect(rows[1].getAttribute('href')).toBe('/academy/trade');

    rows[1].click();
    await fixture.whenStable();
    expect(keeper.takeTarget()).toEqual({ symbolId: 7, account: undefined });
    expect(keeper.takeTarget()).toBeNull();
    expect(el.querySelector('[data-testid="trade-return-list"]')).toBeNull();
  });

  it('adds the other Operar accounts from the stream server, grouped by account', async () => {
    const { fixture, keeper, el } = await render();
    keeper.accounts.set([
      { id: 1001, label: 'Pepperstone · 123' },
      { id: 1002, label: 'Pepperstone · 456' },
    ]);
    keeper.open.set({
      symbols: ['XAUUSD'],
      count: 1,
      pnl: 1.5,
      currency: 'USD',
      account: 'Pepperstone · 123',
      accountId: 1001,
      bySymbol: [{ symbolId: 41, name: 'XAUUSD', count: 1, pnl: 1.5 }],
    });
    keeper.away.set(true);
    await fixture.whenStable();
    // Operar's own account is read by Operar; only the other one is followed.
    expect(others.follow).toHaveBeenLastCalledWith([1002]);
    others.live.set(
      new Map([
        [
          1002,
          {
            balance: 500,
            floating: 2.96,
            positions: [
              { id: 9, symbolId: 3, symbol: 'USDJPY', side: 'buy', lots: 0.1, pnl: 2.96 },
            ],
            at: 1,
          },
        ],
      ]),
    );
    await fixture.whenStable();
    const button = el.querySelector<HTMLButtonElement>('button[data-testid="trade-return"]')!;
    expect(button.textContent!.replace(/\s+/g, ' ')).toContain('2 abiertas');
    expect(button.querySelector('.pnl')!.textContent).toBe('+4.46 USD');
    button.click();
    await fixture.whenStable();
    const list = el.querySelector('[data-testid="trade-return-list"]')!;
    expect([...list.querySelectorAll('.group')].map((g) => g.textContent!.trim())).toEqual([
      'Pepperstone · 123',
      'Pepperstone · 456',
    ]);
    const rows = list.querySelectorAll('a');
    expect(rows[1].textContent).toContain('USDJPY');
    rows[1].click();
    await fixture.whenStable();
    expect(keeper.takeTarget()).toEqual({ symbolId: 3, account: 1002 });

    // Back on Operar: nothing is followed any more.
    keeper.keep(null);
    await fixture.whenStable();
    expect(others.follow).toHaveBeenLastCalledWith([]);
  });

  it('signs money', () => {
    expect(signedMoney(45.2, 'USD')).toBe('+45.20 USD');
    expect(signedMoney(-1234.5, 'USD')).toBe('-1,234.50 USD');
    expect(signedMoney(0, 'USD')).toBe('0.00 USD');
  });
});
