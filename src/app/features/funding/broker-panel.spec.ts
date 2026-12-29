import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { FundingAccount } from '../../core/models/funding';
import { BROKER_RETURN_KEY, BrokerLinkService } from './broker-link.service';
import { BrokerPanel, brokerLabel } from './broker-panel';
import { fakeBrokerLinkService, fundingAccount } from './testing';

describe('BrokerPanel', () => {
  let links: ReturnType<typeof fakeBrokerLinkService>;
  const assign = vi.fn();

  beforeEach(() => {
    links = fakeBrokerLinkService();
    assign.mockReset();
    sessionStorage.clear();
  });

  const render = async (account: FundingAccount = fundingAccount(), admin = true) => {
    TestBed.configureTestingModule({
      imports: [BrokerPanel],
      providers: [
        {
          provide: AuthService,
          useValue: { user: signal({ uid: 'ana' }), isAdmin: signal(admin) },
        },
        { provide: BrokerLinkService, useValue: links },
      ],
    });
    const fixture = TestBed.createComponent(BrokerPanel);
    vi.spyOn(fixture.componentInstance, 'location').mockReturnValue({
      origin: 'https://indab-academy.web.app',
      pathname: '/academy/funding/ana/a1',
      assign,
    });
    fixture.componentRef.setInput('account', account);
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, changed };
  };

  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;

  /** Answers the app's confirmation dialog with the button that has `text`. */
  const answer = async (fixture: { detectChanges(): void }, el: HTMLElement, text: string) => {
    fixture.detectChanges();
    const dialog = el.querySelector('app-confirm-dialog dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    const found = [...dialog.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(text),
    )!;
    found.click();
    await Promise.resolve();
    return dialog;
  };

  it('labels a cTrader account', () => {
    expect(
      brokerLabel(
        { brokerName: 'Pepperstone', traderLogin: 5550001, ctidTraderAccountId: 1, isLive: true },
        'Real',
        'Demo',
      ),
    ).toBe('Pepperstone #5550001 · Real');
  });

  it('sends the user to cTrader to connect, remembering the account', async () => {
    const { fixture, el } = await render();
    expect(el.textContent).toContain('solo lectura');
    expect(el.querySelector('h2')?.textContent).toBe('Conexión con cTrader');
    expect(button(el, 'Conectar con cTrader').querySelector('img')?.getAttribute('src')).toBe(
      '/brokers/ctrader.png',
    );
    expect(el.querySelector('app-info-tip')?.textContent).toContain('Cualquier broker');
    button(el, 'Conectar con cTrader').click();
    await fixture.whenStable();
    expect(links.start).toHaveBeenCalledWith(
      'https://indab-academy.web.app/academy/funding/broker',
    );
    expect(sessionStorage.getItem(BROKER_RETURN_KEY)).toBe('/academy/funding/ana/a1');
    expect(assign).toHaveBeenCalledWith(expect.stringContaining('id.ctrader.com'));
  });

  it('connects one of the linked cTrader accounts', async () => {
    links.linked.mockResolvedValue([
      { ctidTraderAccountId: 1001, isLive: false, traderLogin: 5550001, brokerName: 'Pepperstone' },
      { ctidTraderAccountId: 1002, isLive: true, traderLogin: 5550002, brokerName: 'Pepperstone' },
    ]);
    const { fixture, el, changed } = await render();
    const select = el.querySelector('select')!;
    expect(select.options.length).toBe(2);
    select.value = '1002';
    select.dispatchEvent(new Event('change'));
    // The days typed by hand are replaced, so it asks first.
    button(el, 'Conectar esta cuenta').click();
    const dialog = await answer(fixture, el, 'Cancelar');
    expect(dialog.textContent).toContain('se reemplazan por los de cTrader');
    await fixture.whenStable();
    expect(links.attach).not.toHaveBeenCalled();
    button(el, 'Conectar esta cuenta').click();
    await answer(fixture, el, 'Conectar y reemplazar');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(links.attach).toHaveBeenCalledWith('a1', 1002, expect.any(String));
    expect(changed).toHaveBeenCalled();
    expect(el.textContent).toContain('Conectada a Pepperstone #5550001 · Demo');
  });

  it('hides demo accounts from users who are not admins', async () => {
    links.linked.mockResolvedValue([
      { ctidTraderAccountId: 1001, isLive: false, traderLogin: 5550001, brokerName: 'Pepperstone' },
      { ctidTraderAccountId: 1002, isLive: true, traderLogin: 5550002, brokerName: 'Pepperstone' },
    ]);
    const { el } = await render(fundingAccount(), false);
    const options = [...el.querySelectorAll('option')].map((o) => o.textContent?.trim());
    expect(options).toEqual(['Pepperstone #5550002 · Real']);
    expect(el.textContent).toContain('solo las pueden conectar los administradores');
  });

  it('says only admins connect demo accounts when that is all there is', async () => {
    links.linked.mockResolvedValue([
      { ctidTraderAccountId: 1001, isLive: false, traderLogin: 5550001, brokerName: 'Pepperstone' },
    ]);
    const { el } = await render(fundingAccount(), false);
    expect(el.querySelector('select')).toBeNull();
    expect(el.textContent).toContain('solo las pueden conectar los administradores');
    expect(el.textContent).not.toContain('no tiene cuentas para conectar');
    expect(
      button(el, 'Usar otro usuario de cTrader') ?? button(el, 'Conectar con cTrader'),
    ).toBeTruthy();
  });

  it('syncs, says all is synced when it is too soon and disconnects', async () => {
    const broker = await links.sync();
    const { fixture, el, changed } = await render(fundingAccount({ broker }));
    expect(el.textContent).toContain('Última sincronización');
    button(el, 'Sincronizar ahora').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(links.sync).toHaveBeenLastCalledWith('a1');
    expect(changed).toHaveBeenCalledTimes(1);

    links.sync.mockRejectedValueOnce({ code: 'functions/resource-exhausted' });
    button(el, 'Sincronizar ahora').click();
    await fixture.whenStable();
    fixture.detectChanges();
    // Synced a moment ago: a snackbar says all is synced, not an error.
    expect(el.querySelector('app-snackbar')?.textContent).toContain('Todo está sincronizado.');
    expect(el.textContent).not.toContain('Sincronizaste hace un momento');

    button(el, 'Desconectar').click();
    const dialog = await answer(fixture, el, 'Desconectar');
    expect(dialog.textContent).toContain('¿Desconectar esta cuenta de cTrader?');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(links.detach).toHaveBeenCalledWith('a1');
    expect(el.textContent).toContain('Conectar con cTrader');
  });

  it('shows the last cTrader error and lets the user remove access', async () => {
    const broker = { ...(await links.sync()), error: 'CH_ACCESS_TOKEN_INVALID: expired' };
    const { fixture, el } = await render(fundingAccount({ broker }));
    // An old stored error with cTrader's text shows only plain words.
    expect(el.textContent).toContain('INDAB ya no tiene acceso a esta cuenta');
    expect(el.textContent).not.toContain('CH_ACCESS_TOKEN_INVALID');
    button(el, 'Quitar el acceso').click();
    await answer(fixture, el, 'Quitar acceso');
    await fixture.whenStable();
    expect(links.unlink).toHaveBeenCalled();
  });

  it('shows a failed sync once, in words, on the account (never cTrader codes)', async () => {
    const broker = { ...(await links.sync()), error: 'CANT_ROUTE_REQUEST: Cannot route request' };
    const { fixture, el } = await render(fundingAccount({ broker }));
    expect(el.textContent).toContain('cTrader o tu bróker no están respondiendo');
    expect(el.textContent).not.toContain('CANT_ROUTE_REQUEST');

    links.sync.mockRejectedValueOnce({ code: 'functions/unavailable', message: 'failed' });
    button(el, 'Sincronizar ahora').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('La última sincronización falló');
    expect(el.textContent).not.toContain('cTrader no respondió');
  });
});
