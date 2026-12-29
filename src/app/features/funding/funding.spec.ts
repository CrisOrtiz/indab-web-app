import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { quietFeatureFlags } from '../../core/features/testing';
import { Funding, worstLevel } from './funding';
import { summarize } from './funding-metrics';
import { FundingService } from './funding.service';
import { BrokerLinkService } from './broker-link.service';
import { fakeBrokerLinkService, fakeFundingService, fakeStream, fundingAccount } from './testing';
import { FundingStream } from './funding-stream.service';

describe('Funding page', () => {
  let service: ReturnType<typeof fakeFundingService>;
  let links: ReturnType<typeof fakeBrokerLinkService>;
  const auth = {
    user: signal<{ uid: string; email: string } | null>({ uid: 'ana', email: 'ana@indab.test' }),
    profile: signal({ displayName: 'Ana Pérez' }),
    hasFunding: signal(true),
    hasTrading: signal(false),
    isStaff: signal(false),
    isAdmin: signal(false),
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T15:00:00Z'));
    service = fakeFundingService();
    links = fakeBrokerLinkService();
    auth.user.set({ uid: 'ana', email: 'ana@indab.test' });
    auth.hasFunding.set(true);
    auth.hasTrading.set(false);
    auth.isStaff.set(false);
    auth.isAdmin.set(false);
  });

  afterEach(() => vi.useRealTimers());

  const render = async (url = '/academy/funding', stream?: ReturnType<typeof fakeStream>) => {
    if (stream) {
      TestBed.overrideComponent(Funding, {
        set: { providers: [{ provide: FundingStream, useValue: stream }] },
      });
    }
    TestBed.configureTestingModule({
      imports: [Funding],
      providers: [
        provideRouter([{ path: '**', component: Funding }]),
        { provide: AuthService, useValue: auth },
        ...quietFeatureFlags().providers,
        { provide: FundingService, useValue: service },
        { provide: BrokerLinkService, useValue: links },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const fixture = harness.fixture;
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      fixture,
      el: fixture.nativeElement as HTMLElement,
      component: harness.routeDebugElement!.componentInstance as Funding,
    };
  };

  it('shows the connected accounts in real time, with the manual ones apart', async () => {
    const linked = await links.sync();
    service.mine.mockResolvedValue([
      fundingAccount({ id: 'a1', name: 'Cuenta 1', broker: linked }),
      fundingAccount({ id: 'a2', name: 'Cuenta 3' }),
    ]);
    const stream = fakeStream();
    const { el, fixture } = await render('/academy/funding', stream);
    expect(stream.follow).toHaveBeenLastCalledWith(['a1']);
    // Nothing until the server has sent an account.
    expect(el.querySelector('[data-testid="live-accounts"]')).toBeNull();
    stream.live.set(
      new Map([
        [
          'a1',
          {
            balance: 314,
            floating: -1.24,
            positions: [
              {
                id: 1,
                symbolId: 41,
                symbol: 'XAUUSD',
                side: 'buy' as const,
                lots: 0.01,
                pnl: 2.96,
              },
              { id: 2, symbolId: 9, symbol: 'NAS100', side: 'sell' as const, lots: 0.1, pnl: -4.2 },
            ],
            at: 1,
          },
        ],
      ]),
    );
    fixture.detectChanges();
    const card = el.querySelector('[data-testid="live-accounts"]')!;
    expect(card.querySelector('.big')!.textContent).toContain('$312.76');
    const rows = [...card.querySelectorAll('li')].map((li) => li.textContent!.replace(/\s+/g, ' '));
    expect(rows[0]).toContain('Cuenta 1');
    expect(rows[0]).toContain('2 posiciones');
    expect(rows[0]).toContain('-$1.24');
    expect(rows[1]).toContain('Cuenta 3');
    expect(rows[1]).toContain('Sin tiempo real');
    expect(rows[1]).toContain('Último registro');
  });

  it('lets the owner pick which accounts the live card shows and adds up', async () => {
    const linked = await links.sync();
    service.mine.mockResolvedValue([
      fundingAccount({ id: 'a1', name: 'Cuenta 1', broker: linked }),
      fundingAccount({ id: 'a2', name: 'Demo', broker: linked, inLiveTotal: false }),
    ]);
    const stream = fakeStream();
    const { el, fixture } = await render('/academy/funding', stream);
    // Hidden accounts are still followed, so the card can show them again.
    expect(stream.follow).toHaveBeenLastCalledWith(['a1', 'a2']);
    const live = (balance: number) => ({ balance, floating: 0, positions: [], at: 1 });
    stream.live.set(
      new Map([
        ['a1', live(300)],
        ['a2', live(50000)],
      ]),
    );
    fixture.detectChanges();
    const card = () => el.querySelector('[data-testid="live-accounts"]')!;
    expect(card().querySelectorAll('li')).toHaveLength(1);
    expect(card().querySelector('.big')!.textContent).toContain('$300.00');
    card().querySelector<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
    const boxes = card().querySelectorAll<HTMLInputElement>('app-goal-accounts-menu input');
    expect([...boxes].map((b) => b.checked)).toEqual([true, false]);
    boxes[0].checked = false;
    boxes[0].dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.setInLiveTotal).toHaveBeenCalledWith('a1', false);
    expect(card().querySelectorAll('li')).toHaveLength(0);
    expect(card().textContent).toContain('No elegiste ninguna cuenta');
    expect(card().querySelector('.big')!.textContent).toContain('$0.00');
  });

  it('saves the day of an account whose trade closes, waiting for the server gap', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const linked = { ...(await links.sync()), syncedAt: Date.now() - 60_000 };
      const account = fundingAccount({ id: 'a1', name: 'Cuenta 1', broker: linked });
      service.mine.mockResolvedValue([account]);
      service.get.mockResolvedValue({ ...account, name: 'Cuenta 1 al día' });
      links.sync.mockClear();
      const stream = fakeStream();
      const { el, fixture } = await render('/academy/funding', stream);
      stream.onClosed!('a1');
      await vi.advanceTimersByTimeAsync(0);
      // Synced a minute ago: it waits for the server's five minutes.
      expect(links.sync).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(4 * 60_000 + 1000);
      expect(links.sync).toHaveBeenCalledWith('a1');
      expect(service.get).toHaveBeenCalledWith(account.ownerId, 'a1');
      fixture.detectChanges();
      expect(el.querySelector('.account h3')?.textContent).toContain('Cuenta 1 al día');
    } finally {
      vi.useRealTimers();
    }
  });

  it('guides a new user to add their first account', async () => {
    const { el } = await render();
    expect(service.mine).toHaveBeenCalledWith('ana');
    expect(el.querySelector('h1')?.textContent).toContain('Fondeos');
    expect(el.textContent).toContain('Empieza con tu primera cuenta');
    expect(el.querySelectorAll('.steps li')).toHaveLength(3);
    const cta = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Agregar mi primera cuenta'),
    )!;
    cta.click();
    expect(el.querySelector('dialog')?.hasAttribute('open')).toBe(true);
    expect(el.querySelector('dialog h2')?.textContent).toContain('Nueva cuenta');
  });

  it("shows this month's goal across active accounts and a card per account", async () => {
    service.mine.mockResolvedValue([
      fundingAccount(),
      fundingAccount({ id: 'a2', name: 'Pepperstone', status: 'failed', days: {} }),
    ]);
    const { el } = await render();
    const band = el.querySelector('app-goal-band')!;
    // Goal 1,050 on 10,500; +400 so far: 38 %, 650 left over 20 trading days (from tomorrow).
    expect(band.textContent).toContain('38%');
    expect(band.textContent).toContain('$650.00');
    expect(band.textContent).toContain('$32.50');
    expect(band.textContent).toContain('1 cuenta activa');
    const cards = el.querySelectorAll('.account');
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain('FTMO 10K');
    expect(cards[0].textContent).toContain('$10,400.00');
    expect(cards[0].textContent).toContain('Hoy registrado');
    expect(cards[0].querySelector('a')?.getAttribute('href')).toBe('/academy/funding/ana/a1');
    expect(cards[1].textContent).toContain('Perdida');
    expect(cards[1].textContent).not.toContain('Registrar hoy');
  });

  it('sums only the accounts ticked in the goal menu and saves the pick', async () => {
    service.mine.mockResolvedValue([
      fundingAccount(),
      fundingAccount({
        id: 'demo',
        name: 'Demo 100K',
        firm: 'Pepperstone',
        size: 100000,
        days: {},
      }),
    ]);
    const { el, fixture } = await render();
    const band = () => el.querySelector('app-goal-band')!;
    expect(band().textContent).toContain('2 cuentas activas');
    expect(band().textContent).toContain('$110,400.00');

    band().querySelector<HTMLButtonElement>('app-goal-accounts-menu .trigger')!.click();
    fixture.detectChanges();
    const boxes = el.querySelectorAll<HTMLInputElement>('app-goal-accounts-menu input');
    expect(boxes).toHaveLength(2);
    expect([...boxes].every((b) => b.checked)).toBe(true);
    const demo = [...el.querySelectorAll('app-goal-accounts-menu label')].find((l) =>
      l.textContent?.includes('Demo 100K'),
    )!;
    const box = demo.querySelector('input')!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(service.setInMonthGoal).toHaveBeenCalledWith('demo', false);
    // Back to the FTMO account alone: its 10,400 balance and 650 left.
    expect(band().textContent).toContain('1 de 2 cuentas activas');
    expect(band().textContent).toContain('$10,400.00');
    expect(band().textContent).toContain('$650.00');
    expect(el.querySelectorAll('.account')).toHaveLength(2);
  });

  it('says so when no account counts and undoes a pick that fails to save', async () => {
    service.mine.mockResolvedValue([fundingAccount({ inMonthGoal: false })]);
    service.setInMonthGoal.mockRejectedValueOnce(new Error('offline'));
    const { el, fixture } = await render();
    expect(el.querySelector('app-goal-band')).toBeNull();
    expect(el.querySelector('.goal-none')?.textContent).toContain(
      'Ninguna cuenta suma a la meta del mes.',
    );
    el.querySelector<HTMLButtonElement>('.goal-none .trigger')!.click();
    fixture.detectChanges();
    const box = el.querySelector<HTMLInputElement>('app-goal-accounts-menu input')!;
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.setInMonthGoal).toHaveBeenCalledWith('a1', true);
    expect(el.querySelector('app-goal-band')).toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('No se pudo guardar');
  });

  it('moves a card with the arrow keys on its grip and saves the order', async () => {
    service.mine.mockResolvedValue([
      fundingAccount(),
      fundingAccount({ id: 'demo', name: 'Demo 100K', days: {} }),
    ]);
    const { el, fixture } = await render();
    const names = () => [...el.querySelectorAll('.account h3')].map((h) => h.textContent?.trim());
    expect(names()).toEqual(['FTMO 10K', 'Demo 100K']);
    const grip = el.querySelectorAll<HTMLButtonElement>('.account .grip')[1];
    expect(grip.getAttribute('aria-label')).toBe('Mover Demo 100K');
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(names()).toEqual(['Demo 100K', 'FTMO 10K']);
    expect(service.reorder.mock.calls[0]![0].map((a) => a.id)).toEqual(['demo', 'a1']);
  });

  it('puts the cards back when the new order cannot be saved', async () => {
    service.mine.mockResolvedValue([
      fundingAccount(),
      fundingAccount({ id: 'demo', name: 'Demo 100K', days: {} }),
    ]);
    service.reorder.mockRejectedValueOnce(new Error('offline'));
    const { el, fixture } = await render();
    el.querySelectorAll<HTMLButtonElement>('.account .grip')[0].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
    );
    await fixture.whenStable();
    fixture.detectChanges();
    expect([...el.querySelectorAll('.account h3')].map((h) => h.textContent?.trim())).toEqual([
      'FTMO 10K',
      'Demo 100K',
    ]);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('nuevo orden');
  });

  it('asks to log today when the day has no close yet', async () => {
    service.mine.mockResolvedValue([
      fundingAccount({ days: { '2026-12-01': { balance: 10200 } } }),
    ]);
    const { el } = await render();
    const log = el.querySelector<HTMLAnchorElement>('a.log')!;
    expect(log.textContent).toContain('Registrar hoy');
    expect(log.getAttribute('href')).toBe('/academy/funding/ana/a1#registrar');
  });

  it('celebrates a reached goal', async () => {
    service.mine.mockResolvedValue([fundingAccount({ monthlyGoalPct: 3 })]);
    const { el } = await render();
    expect(el.querySelector('app-goal-band')?.textContent).toContain('¡Meta del mes cumplida!');
  });

  it('opens a new account once it is created', async () => {
    service.mine.mockResolvedValue([fundingAccount()]);
    const { component } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    await (component as unknown as { created(id: string): Promise<void> }).created('a9');
    expect(navigate).toHaveBeenCalledWith(['/academy/funding', 'ana', 'a9']);
  });

  it('opens the new-account form on cTrader when back from authorizing it', async () => {
    links.linked.mockResolvedValue([
      { ctidTraderAccountId: 1002, isLive: true, traderLogin: 5550002, brokerName: 'Pepperstone' },
    ]);
    const { fixture } = await render('/academy/funding?new=ctrader');
    await fixture.whenStable();
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('app-account-form dialog') as HTMLElement;
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.textContent).toContain('Se toma de cTrader');
    expect(TestBed.inject(Router).url).toBe('/academy/funding');
  });

  it("opens the Fondeo linked to Operar's cTrader account, active first", async () => {
    const linked = {
      provider: 'ctrader' as const,
      ctidTraderAccountId: 1001,
      traderLogin: 5550001,
      isLive: false,
      brokerName: 'Pepperstone',
      zone: 'America/La_Paz',
      syncedAt: null,
      error: null,
    };
    service.mine.mockResolvedValue([
      fundingAccount({ id: 'old', status: 'failed', broker: linked }),
      fundingAccount({ id: 'live', broker: linked }),
      fundingAccount({ id: 'other' }),
    ]);
    await render('/academy/funding?ctid=1001');
    const router = TestBed.inject(Router);
    await vi.waitFor(() => expect(router.url).toBe('/academy/funding/ana/live'));
  });

  it('stays on the list when no Fondeo takes that cTrader account', async () => {
    service.mine.mockResolvedValue([fundingAccount()]);
    await render('/academy/funding?ctid=999');
    const router = TestBed.inject(Router);
    await vi.waitFor(() => expect(router.url).toBe('/academy/funding'));
  });

  it('goes to Operar in one tap for users who trade', async () => {
    auth.hasTrading.set(true);
    service.mine.mockResolvedValue([fundingAccount()]);
    const { el } = await render();
    const link = el.querySelector('[data-testid="funding-to-trade"]')!;
    expect(link.getAttribute('href')).toBe('/academy/trade');
    expect(link.textContent).toContain('Operar');
  });

  it('has no Operar button without trading', async () => {
    service.mine.mockResolvedValue([fundingAccount()]);
    const { el } = await render();
    expect(el.querySelector('[data-testid="funding-to-trade"]')).toBeNull();
  });

  it('never stays loading when there is no user to read for', async () => {
    auth.user.set(null);
    const { el } = await render();
    expect(el.textContent).not.toContain('Cargando tus cuentas');
    expect(el.textContent).toContain('No se pudieron cargar las cuentas');
  });

  it('shows an error with a retry when the accounts cannot be read', async () => {
    service.mine.mockRejectedValueOnce(new Error('offline'));
    const { el, fixture } = await render();
    expect(el.textContent).toContain('No se pudieron cargar las cuentas');
    service.mine.mockResolvedValue([fundingAccount()]);
    el.querySelector<HTMLButtonElement>('.message .link')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelectorAll('.account')).toHaveLength(1);
  });

  it('lists the accounts students share with trainers', async () => {
    auth.hasFunding.set(false);
    auth.isStaff.set(true);
    service.shared.mockResolvedValue([
      fundingAccount({ ownerId: 'leo', ownerName: 'Leo', sharedWith: ['me'] }),
    ]);
    const { el } = await render();
    expect(service.mine).not.toHaveBeenCalled();
    expect(el.querySelector('[role="tablist"]')).toBeNull();
    expect(el.textContent).toContain('Cuentas que los estudiantes comparten contigo.');
    const row = el.querySelector('table.students tbody tr')!;
    expect(row.textContent).toContain('Leo');
    expect(row.querySelector('a')?.getAttribute('href')).toBe('/academy/funding/leo/a1');
  });

  it('gives admins both tabs', async () => {
    auth.isStaff.set(true);
    auth.isAdmin.set(true);
    const { el, fixture } = await render();
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect([...tabs].map((t) => t.textContent?.trim())).toEqual([
      'Mis cuentas',
      'Compartidas conmigo',
    ]);
    expect(tabs[1].querySelector('svg')).not.toBeNull();
    tabs[1].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.shared).toHaveBeenCalledOnce();
    expect(el.textContent).toContain('Cuentas que los estudiantes comparten contigo.');
    expect(el.textContent).toContain('Ningún estudiante compartió una cuenta todavía.');
  });

  it("opens the students' tab from the admin page's card", async () => {
    auth.isStaff.set(true);
    auth.isAdmin.set(true);
    const { el } = await render('/academy/funding?tab=students');
    const tabs = el.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(service.shared).toHaveBeenCalledOnce();
    expect(el.textContent).toContain('Ningún estudiante compartió una cuenta todavía.');
    expect(el.querySelector('a.back')?.getAttribute('href')).toBe('/admin');
  });

  it('ignores the students tab for users who are not staff', async () => {
    const { el } = await render('/academy/funding?tab=students');
    expect(service.shared).not.toHaveBeenCalled();
    expect(service.mine).toHaveBeenCalledWith('ana');
    expect(el.querySelector('a.back')?.getAttribute('href')).toBe('/tools');
  });

  it('opens the export dialog with your accounts', async () => {
    service.mine.mockResolvedValue([fundingAccount()]);
    const { el, fixture } = await render();
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Exportar')!.click();
    fixture.detectChanges();
    expect(el.querySelector('app-export-dialog dialog')?.hasAttribute('open')).toBe(true);
    expect(el.querySelector('app-export-dialog h2')?.textContent).toContain('Exportar fondeos');
  });

  it('picks the worse of the two risk meters', () => {
    const s = summarize(
      fundingAccount({ days: { '2026-12-03': { balance: 9600 } } }),
      '2026-12-03',
    );
    expect(worstLevel(s)).toBe('danger');
    expect(
      worstLevel(
        summarize(fundingAccount({ dailyLossPct: null, maxDrawdownPct: null }), '2026-12-03'),
      ),
    ).toBeNull();
  });
});
