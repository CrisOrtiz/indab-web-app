import { TestBed } from '@angular/core/testing';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import type { Candle } from '../../core/models/practice';
import { ChartAi } from './chart-ai';

const bar = (i: number): Candle => ({
  time: i * 60,
  open: 100 + i,
  high: 102 + i,
  low: 99 + i,
  close: 101 + i,
  volume: i,
});

async function setup(call = vi.fn(), count = 400, range: [number, number] = [350, 359]) {
  TestBed.configureTestingModule({
    imports: [ChartAi],
    providers: [{ provide: CLOUD_FUNCTIONS, useValue: { call } }],
  });
  const fixture = TestBed.createComponent(ChartAi);
  fixture.componentRef.setInput(
    'candles',
    Array.from({ length: count }, (_, i) => bar(i)),
  );
  fixture.componentRef.setInput('from', range[0] * 60);
  fixture.componentRef.setInput('to', range[1] * 60);
  fixture.componentRef.setInput('symbol', 'XAUUSD');
  fixture.componentRef.setInput('barSeconds', 60);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  return { fixture, el, button, call };
}

describe('ChartAi', () => {
  it('asks about the range with 300 bars before it, and shows the answer', async () => {
    const call = vi.fn().mockResolvedValue({
      text: 'Subió **fuerte**.\n- RSI alto',
      provider: 'gemini',
      remaining: 19,
      limit: 20,
    });
    const { fixture, el, button } = await setup(call);
    expect(el.textContent).toContain('10 velas');

    button('Explicar este movimiento de precio').click();
    await fixture.whenStable();
    expect(call).toHaveBeenCalledTimes(1);
    const [name, req] = call.mock.calls[0];
    expect(name).toBe('chartAsk');
    expect(req).toMatchObject({
      action: 'explain',
      symbol: 'XAUUSD',
      lang: 'es',
      from: 21000,
      to: 21540,
    });
    expect(req.question).toBeUndefined();
    expect(req.bars).toHaveLength(310);
    expect(req.bars[0]).toEqual([50 * 60, 150, 152, 149, 151, 50]);
    expect(el.querySelector('[data-testid="chart-ai-answer"] .bold')!.textContent).toBe('fuerte');
    expect(el.querySelector('[data-testid="chart-ai-answer"] li')!.textContent).toBe('RSI alto');
    expect(el.textContent).toContain('Te quedan 19 de 20 preguntas hoy.');
  });

  it('sends its own question', async () => {
    const call = vi.fn().mockResolvedValue({ text: 'Ok', provider: 'x', remaining: 5, limit: 20 });
    const { fixture, el } = await setup(call);
    const input = el.querySelector<HTMLInputElement>('input')!;
    input.value = '¿Por qué cayó?';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(call.mock.calls[0][1]).toMatchObject({ action: 'question', question: '¿Por qué cayó?' });
    expect(el.querySelector('.ai-asked')!.textContent).toContain('¿Por qué cayó?');
  });

  it('says when the daily limit is reached or the AI is busy', async () => {
    const call = vi.fn().mockRejectedValue({ code: 'functions/resource-exhausted' });
    const { fixture, el, button } = await setup(call);
    button('Analizar los técnicos de esta zona').click();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('límite de preguntas de hoy');

    call.mockRejectedValue({ code: 'functions/unavailable' });
    button('Buscar eventos detrás de este movimiento').click();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('ocupada');
  });

  it('refuses ranges too long without calling', async () => {
    const { fixture, el, button, call } = await setup(vi.fn(), 700, [0, 650]);
    button('Explicar este movimiento de precio').click();
    await fixture.whenStable();
    expect(call).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('hasta 600 velas');
  });
});
