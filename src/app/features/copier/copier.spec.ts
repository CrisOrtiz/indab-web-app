import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import type {
  CopierLogEntry,
  CopierSettings,
  CopierStatus,
  CopyAccount,
} from '../../core/models/copier';
import { engineState, parseSymbolMap, symbolMapText } from '../../core/models/copier';
import { TradeService } from '../trade/trade.service';
import { Copier } from './copier';
import { CopierService } from './copier.service';

const ts = (ms: number) => ({ toMillis: () => ms }) as never;

describe('copier helpers', () => {
  it('tells online, down, stopped and never-started apart', () => {
    const now = 1_000_000;
    expect(engineState(null, now)).toBe('never');
    expect(engineState({ state: 'online', beatAt: ts(now - 30_000), detail: null }, now)).toBe(
      'online',
    );
    expect(engineState({ state: 'online', beatAt: ts(now - 180_000), detail: null }, now)).toBe(
      'down',
    );
    expect(engineState({ state: 'stopped', beatAt: ts(now), detail: null }, now)).toBe('stopped');
  });

  it('reads symbol names one per line and writes them back', () => {
    const map = parseSymbolMap('xauusd = GOLD\nbad line\nNAS100=US100.r\n');
    expect(map).toEqual({ XAUUSD: 'GOLD', NAS100: 'US100.r' });
    expect(symbolMapText(map)).toBe('XAUUSD = GOLD\nNAS100 = US100.r');
  });
});

describe('Copier page', () => {
  let settingsCb: (s: CopierSettings | null) => void;
  let statusCb: (s: CopierStatus | null) => void;
  let accountsCb: (a: CopyAccount[]) => void;
  let service: Record<string, ReturnType<typeof vi.fn>>;
  const log: CopierLogEntry[] = [
    {
      id: 'l1',
      at: Date.UTC(2026, 11, 29, 15),
      action: 'open',
      outcome: 'skipped',
      masterPositionId: 7,
      accountId: 2002,
      symbol: 'XAUUSD',
      side: 'buy',
      volume: null,
      lotSize: null,
      price: null,
      priceGap: null,
      latencyMs: null,
      reason: 'rulesNotChecked',
      detail: null,
    },
  ];

  const render = async () => {
    service = {
      watchSettings: vi.fn((next) => ((settingsCb = next), () => undefined)),
      watchStatus: vi.fn((next) => ((statusCb = next), () => undefined)),
      watchAccounts: vi.fn((next) => ((accountsCb = next), () => undefined)),
      saveSettings: vi.fn(async () => undefined),
      saveAccount: vi.fn(async () => undefined),
      removeAccount: vi.fn(async () => undefined),
      command: vi.fn(async () => undefined),
      logPage: vi.fn(async () => ({ items: log, last: undefined, hasMore: false })),
    };
    TestBed.configureTestingModule({
      imports: [Copier],
      providers: [
        provideRouter([]),
        { provide: CopierService, useValue: service },
        {
          provide: TradeService,
          useValue: {
            accounts: vi.fn(async () => [
              {
                ctidTraderAccountId: 1001,
                isLive: false,
                traderLogin: 555,
                brokerName: 'Pepperstone',
                tradable: true,
              },
              {
                ctidTraderAccountId: 2002,
                isLive: false,
                traderLogin: 777,
                brokerName: 'Pepperstone',
                tradable: true,
              },
            ]),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(Copier);
    await fixture.whenStable();
    settingsCb(null);
    statusCb(null);
    accountsCb([]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  const button = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

  it('shows that the server has not started yet, and the log with plain reasons', async () => {
    const { el } = await render();
    expect(el.querySelector('h1')?.textContent).toBe('INDAB Bot');
    expect(el.querySelector('[data-testid="copier-status"] h2')?.textContent).toContain(
      'El bot aún no se ha encendido',
    );
    expect(el.querySelector('[data-testid="copier-log"]')?.textContent).toContain(
      'Falta revisar las reglas de la firma.',
    );
  });

  it('asks for the master before turning the bot on, then saves a simulation', async () => {
    const { fixture, el } = await render();
    el.querySelector<HTMLInputElement>('input[name="mode"][value="dryRun"]')!.click();
    fixture.detectChanges();
    button(el, 'Guardar configuración').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Elige la cuenta maestra antes de encender el bot.');
    expect(service['saveSettings']).not.toHaveBeenCalled();

    const select = el.querySelector<HTMLSelectElement>('[data-testid="copier-master"]')!;
    select.value = '1001';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    button(el, 'Guardar configuración').click();
    await fixture.whenStable();
    expect(service['saveSettings']).toHaveBeenCalledWith({
      mode: 'dryRun',
      paused: false,
      masterAccountId: 1001,
      stops: 'distance',
      maxEntryDelaySec: 10,
    });
  });

  it('adds a copy account, starting off, and only activates it once the firm rules are checked', async () => {
    const { fixture, el } = await render();
    settingsCb({
      mode: 'dryRun',
      paused: false,
      masterAccountId: 1001,
      ownerUid: 'cris',
      stops: 'distance',
      maxEntryDelaySec: 30,
    });
    fixture.detectChanges();
    const add = el.querySelector<HTMLSelectElement>('[data-testid="copier-add"]')!;
    // The master is not offered as a copy.
    expect([...add.options].map((o) => o.value)).toEqual(['', '2002']);
    add.value = '2002';
    add.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const editor = el.querySelector('[data-testid="copier-editor"]')!;
    const checks = editor.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    checks[1].click(); // "Copiar en esta cuenta" without the rules check
    fixture.detectChanges();
    expect(editor.textContent).toContain('primero confirma que las reglas de la firma');
    expect(button(el, 'Guardar cuenta').disabled).toBe(true);
    checks[0].click();
    fixture.detectChanges();
    button(el, 'Guardar cuenta').click();
    await fixture.whenStable();
    expect(service['saveAccount']).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 2002, active: true, rule: { kind: 'balance' } }),
      { checkRules: true, clearRules: false },
    );
  });
});
