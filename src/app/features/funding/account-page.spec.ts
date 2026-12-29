import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { ReadTimeoutError } from '../../core/firebase/firestore-reads';
import { quietFeatureFlags } from '../../core/features/testing';
import { FundingAccount } from '../../core/models/funding';
import { AccountPage, parseLog } from './account-page';
import { FundingService } from './funding.service';
import { BrokerLinkService } from './broker-link.service';
import { fakeBrokerLinkService, fakeFundingService, fakeStream, fundingAccount } from './testing';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { FundingStream } from './funding-stream.service';

describe('AccountPage', () => {
  let service: ReturnType<typeof fakeFundingService>;
  let broker: ReturnType<typeof fakeBrokerLinkService>;
  const hasTrading = signal(false);

  beforeEach(() => {
    hasTrading.set(false);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-04T15:00:00Z'));
    service = fakeFundingService();
    broker = fakeBrokerLinkService();
  });

  afterEach(() => vi.useRealTimers());

  const render = async (
    account: FundingAccount | null = fundingAccount(),
    viewer = 'ana',
    stream?: ReturnType<typeof fakeStream>,
  ) => {
    service.get.mockResolvedValue(account);
    if (stream) {
      TestBed.overrideComponent(AccountPage, {
        set: { providers: [LocalDatePipe, { provide: FundingStream, useValue: stream }] },
      });
    }
    TestBed.configureTestingModule({
      imports: [AccountPage],
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: { user: signal({ uid: viewer }), profile: signal(null), hasTrading },
        },
        ...quietFeatureFlags().providers,
        { provide: FundingService, useValue: service },
        { provide: BrokerLinkService, useValue: broker },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { paramMap: convertToParamMap({ owner: 'ana', id: 'a1' }), fragment: null },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(AccountPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  const balanceInput = (el: HTMLElement) =>
    [...el.querySelectorAll('#registrar label.field')]
      .find((l) => l.textContent?.includes('Saldo al cierre'))!
      .querySelector<HTMLInputElement>('input')!;

  it('checks a day before saving it', () => {
    const state = {
      date: '2026-12-04',
      balance: '10500',
      moneyMoved: false,
      moves: [
        { type: 'payout' as const, amount: '200', sourceId: 's1' },
        { type: 'own' as const, amount: '50', sourceId: '' },
        { type: 'profit' as const, amount: '', sourceId: '' },
      ],
      note: '',
    };
    expect(parseLog(state, '2026-11-20', '2026-12-04')).toEqual({
      date: '2026-12-04',
      day: { balance: 10500, withdrawal: 0, deposit: 0, note: '' },
    });
    const moved = parseLog({ ...state, moneyMoved: true }, '2026-11-20', '2026-12-04');
    expect('day' in moved && moved.day).toEqual({
      balance: 10500,
      withdrawal: 200,
      deposit: 50,
      moves: [
        { type: 'payout', amount: 200, sourceId: 's1' },
        { type: 'own', amount: 50 },
      ],
      note: '',
    });
    const noInvestor = parseLog(
      { ...state, moneyMoved: true, moves: [{ type: 'cashout', amount: '10', sourceId: '' }] },
      '2026-11-20',
      '2026-12-04',
    );
    expect('errors' in noInvestor && [...noInvestor.errors]).toEqual(['moves']);
    const bad = parseLog({ ...state, date: '2026-12-05', balance: '' }, '2026-11-20', '2026-12-04');
    expect('errors' in bad && [...bad.errors]).toEqual(['date', 'balance']);
    const early = parseLog({ ...state, date: '2026-11-01' }, '2026-11-20', '2026-12-04');
    expect('errors' in early).toBe(true);
  });

  it("shows the account with this month's goal, figures and risk", async () => {
    const { el } = await render();
    expect(service.get).toHaveBeenCalledWith('ana', 'a1');
    expect(el.querySelector('h1')?.textContent).toContain('FTMO 10K');
    expect(el.querySelector('app-goal-band')?.textContent).toContain('$650.00');
    expect(el.querySelector('.tiles')?.textContent).toContain('$10,400.00');
    expect(el.querySelector('.tiles')?.textContent).toContain('2 de 3');
    expect(el.querySelector('app-balance-chart')).not.toBeNull();
    expect(el.querySelectorAll('app-account-insights .meter')).toHaveLength(3);
    expect(el.querySelector('.readonly')).toBeNull();
  });

  it('goes to Operar in one tap from your own account, for users who trade', async () => {
    let { el } = await render();
    expect(el.querySelector('[data-testid="funding-to-trade"]')).toBeNull();
    TestBed.resetTestingModule();
    hasTrading.set(true);
    ({ el } = await render());
    expect(el.querySelector('[data-testid="funding-to-trade"]')?.getAttribute('href')).toBe(
      '/academy/trade',
    );
    // A trainer looking at a student's account has nothing to trade there.
    TestBed.resetTestingModule();
    ({ el } = await render(fundingAccount(), 'coach'));
    expect(el.querySelector('[data-testid="funding-to-trade"]')).toBeNull();
  });

  it('logs today from the form with a live preview', async () => {
    const { el, fixture } = await render();
    const input = balanceInput(el);
    expect(input.value).toBe('10400');
    input.value = '10650';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelector('.preview')?.textContent).toContain('+$250.00');
    el.querySelector<HTMLFormElement>('#registrar')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.saveDay).toHaveBeenCalledWith('a1', '2026-12-04', {
      balance: 10650,
      withdrawal: 0,
      deposit: 0,
      note: '',
    });
    expect(el.querySelector('.notice')?.textContent).toContain('Listo, guardamos el');
    expect(el.querySelector('.tiles')?.textContent).toContain('$10,650.00');
  });

  it('logs what each withdrawal was for, with its investor', async () => {
    const { el, fixture } = await render(
      fundingAccount({
        sources: [{ id: 's1', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 }],
      }),
    );
    const box = el.querySelector<HTMLInputElement>('#registrar input[type="checkbox"]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const type = el.querySelector<HTMLSelectElement>('.moves .move select')!;
    expect([...type.options].map((o) => o.value)).toEqual([
      'own',
      'contribution',
      'broker',
      'payout',
      'cashout',
      'profit',
      'other',
    ]);
    type.value = 'payout';
    type.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    // The only investor is picked already.
    const selects = el.querySelectorAll<HTMLSelectElement>('.moves .move select');
    expect(selects[1].value).toBe('s1');
    const amount = el.querySelector<HTMLInputElement>('.moves .move input')!;
    amount.value = '250';
    amount.dispatchEvent(new Event('input'));
    const input = balanceInput(el);
    input.value = '10150';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelector('.preview')?.textContent).toContain('$0.00');
    el.querySelector<HTMLFormElement>('#registrar')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(service.saveDay).toHaveBeenCalledWith('a1', '2026-12-04', {
      balance: 10150,
      withdrawal: 250,
      deposit: 0,
      moves: [{ type: 'payout', amount: 250, sourceId: 's1' }],
      note: '',
    });
  });

  it('offers no investor categories without investors', async () => {
    const { el, fixture } = await render();
    const box = el.querySelector<HTMLInputElement>('#registrar input[type="checkbox"]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const type = el.querySelector<HTMLSelectElement>('.moves .move select')!;
    expect([...type.options].map((o) => o.value)).toEqual(['own', 'broker', 'profit', 'other']);
  });

  it('celebrates the day that reaches the goal', async () => {
    const { el, fixture } = await render();
    const input = balanceInput(el);
    input.value = '11600';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('#registrar')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.notice')?.getAttribute('data-kind')).toBe('party');
    expect(el.querySelector('.notice')?.textContent).toContain('cumpliste la meta del mes');
  });

  it('opens a day that already has a close to edit instead of overwriting it', async () => {
    const { el, fixture } = await render();
    const date = el.querySelector<HTMLInputElement>('#registrar input[type="date"]')!;
    date.value = '2026-12-03';
    date.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelector('#registrar h2')?.textContent).toContain('Editar el');
    expect(balanceInput(el).value).toBe('10400');
    expect(el.querySelector<HTMLInputElement>('#registrar input[type="checkbox"]')!.checked).toBe(
      true,
    );
    expect(el.querySelector('#registrar button[type="submit"]')?.textContent).toContain(
      'Guardar cambios',
    );

    // Back to today, which has no close yet.
    [...el.querySelectorAll<HTMLButtonElement>('#registrar button')]
      .find((b) => b.textContent?.includes('Cancelar'))!
      .click();
    fixture.detectChanges();
    expect(el.querySelector('#registrar h2')?.textContent).toContain('¿Cómo cerró tu cuenta?');
  });

  it('keeps today open to edit once it is saved', async () => {
    const { el, fixture } = await render();
    el.querySelector<HTMLFormElement>('#registrar')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('#registrar h2')?.textContent).toContain('Editar el');
  });

  it('opens a day from the list to edit it', async () => {
    const { el, fixture } = await render();
    el.querySelector<HTMLButtonElement>('[aria-label^="Editar el"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('#registrar input[type="date"]')!.value).toBe(
      '2026-12-03',
    );
  });

  it("opens a day's summary from the calendar and fixes the day from it", async () => {
    const { el, fixture } = await render();
    el.querySelectorAll<HTMLButtonElement>('button.peek')[1].click();
    fixture.detectChanges();
    const dialog = el.querySelector<HTMLDialogElement>('app-day-summary-dialog dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('-$200.00');
    [...dialog.querySelectorAll<HTMLButtonElement>('footer button')]
      .find((b) => b.textContent?.includes('Editar el día'))!
      .click();
    fixture.detectChanges();
    expect(dialog.open).toBe(false);
    expect(el.querySelector<HTMLInputElement>('#registrar input[type="date"]')!.value).toBe(
      '2026-12-02',
    );
  });

  it('deletes a day after asking', async () => {
    const { el, fixture } = await render();
    el.querySelector<HTMLButtonElement>('[aria-label^="Borrar el"]')!.click();
    fixture.detectChanges();
    // The app's own dialog asks, not the browser's.
    const dialog = el.querySelector('app-confirm-dialog dialog[open]')!;
    expect(dialog.textContent).toContain('¿Borrar el registro del');
    [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Borrar')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.deleteDay).toHaveBeenCalledWith('a1', '2026-12-03');
    expect(el.querySelectorAll('.days li')).toHaveLength(2);
  });

  it('asks for the account name before deleting it', async () => {
    const { el, fixture } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    // Eliminar lives in the three-dot menu, not among the everyday buttons.
    expect(
      [...el.querySelectorAll('.head-actions > button')].some((b) =>
        b.textContent?.includes('Eliminar'),
      ),
    ).toBe(false);
    el.querySelector<HTMLButtonElement>('.head-actions .trigger')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[role="menuitem"].danger')!.click();
    fixture.detectChanges();
    const dialog = el.querySelector<HTMLDialogElement>('app-delete-account-dialog dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    const confirm = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(confirm.disabled).toBe(true);
    const input = dialog.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
    input.value = 'FTMO 10K';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    confirm.click();
    await fixture.whenStable();
    expect(service.remove).toHaveBeenCalledWith('a1');
    expect(navigate).toHaveBeenCalledWith(['/academy/funding']);
  });

  it('counts open positions in the risk while live equity is on, and turns it off', async () => {
    const linked = await broker.sync();
    broker.equity.mockResolvedValue({
      balance: 10400,
      floating: -300,
      positions: 2,
      time: Date.parse('2026-12-04T15:00:00Z'),
    });
    const { fixture, el } = await render(fundingAccount({ broker: linked }));
    const daily = () => el.querySelector('app-account-insights .meter')!.textContent!;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(daily()).toContain('$300.00 de $500.00');
    });
    expect(broker.equity).toHaveBeenCalledWith('a1');
    const live = el.querySelector('.live')!;
    expect(live.textContent).toContain('$10,100.00');
    expect(live.textContent).toContain('2 posiciones abiertas');

    const toggle = live.querySelector<HTMLInputElement>('input[role="switch"]')!;
    toggle.checked = false;
    toggle.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(daily()).toContain('$0.00 de $500.00');
    expect(el.querySelector('.live')!.textContent).toContain('Apagado');
    expect(localStorage.getItem('indab.funding.live.a1')).toBe('off');
    localStorage.removeItem('indab.funding.live.a1');
  });

  it("shows a connected day on the side to read and edits it in the day's window", async () => {
    const linked = await broker.sync();
    const flow = { kind: 'withdrawal' as const, amount: 500, time: 1 };
    const base = fundingAccount();
    const stored = { balance: 10400, withdrawal: 500, flows: [flow] };
    const { el, fixture } = await render(
      fundingAccount({
        broker: linked,
        sources: [{ id: 's1', name: 'Abner', amount: 10000, mode: 'fixed', pct: 5 }],
        days: { ...base.days, '2026-12-03': stored },
      }),
    );
    // The side shows the day from cTrader as text: no date, balance or movement fields.
    const side = el.querySelector('#registrar')!;
    expect(side.querySelector('input, select, textarea')).toBeNull();
    expect(side.querySelector('h2')!.textContent).toContain('3 de diciembre');
    expect(side.querySelector('.readout')!.textContent).toContain('$10,400.00');
    expect(side.textContent).toContain('Viene de cTrader');

    // Tapping the day only shows it.
    const dialog = el.querySelector<HTMLDialogElement>('app-day-summary-dialog dialog')!;
    el.querySelectorAll<HTMLButtonElement>('button.day')[2].click();
    fixture.detectChanges();
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('select, textarea')).toBeNull();
    dialog.querySelector<HTMLButtonElement>('header .close')!.click();

    // "Editar el día" on the side opens it to pick the category and write the note.
    side.querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();
    const type = dialog.querySelector<HTMLSelectElement>('.move.flow select')!;
    type.value = 'payout';
    type.dispatchEvent(new Event('change'));
    const note = dialog.querySelector<HTMLTextAreaElement>('textarea')!;
    note.value = 'Payout';
    note.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...dialog.querySelectorAll<HTMLButtonElement>('footer button')]
      .find((b) => b.textContent?.includes('Guardar cambios'))!
      .click();
    await fixture.whenStable();
    expect(service.saveDay).toHaveBeenCalledWith('a1', '2026-12-03', {
      ...stored,
      moves: [{ type: 'payout', amount: 500, sourceId: 's1' }],
      note: 'Payout',
    });
  });

  it('warns a manual account that a deposit on its first day may be the size again', async () => {
    const { el, fixture } = await render();
    const date = el.querySelector<HTMLInputElement>('#registrar input[type="date"]')!;
    date.value = '2026-11-20';
    date.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const box = el.querySelector<HTMLInputElement>('#registrar input[type="checkbox"]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const type = el.querySelector<HTMLSelectElement>('.moves .move select')!;
    type.value = 'own';
    type.dispatchEvent(new Event('change'));
    const amount = el.querySelector<HTMLInputElement>('.moves .move input')!;
    amount.value = '10000';
    amount.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelector('#registrar')?.textContent).toContain(
      'El tamaño de la cuenta ya es el saldo con que empezó.',
    );
  });

  it('shows the account in real time and saves the day when a trade closes', async () => {
    const linked = await broker.sync();
    broker.sync.mockClear();
    const stream = fakeStream({
      a1: {
        balance: 10400,
        floating: -250.5,
        positions: [
          { id: 1, symbolId: 41, symbol: 'XAUUSD', side: 'buy', lots: 0.5, pnl: -300 },
          { id: 2, symbolId: 9, symbol: 'NAS100', side: 'sell', lots: 1, pnl: 49.5 },
        ],
        at: Date.parse('2026-12-04T15:00:00Z'),
      },
    });
    const { fixture, el } = await render(
      fundingAccount({
        broker: linked,
        sources: [{ id: 's1', name: 'Abner', amount: 10000, mode: 'profit', pct: 50 }],
      }),
      'ana',
      stream,
    );
    expect(stream.follow).toHaveBeenLastCalledWith(['a1']);
    // The stream replaces the minute polling.
    expect(broker.equity).not.toHaveBeenCalled();
    const card = el.querySelector('[data-testid="live-now"]')!;
    expect(card.textContent).toContain('$10,149.50');
    expect(card.textContent).toContain('Saldo cerrado');
    expect(card.textContent).toContain('$10,400.00');
    expect(card.textContent).toContain('-$250.50');
    expect(card.textContent!.replace(/\s+/g, ' ')).toContain('XAUUSD · Compra 0.5');
    expect(card.textContent!.replace(/\s+/g, ' ')).toContain('NAS100 · Venta 1');
    // The chart ends on a dashed "Ahora" point, and the split adds "if you close now".
    expect(el.querySelector('app-balance-chart .now-tag')?.textContent).toContain('Ahora');
    expect(el.querySelector('[data-testid="if-close"]')?.textContent).toContain('Si cierras ahora');
    // The risk counts what is open.
    expect(el.querySelector('app-account-insights .meter')!.textContent).toContain(
      '$250.50 de $500.00',
    );

    // Opening the page saved the closed days once (the last sync was hours ago)...
    await vi.waitFor(() => expect(broker.sync).toHaveBeenCalledTimes(1));
    // ...and a trade that closes saves them again.
    broker.sync.mockClear();
    stream.onClosed!('a1');
    await vi.waitFor(() => expect(broker.sync).toHaveBeenCalledWith('a1'));
    fixture.detectChanges();
  });

  it('leaves live equity out of accounts not connected to cTrader', async () => {
    const { el } = await render();
    expect(el.querySelector('.live')).toBeNull();
    expect(broker.equity).not.toHaveBeenCalled();
  });

  it('keeps the cushion out of the month goal', async () => {
    vi.setSystemTime(new Date('2027-01-05T15:00:00Z'));
    const account = fundingAccount({
      size: 2000,
      startDate: '2026-12-01',
      days: { '2026-12-31': { balance: 2200 } },
    });
    const { el } = await render(account);
    expect(el.querySelector('.carry')).toBeNull();
    expect(el.textContent).not.toContain('del colchón');
  });

  it('is read-only for staff viewing a student account', async () => {
    const { el } = await render(fundingAccount({ sharedWith: ['trainer'] }), 'trainer');
    expect(el.querySelector('.readonly')?.textContent).toContain('cuenta de un estudiante');
    expect(el.querySelector('#registrar')).toBeNull();
    // Staff can only export it (e.g. a report for the student's investors).
    const actions = [...el.querySelectorAll('.head-actions button')].map((b) =>
      b.textContent?.trim(),
    );
    expect(actions).toEqual(['Exportar']);
    expect(el.textContent).toContain('De Ana Pérez');
  });

  it('says when the account cannot be found', async () => {
    const { el } = await render(null);
    expect(el.textContent).toContain('No encontramos esta cuenta');
  });

  it('offers to try again when the account could not be read in time', async () => {
    service.get.mockRejectedValueOnce(new ReadTimeoutError());
    const { el, fixture } = await render();
    expect(el.textContent).toContain('No se pudo cargar la cuenta');
    expect(el.textContent).not.toContain('No encontramos esta cuenta');
    el.querySelector<HTMLButtonElement>('.message .link')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.get).toHaveBeenCalledTimes(2);
    expect(el.querySelector('h1')?.textContent).toContain(fundingAccount().name);
  });

  it('lets the owner pick who sees the account in a dialog', async () => {
    service.mentorChoices.mockResolvedValue([
      { uid: 't1', name: 'Luis', role: 'trainer', mine: true },
      { uid: 't2', name: 'Bea', role: 'trainer', mine: false },
      { uid: 'ad', name: 'Ana Admin', role: 'admin', mine: false },
    ]);
    const { fixture, el } = await render();
    expect(el.querySelector('.sharing')?.textContent).toContain('Privada');
    [...el.querySelectorAll<HTMLButtonElement>('.head-actions button')]
      .find((b) => b.textContent?.includes('Compartir'))!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();
    const dialog = el.querySelector('app-share-dialog dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    const people = [...dialog.querySelectorAll('.person')];
    expect(people.map((p) => p.querySelector('.name')!.textContent)).toEqual([
      'Luis',
      'Bea',
      'Ana Admin',
    ]);
    expect(people[0].textContent).toContain('Tu mentor');
    expect(people[2].textContent).toContain('Admin');
    for (const i of [0, 2]) {
      const box = people[i].querySelector<HTMLInputElement>('input')!;
      box.checked = true;
      box.dispatchEvent(new Event('change'));
    }
    dialog.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.share).toHaveBeenCalledWith('a1', [
      { uid: 't1', name: 'Luis' },
      { uid: 'ad', name: 'Ana Admin' },
    ]);
    expect(el.querySelector('.sharing')?.textContent).toContain('La ven: Luis, Ana Admin');
    expect(el.textContent).toContain('guardamos con quién compartes');
  });

  it("marks the month's goal as reached in the chart only for what was earned", async () => {
    // The month starts at $10,500, so the 10% goal is met at $11,550.
    const goalKey = (el: HTMLElement) => el.querySelector('app-balance-chart .legend .goal-key')!;
    const earned = await render(
      fundingAccount({
        days: { '2026-11-27': { balance: 10500 }, '2026-12-01': { balance: 11700 } },
      }),
    );
    expect(goalKey(earned.el).textContent).toContain('Meta del mes · $11,550.00');
    expect(goalKey(earned.el).textContent).toContain('alcanzada');
    TestBed.resetTestingModule();

    // Over the line, but $1,000 of it was put in: only $200 was earned.
    const deposited = await render(
      fundingAccount({
        days: {
          '2026-11-27': { balance: 10500 },
          '2026-12-01': { balance: 11700, deposit: 1000 },
        },
      }),
    );
    expect(goalKey(deposited.el).textContent).not.toContain('alcanzada');
  });

  it('lets the owner add goal lines to the balance chart', async () => {
    const { fixture, el } = await render(
      fundingAccount({
        sources: [{ id: 's1', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 }],
      }),
    );
    el.querySelector<HTMLButtonElement>('.goals-btn')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const dialog = el.querySelector('app-goal-lines-dialog dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    // The first line points at the investor, with their agreed return filled in.
    const inputs = () => [...dialog.querySelectorAll<HTMLInputElement>('.goal input')];
    expect(inputs().map((i) => i.value)).toEqual(['Retorno de Juan', '250']);
    expect(dialog.querySelector('.goal .at')?.textContent).toContain('$10,750.00');
    // A second line: a monthly 10%.
    [...dialog.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.includes('Añadir meta'))!
      .click();
    fixture.detectChanges();
    const kind = dialog.querySelectorAll<HTMLSelectElement>('.goal')[1].querySelector('select')!;
    kind.value = 'pct';
    kind.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const [, , name, pct] = inputs();
    name.value = 'Meta inversores';
    name.dispatchEvent(new Event('input'));
    pct.value = '10';
    pct.dispatchEvent(new Event('input'));
    dialog.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.saveGoalLines).toHaveBeenCalledWith('a1', [
      expect.objectContaining({
        label: 'Retorno de Juan',
        kind: 'investor',
        value: 250,
        sourceId: 's1',
      }),
      expect.objectContaining({ label: 'Meta inversores', kind: 'pct', value: 10 }),
    ]);
    const legend = el.querySelector('app-balance-chart .legend')!.textContent;
    expect(legend).toContain('Retorno de Juan · $10,750.00');
    expect(legend).toContain('Meta inversores · $11,550.00');
    expect(el.textContent).toContain('guardamos las metas');
  });

  it('shows goal lines to staff without letting them edit them', async () => {
    const { el } = await render(
      fundingAccount({
        sharedWith: ['trainer'],
        goalLines: [{ id: 'g', label: 'Saldo meta', kind: 'balance', value: 12000 }],
      }),
      'trainer',
    );
    expect(el.querySelector('.goals-btn')).toBeNull();
    expect(el.querySelector('app-balance-chart .legend')?.textContent).toContain(
      'Saldo meta · $12,000.00',
    );
  });
});
