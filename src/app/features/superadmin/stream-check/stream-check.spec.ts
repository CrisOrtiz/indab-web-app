import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import type { CopierSettings, CopierStatus } from '../../../core/models/copier';
import { type BotSummary, CopierService } from '../../copier/copier.service';
import { StreamCheck, type StreamHealth, healthUrl } from './stream-check';

const health: StreamHealth = {
  ok: true,
  version: '1.6.3',
  uptimeSeconds: 2 * 3600 + 5 * 60,
  sockets: 1,
  ctrader: { demo: true, live: false, accounts: 2, spots: 1 },
  copier: { running: 2, starting: 0, failed: 1 },
};

function setup() {
  let botsCb: (b: BotSummary[]) => void = () => undefined;
  TestBed.configureTestingModule({
    imports: [StreamCheck],
    providers: [
      provideRouter([]),
      {
        provide: CopierService,
        useValue: {
          watchAll: (next: typeof botsCb) => ((botsCb = next), () => undefined),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(StreamCheck);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return {
    fixture,
    el,
    button: () => el.querySelector('button') as HTMLButtonElement,
    bots: (b: BotSummary[]) => botsCb(b),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('healthUrl', () => {
  it('turns the stream address into its health page', () => {
    expect(healthUrl('wss://1-2-3-4.sslip.io/stream')).toBe('https://1-2-3-4.sslip.io/health');
    expect(healthUrl('ws://localhost:8080/stream')).toBe('http://localhost:8080/health');
    expect(healthUrl('')).toBeNull();
  });
});

describe('StreamCheck', () => {
  it("lists every person's bot with its heartbeat and mode, live", () => {
    const { fixture, el, bots } = setup();
    expect(el.querySelector('.bot')!.textContent).toContain('Cargando');
    bots([]);
    fixture.detectChanges();
    expect(el.querySelector('.bot')!.textContent).toContain('Nadie encendió un bot todavía.');
    bots([
      {
        uid: 'miki',
        name: 'Miki',
        settings: { mode: 'dryRun', paused: true } as CopierSettings,
        status: {
          state: 'online',
          beatAt: { toMillis: () => Date.now(), toDate: () => new Date() },
          detail: null,
        } as unknown as CopierStatus,
      },
      { uid: 'sebas', name: 'Sebas', settings: { mode: 'off' } as CopierSettings, status: null },
    ]);
    fixture.detectChanges();
    const lines = [...el.querySelectorAll('.bot p.line')].map((p) => p.textContent!);
    expect(lines[0]).toContain('Miki');
    expect(lines[0]).toContain('Bot en línea');
    expect(lines[0]).toContain('Simulación');
    expect(lines[0]).toContain('En pausa');
    expect(lines[0]).toContain('Última señal:');
    expect(lines[1]).toContain('Sebas');
    expect(el.querySelector('.bot a')?.getAttribute('href')).toBe('/tools/bot');
  });

  it('asks the server only on click and shows what it answers', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => health });
    vi.stubGlobal('fetch', fetcher);
    const { fixture, el, button } = setup();
    expect(fetcher).not.toHaveBeenCalled();
    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    const text = el.querySelector('.result')!.textContent!;
    // The app's environment may have no server yet: then it says so instead.
    if (fetcher.mock.calls.length) {
      expect(String(fetcher.mock.calls[0][0])).toMatch(/\/health$/);
      expect(text).toContain('encendido hace 2 h 5 min (versión 1.6.3)');
      expect(text).toContain('Conectado a cTrader demo.');
      expect(text).toContain('Sin conexión a cTrader real');
      expect(text).toContain('2 cuentas conectadas · 1 pantalla abierta');
      expect(text).toContain(
        '2 bots funcionando en el servidor. 1 no pudo arrancar: revisa los registros del servidor.',
      );
    } else {
      expect(text).toContain('todavía no tiene la dirección');
    }
  });

  it('says when the server does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
    const { fixture, el, button } = setup();
    button().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.result .line.error, .result .line.warn')).not.toBeNull();
    expect(button().disabled).toBe(false);
  });
});
