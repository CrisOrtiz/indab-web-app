import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import { AccountForm, brokerStartDate, formState, parseForm } from './account-form';
import {
  BROKER_NEW_ACCOUNT_PATH,
  BROKER_RETURN_KEY,
  BrokerLinkService,
} from './broker-link.service';
import { FundingService } from './funding.service';
import { fakeBrokerLinkService, fakeFundingService, fundingAccount } from './testing';

describe('AccountForm', () => {
  let service: ReturnType<typeof fakeFundingService>;
  let links: ReturnType<typeof fakeBrokerLinkService>;
  const admin = signal(false);

  const render = async () => {
    service = fakeFundingService();
    links = fakeBrokerLinkService();
    TestBed.configureTestingModule({
      imports: [AccountForm],
      providers: [
        { provide: FundingService, useValue: service },
        { provide: BrokerLinkService, useValue: links },
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }), isAdmin: admin } },
        { provide: TimeZoneService, useValue: { zone: signal('America/La_Paz') } },
      ],
    });
    const fixture = TestBed.createComponent(AccountForm);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  const type = (el: HTMLElement, label: string, value: string) => {
    const field = [...el.querySelectorAll('label.field')].find((l) =>
      l.querySelector('span')?.firstChild?.textContent?.includes(label),
    )!;
    const input = field.querySelector<HTMLInputElement>('input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  it('starts a new account with the usual prop-firm rules', () => {
    expect(formState(null, '2026-12-04')).toMatchObject({
      startDate: '2026-12-04',
      monthlyGoalPct: '10',
      dailyLossPct: '5',
      maxDrawdownPct: '10',
    });
    expect(formState(fundingAccount({ dailyLossPct: null }), 'x').dailyLossPct).toBe('');
  });

  it('checks the fields and leaves empty limits out', () => {
    const state = formState(null, '2026-12-04');
    const bad = parseForm({ ...state, name: ' ', size: '0', monthlyGoalPct: '120' });
    expect('errors' in bad && [...bad.errors]).toEqual(['name', 'size', 'monthlyGoalPct']);
    const good = parseForm({ ...state, name: ' Mi cuenta ', size: '5000', dailyLossPct: '' });
    expect('input' in good && good.input).toMatchObject({
      name: 'Mi cuenta',
      size: 5000,
      dailyLossPct: null,
      profitTargetPct: 10,
    });
    const funded = parseForm({ ...state, name: 'X', size: '1', kind: 'funded' });
    expect('input' in funded && funded.input.profitTargetPct).toBeNull();
  });

  it('creates an account from the dialog', async () => {
    const { fixture, el } = await render();
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    fixture.componentInstance.open();
    fixture.detectChanges();
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Ponle un nombre para reconocerla.');
    expect(service.save).not.toHaveBeenCalled();

    type(el, 'Nombre o número', 'FTMO 100K');
    type(el, 'Tamaño de la cuenta', '100000');
    fixture.detectChanges();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(service.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'FTMO 100K', size: 100000, monthlyGoalPct: 10 }),
      undefined,
    );
    expect(saved).toHaveBeenCalledWith('new-id');
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(false);
  });

  it('edits an account, with its status, and shows a failed save', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(fundingAccount());
    fixture.detectChanges();
    expect(el.querySelector('dialog h2')?.textContent).toContain('Editar cuenta');
    expect(el.querySelector('select')).not.toBeNull();
    service.save.mockRejectedValueOnce(new Error('denied'));
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'FTMO 10K' }), 'a1');
    expect(el.textContent).toContain('No se pudo guardar la cuenta');
  });

  it('hides the phase target outside evaluations and explains the drawdown type', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open();
    fixture.detectChanges();
    expect(el.textContent).toContain('Objetivo de la fase');
    expect(el.textContent).toContain('El piso no se mueve');
    const funded = el.querySelector<HTMLInputElement>('input[name="kind"][value="funded"]')!;
    funded.dispatchEvent(new Event('change'));
    el.querySelector<HTMLInputElement>(
      'input[name="drawdownMode"][value="trailing"]',
    )!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Objetivo de la fase');
    expect(el.textContent).toContain('El piso sube con tu saldo más alto');
  });

  it('checks capital sources against the account size', () => {
    const state = { ...formState(null, '2026-12-04'), name: 'Cuenta', size: '10000' };
    const row = {
      id: 'a',
      name: 'Juan',
      amount: '5000',
      mode: 'fixed' as const,
      pct: '5',
      reinvest: true,
      reinvestWasOn: true,
      reinvestFrom: null,
    };
    const good = parseForm({ ...state, sources: [row] });
    expect('input' in good && good.input.sources).toEqual([
      { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5, reinvest: true },
    ]);
    const unnamed = parseForm({ ...state, sources: [{ ...row, name: ' ' }] });
    expect('errors' in unnamed && [...unnamed.errors]).toEqual(['sources']);
    const badPct = parseForm({ ...state, sources: [{ ...row, pct: '150' }] });
    expect('errors' in badPct && [...badPct.errors]).toEqual(['sources']);
    const tooMuch = parseForm({ ...state, sources: [row, { ...row, id: 'b', amount: '6000' }] });
    expect('errors' in tooMuch && [...tooMuch.errors]).toEqual(['sourcesTotal']);
    expect(
      formState(fundingAccount({ sources: [(good as any).input.sources[0]] }), 'x').sources,
    ).toEqual([row]);
  });

  it('keeps the month the cushion and reinvesting start from, or starts them this month', () => {
    const saved = fundingAccount({
      carryCushion: false,
      carryFrom: '2026-12',
      sources: [
        { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 5 },
        { id: 'b', name: 'Eva', amount: 1000, mode: 'fixed', pct: 3, reinvest: false },
      ],
    });
    const state = formState(saved, '2027-02-10');
    expect(state.carryCushion).toBe(false);
    expect(state.sources.map((r) => r.reinvest)).toEqual([true, false]);
    // Left as they were: the cushion stays off, Juan keeps the default month.
    const same = parseForm(state);
    expect('input' in same && same.input.carryCushion).toBe(false);
    expect('input' in same && same.input.sources?.map((s) => s.reinvestFrom)).toEqual([
      undefined,
      undefined,
    ]);
    // Turned on now: both start in February 2027, so closed months stay as they were.
    const on = parseForm({
      ...state,
      carryCushion: true,
      sources: state.sources.map((r) => ({ ...r, reinvest: true })),
    });
    expect('input' in on && on.input).toMatchObject({ carryCushion: true, carryFrom: '2027-02' });
    expect('input' in on && on.input.sources?.map((s) => s.reinvestFrom)).toEqual([
      undefined,
      '2027-02',
    ]);
    // A new account has both on by default.
    const fresh = formState(null, '2027-02-10');
    expect(fresh.carryCushion).toBe(true);
  });

  it('shows each saved investor with its own return type', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(
      fundingAccount({
        sources: [
          { id: 'a', name: 'Juan', amount: 5000, mode: 'fixed', pct: 3 },
          { id: 'b', name: 'María', amount: 3000, mode: 'profit', pct: 50 },
        ],
      }),
    );
    fixture.detectChanges();
    const modes = [...el.querySelectorAll<HTMLSelectElement>('.source select')].map((s) => s.value);
    expect(modes).toEqual(['fixed', 'profit']);
  });

  it('adds and removes investors in the dialog', async () => {
    const { fixture, el } = await render();
    fixture.componentInstance.open(fundingAccount());
    fixture.detectChanges();
    const button = (text: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
    button('Agregar inversor').click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.source').length).toBe(1);
    type(el, 'Inversor', 'Juan');
    type(el, 'Aporte (USD)', '4000');
    const mode = el.querySelector<HTMLSelectElement>('.source select')!;
    mode.value = 'profit';
    mode.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(el.textContent).toContain('% de la ganancia');
    type(el, '% de la ganancia', '40');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(service.save).toHaveBeenCalledWith(
      expect.objectContaining({
        sources: [expect.objectContaining({ name: 'Juan', amount: 4000, mode: 'profit', pct: 40 })],
      }),
      'a1',
    );
  });

  const pickOrigin = (el: HTMLElement, text: string) => {
    const label = [...el.querySelectorAll('.origins label')].find((l) =>
      l.textContent?.includes(text),
    )!;
    const input = label.querySelector('input')!;
    input.checked = true;
    input.dispatchEvent(new Event('change'));
  };

  it('starts a cTrader account on its opening day, a year back at most', () => {
    expect(brokerStartDate('2026-11-20', '2026-12-08')).toBe('2026-11-20');
    expect(brokerStartDate('2020-01-01', '2026-12-08')).toBe('2025-12-09');
    expect(brokerStartDate(null, '2026-12-08')).toBe('2025-12-09');
  });

  it('creates an account from cTrader, which brings its size, start and days', async () => {
    const { fixture, el } = await render();
    links.linked.mockResolvedValue([
      { ctidTraderAccountId: 1001, isLive: false, traderLogin: 5550001, brokerName: 'Pepperstone' },
      { ctidTraderAccountId: 1002, isLive: true, traderLogin: 5550002, brokerName: 'Pepperstone' },
    ]);
    const saved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    fixture.componentInstance.open();
    fixture.detectChanges();
    pickOrigin(el, 'Desde cTrader');
    await fixture.whenStable();
    fixture.detectChanges();

    // Students only see real accounts; the first one is read at once.
    expect([...el.querySelectorAll('.broker option')].map((o) => o.textContent?.trim())).toEqual([
      'Pepperstone #5550002 · Real',
    ]);
    expect(el.textContent).toContain('Las cuentas demo solo las pueden conectar');
    expect(links.preview).toHaveBeenCalledWith(1002, 'America/La_Paz');
    expect(el.textContent).toContain('Saldo actual en cTrader');
    expect(el.textContent).toContain('Se toma de cTrader');
    expect(el.querySelector<HTMLInputElement>('input[type=date]')!.value).toBe('2026-11-20');

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(service.save).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Pepperstone #5550002',
        firm: 'Pepperstone',
        kind: 'personal',
        size: 10250,
        startDate: '2026-11-20',
      }),
      undefined,
    );
    expect(links.attach).toHaveBeenCalledWith('new-id', 1002, 'America/La_Paz', true);
    expect(saved).toHaveBeenCalledWith('new-id');
  });

  it('asks to authorize cTrader first and comes back to the form', async () => {
    const { fixture, el } = await render();
    const assign = vi.fn();
    vi.spyOn(fixture.componentInstance, 'location').mockReturnValue({
      origin: 'https://indab-academy.web.app',
      assign,
    });
    fixture.componentInstance.open(null, 'ctrader');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Primero autoriza a INDAB');

    // Saving without a cTrader account is not possible.
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Elige la cuenta de cTrader que quieres seguir.');
    expect(service.save).not.toHaveBeenCalled();

    const connect = [...el.querySelectorAll<HTMLButtonElement>('.broker button')].find((b) =>
      b.textContent?.includes('Conectar con cTrader'),
    )!;
    connect.click();
    await fixture.whenStable();
    expect(links.start).toHaveBeenCalledWith(
      'https://indab-academy.web.app/academy/funding/broker',
    );
    expect(sessionStorage.getItem(BROKER_RETURN_KEY)).toBe(BROKER_NEW_ACCOUNT_PATH);
    expect(assign).toHaveBeenCalled();
  });
});
