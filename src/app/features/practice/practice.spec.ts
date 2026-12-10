import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { Candle } from '../../core/models/practice';
import { HISTORY_BARS, MarketDataService, REPLAY_BARS } from './market-data.service';
import { Practice, QUICK_ERROR_MS, SESSIONS_PAGE_SIZE, formatCountdown } from './practice';
import { PracticeService } from './practice.service';
import { EvaluationService } from '../evaluations/evaluation.service';
import { ServerClock } from './server-clock';
import { Evaluation } from '../../core/models/evaluation';
import { LevelMove, ReplayChart } from './replay-chart';
import { SessionReview } from './session-review';
import { quietNotifications } from '../notifications/testing';
import { FakeChart, quietChartSettings } from './testing';

/**
 * A fake Binance: 100 before the replay start, then every minute of the k-th 15-minute bar at
 * 101 + k, so each 15-minute step raises the price by 1. The start is read off the requests.
 */
let begin = 0;
const SECONDS: Record<string, number> = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
};
const price = (time: number) => (time < begin ? 100 : 101 + Math.floor((time - begin) / 900));
const klines = (interval: string, from: number, limit = 1000, minutes = Infinity): Candle[] => {
  const seconds = SECONDS[interval];
  begin ||= from / 1000 + 60;
  const count =
    interval === '1m' ? Math.min(limit, minutes - (from / 1000 - begin + 60) / 60) : limit;
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const time = from / 1000 + i * seconds;
    const close = price(time);
    return { time, open: close, high: close, low: close, close };
  });
};
/** The fake's `limit` bars before `endTime`, as `loadHistory` returns them. */
const history = async (_symbol: string, interval: string, endTime: number, limit: number) => {
  begin ||= endTime / 1000;
  return klines(interval, endTime - limit * SECONDS[interval] * 1000, limit);
};

/** How far the server clock is moved ahead, to bring an attempt near its end. */
let clockAhead = 0;

describe('Practice page', () => {
  const quiet = quietNotifications();
  quiet.notifications.notifyActivity = vi.fn(async (..._args: unknown[]) => 0);
  let fixture: ComponentFixture<Practice>;
  let el: HTMLElement;
  const market = { loadCandles: vi.fn(), loadHistory: vi.fn() };
  const practice = {
    startSession: vi.fn(async () => 'session-1'),
    newTradeId: vi.fn(),
    openTrade: vi.fn(async () => undefined),
    fillOrder: vi.fn(async () => undefined),
    cancelOrder: vi.fn(async () => undefined),
    updateLevels: vi.fn(async () => undefined),
    closeTrade: vi.fn(async () => undefined),
    updateSummary: vi.fn(async () => undefined),
    finishSession: vi.fn(async () => undefined),
    deleteSession: vi.fn(async () => undefined),
    sessionsPage: vi.fn(),
    myAttempts: vi.fn(async () => [] as unknown[]),
    sessionTrades: vi.fn(async (_id?: string) => [] as unknown[]),
    activeSessions: vi.fn(async () => [] as unknown[]),
    saveResume: vi.fn(async () => undefined),
    watchSession: vi.fn((_id: string, next: (s: unknown) => void) => {
      watched = next;
      return () => (watched = null);
    }),
  };
  /** Sends a change of the watched attempt, as staff would make it. */
  let watched: ((session: unknown) => void) | null = null;
  const evaluations = {
    assignedTo: vi.fn(async () => [] as Evaluation[]),
    get: vi.fn(async () => null as Evaluation | null),
  };
  const auth = {
    user: signal({ uid: 'u1', email: 'ana@indab.co' }),
    profile: signal({ displayName: 'Ana' }),
    isStaff: signal(false),
    isAdmin: signal(false),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    evaluations.assignedTo.mockResolvedValue([]);
    practice.myAttempts.mockResolvedValue([]);
    practice.activeSessions.mockResolvedValue([]);
    practice.sessionTrades.mockResolvedValue([]);
    localStorage.clear();
    let n = 0;
    practice.newTradeId.mockImplementation(() => `t${++n}`);
    begin = 0;
    market.loadCandles.mockImplementation(
      async (_symbol: string, interval: string, from: number, limit?: number) =>
        klines(interval, from, limit),
    );
    market.loadHistory.mockImplementation(history);
    practice.sessionsPage.mockResolvedValue({
      items: [
        {
          id: 'old',
          symbol: 'PAXGUSDT',
          interval: '4h',
          tradeCount: 3,
          pnl: -12.5,
          status: 'finished',
          startedAt: { toDate: () => new Date(2026, 9, 1) },
        },
      ],
      last: 'cursor-1',
      hasMore: false,
    });
    TestBed.configureTestingModule({
      imports: [Practice],
      providers: [
        ...quiet.providers,
        ...quietChartSettings().providers,
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: MarketDataService, useValue: market },
        { provide: PracticeService, useValue: practice },
        { provide: EvaluationService, useValue: evaluations },
        {
          provide: ServerClock,
          useValue: { now: () => Date.now() + clockAhead, sync: async () => undefined },
        },
      ],
    });
    TestBed.overrideComponent(Practice, {
      remove: { imports: [ReplayChart] },
      add: { imports: [FakeChart] },
    });
    TestBed.overrideComponent(SessionReview, {
      remove: { imports: [ReplayChart] },
      add: { imports: [FakeChart] },
    });
    fixture = TestBed.createComponent(Practice);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  const button = (name: string) =>
    [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
    )!;
  const click = async (name: string) => {
    button(name).click();
    await fixture.whenStable();
  };
  /** Picks a timeframe from the chart's dropdown. */
  const pickTimeframe = async (label: string) => {
    el.querySelector<HTMLButtonElement>('.timeframes .tf-trigger')!.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')]
      .find((b) => b.textContent!.trim() === label)!
      .click();
    await fixture.whenStable();
  };
  const pressed = async (selector: string) => {
    el.querySelector<HTMLButtonElement>(selector)!.click();
    await fixture.whenStable();
  };
  const submit = () => pressed('button.submit');
  /** The evaluation's button, then its instructions: ticked as read, and started. */
  const takeEvaluation = async () => {
    await click('Comenzar evaluación');
    const read = el.querySelector<HTMLInputElement>('app-evaluation-briefing input')!;
    read.click();
    await fixture.whenStable();
    await click('Empezar ahora');
  };
  const submitLabel = () =>
    [...el.querySelector('button.submit')!.children].map((c) => c.textContent!.trim()).join(' ');
  /** Ticks or unticks the take profit / stop loss checkbox. */
  const toggle = async (label: string) => {
    [...el.querySelectorAll<HTMLLabelElement>('label.switch')]
      .find((l) => l.querySelector('.field-name')!.firstChild!.textContent!.trim() === label)!
      .querySelector('input')!
      .click();
    await fixture.whenStable();
  };
  const setLevel = async (label: string, value: string) => {
    const input = el.querySelector<HTMLInputElement>(`input[aria-label="Precio del ${label}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const alert = () => el.querySelector('[role="alert"]')?.textContent ?? '';
  const chart = () =>
    fixture.debugElement.query((d) => d.componentInstance instanceof FakeChart)
      ?.componentInstance as FakeChart;
  const start = async () => {
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  };

  const at = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });
  const evaluation = (id: string, extra: Partial<Record<keyof Evaluation, unknown>> = {}) =>
    ({
      id,
      title: `Evaluación ${id}`,
      description: 'Opera solo con stop loss.',
      symbol: 'PAXGUSDT',
      replayStart: Date.UTC(2024, 0, 2, 8),
      hideDates: true,
      startingBalance: 200,
      durationMinutes: 30,
      opensAt: at(Date.now() - 3_600_000),
      closesAt: at(Date.now() + 3_600_000),
      studentIds: ['u1'],
      resultsPublished: false,
      ...extra,
    }) as unknown as Evaluation;
  /** Renders the page again after the fakes changed. */
  const reload = async () => {
    fixture.destroy();
    fixture = TestBed.createComponent(Practice);
    el = fixture.nativeElement;
    await fixture.whenStable();
  };

  it('formats the countdown', () => {
    expect(formatCountdown(65_000)).toBe('1:05');
    expect(formatCountdown(3_725_000)).toBe('1:02:05');
    expect(formatCountdown(-5)).toBe('0:00');
  });

  it("lists the student's evaluations by state", async () => {
    evaluations.assignedTo.mockResolvedValue([
      evaluation('open'),
      evaluation('done'),
      evaluation('later', {
        opensAt: at(Date.now() + 3_600_000),
        closesAt: at(Date.now() + 7_200_000),
      }),
      evaluation('past', {
        opensAt: at(Date.now() - 7_200_000),
        closesAt: at(Date.now() - 3_600_000),
      }),
    ]);
    practice.myAttempts.mockResolvedValue([{ id: 'done_u1', evaluationId: 'done', pnl: 12.5 }]);
    await reload();
    expect(practice.myAttempts).toHaveBeenCalledWith('u1', ['open', 'done', 'later', 'past']);
    const cards = [...el.querySelectorAll('.evaluation')].map((c) => c.textContent);
    expect(cards[0]).toContain('Comenzar evaluación');
    expect(cards[0]).toContain('30 min');
    expect(cards[1]).toContain('Presentada');
    expect(cards[1]).toContain('12.50');
    expect(cards[2]).toContain('Aún no abre');
    expect(cards[3]).toContain('No presentada');
    expect(el.textContent).toContain('Práctica libre');
  });

  it('takes an evaluation on its market and start, against the clock', async () => {
    const ev = evaluation('e1', { hideDates: false });
    evaluations.assignedTo.mockResolvedValue([ev]);
    await reload();
    await click('Comenzar evaluación');
    // The instructions come first: nothing starts until they are read.
    const briefing = el.querySelector('app-evaluation-briefing [role="dialog"]')!;
    expect(briefing.textContent).toContain('Tienes un solo intento de 30 minutos');
    expect(briefing.textContent).toContain('25\u00a0% resultado en R');
    expect(briefing.textContent).toContain('pierde más del 40\u00a0% resta puntos de riesgo');
    expect(button('Empezar ahora').disabled).toBe(true);
    expect(practice.startSession).not.toHaveBeenCalled();
    briefing.querySelector<HTMLInputElement>('input')!.click();
    await fixture.whenStable();
    await click('Empezar ahora');
    expect(el.querySelector('app-evaluation-briefing')).toBeNull();
    expect(begin * 1000).toBe(ev.replayStart);
    expect(practice.startSession).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: 'PAXGUSDT',
        replayStart: ev.replayStart,
        startingBalance: 200,
      }),
      ev,
    );
    expect(chart().hideDates()).toBe(false);
    const bar = el.querySelector('.evaluation-bar')!.textContent!;
    expect(bar).toContain('Evaluación: Evaluación e1');
    expect(bar).toMatch(/Quedan (29:5\d|30:00)/);
  });

  it('warns when 5 minutes and then 1 minute are left', async () => {
    evaluations.assignedTo.mockResolvedValue([evaluation('e1', { durationMinutes: 6 })]);
    await reload();
    await takeEvaluation();
    const warning = () => el.querySelector('.time-warning')?.textContent?.trim() ?? null;
    expect(warning()).toBeNull();
    const tick = async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100));
      await fixture.whenStable();
    };
    try {
      clockAhead = 61_000;
      await tick();
      expect(warning()).toContain('Quedan 5 minutos de evaluación.');
      await click('Cerrar aviso');
      expect(warning()).toBeNull();
      // Shown once only.
      await tick();
      expect(warning()).toBeNull();
      clockAhead = 5 * 60_000 + 1000;
      await tick();
      expect(warning()).toContain('Queda 1 minuto');
    } finally {
      clockAhead = 0;
    }
  });

  it('can put off an evaluation from its instructions', async () => {
    evaluations.assignedTo.mockResolvedValue([evaluation('e1')]);
    await reload();
    await click('Comenzar evaluación');
    await click('Ahora no');
    expect(el.querySelector('app-evaluation-briefing')).toBeNull();
    expect(practice.startSession).not.toHaveBeenCalled();
  });

  it('finishes the evaluation when its time runs out', async () => {
    // A 0.6-second limit, so the test does not wait half an hour.
    evaluations.assignedTo.mockResolvedValue([evaluation('e1', { durationMinutes: 0.01 })]);
    await reload();
    const loads = evaluations.assignedTo.mock.calls.length;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await takeEvaluation();
    await pressed('.quick-buy');
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await fixture.whenStable();
    expect(practice.closeTrade).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({ exitReason: 'sessionEnd' }),
    );
    expect(practice.finishSession).toHaveBeenCalled();
    expect(quiet.notifications.notifyActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'evaluationFinished',
        kind: 'evaluation',
        refId: 'session-1',
        contextId: expect.any(String),
      }),
    );
    expect(el.textContent).toContain('Sesión terminada');
    // The card now shows it as taken.
    expect(evaluations.assignedTo).toHaveBeenCalledTimes(loads + 1);
  });

  it('runs an evaluation with a pace by the clock, with no pause, step or speed', async () => {
    evaluations.assignedTo.mockResolvedValue([evaluation('e1', { pace: 60 })]);
    await reload();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await takeEvaluation();
    expect(el.querySelector('.live')?.textContent).toContain('En vivo');
    expect(el.querySelector('.deck')).toBeNull();
    expect(el.querySelector('.evaluation-bar')!.textContent).toContain('no se puede pausar');
    const elapsed = () => el.querySelector('.elapsed')!.textContent!;
    expect(elapsed()).toContain(': 0 min');
    // The arrow key steps free practice only.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await fixture.whenStable();
    expect(elapsed()).toContain(': 0 min');
    // One market minute a second.
    await new Promise((resolve) => setTimeout(resolve, 1300));
    await fixture.whenStable();
    expect(elapsed()).toContain(': 1 min');
  });

  it('takes the minutes staff add at once, and leaves an attempt they restart', async () => {
    evaluations.assignedTo.mockResolvedValue([evaluation('e1')]);
    await reload();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await takeEvaluation();
    expect(practice.watchSession).toHaveBeenCalledWith('session-1', expect.any(Function));
    const bar = () => el.querySelector('.evaluation-bar')!.textContent!;
    expect(bar()).toMatch(/Quedan (29:5\d|30:00)/);
    watched!({ id: 'session-1', extraMinutes: 10 });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await fixture.whenStable();
    expect(el.textContent).toContain('El staff te dio 10 minutos más.');
    expect(bar()).toMatch(/Quedan (39:5\d|40:00)/);
    watched!(null);
    await fixture.whenStable();
    expect(alert()).toContain('El staff reinició tu intento');
    expect(el.querySelector('.evaluation-bar')).toBeNull();
    expect(practice.finishSession).not.toHaveBeenCalled();
  });

  it("keeps an evaluation's dates hidden after it ends while its window is open", async () => {
    evaluations.assignedTo.mockResolvedValue([evaluation('e1', { durationMinutes: 0.01 })]);
    await reload();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await takeEvaluation();
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await fixture.whenStable();
    expect(el.textContent).toContain('Sesión terminada');
    expect(el.textContent).toContain('fecha oculta hasta que cierre la evaluación');
    expect(chart().hideDates()).toBe(true);
  });

  describe('after a reload', () => {
    const replayStart = Date.UTC(2026, 1, 2, 8);
    const start = replayStart / 1000;
    const active = (extra: Record<string, unknown> = {}) => ({
      id: 's9',
      uid: 'u1',
      userName: 'Ana',
      symbol: 'XAUUSDT',
      interval: '15m',
      replayStart,
      startingBalance: 200,
      balance: 200,
      pnl: 0,
      tradeCount: 1,
      status: 'active',
      startedAt: at(Date.now() - 600_000),
      evaluationId: null,
      ...extra,
    });
    const resume = {
      time: start + 30 * 60,
      interval: '5m',
      hideDates: false,
      speed: 5,
      drawings: [{ id: 3, kind: 'hline', price: 101.5 }],
    };
    const position = {
      id: 't1',
      uid: 'u1',
      side: 'long',
      orderType: 'market',
      orderPrice: null,
      placedTime: start + 600,
      quantity: 1,
      entryPrice: 101,
      entryTime: start + 600,
      stopLoss: null,
      takeProfit: null,
      status: 'open',
    };

    it('picks the open session up where it was left', async () => {
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      practice.sessionTrades.mockResolvedValue([position]);
      await reload();
      expect(practice.activeSessions).toHaveBeenCalledWith('u1', expect.any(Number));
      expect(practice.sessionTrades).toHaveBeenCalledWith('s9');
      expect(practice.startSession).not.toHaveBeenCalled();
      // The bar it was on (30 minutes in: the third 15-minute step), its timeframe and speed.
      expect(el.querySelector('.toolbar .price')!.textContent).toContain('103');
      expect(el.querySelector('.timeframes .tf-trigger')!.textContent).toContain('5m');
      expect(el.querySelector('.controls [aria-checked="true"]')!.textContent!.trim()).toBe('5×');
      expect(chart().hideDates()).toBe(false);
      expect(chart().drawings()).toEqual(resume.drawings);
      expect(chart().trades()).toEqual([expect.objectContaining({ id: 't1', status: 'open' })]);
      expect(el.textContent).toContain('Retomaste tu sesión donde la dejaste');
      // It goes on from there.
      await click('Siguiente vela');
      expect(el.querySelector('.toolbar .price')!.textContent).toContain('103');
      expect(el.textContent).not.toContain('Retomaste tu sesión');
    });

    it("prefers this browser's copy, saved on every bar", async () => {
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      localStorage.setItem(
        'indab.practice.s9',
        JSON.stringify({ ...resume, time: start + 45 * 60, drawings: [] }),
      );
      await reload();
      expect(el.querySelector('.toolbar .price')!.textContent).toContain('104');
      expect(chart().drawings()).toEqual([]);
    });

    it('goes on after the last trade when nothing else was saved', async () => {
      practice.activeSessions.mockResolvedValue([active()]);
      practice.sessionTrades.mockResolvedValue([
        { ...position, status: 'closed', exitPrice: 102, exitTime: start + 20 * 60, pnl: 1 },
      ]);
      await reload();
      expect(el.querySelector('.toolbar .price')!.textContent).toContain('102');
      expect(el.querySelector('.timeframes .tf-trigger')!.textContent).toContain('15m');
    });

    it('keeps where it is in the browser and in Firestore', async () => {
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      practice.sessionTrades.mockResolvedValue([position]);
      await reload();
      await click('Siguiente vela');
      chart().drawings.set([{ id: 1, kind: 'hline', price: 100 }]);
      await fixture.whenStable();
      const saved = JSON.parse(localStorage.getItem('indab.practice.s9')!);
      expect(saved).toEqual({
        time: start + 34 * 60,
        interval: '5m',
        hideDates: false,
        speed: 5,
        drawings: [{ id: 1, kind: 'hline', price: 100 }],
      });
      window.dispatchEvent(new Event('pagehide'));
      expect(practice.saveResume).toHaveBeenCalledWith('s9', saved);
      // Finishing forgets it.
      await click('Terminar sesión');
      await click('Sí, terminar sesión');
      expect(localStorage.getItem('indab.practice.s9')).toBeNull();
    });

    it('saves the last drawings before finishing, for the review', async () => {
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      practice.sessionTrades.mockResolvedValue([position]);
      await reload();
      await click('Siguiente vela');
      const line = { id: 2, kind: 'hline', price: 99 };
      chart().drawings.set([line]);
      await fixture.whenStable();
      practice.saveResume.mockClear();
      await click('Terminar sesión');
      await click('Sí, terminar sesión');
      expect(practice.saveResume).toHaveBeenCalledWith(
        's9',
        expect.objectContaining({ drawings: [line] }),
      );
      expect(practice.saveResume.mock.invocationCallOrder[0]).toBeLessThan(
        practice.finishSession.mock.invocationCallOrder[0],
      );
    });

    it('picks an evaluation up with the time it has left', async () => {
      const ev = evaluation('e1', { replayStart });
      evaluations.get.mockResolvedValue(ev);
      practice.activeSessions.mockResolvedValue([
        active({ id: 'e1_u1', evaluationId: 'e1', durationMinutes: 30 }),
      ]);
      await reload();
      expect(evaluations.get).toHaveBeenCalledWith('e1');
      const bar = el.querySelector('.evaluation-bar')!.textContent!;
      expect(bar).toContain('Evaluación: Evaluación e1');
      expect(bar).toMatch(/Quedan (19:5\d|20:00)/);
      expect(chart().hideDates()).toBe(true);
    });

    it('closes an evaluation whose time ran out while the student was away', async () => {
      practice.activeSessions.mockResolvedValue([
        active({
          id: 'e1_u1',
          evaluationId: 'e1',
          durationMinutes: 30,
          startedAt: at(Date.now() - 40 * 60_000),
          resume,
        }),
      ]);
      practice.sessionTrades.mockResolvedValue([position]);
      await reload();
      // Its position closes at the bar it was left on (103), not where the clock is.
      expect(practice.closeTrade).toHaveBeenCalledWith(
        'e1_u1',
        expect.objectContaining({ id: 't1', exitReason: 'sessionEnd', exitPrice: 103 }),
      );
      expect(practice.finishSession).toHaveBeenCalledWith(
        'e1_u1',
        expect.objectContaining({ pnl: 2, tradeCount: 1 }),
      );
      expect(el.querySelector('.toolbar')).toBeNull();
      expect(el.querySelector('.open-sessions')).toBeNull();
      expect(el.querySelector('form')).not.toBeNull();
    });

    it('keeps the session open when the student leaves the page', async () => {
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      await reload();
      await click('Siguiente vela');
      fixture.destroy();
      expect(practice.finishSession).not.toHaveBeenCalled();
      expect(practice.closeTrade).not.toHaveBeenCalled();
      expect(practice.saveResume).toHaveBeenCalledWith(
        's9',
        expect.objectContaining({ time: start + 34 * 60 }),
      );
      // Coming back later puts them where they were.
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      practice.sessionTrades.mockResolvedValue([position]);
      fixture = TestBed.createComponent(Practice);
      el = fixture.nativeElement;
      await fixture.whenStable();
      expect(el.querySelector('.toolbar .price')!.textContent).toContain('103');
      expect(el.textContent).toContain('Retomaste tu sesión donde la dejaste');
    });

    it('goes back to the list without closing, and on to the session again', async () => {
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      practice.sessionTrades.mockResolvedValue([position]);
      await reload();
      await click('Salir sin cerrar');
      expect(practice.finishSession).not.toHaveBeenCalled();
      expect(el.querySelector('.toolbar')).toBeNull();
      const open = el.querySelector('.open-sessions')!;
      expect(open.textContent).toContain('Tus prácticas abiertas');
      expect(open.textContent).toContain('Práctica libre');
      // One free practice at a time: no new one until this one is closed.
      expect(el.querySelector('form')).toBeNull();
      expect(el.textContent).toContain('Continúala o ciérrala para empezar otra');
      await click('Continuar');
      expect(el.querySelector('.toolbar .price')!.textContent).toContain('103');
      expect(chart().trades()).toEqual([expect.objectContaining({ id: 't1', status: 'open' })]);
      expect(el.querySelector('.open-sessions')).toBeNull();
    });

    it('closes an open session from the list', async () => {
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      practice.sessionTrades.mockResolvedValue([position]);
      await reload();
      await click('Salir sin cerrar');
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      await click('Cerrar');
      expect(practice.closeTrade).toHaveBeenCalledWith(
        's9',
        expect.objectContaining({ id: 't1', exitReason: 'sessionEnd', exitPrice: 103 }),
      );
      expect(practice.finishSession).toHaveBeenCalledWith('s9', expect.anything());
      expect(el.querySelector('.open-sessions')).toBeNull();
      expect(el.querySelector('form')).not.toBeNull();
    });

    it('keeps only the last free practice open and closes older ones', async () => {
      const older = active({ id: 's1', startedAt: at(Date.now() - 3_600_000) });
      practice.activeSessions.mockResolvedValue([active({ resume }), older]);
      practice.sessionTrades.mockImplementation(async (id?: string) =>
        id === 's1' ? [position] : [],
      );
      await reload();
      expect(practice.finishSession).toHaveBeenCalledTimes(1);
      expect(practice.finishSession).toHaveBeenCalledWith('s1', expect.anything());
      // The newest one is picked up where it was left.
      expect(el.querySelector('.toolbar .price')!.textContent).toContain('103');
      await click('Salir sin cerrar');
      expect(el.querySelectorAll('.open-session')).toHaveLength(1);
    });

    it('deletes an older free practice without entries instead of keeping it', async () => {
      const older = active({ id: 's1', startedAt: at(Date.now() - 3_600_000) });
      practice.activeSessions.mockResolvedValue([active({ resume }), older]);
      await reload();
      expect(practice.deleteSession).toHaveBeenCalledExactlyOnceWith('s1');
      expect(practice.finishSession).not.toHaveBeenCalled();
    });

    it('does not save free practice ended without a single entry', async () => {
      practice.activeSessions.mockResolvedValue([active({ resume })]);
      await reload();
      await click('Terminar sesión');
      expect(el.querySelector('dialog')!.textContent).toContain('esta sesión no se guardará');
      practice.activeSessions.mockResolvedValue([]);
      await click('Sí, terminar sin guardar');
      expect(practice.deleteSession).toHaveBeenCalledExactlyOnceWith('s9');
      expect(practice.finishSession).not.toHaveBeenCalled();
      expect(practice.cancelOrder).not.toHaveBeenCalled();
      expect(localStorage.getItem('indab.practice.s9')).toBeNull();
      expect(el.querySelector('.toolbar')).toBeNull();
      expect(el.querySelector('.message.discarded')!.textContent).toContain(
        'La sesión no se guardó porque no hiciste ninguna entrada.',
      );
      expect(el.querySelector('form')).not.toBeNull();
    });

    it('deletes an open free practice without entries closed from the list', async () => {
      practice.activeSessions.mockResolvedValue([active({ resume, tradeCount: 0 })]);
      await reload();
      await click('Salir sin cerrar');
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
      await click('Cerrar');
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining('No tiene ninguna entrada'));
      expect(practice.deleteSession).toHaveBeenCalledExactlyOnceWith('s9');
      expect(practice.finishSession).not.toHaveBeenCalled();
    });

    it('lets the student go back to an evaluation they left, with its time left', async () => {
      const ev = evaluation('e1', { replayStart });
      evaluations.get.mockResolvedValue(ev);
      evaluations.assignedTo.mockResolvedValue([ev]);
      const attempt = active({ id: 'e1_u1', evaluationId: 'e1', durationMinutes: 30 });
      practice.myAttempts.mockResolvedValue([attempt]);
      practice.activeSessions.mockResolvedValue([attempt]);
      await reload();
      expect(el.querySelector('.evaluation-bar')!.textContent).toContain(
        'el tiempo sigue corriendo',
      );
      await click('Salir sin cerrar');
      const open = el.querySelector('.open-sessions')!.textContent!;
      expect(open).toContain('Evaluación: Evaluación e1');
      expect(open).toMatch(/Quedan (19:5\d|20:00)/);
      // The free practice form stays: the open one is an evaluation.
      expect(el.querySelector('form')).not.toBeNull();
      await click('Continuar evaluación');
      expect(el.querySelector('.evaluation-bar')!.textContent).toContain('Evaluación e1');
    });
  });

  it('explains when the evaluation cannot start', async () => {
    evaluations.assignedTo.mockResolvedValue([evaluation('e1')]);
    await reload();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    practice.startSession.mockRejectedValueOnce(new Error('permission-denied'));
    await takeEvaluation();
    expect(alert()).toContain('Puede que ya la hayas presentado');
    expect(el.querySelector('form')).not.toBeNull();
  });

  it("shows the setup form and the student's past sessions", () => {
    expect(el.querySelector('h1')?.textContent).toContain('Práctica de trading');
    // Only the market: the practice starts on 15 minutes and switches inside.
    expect(el.querySelectorAll('form select')).toHaveLength(1);
    expect(el.textContent).toContain('Empiezas con 200 USD virtuales y apalancamiento 1:200');
    expect(practice.sessionsPage).toHaveBeenCalledWith(
      { uid: 'u1' },
      SESSIONS_PAGE_SIZE,
      undefined,
    );
    expect(el.textContent).toContain('PAXGUSDT · 4h');
    expect(el.textContent).toContain('Terminada');
  });

  it('filters the past sessions and pages through them', async () => {
    const field = (label: string) =>
      [...el.querySelectorAll('.list-filters label')]
        .find((l) => l.textContent?.trim().startsWith(label))!
        .querySelector<HTMLInputElement | HTMLSelectElement>('select, input')!;
    // Students only see their own sessions: no student filter.
    expect(
      [...el.querySelectorAll('.list-filters label')].map((l) => l.textContent?.trim()),
    ).not.toContain('Estudiante');

    practice.sessionsPage.mockResolvedValueOnce({ items: [], last: 'cursor-1', hasMore: true });
    const status = field('Estado');
    status.value = 'active';
    status.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(practice.sessionsPage).toHaveBeenLastCalledWith(
      { status: 'active', uid: 'u1' },
      SESSIONS_PAGE_SIZE,
      undefined,
    );
    expect(el.textContent).toContain('Nada coincide con estos filtros.');

    await click('Siguiente');
    expect(practice.sessionsPage).toHaveBeenLastCalledWith(
      { status: 'active', uid: 'u1' },
      SESSIONS_PAGE_SIZE,
      'cursor-1',
    );
    expect(el.querySelector('.pager')?.textContent).toContain('Página 2');
  });

  it('starts on 15 minutes at a random 4-hour boundary, with the dates hidden', async () => {
    await start();
    // One-minute candles from the minute before the start, and 15-minute history before it.
    expect(begin % (4 * 3600)).toBe(0);
    expect(market.loadCandles).toHaveBeenCalledWith('XAUUSDT', '1m', (begin - 60) * 1000);
    expect(market.loadHistory).toHaveBeenCalledWith('XAUUSDT', '15m', begin * 1000, HISTORY_BARS);
    expect(practice.startSession).toHaveBeenCalledWith({
      uid: 'u1',
      userName: 'Ana',
      symbol: 'XAUUSDT',
      interval: '15m',
      replayStart: begin * 1000,
      startingBalance: 200,
    });
    expect(chart().candles()).toHaveLength(HISTORY_BARS);
    expect(chart().barSeconds()).toBe(900);
    expect(chart().hideDates()).toBe(true);

    // Each step is one 15-minute bar built from its minutes.
    await click('Siguiente vela');
    expect(chart().candles()).toHaveLength(HISTORY_BARS + 1);
    expect(chart().candles().at(-1)).toEqual({
      time: begin,
      open: 101,
      high: 101,
      low: 101,
      close: 101,
    });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await fixture.whenStable();
    expect(chart().candles()).toHaveLength(HISTORY_BARS + 2);
    expect(el.querySelector('.elapsed')!.textContent).toContain('30 min');
  });

  it('starts on the date the student picks', async () => {
    const radio = [...el.querySelectorAll('label.check')]
      .find((l) => l.textContent?.trim() === 'Elegir fecha')!
      .querySelector('input')!;
    radio.click();
    await fixture.whenStable();
    const date = el.querySelector<HTMLInputElement>('input[aria-label="Fecha de inicio"]')!;
    expect(date.min).toBe('2026-01-16');
    date.value = '2026-06-16';
    date.dispatchEvent(new Event('input'));
    await start();
    expect(begin * 1000).toBe(Date.UTC(2026, 5, 16));
    expect(practice.startSession).toHaveBeenCalledWith(
      expect.objectContaining({ replayStart: Date.UTC(2026, 5, 16) }),
    );
  });

  it('says which days can be picked and refuses one too recent for a replay', async () => {
    const radio = [...el.querySelectorAll('label.check')]
      .find((l) => l.textContent?.trim() === 'Elegir fecha')!
      .querySelector('input')!;
    radio.click();
    await fixture.whenStable();
    const date = el.querySelector<HTMLInputElement>('input[aria-label="Fecha de inicio"]')!;
    expect(date.parentElement!.textContent).toContain('el replay necesita 30 días de mercado');
    // iPad date pickers ignore max, so the page checks the day itself.
    date.value = date.max.replace(/^\d{4}/, (y) => String(Number(y) + 1));
    date.dispatchEvent(new Event('input'));
    await start();
    expect(alert()).toContain('Esa fecha no está disponible');
    expect(practice.startSession).not.toHaveBeenCalled();
  });

  it('switches timeframe during the practice, loading its history once', async () => {
    await start();
    await click('Siguiente vela');
    await pickTimeframe('1h');
    expect(market.loadHistory).toHaveBeenCalledWith('XAUUSDT', '1h', begin * 1000, HISTORY_BARS);
    // HISTORY_BARS hours of history and the hour being formed by the first 15 minutes.
    expect(chart().barSeconds()).toBe(3600);
    expect(chart().candles()).toHaveLength(HISTORY_BARS + 1);
    expect(chart().candles().at(-1)).toMatchObject({ time: begin, close: 101 });

    // The next step completes that hour.
    await click('Siguiente vela');
    expect(chart().candles().at(-1)).toMatchObject({ time: begin, close: 104 });
    expect(chart().candles()).toHaveLength(HISTORY_BARS + 1);

    await pickTimeframe('15m');
    expect(chart().candles()).toHaveLength(HISTORY_BARS + 4);
    expect(market.loadCandles).toHaveBeenCalledTimes(1);
    expect(market.loadHistory).toHaveBeenCalledTimes(2);
  });

  it('builds every timeframe from the same candles, history and replay alike', async () => {
    // A market whose minutes all differ, served the way Binance does: a bar of any interval
    // is the open of its first minute, the highest high, lowest low and close of its last.
    const minute = (t: number): Candle => {
      const m = t / 60;
      const base = 2000 + 20 * Math.sin(m / 50) + ((m * 7) % 5);
      const open = base + ((m * 37) % 11) / 10;
      const close = base + ((m * 53) % 13) / 10;
      return {
        time: t,
        open,
        close,
        high: Math.max(open, close) + ((m * 17) % 5) / 10,
        low: Math.min(open, close) - ((m * 29) % 7) / 10,
      };
    };
    const seconds: Record<string, number> = {
      '1m': 60,
      '3m': 180,
      '5m': 300,
      '15m': 900,
      '1h': 3600,
      '4h': 14400,
    };
    const served = (interval: string, from: number, limit: number) => {
      const s = seconds[interval];
      return Array.from(
        { length: limit },
        (_, i) =>
          aggregate(
            Array.from({ length: s / 60 }, (_, k) => minute(from / 1000 + i * s + k * 60)),
            s,
          )[0],
      );
    };
    market.loadCandles.mockImplementation(
      async (_symbol: string, interval: string, from: number, limit = 1000) =>
        served(interval, from, limit),
    );
    market.loadHistory.mockImplementation(
      async (_symbol: string, interval: string, to: number, limit: number) =>
        served(interval, to - limit * seconds[interval] * 1000, limit),
    );

    await start();
    for (let i = 0; i < 5; i++) {
      await click('Siguiente vela');
    }
    // Seven minutes into the next 15 minutes: every timeframe has a bar in the making.
    await pickTimeframe('1m');
    for (let i = 0; i < 7; i++) {
      await click('Siguiente vela');
    }
    const bars: Record<string, Candle[]> = {};
    for (const tf of Object.keys(seconds)) {
      await pickTimeframe(tf);
      bars[tf] = chart().candles();
    }

    const pairs = [
      ['1m', '3m'],
      ['1m', '5m'],
      ['5m', '15m'],
      ['15m', '1h'],
      ['1h', '4h'],
    ];
    for (const [lower, higher] of pairs) {
      const from = bars[lower][0].time;
      const built = aggregate(bars[lower], seconds[higher]);
      const covered = bars[higher].filter((b) => b.time >= from);
      expect(covered.length, `${higher} from ${lower}`).toBeGreaterThan(1);
      expect(covered, `${higher} from ${lower}`).toEqual(built.slice(-covered.length));
    }
    // ...and they all end at the same moment, on the current price.
    const last = Object.values(bars).map((list) => list.at(-1)!.close);
    expect(new Set(last).size).toBe(1);
  });

  it('fetches more minutes before they run out', async () => {
    await start();
    await pickTimeframe('4h');
    await click('Siguiente vela');
    await click('Siguiente vela');
    // 480 of the first 1000 minutes replayed: the next chunk starts after the last one.
    expect(market.loadCandles).toHaveBeenLastCalledWith(
      'XAUUSDT',
      '1m',
      (begin + 999 * 60) * 1000,
      REPLAY_BARS,
      { background: true },
    );
    await fixture.whenStable();
    await click('Siguiente vela');
    await click('Siguiente vela');
    await click('Siguiente vela');
    expect(el.querySelector('.market .price')!.textContent).toContain('180');
  });

  it('shows an error and stays on the setup when the data cannot load', async () => {
    market.loadCandles.mockRejectedValueOnce(new Error('offline'));
    await start();
    expect(alert()).toContain('No se pudieron cargar los datos del mercado');
    expect(el.querySelector('form')).not.toBeNull();
    expect(practice.startSession).not.toHaveBeenCalled();
  });

  it('opens a trade from the order panel with a stop loss, then closes it', async () => {
    await start();
    // 0.01 lots at 100 is 1 unit: 1 USD of margin.
    expect(submitLabel()).toBe('Comprar 0.01 XAUUSDT MERCADO');
    await toggle('Stop loss');
    expect(chart().draft()).toMatchObject({ stopLoss: 99, quantity: 1 });
    expect(el.querySelector('.bracket .field')!.textContent).toContain('-1.00 USD');

    await setLevel('stop loss', '101');
    await submit();
    expect(alert()).toContain('por debajo');
    expect(practice.openTrade).not.toHaveBeenCalled();

    await setLevel('stop loss', '90');
    await submit();
    expect(practice.openTrade).toHaveBeenCalledWith(
      'session-1',
      'u1',
      expect.objectContaining({ side: 'long', entryPrice: 100, stopLoss: 90, quantity: 1 }),
    );
    // The order leaves the chart and the ticket is ready for the next one.
    expect(chart().draft()).toBeNull();
    await toggle('Take profit');
    expect(chart().draft()?.stopLoss).toBeNull();
    await toggle('Take profit');
    expect(el.textContent).toContain('Posiciones (1)');

    await click('Siguiente vela');
    expect(el.querySelector('.account')!.textContent).toContain('+1.00');
    await click('Cerrar');
    expect(practice.closeTrade).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({ exitPrice: 101, exitReason: 'manual', pnl: 1 }),
    );
    expect(practice.updateSummary).toHaveBeenCalledWith('session-1', {
      balance: 201,
      pnl: 1,
      tradeCount: 1,
    });
    await click('Historial (1)');
    expect(el.textContent).toContain('Manual');
  });

  it('shows the reward to risk of the ticket and sizes from the available balance', async () => {
    await start();
    await toggle('Take profit');
    await toggle('Stop loss');
    // SL 1% and TP 2% away from 100.
    expect(el.querySelector('.ratio')!.textContent).toContain('2.00');
    await toggle('Take profit');
    expect(el.querySelector('.ratio')).toBeNull();

    // 200 USD of free margin at 0.50 USD per 0.01 lots.
    await click('50%');
    expect(submitLabel()).toBe('Comprar 2.00 XAUUSDT MERCADO');
    await click('Máx.');
    expect(submitLabel()).toBe('Comprar 4.00 XAUUSDT MERCADO');
  });

  it('warns before an order risks more than 15 %, has no stop loss or turns after a loss', async () => {
    await start();
    const warnings = () =>
      [...el.querySelectorAll('.order-warnings li')].map((li) => li.textContent!.trim());
    expect(warnings()).toEqual(['Esta orden no tiene stop loss.']);
    await toggle('Stop loss');
    expect(warnings()).toEqual([]);
    // 10 USD a unit on 4 units of 200 = 20 %.
    chart().lotsChanged.emit('0.04');
    await fixture.whenStable();
    await setLevel('stop loss', '90');
    expect(warnings()).toEqual(['Esta orden arriesga 20% de la cuenta, más del 15%.']);

    // A one-click sell has no stop: the box under it says so, in amber.
    await pressed('.quick-sell');
    expect(el.querySelector('.quick-error.warn')?.textContent).toBe(
      'Esta orden no tiene stop loss.',
    );
    await click('Siguiente vela');
    await click('Cerrar');
    // It lost: buying right after is a turn around.
    await setLevel('stop loss', '99.9');
    expect(warnings()).toEqual([
      'Acabas de perder en la dirección contraria: ¿es una entrada planeada o una revancha?',
    ]);
  });

  it('drops a trade that could not be logged', async () => {
    await start();
    practice.openTrade.mockRejectedValueOnce(new Error('denied'));
    await submit();
    expect(alert()).toContain('No se pudo registrar la operación');
    expect(el.textContent).toContain('No tienes posiciones abiertas.');
  });

  it('sells in one click from the chart and closes it when the session ends', async () => {
    await start();
    await pressed('.quick-sell');
    expect(practice.openTrade).toHaveBeenCalledWith(
      'session-1',
      'u1',
      expect.objectContaining({ side: 'short', orderType: 'market', stopLoss: null }),
    );
    await click('Siguiente vela');
    await click('Estadísticas');
    expect(el.querySelector('app-session-stats')?.textContent).toContain(
      'Cierra operaciones para ver cómo evoluciona tu saldo.',
    );
    await click('Terminar sesión');
    await click('Sí, terminar sesión');

    expect(practice.closeTrade).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({ side: 'short', exitReason: 'sessionEnd', pnl: -1 }),
    );
    expect(practice.finishSession).toHaveBeenCalledWith('session-1', {
      balance: 199,
      pnl: -1,
      tradeCount: 1,
    });
    // Staff who follow the student hear of it.
    expect(quiet.notifications.notifyActivity).toHaveBeenCalledWith({
      type: 'practiceFinished',
      kind: 'practice',
      refId: 'session-1',
      contextId: null,
      title: '',
    });
    expect(el.textContent).toContain('Sesión terminada');
    expect(el.querySelector('app-session-stats .curve svg')?.getAttribute('aria-label')).toBe(
      'Saldo de 200 a 199 USD',
    );
    expect(chart().hideDates()).toBe(false);
    // A dotted line marks where the replay started.
    expect(chart().startTime()).toBe(begin);
    // The navigator steps through the trades, which the chart scrolls to.
    expect(chart().focusTrade()).toBeNull();
    await click('Siguiente ›');
    expect(chart().focusTrade()).toBe('t1');
    expect(el.querySelector('app-trade-navigator')!.textContent).toContain('Fin de sesión');

    await click('Nueva práctica');
    expect(el.querySelector('form')).not.toBeNull();
  });

  it('holds several positions and pending orders at once, as far as the margin goes', async () => {
    await start();
    // 1 lot at 100 ties up 50 USD of the 200 (49.50 for the limit at 99): four fit, five do not.
    chart().lotsChanged.emit('1');
    await fixture.whenStable();
    await pressed('.quick-buy');
    await pressed('.quick-sell');
    chart().orderAt.emit({ side: 'long', orderType: 'limit', price: 99 });
    await fixture.whenStable();
    chart().draftSubmitted.emit();
    await fixture.whenStable();
    expect(practice.openTrade).toHaveBeenCalledTimes(3);
    expect(el.textContent).toContain('Posiciones (2)');
    expect(el.textContent).toContain('Órdenes (1)');

    await pressed('.quick-buy');
    expect(el.textContent).toContain('Posiciones (3)');
    expect(el.querySelector('.quick-error:not(.warn)')).toBeNull();
    // The chart says how many trades are live; a tap opens their list.
    const count = el.querySelector<HTMLButtonElement>('.open-count')!;
    expect(count.querySelector('.count')!.textContent!.trim()).toBe('4');
    expect(count.textContent).toContain('3 posiciones · 1 orden');
    expect(count.querySelector('.pnl')!.textContent!.trim()).toBe('0.00 USD');
    await click('Órdenes (1)');
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    count.click();
    await fixture.whenStable();
    expect(button('Posiciones (3)').getAttribute('aria-pressed')).toBe('true');
    expect(scroll).toHaveBeenCalled();

    // Out of margin, the one-click box says why right under its buttons, not in the ticket.
    await pressed('.quick-buy');
    expect(practice.openTrade).toHaveBeenCalledTimes(4);
    expect(el.querySelector('.quick-error')?.textContent).toBe(
      'Margen insuficiente: la orden necesita 50.00 USD y tienes 0.50 USD libres. ' +
        'Con ese margen puedes abrir hasta 0.01 lotes.',
    );
    expect(el.querySelector('.order-error')).toBeNull();

    // Cancelling the pending order frees its margin for one more.
    await click('Órdenes (1)');
    await click('Cancelar');
    await pressed('.quick-buy');
    expect(practice.openTrade).toHaveBeenCalledTimes(5);
    expect(el.textContent).toContain('Posiciones (4)');
    expect(el.querySelector('.quick-error:not(.warn)')).toBeNull();
  });

  it('hides the one-click refusal after a few seconds', async () => {
    await start();
    expect(el.querySelector('.open-count')).toBeNull();
    chart().lotsChanged.emit('5');
    await fixture.whenStable();
    vi.useFakeTimers();
    try {
      // The refusal comes before any wait, so the click shows it at once.
      el.querySelector<HTMLButtonElement>('.quick-sell')!.click();
      fixture.detectChanges();
      expect(el.querySelector('.quick-error')?.textContent).toContain('hasta 4.00 lotes');
      vi.advanceTimersByTime(QUICK_ERROR_MS);
      fixture.detectChanges();
      expect(el.querySelector('.quick-error')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a past session for review', async () => {
    practice.sessionTrades.mockResolvedValue([
      {
        id: 'x',
        side: 'long',
        orderType: 'market',
        quantity: 1,
        entryPrice: 2000,
        entryTime: 1_000,
        placedTime: 1_000,
        stopLoss: null,
        takeProfit: null,
        status: 'closed',
        exitPrice: 1990,
        exitTime: 2_000,
        exitReason: 'manual',
        pnl: -10,
      },
    ]);
    await click('Ver práctica');
    expect(practice.sessionTrades).toHaveBeenCalledWith('old');
    expect(chart().focusTrade()).toBe('x');
    expect(el.querySelector('app-session-review')!.textContent).toContain('Operación 1 de 1');
    await click('Ocultar');
    expect(el.querySelector('app-session-review')).toBeNull();
  });

  it('adds and removes the stop loss of an open position', async () => {
    await start();
    await submit();
    await click('+ SL');
    expect(practice.updateLevels).toHaveBeenLastCalledWith(
      'session-1',
      expect.objectContaining({ id: 't1', stopLoss: 99, takeProfit: null }),
    );
    await pressed('button[aria-label="Quitar stop loss"]');
    expect(practice.updateLevels).toHaveBeenLastCalledWith(
      'session-1',
      expect.objectContaining({ id: 't1', stopLoss: null }),
    );
  });

  it("saves a position's moved lines together once confirmed on the chart", async () => {
    await start();
    await submit();
    chart().levelsMoved.emit({ target: 't1', levels: { stopLoss: 98, takeProfit: 104 } });
    await fixture.whenStable();
    expect(practice.updateLevels).toHaveBeenLastCalledWith(
      'session-1',
      expect.objectContaining({ id: 't1', stopLoss: 98, takeProfit: 104 }),
    );
  });

  const drag = async (move: LevelMove) => {
    chart().levelMoved.emit(move);
    await fixture.whenStable();
  };

  it('sets orders up from the chart\'s "+" menu and places them with their line\'s button', async () => {
    await start();
    // Nothing is on the chart until an order is added.
    expect(chart().trading()).toBe(true);
    expect(chart().draft()).toBeNull();

    // "+" → "Buy 0.01 @ 103 stop" draws the order, but places nothing yet.
    chart().orderAt.emit({ side: 'long', orderType: 'stop', price: 103 });
    await fixture.whenStable();
    expect(practice.openTrade).not.toHaveBeenCalled();
    expect(chart().draft()).toMatchObject({
      side: 'long',
      orderType: 'stop',
      price: 103,
      stopLoss: null,
      error: null,
    });
    expect(submitLabel()).toBe('Comprar 0.01 XAUUSDT STOP 103.000');

    // As a limit it keeps its price, which is on the wrong side of the market (100).
    chart().draftTypeChanged.emit('limit');
    await fixture.whenStable();
    expect(chart().draft()).toMatchObject({
      orderType: 'limit',
      price: 103,
      error: 'Una compra límite debe tener su precio por debajo del precio actual.',
    });
    // Dragged below the market it is fine; its SL tab adds a stop loss 1% away.
    await drag({ target: 'draft', field: 'price', price: 99 });
    chart().levelAdded.emit({ target: 'draft', field: 'stopLoss' });
    await fixture.whenStable();
    expect(chart().draft()).toMatchObject({ price: 99, stopLoss: 98.01, error: null });

    chart().draftSubmitted.emit();
    await fixture.whenStable();
    expect(practice.openTrade).toHaveBeenLastCalledWith(
      'session-1',
      'u1',
      expect.objectContaining({
        side: 'long',
        orderType: 'limit',
        orderPrice: 99,
        stopLoss: 98.01,
      }),
    );
    expect(el.textContent).toContain('Compra límite');
    // Once placed, the order being set up leaves the chart.
    expect(chart().draft()).toBeNull();

    // A market order sits on the price; its × discards it with its exits.
    chart().orderAt.emit({ side: 'short', orderType: 'limit', price: 103 });
    await fixture.whenStable();
    chart().draftTypeChanged.emit('market');
    chart().levelAdded.emit({ target: 'draft', field: 'takeProfit' });
    await fixture.whenStable();
    expect(chart().draft()).toMatchObject({ orderType: 'market', price: null, takeProfit: 98 });
    chart().draftDiscarded.emit();
    await fixture.whenStable();
    expect(chart().draft()).toBeNull();
    expect(practice.openTrade).toHaveBeenCalledTimes(1);

    // Working on the order panel brings the order back on the chart, without the old exits.
    await pressed('.side.sell');
    expect(chart().draft()).toMatchObject({ side: 'short', takeProfit: null });
  });

  it('adds a take profit to a position from its TP tab on the chart', async () => {
    await start();
    await pressed('.quick-buy');
    chart().levelAdded.emit({ target: 't1', field: 'takeProfit' });
    await fixture.whenStable();
    expect(practice.updateLevels).toHaveBeenLastCalledWith(
      'session-1',
      expect.objectContaining({ id: 't1', takeProfit: 102 }),
    );
  });

  it('takes the lot size from the chart too, in steps of 0.01', async () => {
    await start();
    const quick = el.querySelector<HTMLInputElement>('.quick input[aria-label="Lotes"]')!;
    quick.value = '0.034';
    quick.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(quick.value).toBe('0.03');
    expect(chart().lots()).toBe(0.03);
    expect(submitLabel()).toBe('Comprar 0.03 XAUUSDT MERCADO');

    chart().lotsChanged.emit('0.2');
    await fixture.whenStable();
    expect(quick.value).toBe('0.20');
    chart().lotsChanged.emit('0');
    await fixture.whenStable();
    expect(quick.value).toBe('0.01');
  });

  it('places a limit order that fills later, and drags its lines', async () => {
    await start();
    await click('Límite');
    // A buy limit starts just below the market (100), shown as a line to drag.
    expect(chart().draft()).toMatchObject({
      side: 'long',
      orderType: 'limit',
      price: 99.5,
      stopLoss: null,
      takeProfit: null,
    });
    await toggle('Stop loss');
    await toggle('Take profit');
    expect(chart().draft()).toMatchObject({ stopLoss: 98.505, takeProfit: 101.49 });

    await drag({ target: 'draft', field: 'price', price: 102 });
    await submit();
    expect(alert()).toContain(
      'Una compra límite debe tener su precio por debajo del precio actual.',
    );
    await drag({ target: 'draft', field: 'price', price: 99 });
    await drag({ target: 'draft', field: 'stopLoss', price: 98 });
    expect(submitLabel()).toBe('Comprar 0.01 XAUUSDT LÍMITE 99.000');
    await submit();
    expect(practice.openTrade).toHaveBeenCalledWith(
      'session-1',
      'u1',
      expect.objectContaining({
        orderType: 'limit',
        orderPrice: 99,
        stopLoss: 98,
        status: 'pending',
      }),
    );
    expect(el.textContent).toContain('Órdenes (1)');
    expect(el.textContent).toContain('Compra límite');

    const id: string = practice.newTradeId.mock.results.at(-1)!.value;
    // Dragging the pending order's take profit saves it; an invalid drag is refused.
    await drag({ target: id, field: 'takeProfit', price: 103 });
    expect(practice.updateLevels).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({ id, takeProfit: 103, orderPrice: 99 }),
    );
    await drag({ target: id, field: 'stopLoss', price: 99.5 });
    expect(alert()).toContain('stop loss');
    expect(practice.updateLevels).toHaveBeenCalledTimes(1);

    await click('Cancelar');
    expect(practice.cancelOrder).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({ id, status: 'cancelled' }),
    );
    expect(el.textContent).toContain('No tienes órdenes pendientes.');
  });

  it('fills a stop order when the price reaches it', async () => {
    await start();
    await click('Stop');
    expect(chart().draft()?.price).toBe(100.5);
    await submit();
    expect(practice.fillOrder).not.toHaveBeenCalled();
    // The next candle opens at 101, above the stop: it fills at the open.
    await click('Siguiente vela');
    expect(practice.fillOrder).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({ status: 'open', entryPrice: 101, orderType: 'stop' }),
    );
    expect(practice.updateSummary).toHaveBeenCalledWith('session-1', {
      balance: 200,
      pnl: 0,
      tradeCount: 1,
    });
  });

  const typeInto = async (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const ticketInput = (name: string) =>
    [...el.querySelectorAll<HTMLLabelElement>('.ticket label')]
      .find((l) => l.querySelector('.field-name')?.textContent?.trim().startsWith(name))
      ?.querySelector('input') ?? null;
  const banner = () => el.querySelector('.edit-banner')?.textContent ?? '';

  it('edits a pending order from the order panel: price, lots, SL and TP', async () => {
    await start();
    await click('Límite');
    await submit();
    const id: string = practice.newTradeId.mock.results.at(-1)!.value;
    expect(submitLabel()).toBe('Comprar 0.01 XAUUSDT LÍMITE 99.500');

    await click('Editar compra límite');
    expect(banner()).toContain('Editando: Compra límite');
    // It saves instead of placing, and keeps its side and order type.
    expect(el.querySelector('button.submit')).toBeNull();
    expect(el.querySelector<HTMLButtonElement>('.ticket .side.sell')!.disabled).toBe(true);
    expect(button('Mercado').disabled).toBe(true);
    expect(chart().draft()).toBeNull();
    expect(el.querySelector('tr.editing')!.textContent).toContain('Compra límite');

    // A price on the wrong side of the market is refused and the edit goes on.
    await typeInto(ticketInput('Precio de la orden')!, '101');
    await click('Guardar cambios');
    expect(alert()).toContain('por debajo del precio actual');
    expect(practice.updateLevels).not.toHaveBeenCalled();

    await typeInto(ticketInput('Precio de la orden')!, '99');
    await typeInto(ticketInput('Lotes')!, '0.05');
    await toggle('Stop loss');
    await setLevel('stop loss', '98');
    await click('Guardar cambios');
    expect(practice.updateLevels).toHaveBeenLastCalledWith(
      'session-1',
      expect.objectContaining({
        id,
        orderPrice: 99,
        entryPrice: 99,
        quantity: 5,
        stopLoss: 98,
        takeProfit: null,
      }),
    );
    expect(el.textContent).toContain('0.05');
    // The ticket is back as the student left it.
    expect(banner()).toBe('');
    expect(submitLabel()).toBe('Comprar 0.01 XAUUSDT LÍMITE 99.500');

    // Discarding leaves the order as it is.
    await click('Editar compra límite');
    expect(ticketInput('Lotes')!.value).toBe('0.05');
    await typeInto(ticketInput('Lotes')!, '1');
    await click('Descartar cambios');
    expect(practice.updateLevels).toHaveBeenCalledTimes(1);
    expect(banner()).toBe('');
  });

  it('edits only the SL and TP of an open position from the order panel', async () => {
    await start();
    await submit();
    await click('Editar posición de compra');
    expect(banner()).toContain('Editando posición de compra');
    expect(ticketInput('Precio de la orden')).toBeNull();
    expect(ticketInput('Lotes')!.disabled).toBe(true);
    expect(el.querySelector('.fractions')).toBeNull();

    await toggle('Take profit');
    await toggle('Stop loss');
    await setLevel('stop loss', '101');
    await click('Guardar cambios');
    expect(alert()).toContain('stop loss');
    expect(practice.updateLevels).not.toHaveBeenCalled();

    await setLevel('stop loss', '95');
    // The P/L at the stop counts from the entry (100), 1 unit.
    expect(el.querySelector('.bracket .field')!.textContent).toContain('+2.00 USD');
    await click('Guardar cambios');
    expect(practice.updateLevels).toHaveBeenLastCalledWith(
      'session-1',
      expect.objectContaining({ id: 't1', stopLoss: 95, takeProfit: 102, quantity: 1 }),
    );
    expect(banner()).toBe('');
  });

  it('ends the edit when the order fills meanwhile', async () => {
    await start();
    await click('Stop');
    await submit();
    await click('Editar compra stop');
    expect(banner()).toContain('Compra stop');
    // The next candle opens at 101, above the stop.
    await click('Siguiente vela');
    expect(practice.fillOrder).toHaveBeenCalled();
    expect(banner()).toBe('');
    expect(alert()).toContain('se ejecutó o se cerró');
    expect(el.querySelector('button.submit')).not.toBeNull();
  });

  it('ends the session by itself after the last candle', async () => {
    // 50 bars of 15 minutes and no more.
    market.loadCandles.mockImplementation(
      async (_symbol: string, interval: string, from: number, limit?: number) =>
        klines(interval, from, limit, 1 + 50 * 15),
    );
    await start();
    for (let i = 0; i < 50; i++) {
      button('Siguiente vela').click();
    }
    await fixture.whenStable();
    // No entry was made, so nothing is kept.
    expect(practice.finishSession).not.toHaveBeenCalled();
    expect(practice.deleteSession).toHaveBeenCalledExactlyOnceWith('session-1');
    expect(el.textContent).toContain('La sesión no se guardó');
  });
});

/** Bars of `seconds` made of consecutive smaller bars, as a chart platform builds them. */
function aggregate(candles: Candle[], seconds: number): Candle[] {
  const bars: Candle[] = [];
  for (const c of candles) {
    const time = Math.floor(c.time / seconds) * seconds;
    const last = bars.at(-1);
    if (last?.time === time) {
      bars[bars.length - 1] = {
        time,
        open: last.open,
        high: Math.max(last.high, c.high),
        low: Math.min(last.low, c.low),
        close: c.close,
      };
    } else {
      bars.push({ ...c, time });
    }
  }
  return bars;
}
