import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { Funding, worstLevel } from './funding';
import { summarize } from './funding-metrics';
import { FundingService } from './funding.service';
import { BrokerLinkService } from './broker-link.service';
import { fakeBrokerLinkService, fakeFundingService, fundingAccount } from './testing';

describe('Funding page', () => {
  let service: ReturnType<typeof fakeFundingService>;
  let links: ReturnType<typeof fakeBrokerLinkService>;
  const auth = {
    user: signal({ uid: 'ana', email: 'ana@indab.test' }),
    profile: signal({ displayName: 'Ana Pérez' }),
    hasFunding: signal(true),
    isStaff: signal(false),
    isAdmin: signal(false),
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T15:00:00Z'));
    service = fakeFundingService();
    links = fakeBrokerLinkService();
    auth.hasFunding.set(true);
    auth.isStaff.set(false);
    auth.isAdmin.set(false);
  });

  afterEach(() => vi.useRealTimers());

  const render = async (url = '/academy/funding') => {
    TestBed.configureTestingModule({
      imports: [Funding],
      providers: [
        provideRouter([{ path: '**', component: Funding }]),
        { provide: AuthService, useValue: auth },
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
