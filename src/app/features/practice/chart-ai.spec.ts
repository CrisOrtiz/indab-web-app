import { TestBed } from '@angular/core/testing';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import type { Candle } from '../../core/models/practice';
import { ChartAi } from './chart-ai';
import { ChartAiHistoryService, type AiHistoryEntry } from './chart-ai-history.service';
import { NO_PARTS, type StrategySource } from '../../core/models/strategy';
import { StrategyService } from '../strategy/strategy.service';
import { INDICATORS, readConfig } from './indicators';

const entry = (over: Partial<AiHistoryEntry> = {}): AiHistoryEntry => ({
  id: 'q1',
  symbol: 'XAUUSD',
  barSeconds: 900,
  from: Date.UTC(2026, 11, 9, 18) / 1000,
  to: Date.UTC(2026, 11, 10, 22, 15) / 1000,
  bars: 113,
  action: 'question',
  question: '¿Por qué subió aquí?',
  text: 'El precio subió **0.70%**.',
  askedAt: Date.now(),
  ...NO_PARTS,
  ...over,
});

const bar = (i: number): Candle => ({
  time: i * 60,
  open: 100 + i,
  high: 102 + i,
  low: 99 + i,
  close: 101 + i,
  volume: i,
});

async function setup(
  call = vi.fn(),
  count = 400,
  range: [number, number] | null = [350, 359],
  history = { list: vi.fn(async () => [] as AiHistoryEntry[]), remove: vi.fn(async () => {}) },
  sources: Partial<StrategySource>[] = [],
) {
  const strategy = {
    list: vi.fn(async (official?: boolean) => (official ? [] : sources)),
    useOfficial: vi.fn(async () => true),
  };
  TestBed.configureTestingModule({
    imports: [ChartAi],
    providers: [
      { provide: CLOUD_FUNCTIONS, useValue: { call } },
      { provide: ChartAiHistoryService, useValue: history },
      { provide: StrategyService, useValue: strategy },
    ],
  });
  const fixture = TestBed.createComponent(ChartAi);
  fixture.componentRef.setInput(
    'candles',
    Array.from({ length: count }, (_, i) => bar(i)),
  );
  if (range) {
    fixture.componentRef.setInput('from', range[0] * 60);
    fixture.componentRef.setInput('to', range[1] * 60);
  }
  fixture.componentRef.setInput('symbol', 'XAUUSD');
  fixture.componentRef.setInput('barSeconds', 60);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  return { fixture, el, button, call, history };
}

describe('ChartAi', () => {
  it('explains each action, the question box and the panel in an "i" tip', async () => {
    const { el } = await setup();
    const rows = [...el.querySelectorAll('.ai-action-row')];
    expect(rows).toHaveLength(5);
    // Every action has its own tip, and none is empty.
    for (const row of rows) {
      expect(row.querySelector('app-info-tip [role="tooltip"]')!.textContent!.trim()).not.toBe('');
    }
    const technicals = rows.find((r) => r.querySelector('[data-testid="chart-ai-technicals"]'))!;
    expect(technicals.querySelector('[role="tooltip"]')!.textContent).toContain('EMA 100 y 200');
    expect(el.querySelector('.ai-title [role="tooltip"]')!.textContent).toContain(
      'Marca en el gráfico',
    );
    expect(el.querySelector('.ai-ask [role="tooltip"]')!.textContent).toContain('pregunta');
  });

  it('asks about the range with 300 bars before it and 5 after, and shows the answer', async () => {
    const call = vi.fn().mockResolvedValue({
      text: 'Subió **fuerte**.\n- RSI alto',
      provider: 'gemini',
      remaining: 19,
      limit: 20,
    });
    const { fixture, el, button } = await setup(call);
    expect(el.textContent).toContain('10 velas');

    button('Analizar los técnicos de esta zona').click();
    await fixture.whenStable();
    expect(call).toHaveBeenCalledTimes(1);
    const [name, req] = call.mock.calls[0];
    expect(name).toBe('chartAsk');
    expect(req).toMatchObject({
      action: 'technicals',
      symbol: 'XAUUSD',
      lang: 'es',
      from: 21000,
      to: 21540,
    });
    expect(req.question).toBeUndefined();
    // 300 before, the 10 of the range and 5 after: they confirm the RSI pivots the chart marks.
    expect(req.bars).toHaveLength(315);
    expect(req.bars[0]).toEqual([50 * 60, 150, 152, 149, 151, 50]);
    expect(req.bars.at(-1)[0]).toBe(364 * 60);
    expect(req.rsiLength).toBe(14);
    expect(el.querySelector('[data-testid="chart-ai-answer"] .bold')!.textContent).toBe('fuerte');
    expect(el.querySelector('[data-testid="chart-ai-answer"] li')!.textContent).toBe('RSI alto');
    expect(el.textContent).toContain('Te quedan 19 de 20 preguntas hoy.');
  });

  it("sends the chart's RSI length, and no bars after a range at the end", async () => {
    const call = vi
      .fn()
      .mockResolvedValue({ text: 'Ok', provider: 'gemini', remaining: 1, limit: 2 });
    const { fixture, button } = await setup(call, 400, [390, 399]);
    fixture.componentRef.setInput('rsiLength', 21);
    const ema = INDICATORS.find((i) => i.id === 'ema20')!;
    fixture.componentRef.setInput('indicators', [
      { indicator: ema, config: readConfig(ema, undefined) },
    ]);
    await fixture.whenStable();
    button('Analizar los técnicos de esta zona').click();
    await fixture.whenStable();
    const [, req] = call.mock.calls[0];
    expect(req.rsiLength).toBe(21);
    // The chart's indicators, as drawn over the range's 10 bars.
    expect(req.indicators).toHaveLength(1);
    expect(req.indicators[0].name).toBe('EMA 20');
    expect(req.indicators[0].lines[0].values).toHaveLength(10);
    expect(req.bars).toHaveLength(310);
    expect(req.bars.at(-1)[0]).toBe(399 * 60);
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

  it('looks for chart patterns and puts them on the chart as its own tools', async () => {
    const call = vi.fn().mockResolvedValue({
      text: 'Un hombro-cabeza-hombro.',
      provider: 'x',
      remaining: 5,
      limit: 20,
      draw: [
        {
          kind: 'headshoulders',
          label: 'HCH',
          points: Array.from({ length: 7 }, (_, i) => ({ time: (350 + i) * 60, price: 100 + i })),
          stop: null,
        },
      ],
    });
    const { fixture, el, button } = await setup(call);
    const drawn: string[] = [];
    fixture.componentInstance.suggested.subscribe((list) => drawn.push(...list.map((d) => d.kind)));
    button('Buscar patrones chartistas y SMC').click();
    await fixture.whenStable();
    expect(call.mock.calls[0][1]).toMatchObject({ action: 'patterns' });
    fixture.detectChanges();
    expect(el.textContent).toContain('Un hombro-cabeza-hombro.');
    expect(drawn).toEqual(['headshoulders']);
  });

  it('offers candlestick patterns and no longer "Explicar" or "Buscar eventos" (Cris, 2026-12-15)', async () => {
    const call = vi.fn().mockResolvedValue({ text: 'Ok', provider: 'x', remaining: 5, limit: 20 });
    const { fixture, el, button } = await setup(call);
    expect(el.querySelector('[data-testid="chart-ai-explain"]')).toBeNull();
    expect(el.querySelector('[data-testid="chart-ai-events"]')).toBeNull();
    button('Buscar patrones de velas').click();
    await fixture.whenStable();
    expect(call.mock.calls[0][1]).toMatchObject({ action: 'candles' });
  });

  it('sends a small picture of the chart around the range (Cris, 2026-12-15)', async () => {
    const call = vi.fn().mockResolvedValue({ text: 'Ok', provider: 'x', remaining: 5, limit: 20 });
    const { fixture, el } = await setup(call);
    // Without a picture the question goes as before.
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-patterns"]')!.click();
    await fixture.whenStable();
    expect(call.mock.calls[0][1]).not.toHaveProperty('image');

    const picture = vi.fn(() => 'data:image/jpeg;base64,/9j/4AAQ');
    fixture.componentRef.setInput('picture', picture);
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-candles"]')!.click();
    await fixture.whenStable();
    expect(picture).toHaveBeenCalledWith(350 * 60, 359 * 60);
    expect(call.mock.calls[1][1]).toMatchObject({
      action: 'candles',
      image: 'data:image/jpeg;base64,/9j/4AAQ',
    });
  });

  it('says when the daily limit is reached or the AI is busy', async () => {
    const call = vi.fn().mockRejectedValue({ code: 'functions/resource-exhausted' });
    const { fixture, el, button } = await setup(call);
    button('Analizar los técnicos de esta zona').click();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('límite de preguntas de hoy');

    call.mockRejectedValue({ code: 'functions/unavailable' });
    button('Buscar patrones de velas').click();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('ocupada');
  });

  it('refuses ranges too long without calling', async () => {
    const { fixture, el, button, call } = await setup(vi.fn(), 700, [0, 650]);
    button('Analizar los técnicos de esta zona').click();
    await fixture.whenStable();
    expect(call).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('hasta 600 velas');
  });

  it('lists the saved questions, reopens one and deletes another', async () => {
    const history = {
      list: vi.fn(async () => [
        entry(),
        entry({
          id: 'q2',
          action: 'technicals',
          question: null,
          symbol: 'EURUSD',
          barSeconds: 3600,
        }),
      ]),
      remove: vi.fn(async () => {}),
    };
    const { fixture, el, button } = await setup(vi.fn(), 400, [350, 359], history);
    const reopened: AiHistoryEntry[] = [];
    fixture.componentInstance.reopen.subscribe((e) => reopened.push(e));
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-history"]')!.click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Mis preguntas a la IA');
    const items = el.querySelectorAll('[data-testid="chart-ai-entry"]');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('¿Por qué subió aquí?');
    expect(items[0].textContent).toContain('XAUUSD');
    expect(items[0].textContent).toContain('15m');
    expect(items[0].textContent).toContain('Hoy');
    expect(items[1].textContent).toContain('Analizar los técnicos de esta zona');
    expect(el.textContent).toContain('Se guardan tus últimas 25 preguntas. Solo tú las ves.');

    items[1].querySelector<HTMLButtonElement>('[data-testid="chart-ai-delete"]')!.click();
    await fixture.whenStable();
    expect(history.remove).toHaveBeenCalledWith('q2');
    expect(el.querySelectorAll('[data-testid="chart-ai-entry"]')).toHaveLength(1);
    expect(reopened).toEqual([]);

    (el.querySelector('[data-testid="chart-ai-entry"]') as HTMLElement).click();
    expect(reopened.map((e) => e.id)).toEqual(['q1']);
  });

  it("is a dialog over the chart, or a plain region inside a page's box", async () => {
    const { fixture, el } = await setup(vi.fn());
    const card = () => el.querySelector('[data-testid="chart-ai"]')!;
    expect(card().getAttribute('role')).toBe('dialog');
    expect(el.classList).not.toContain('inline');
    fixture.componentRef.setInput('inline', true);
    await fixture.whenStable();
    expect(card().getAttribute('role')).toBe('region');
    expect(el.classList).toContain('inline');
  });

  it('opens on the history when no range is picked', async () => {
    const { el } = await setup(vi.fn(), 400, null);
    expect(el.textContent).toContain('Mis preguntas a la IA');
    expect(el.textContent).toContain('Aún no tienes preguntas guardadas.');
    expect(el.querySelector('[data-testid="chart-ai-history"]')).toBeNull();
  });

  it('shows a saved answer with a box to keep asking', async () => {
    const { fixture, el } = await setup();
    fixture.componentRef.setInput('saved', entry());
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="chart-ai-back"]')!.textContent).toContain('Historial');
    expect(el.textContent).toContain('XAUUSD · 15m · 113 velas');
    expect(el.querySelector('.ai-asked')!.textContent).toContain('¿Por qué subió aquí? · Hoy');
    expect(el.querySelector('[data-testid="chart-ai-answer"] .bold')!.textContent).toBe('0.70%');
    expect(el.querySelector('[data-testid="chart-ai-explain"]')).toBeNull();
    expect(el.querySelector<HTMLInputElement>('input')!.placeholder).toBe(
      'Seguir preguntando sobre este rango…',
    );
    fixture.componentRef.setInput('waiting', true);
    await fixture.whenStable();
    expect(el.textContent).toContain('Llevando el gráfico a ese rango…');
    expect(el.querySelector<HTMLInputElement>('input')!.disabled).toBe(true);
  });

  it('shows the sources it uses and opens "Mi estrategia"', async () => {
    const { fixture, el } = await setup(vi.fn(), 400, [350, 359], undefined, [
      { id: 's1', enabled: true },
      { id: 's2', enabled: false },
    ]);
    await fixture.whenStable();
    const chip = el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-strategy"]')!;
    expect(chip.textContent).toContain('Mi estrategia · 1');
    let opened = 0;
    fixture.componentInstance.openStrategy.subscribe(() => opened++);
    chip.click();
    expect(opened).toBe(1);
  });

  it('sends the drawings in the range and shows the review, checklist and citations', async () => {
    const call = vi.fn().mockResolvedValue({
      text: 'Revisión lista [1].',
      provider: 'x',
      remaining: 5,
      limit: 20,
      review: [
        {
          id: 2,
          status: 'bad',
          note: 'Va de mecha a mecha [1].',
          fix: [{ time: 21000, price: 1 }],
        },
      ],
      checklist: [
        { status: 'ok', rule: 'Sesión de Nueva York', cites: ['1'] },
        { status: 'bad', rule: 'Divergencia de RSI', cites: [] },
      ],
      verdict: 'Espera la divergencia.',
      draw: [{ kind: 'hray', label: 'Soporte', points: [{ time: 21000, price: 450 }], stop: null }],
      sources: [{ ref: '1', title: 'Mi plan', kind: 'pdf', official: false }],
    });
    const { fixture, el, button } = await setup(call);
    fixture.componentRef.setInput('drawings', [
      {
        id: 1,
        kind: 'trend',
        points: [
          { time: 60, price: 1 },
          { time: 120, price: 2 },
        ],
      },
      {
        id: 2,
        kind: 'fib',
        points: [
          { time: 21000, price: 450 },
          { time: 21300, price: 460 },
        ],
      },
      { id: 3, kind: 'hline', points: [{ time: 0, price: 455 }] },
    ]);
    await fixture.whenStable();
    expect(el.textContent).toContain('2 dibujos');
    const suggested: unknown[] = [];
    const fixes: unknown[] = [];
    fixture.componentInstance.suggested.subscribe((d) => suggested.push(d));
    fixture.componentInstance.fix.subscribe((f) => fixes.push(f));
    button('¿Cumple mi plan?').click();
    await fixture.whenStable();
    expect(call.mock.calls[0][1].action).toBe('plan');
    expect(call.mock.calls[0][1].drawings.map((d: { id: number }) => d.id)).toEqual([2, 3]);
    expect(el.querySelector('[data-testid="chart-ai-review"]')!.textContent).toContain('Fibonacci');
    expect(el.querySelector('.ai-cite')!.getAttribute('title')).toBe('Fuente: Mi plan');
    expect(el.querySelectorAll('[data-testid="chart-ai-checklist"] li')).toHaveLength(2);
    expect(el.querySelector('[data-testid="chart-ai-verdict"]')!.textContent).toContain('1 de 2');
    expect(suggested).toEqual([[], [expect.objectContaining({ label: 'Soporte' })]]);
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-fix"]')!.click();
    expect(fixes).toEqual([{ id: 2, points: [{ time: 21000, price: 1 }] }]);
  });

  it('lists the suggested drawings to keep or discard, one by one or all', async () => {
    const { fixture, el } = await setup();
    fixture.componentRef.setInput('saved', entry({ text: 'Ok' }));
    fixture.componentRef.setInput('suggestions', [
      { key: 1, drawing: { kind: 'rect', label: 'FVG', points: [], stop: null } },
      { key: 2, drawing: { kind: 'long', label: 'Entrada', points: [], stop: 1 } },
    ]);
    await fixture.whenStable();
    const kept: unknown[] = [];
    const dropped: unknown[] = [];
    fixture.componentInstance.keepSuggestion.subscribe((k) => kept.push(k));
    fixture.componentInstance.discardSuggestion.subscribe((k) => dropped.push(k));
    const shown: number[] = [];
    fixture.componentInstance.focusSuggestion.subscribe((k) => shown.push(k));
    const items = el.querySelectorAll('[data-testid="chart-ai-suggestion"]');
    expect(items[0].textContent).toContain('Zona');
    expect(items[1].textContent).toContain('Compra');
    // A tap on its name shows it on the chart, which marks it in the list (Cris, 2026-12-15).
    items[1].querySelector<HTMLButtonElement>('[data-testid="chart-ai-suggestion-show"]')!.click();
    expect(shown).toEqual([2]);
    fixture.componentRef.setInput('focusedSuggestion', 2);
    await fixture.whenStable();
    expect(items[1].classList).toContain('focused');
    expect(items[0].classList).not.toContain('focused');
    items[0].querySelectorAll('button')[1].click();
    items[1].querySelectorAll('button')[2].click();
    const all = el.querySelector('.ai-suggest-all')!.querySelectorAll('button');
    all[0].click();
    all[1].click();
    expect(kept).toEqual([1, 'all']);
    expect(dropped).toEqual([2, 'all']);
  });
});
