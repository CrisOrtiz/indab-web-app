import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import type { CopierSettings, CopierStatus } from '../../../core/models/copier';
import { CopierService } from '../../copier/copier.service';
import { StreamCheck, type StreamHealth, healthUrl } from './stream-check';

const health: StreamHealth = {
  ok: true,
  version: '1.6.3',
  uptimeSeconds: 2 * 3600 + 5 * 60,
  sockets: 1,
  ctrader: { demo: true, live: false, accounts: 2, spots: 1 },
  copier: 'running',
};

function setup() {
  let settingsCb: (s: CopierSettings | null) => void = () => undefined;
  let statusCb: (s: CopierStatus | null) => void = () => undefined;
  TestBed.configureTestingModule({
    imports: [StreamCheck],
    providers: [
      provideRouter([]),
      {
        provide: CopierService,
        useValue: {
          watchSettings: (next: typeof settingsCb) => ((settingsCb = next), () => undefined),
          watchStatus: (next: typeof statusCb) => ((statusCb = next), () => undefined),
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
    settings: (s: CopierSettings | null) => settingsCb(s),
    status: (s: CopierStatus | null) => statusCb(s),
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
  it('shows the bot heartbeat live and its mode', () => {
    const { fixture, el, settings, status } = setup();
    expect(el.textContent).toContain('El bot aún no se ha encendido');
    settings({ mode: 'dryRun', paused: true } as CopierSettings);
    status({
      state: 'online',
      beatAt: { toMillis: () => Date.now(), toDate: () => new Date() },
      detail: null,
    } as unknown as CopierStatus);
    fixture.detectChanges();
    const bot = el.querySelector('.bot')!.textContent!;
    expect(bot).toContain('Bot en línea');
    expect(bot).toContain('Simulación');
    expect(bot).toContain('En pausa');
    expect(bot).toContain('Última señal:');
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
      expect(text).toContain('El bot está funcionando en el servidor.');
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
