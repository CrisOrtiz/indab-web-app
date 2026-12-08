import { TestBed } from '@angular/core/testing';
import { BrokerLinkService } from './broker-link.service';
import { DeleteAccountDialog, deleteImpact, sameName } from './delete-account-dialog';
import { FundingService } from './funding.service';
import { fakeBrokerLinkService, fakeFundingService, fundingAccount } from './testing';

describe('DeleteAccountDialog', () => {
  let service: ReturnType<typeof fakeFundingService>;
  let links: ReturnType<typeof fakeBrokerLinkService>;

  const render = () => {
    service = fakeFundingService();
    links = fakeBrokerLinkService();
    TestBed.configureTestingModule({
      imports: [DeleteAccountDialog],
      providers: [
        { provide: FundingService, useValue: service },
        { provide: BrokerLinkService, useValue: links },
      ],
    });
    const fixture = TestBed.createComponent(DeleteAccountDialog);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const type = (text: string) => {
      const input = el.querySelector<HTMLInputElement>('input[name="confirmName"]')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const button = () => el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    return { fixture, el, type, button };
  };

  it('matches the name ignoring case and extra spaces, never when empty', () => {
    expect(sameName('  ftmo   10k ', 'FTMO 10K')).toBe(true);
    expect(sameName('FTMO 10', 'FTMO 10K')).toBe(false);
    expect(sameName('', '')).toBe(false);
  });

  it('counts what the account loses', () => {
    const impact = deleteImpact(
      fundingAccount({
        days: {
          '2026-12-01': { balance: 1, moves: [{ type: 'payout', amount: 5, sourceId: 's1' }] },
          '2026-12-02': { balance: 2 },
        },
        sources: [{ id: 's1', name: 'Luis', amount: 1000, mode: 'fixed', pct: 3 }],
        sharedWith: ['m1'],
        sharedNames: { m1: 'Mario' },
      }),
    );
    expect(impact).toMatchObject({ days: 2, moves: 1, investors: 1, broker: null });
    expect(impact.sharedWith).toEqual(['Mario']);
  });

  it('names the account, lists the loss and needs the name typed before deleting', async () => {
    const { fixture, el, type, button } = render();
    const deleted = vi.fn();
    fixture.componentInstance.deleted.subscribe(deleted);
    fixture.componentInstance.open(
      fundingAccount({ sharedWith: ['m1'], sharedNames: { m1: 'Mario' } }),
    );
    fixture.detectChanges();
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(true);
    expect(el.querySelector('.name')!.textContent).toContain('FTMO 10K');
    const items = [...el.querySelectorAll('.warning li')].map((li) => li.textContent?.trim());
    expect(items).toEqual(['4 días registrados', 'Dejarán de verla: Mario']);

    expect(button().disabled).toBe(true);
    type('FTMO');
    expect(button().disabled).toBe(true);
    button().click();
    expect(service.remove).not.toHaveBeenCalled();

    type('ftmo 10k');
    expect(button().disabled).toBe(false);
    button().click();
    await fixture.whenStable();
    expect(service.remove).toHaveBeenCalledWith('a1');
    expect(links.detach).not.toHaveBeenCalled();
    expect(deleted).toHaveBeenCalled();
  });

  it('detaches cTrader first and clears the typed name on reopen', async () => {
    const { fixture, el, type, button } = render();
    const account = fundingAccount({
      broker: {
        provider: 'ctrader',
        ctidTraderAccountId: 1,
        traderLogin: 2,
        isLive: true,
        brokerName: 'Pepperstone',
        zone: 'America/La_Paz',
        syncedAt: null,
        error: null,
      },
    });
    fixture.componentInstance.open(account);
    fixture.detectChanges();
    expect(el.querySelector('.warning')!.textContent).toContain('cTrader (Pepperstone)');
    type('FTMO 10K');
    button().click();
    await fixture.whenStable();
    expect(links.detach).toHaveBeenCalledWith('a1');
    expect(service.remove).toHaveBeenCalledWith('a1');

    fixture.componentInstance.open(account);
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[name="confirmName"]')!.value).toBe('');
    expect(button().disabled).toBe(true);
  });

  it('stays open with an error when deleting fails', async () => {
    const { fixture, el, type, button } = render();
    service.remove.mockRejectedValueOnce(new Error('nope'));
    fixture.componentInstance.open(fundingAccount());
    fixture.detectChanges();
    type('FTMO 10K');
    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('No se pudo eliminar');
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(true);
  });
});
