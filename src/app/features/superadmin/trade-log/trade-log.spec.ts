import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { EvaluationService } from '../../evaluations/evaluation.service';
import { TradeLog } from './trade-log';
import { TradeLogEntry, TradeLogService, entryLots, symbolsByTrade } from './trade-log.service';

const AT = Date.UTC(2026, 11, 9, 15);

const entries: TradeLogEntry[] = [
  {
    id: 'c',
    uid: 'ana',
    action: 'close',
    ctid: 1001,
    live: false,
    ok: true,
    at: AT + 2000,
    positionId: 7,
    volume: 100,
  },
  {
    id: 'r',
    uid: 'luis',
    action: 'order',
    ctid: 2002,
    live: true,
    ok: false,
    at: AT + 1000,
    error: 'LIVE_ADMINS_ONLY',
    detail: 'Live accounts are for admins only.',
    symbolId: 41,
    side: 'buy',
    kind: 'market',
    volume: 100,
  },
  {
    id: 'o',
    uid: 'ana',
    action: 'order',
    ctid: 1001,
    live: false,
    ok: true,
    at: AT,
    symbolId: 41,
    symbolName: 'XAUUSD',
    lotSize: 10_000,
    side: 'sell',
    kind: 'market',
    volume: 200,
    stopLoss: 2700,
    status: 'filled',
    positionId: 7,
    orderId: null,
  },
];

describe('trade log helpers', () => {
  it('shows lots only when the lot size is known', () => {
    expect(entryLots(entries[2])).toBe(0.02);
    expect(entryLots(entries[1])).toBeNull();
  });

  it('learns the symbol of each position from the order that opened it', () => {
    const map = symbolsByTrade(entries);
    expect(map.get('1001:p7')?.symbolName).toBe('XAUUSD');
    expect(map.size).toBe(1);
  });
});

describe('TradeLog', () => {
  const render = async () => {
    const page = vi.fn(async () => ({ items: entries, last: undefined, hasMore: false }));
    TestBed.configureTestingModule({
      imports: [TradeLog],
      providers: [
        provideRouter([]),
        { provide: TradeLogService, useValue: { page } },
        {
          provide: EvaluationService,
          useValue: {
            assignable: async () => [
              { uid: 'ana', name: 'Ana P.', email: 'ana@indab.test' },
              { uid: 'luis', name: 'Luis', email: 'luis@indab.test' },
            ],
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(TradeLog);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, page, el: fixture.nativeElement as HTMLElement };
  };

  it('lists every action with who, the symbol, lots and the result', async () => {
    const { el, page } = await render();
    expect(page).toHaveBeenCalledWith('', 20, undefined);
    const rows = [...el.querySelectorAll('[data-testid="trade-log"] tbody tr')];
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('Ana P.');
    expect(rows[0].textContent).toContain('Cierre');
    // The close learns its symbol and lot size from the order that opened the position.
    expect(rows[0].textContent).toContain('XAUUSD');
    expect(rows[0].textContent).toContain('0.01 lotes');
    expect(rows[1].textContent).toContain('REAL');
    expect(rows[1].textContent).toContain('Rechazada (LIVE_ADMINS_ONLY)');
    // cTrader's own words, for staff only.
    expect(rows[1].querySelector('.cause')!.textContent).toContain(
      'Live accounts are for admins only.',
    );
    expect(rows[1].classList).toContain('refused');
    expect(rows[2].textContent).toContain('Venta');
    expect(rows[2].textContent).toContain('0.02 lotes');
    expect(rows[2].textContent).toContain('Ejecutada');
  });

  it('filters by user', async () => {
    const { fixture, el, page } = await render();
    const select = el.querySelector<HTMLSelectElement>('[data-testid="trade-log-user"]')!;
    expect(select.options).toHaveLength(3);
    select.value = 'luis';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(page).toHaveBeenLastCalledWith('luis', 20, undefined);
  });

  it('reads pages of the size picked, kept for next time', async () => {
    const { fixture, el, page } = await render();
    const size = el.querySelector<HTMLSelectElement>('[data-testid="pager-size"]')!;
    expect(size.value).toBe('20');
    size.value = '50';
    size.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(page).toHaveBeenLastCalledWith('', 50, undefined);
    expect(localStorage.getItem('indab.tradeLog.pageSize')).toBe('50');
    localStorage.removeItem('indab.tradeLog.pageSize');
  });
});
