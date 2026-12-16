import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { DayTrades, FundingBroker } from '../../core/models/funding';
import { DaySummaryDialog, noTradesReason } from './day-summary-dialog';
import { dayResults } from './funding-metrics';
import { fundingAccount } from './testing';

const trades: DayTrades = {
  count: 4,
  wins: 2,
  losses: 1,
  net: 75,
  gross: 80,
  swap: -1,
  costs: -4,
  best: { symbol: 'XAUUSD', side: 'buy', net: 118, time: Date.parse('2026-12-02T14:00:00Z') },
  worst: { symbol: 'EURUSD', side: 'sell', net: -53, time: Date.parse('2026-12-02T15:00:00Z') },
  symbols: [
    { symbol: 'XAUUSD', trades: 2, net: 65 },
    { symbol: 'EURUSD', trades: 1, net: 10 },
  ],
  moreSymbols: 1,
  first: Date.parse('2026-12-02T13:00:00Z'),
  last: Date.parse('2026-12-02T16:00:00Z'),
};

describe('DaySummaryDialog', () => {
  const broker: FundingBroker = {
    provider: 'ctrader',
    ctidTraderAccountId: 1001,
    traderLogin: 5550001,
    isLive: false,
    brokerName: 'Pepperstone',
    zone: 'America/La_Paz',
    syncedAt: Date.parse('2026-12-04T10:00:00Z'),
    error: null,
  };

  const render = async (account = fundingAccount(), isOwner = true) => {
    TestBed.configureTestingModule({ imports: [DaySummaryDialog] });
    const fixture = TestBed.createComponent(DaySummaryDialog);
    fixture.componentRef.setInput('account', account);
    fixture.componentRef.setInput('isOwner', isOwner);
    await fixture.whenStable();
    const open = async (date: string) => {
      fixture.componentInstance.open(dayResults(account).find((d) => d.date === date)!);
      await fixture.whenStable();
    };
    return { fixture, open, el: fixture.nativeElement as HTMLElement };
  };

  it('tells why a day has no trades', () => {
    expect(noTradesReason(fundingAccount(), '2026-12-02')).toBe('manual');
    const synced = fundingAccount({ broker: { ...broker, tradesSince: '2026-12-01' } });
    expect(noTradesReason(synced, '2026-12-02')).toBe('none');
    expect(noTradesReason(synced, '2026-11-27')).toBe('notSynced');
    expect(noTradesReason(fundingAccount({ broker }), '2026-12-02')).toBe('notSynced');
  });

  it("shows a synced day's trades, best and worst, and the symbols", async () => {
    const account = fundingAccount({
      broker: { ...broker, tradesSince: '2026-12-01' },
      days: { '2026-12-01': { balance: 10800 }, '2026-12-02': { balance: 10875, trades } },
    });
    const { el, open } = await render(account);
    await open('2026-12-02');
    const text = el.querySelector('dialog')!.textContent!;
    expect(el.querySelector('dialog')!.open).toBe(true);
    expect(el.querySelector('.result')!.textContent).toContain('+$75.00');
    expect(el.querySelector('.stats')!.textContent).toContain('4');
    expect(text).toContain('Comisiones -$4.00 y swap -$1.00.');
    expect(el.querySelector('.extremes')!.textContent).toContain('XAUUSD · compra');
    expect(el.querySelector('.extremes')!.textContent).toContain('-$53.00');
    expect(el.querySelectorAll('.symbols li')).toHaveLength(2);
    expect(text).toContain('y 1 símbolo más');
  });

  it('explains a day without trades and lets only the owner fix it', async () => {
    const { el, open, fixture } = await render();
    await open('2026-12-03');
    expect(el.querySelector('.empty')!.textContent).toContain('se registra a mano');
    expect(el.textContent).toContain('Otro retiro $500.00');
    const edit = vi.fn();
    fixture.componentInstance.edit.subscribe(edit);
    const fix = [...el.querySelectorAll<HTMLButtonElement>('footer button')].find((b) =>
      b.textContent!.includes('Editar el día'),
    )!;
    fix.click();
    expect(edit).toHaveBeenCalledWith('2026-12-03');
    expect(el.querySelector('dialog')!.open).toBe(false);

    TestBed.resetTestingModule();
    const staff = await render(fundingAccount(), false);
    await staff.open('2026-12-02');
    expect(staff.el.textContent).not.toContain('Editar el día');
    expect(staff.el.textContent).toContain('Sin plan');
  });

  it('shows a connected day to read and lets the owner edit its categories and note', async () => {
    const base = fundingAccount();
    const account = fundingAccount({
      broker: { ...broker, flowsSince: '2026-12-01' },
      sources: [{ id: 's1', name: 'Abner', amount: 5000, mode: 'fixed', pct: 5 }],
      days: {
        ...base.days,
        '2026-12-03': {
          balance: 10400,
          withdrawal: 500,
          note: 'Retiro del mes',
          flows: [{ kind: 'withdrawal', amount: 500, time: Date.parse('2026-12-03T15:00:00Z') }],
        },
      },
    });
    const { el, open, fixture } = await render(account);
    await open('2026-12-03');
    // Read first: the movement as text, one "Movimientos de dinero" title, no fields.
    expect(el.querySelector('dialog select, dialog textarea')).toBeNull();
    expect(el.querySelector('.moves li')!.textContent).toContain('Otro retiro $500.00');
    expect(el.textContent!.match(/Movimientos de dinero/g)).toHaveLength(1);
    expect(el.querySelector('.note')!.textContent).toContain('Nota del día:');
    expect(el.querySelector('.note em')!.textContent).toBe('“Retiro del mes”');

    const button = (label: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('footer button')].find((b) =>
        b.textContent!.includes(label),
      )!;
    button('Editar el día').click();
    await fixture.whenStable();
    expect(el.querySelector('dialog')!.open).toBe(true);
    const card = el.querySelector('.move.flow')!;
    expect(card.textContent).toContain('Retiro de cTrader · $500.00');
    expect(el.textContent!.match(/Movimientos de dinero/g)).toHaveLength(1);
    const save = vi.fn();
    fixture.componentInstance.save.subscribe(save);
    const type = card.querySelector<HTMLSelectElement>('select')!;
    type.value = 'payout';
    type.dispatchEvent(new Event('change'));
    const note = el.querySelector<HTMLTextAreaElement>('dialog textarea')!;
    expect(note.value).toBe('Retiro del mes');
    note.value = 'Payout de diciembre';
    note.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('Guardar cambios').click();
    expect(save).toHaveBeenCalledWith({
      date: '2026-12-03',
      moves: [{ type: 'payout', amount: 500, sourceId: 's1' }],
      note: 'Payout de diciembre',
    });
    expect(el.querySelector('dialog')!.open).toBe(false);

    // A synced day with no movement says so, and its note can still be written.
    fixture.componentInstance.open(
      dayResults(account).find((d) => d.date === '2026-12-02')!,
      'edit',
    );
    await fixture.whenStable();
    expect(el.textContent).toContain('cTrader no registró depósitos ni retiros este día.');
    expect(el.querySelector('dialog textarea')).not.toBeNull();
    // Cancel goes back to reading the day.
    button('Cancelar').click();
    await fixture.whenStable();
    expect(el.querySelector('dialog textarea')).toBeNull();
  });
});
