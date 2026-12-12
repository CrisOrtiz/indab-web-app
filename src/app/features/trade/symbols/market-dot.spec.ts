import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { TradeMarketStatus } from '../../../core/models/broker-trading';
import { MarketDot } from './market-dot';

const at = (d: number, h: number, m = 0) => Date.UTC(2026, 11, d, h, m);

@Component({
  imports: [MarketDot],
  template: `<app-market-dot [status]="status()" [now]="now()" [seenAt]="seenAt()" />
    <button id="away" type="button">Fuera</button>`,
})
class Host {
  readonly status = signal<TradeMarketStatus | null>(null);
  readonly now = signal(at(12, 20));
  readonly seenAt = signal<number | null>(null);
}

async function render(status: TradeMarketStatus | null) {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.status.set(status);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, tip: el.querySelector<HTMLElement>('[data-testid="market-tip"]')! };
}

// Saturday 20:00 UTC: gold closed since Friday 22:00, open again Sunday 23:00.
const closed: TradeMarketStatus = {
  state: 'closed',
  changeAt: at(13, 23),
  holiday: false,
  sessions: [
    [at(11, 0), at(11, 22)],
    [at(13, 23), at(14, 22)],
  ],
};

describe('MarketDot', () => {
  it('explains a closed market like TradingView: when it opens, today’s bar, the zone', async () => {
    const { el, tip } = await render(closed);
    expect(el.querySelector('.label')!.textContent).toContain('Mercado cerrado');
    expect(tip.querySelector('.tip-head')!.textContent).toContain('Mercado cerrado');
    expect(tip.querySelector('.tip-text')!.textContent).toBe(
      'Este mercado está cerrado. Abre en 1 día y 3 horas.',
    );
    expect(tip.querySelector('.weekday')!.textContent).toBe('SÁB');
    // Saturday has no session; the mark sits at 20:00.
    expect(tip.querySelectorAll('.session')).toHaveLength(0);
    expect(tip.querySelector<HTMLElement>('.now')!.style.left).toBe('83.33%');
    expect(tip.querySelector('.zone')!.textContent).toBe('Zona horaria: UTC');
    expect(tip.querySelector('.offline')).toBeNull();
  });

  it('draws the open hours of the day', async () => {
    const { fixture, tip } = await render({ ...closed, state: 'open', changeAt: at(11, 22) });
    fixture.componentInstance.now.set(at(11, 12));
    fixture.detectChanges();
    expect(tip.querySelector('.tip-text')!.textContent).toBe(
      'Este mercado está abierto. Cierra en 10 horas.',
    );
    expect(tip.querySelector('.weekday')!.textContent).toBe('VIE');
    const session = tip.querySelector<HTMLElement>('.session')!;
    expect(session.style.left).toBe('0%');
    expect(session.style.width).toBe('91.67%');
  });

  it('opens on tap and closes outside or with Escape', async () => {
    const { fixture, el, tip } = await render(closed);
    const trigger = el.querySelector<HTMLButtonElement>('.trigger')!;
    expect(trigger.getAttribute('aria-describedby')).toBe(tip.id);
    trigger.click();
    fixture.detectChanges();
    expect(tip.classList).toContain('open');
    el.querySelector<HTMLButtonElement>('#away')!.click();
    fixture.detectChanges();
    expect(tip.classList).not.toContain('open');

    trigger.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(tip.classList).not.toContain('open');
  });

  it('says what it shows is from before the connection was lost', async () => {
    const { fixture, tip } = await render(closed);
    fixture.componentInstance.seenAt.set(at(12, 15, 40));
    fixture.detectChanges();
    expect(tip.querySelector('.offline')!.textContent).toBe(
      'Sin conexión con cTrader. Ves lo último que se cargó, a las 15:40.',
    );
  });

  it('has no bar when cTrader gave no schedule', async () => {
    const { tip } = await render(null);
    expect(tip.querySelector('.tip-text')!.textContent).toBe(
      'cTrader no informó el horario de este símbolo.',
    );
    expect(tip.querySelector('[data-testid="market-day"]')).toBeNull();
  });
});
