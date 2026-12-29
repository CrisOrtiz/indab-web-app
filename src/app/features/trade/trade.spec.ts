import { By } from '@angular/platform-browser';
import { quietFeatureFlags } from '../../core/features/testing';
import { AuthService } from '../../core/auth/auth.service';
import { TradeKeeper } from '../../core/trade-keeper/trade-keeper';
import { Component, TemplateRef, input, output, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DetachedRouteHandle, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import type {
  TradeAccount,
  TradeAccountState,
  TradeClosedTrade,
  TradeQuote,
} from '../../core/models/broker-trading';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { ChartSettingsService } from '../practice/chart-settings.service';
import { NewsService } from '../practice/news.service';
import { ReplayChart } from '../practice/replay-chart';
import { PushPrompt } from '../notifications/push-prompt';
import { Trade } from './trade';
import { TradeService } from './trade.service';
import { TradeSettingsService } from './symbols/trade-settings.service';
import { ChartDrawingsService } from './chart-drawings.service';
import { PriceAlertsService } from './price-alerts.service';
import { TradeSnapshotService } from './trade-snapshot.service';
import { TradeShareService } from './trade-share.service';
import type { TradeSnapshot } from './trade-snapshot';
import { ServerClock } from '../practice/server-clock';
import { STREAM_APP_CHECK, STREAM_SOCKET, STREAM_URL } from './live-stream.service';

/** The stream server's socket, answering as the server would. */
class StreamSocket {
  static last: StreamSocket | null = null;
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    StreamSocket.last = this;
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }
  send(data: string) {
    const m = JSON.parse(data) as Record<string, unknown>;
    this.sent.push(m);
    if (m['t'] === 'auth') this.say({ t: 'ready', at: 1 });
    if (m['t'] === 'history') {
      const bar = (time: number, close: number) => ({
        time,
        open: close,
        high: close,
        low: close,
        close,
        volume: 1,
      });
      this.say({ t: 'history', id: m['id'], bars: [bar(1000, 2650), bar(1005, 2651)] });
    }
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
  say(m: object) {
    setTimeout(() => this.onmessage?.({ data: JSON.stringify(m) }));
  }
}

/** The push prompt needs the signed-in user; its own spec covers it. */
@Component({ selector: 'app-push-prompt', template: '' })
class StubPushPrompt {
  readonly area = input<string>('');
}

@Component({
  selector: 'app-replay-chart',
  template:
    '<ng-template #aiTpl><p data-testid="stub-ai-card">Tarjeta de la IA</p></ng-template><ng-content />',
})
class StubChart {
  readonly aiOutside = input(false);
  readonly aiTemplate = viewChild<TemplateRef<unknown>>('aiTpl');
  readonly aiOpen = signal(false);
  readonly aiPicking = signal(false);
  readonly startAi = vi.fn(() => this.aiPicking.set(true));
  readonly openAiHistory = vi.fn();
  readonly openStrategy = vi.fn();
  readonly hold = vi.fn();
  readonly resume = vi.fn();
  readonly favoriteIndicators = input<readonly string[]>([]);
  readonly favoriteIndicatorsChange = output<string[]>();
  readonly favoriteTools = input<readonly unknown[]>([]);
  readonly favoriteToolsChange = output<unknown>();
  readonly drawingStyles = input<unknown>({});
  readonly drawingStylesChange = output<unknown>();
  readonly drawingTemplates = input<unknown>({});
  readonly drawingTemplatesChange = output<unknown>();
  readonly candles = input<unknown[]>([]);
  readonly drawings = input<unknown[]>([]);
  readonly drawingsChange = output<unknown[]>();
  readonly paneSizes = input<unknown>({});
  readonly paneSizesChange = output<unknown>();
  readonly trades = input<unknown[]>([]);
  readonly draft = input<unknown>(null);
  readonly checkTrade = input<unknown>(null);
  readonly autoSave = input(false);
  readonly editable = input(false);
  readonly tradeEdit = output<string>();
  readonly warningShown = output<string>();
  readonly barSeconds = input(0);
  readonly profileBars = input<unknown>(null);
  readonly barCloseAt = input<number | null>(null);
  readonly fitAll = input(false);
  readonly trading = input(false);
  readonly positionBoxes = input(true);
  readonly tradePaths = input(false);
  readonly symbol = input('');
  readonly lots = input(0);
  readonly lotUnits = input(100);
  readonly money = input<unknown>(null);
  readonly indicators = input<unknown>(null);
  readonly indicatorConfigs = input<unknown>(null);
  readonly appearance = input<unknown>({});
  readonly appearanceChange = output<unknown>();
  readonly chartTypes = input(false);
  readonly chartType = input<unknown>('candles');
  readonly chartTypeChange = output<string>();
  readonly showNews = input(true);
  readonly news = input<unknown[]>([]);
  readonly newsSwitch = input(true);
  readonly ai = input(false);
  readonly aiGoTo = output<unknown>();
  readonly indicatorsChange = output<string[]>();
  readonly indicatorConfigsChange = output<unknown>();
  readonly levelMoved = output<unknown>();
  readonly levelsMoved = output<unknown>();
  readonly levelRemoved = output<unknown>();
  readonly levelAdded = output<unknown>();
  readonly tradeClosed = output<string>();
  readonly draftSubmitted = output<void>();
  readonly draftDiscarded = output<void>();
  readonly draftTypeChanged = output<unknown>();
  readonly orderAt = output<unknown>();
  readonly lotsChanged = output<string>();
  readonly olderNeeded = output<void>();
  readonly fullscreenTarget = input<HTMLElement | null>(null);
  readonly alerts = input<unknown[]>([]);
  readonly alertable = input(false);
  readonly alertsButton = input(false);
  readonly alertAdded = output<unknown>();
  readonly alertMoved = output<unknown>();
  readonly alertRemoved = output<string>();
  readonly alertsOpen = output<void>();
}

const demo: TradeAccount = {
  ctidTraderAccountId: 1001,
  isLive: false,
  traderLogin: 5550001,
  brokerName: 'Pepperstone',
  tradable: true,
};
const live: TradeAccount = {
  ...demo,
  ctidTraderAccountId: 1002,
  isLive: true,
  traderLogin: 5550002,
};
const gold = {
  id: 41,
  name: 'XAUUSD',
  description: 'Gold',
  digits: 2,
  pipPosition: 1,
  lotSize: 10_000,
  minVolume: 100,
  maxVolume: 1_000_000,
  stepVolume: 100,
};
const state = (extra: Partial<TradeAccountState> = {}): TradeAccountState => ({
  balance: 10_000,
  equity: 10_004,
  positions: [
    {
      id: 9,
      symbolId: 41,
      side: 'buy',
      volume: 200,
      entry: 2650,
      stopLoss: null,
      takeProfit: null,
      openedAt: 0,
      pnl: 4,
    },
  ],
  orders: [],
  quote: { bid: 2652, ask: 2652.2, at: Date.now() },
  ...extra,
});

function fakeTrade(accounts: TradeAccount[]) {
  return {
    accounts: vi.fn(async () => accounts),
    symbols: vi.fn(async () => [
      { id: 1, name: 'EURUSD', description: '' },
      { id: 41, name: 'XAUUSD', description: '' },
    ]),
    symbol: vi.fn(async (_account: number, id: number) =>
      id === 1
        ? {
            ...gold,
            id: 1,
            name: 'EURUSD',
            description: 'Euro',
            digits: 5,
            pipPosition: 4,
            lotSize: 10_000_000,
            minVolume: 100_000,
            stepVolume: 100_000,
          }
        : gold,
    ),
    bars: vi.fn(async () => [{ time: 600, open: 1, high: 2, low: 1, close: 2 }]),
    state: vi.fn(async () => state()),
    quote: vi.fn(async (): Promise<TradeQuote | null> => ({
      bid: 2660,
      ask: 2660.2,
      at: Date.now() + 1,
    })),
    order: vi.fn(async () => ({ status: 'filled', positionId: 10, orderId: null })),
    close: vi.fn(async () => undefined),
    amend: vi.fn(async () => undefined),
    amendOrder: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
    history: vi.fn(async (): Promise<TradeClosedTrade[]> => [
      {
        id: 77,
        positionId: 5,
        symbolId: 41,
        side: 'sell' as const,
        volume: 100,
        entry: 2670,
        exit: 2650.5,
        openedAt: null,
        closedAt: Date.UTC(2026, 11, 9, 15, 30),
        pnl: 19.5,
      },
    ]),
    start: vi.fn(async () => 'https://id.ctrader.com/x'),
    unlink: vi.fn(async () => undefined),
  };
}

const favorites = signal<string[]>([]);
const settings = {
  favorites,
  recents: signal<string[]>([]),
  load: vi.fn(async () => undefined),
  toggleFavorite: vi.fn(async (name: string) =>
    favorites.update((list) =>
      list.includes(name) ? list.filter((n) => n !== name) : [...list, name],
    ),
  ),
  addRecent: vi.fn(async () => undefined),
  period: signal<'M15' | 'H1'>('M15'),
  setPeriod: vi.fn(async () => undefined),
};

/** Drawings kept per symbol, in memory. */
const drawingStore = new Map<string, unknown[]>();
const drawingsService = {
  load: vi.fn(async (symbol: string) => drawingStore.get(symbol) ?? []),
  save: vi.fn((symbol: string, list: unknown[]) => drawingStore.set(symbol, list)),
  flush: vi.fn(async () => undefined),
};

const alertsService = {
  watch: vi.fn((next: (alerts: unknown[]) => void) => {
    next([]);
    return () => undefined;
  }),
  add: vi.fn(async () => undefined),
  edit: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
};

/** Operar's last screen, kept in memory instead of this browser. */
let kept: TradeSnapshot | null = null;
const shareImage = {
  blob: new Blob(['png'], { type: 'image/png' }),
  url: 'blob:share',
  name: 'indab-XAUUSD-20261209-1530.png',
  title: 'Imagen de la operación de XAUUSD',
  card: { symbol: 'XAUUSD', mode: 'money' as const, balance: 1000 },
};
const shares = {
  prepare: vi.fn(async () => shareImage),
  share: vi.fn(async () => 'shared' as const),
  release: vi.fn(),
  savedMode: vi.fn(() => 'money' as const),
  saveMode: vi.fn(),
  redraw: vi.fn(async () => shareImage),
};
const snapshots = {
  read: vi.fn(() => kept),
  write: vi.fn((snap: TradeSnapshot) => (kept = snap)),
  clear: vi.fn(() => (kept = null)),
};

/** The ticket's stop loss switch. */
const stopSwitch = (el: HTMLElement) =>
  [...el.querySelectorAll('.bracket')]
    .find((b) => b.textContent!.includes('Stop loss'))!
    .querySelector<HTMLInputElement>('input[role="switch"]')!;

const chartType = signal('candles');
/** Whether the user also has Fondeos, for the button that goes there. */
const hasFunding = signal(false);
const saveChartType = vi.fn(async (type: string) => chartType.set(type));

describe('Trade', () => {
  beforeEach(() => {
    localStorage.clear();
    favorites.set([]);
    settings.period.set('M15');
    drawingStore.clear();
    vi.clearAllMocks();
    chartType.set('candles');
    saveChartType.mockClear();
    kept = null;
    hasFunding.set(false);
  });

  const render = async (trade: ReturnType<typeof fakeTrade>, stream = false) => {
    StreamSocket.last = null;
    TestBed.configureTestingModule({
      imports: [Trade],
      providers: [
        ...quietFeatureFlags().providers,
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            user: signal({ uid: 'ana', getIdToken: async () => 'id-token' }),
            hasFunding,
            isSuperAdmin: () => stream,
          },
        },
        ...(stream
          ? [
              { provide: STREAM_URL, useValue: 'wss://stream.test/stream' },
              { provide: STREAM_APP_CHECK, useValue: async () => 'app-check' },
              {
                provide: STREAM_SOCKET,
                useValue: () => {
                  vi.stubGlobal('WebSocket', Object.assign(StreamSocket, { OPEN: 1 }));
                  return new StreamSocket() as unknown as WebSocket;
                },
              },
            ]
          : []),
        { provide: TradeService, useValue: trade },
        { provide: TradeSettingsService, useValue: settings },
        { provide: ChartDrawingsService, useValue: drawingsService },
        { provide: PriceAlertsService, useValue: alertsService },
        { provide: TradeSnapshotService, useValue: snapshots },
        { provide: TradeShareService, useValue: shares },
        {
          provide: ChartSettingsService,
          useValue: {
            load: vi.fn(),
            indicators: () => null,
            configs: () => ({}),
            saveIndicators: vi.fn(),
            saveConfigs: vi.fn(),
            appearance: () => ({}),
            saveAppearance: vi.fn(),
            chartType: chartType.asReadonly(),
            saveChartType,
            favoriteIndicators: () => [],
            saveFavoriteIndicators: vi.fn(),
            favoriteTools: () => [],
            saveFavoriteTools: vi.fn(),
            drawingStyles: () => ({}),
            drawingTemplates: () => ({}),
            saveDrawingStyles: vi.fn(),
            paneSizes: () => ({}),
            savePaneSizes: vi.fn(),
          },
        },
        { provide: NewsService, useValue: { feed: () => signal([]) } },
        { provide: ServerClock, useValue: { now: () => Date.now(), sync: async () => undefined } },
      ],
    });
    TestBed.overrideComponent(Trade, {
      remove: { imports: [ReplayChart, PushPrompt] },
      add: { imports: [StubChart, StubPushPrompt] },
    });
    const fixture = TestBed.createComponent(Trade);
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };

  it('asks for consent before connecting when no account is linked', async () => {
    const trade = fakeTrade([]);
    const { fixture, el } = await render(trade);
    const button = el.querySelector<HTMLButtonElement>('.connect .btn')!;
    expect(el.textContent).toContain('Conecta tu cTrader para operar');
    expect(button.disabled).toBe(true);
    el.querySelector<HTMLInputElement>('.consent input')!.click();
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
  });

  it('opens the gold chart of the demo account with positions and the ticket', async () => {
    localStorage.setItem('indab.trade.oneClick', '1');
    const trade = fakeTrade([demo, live]);
    const { el } = await render(trade);
    expect(trade.symbol).toHaveBeenCalledWith(1001, 41);
    expect(trade.bars).toHaveBeenCalledWith(1001, 41, 'M15');
    expect(el.querySelector('.ticket')).not.toBeNull();
    expect(el.querySelector('.quick-buy')!.textContent).toContain('2,652.20');
    const row = el.querySelector('[data-testid="trade-positions"] tbody tr')!;
    expect(row.textContent).toContain('XAUUSD');
    expect(row.textContent).toContain('0.02');
    expect(row.textContent).toContain('+4.00');
  });

  it('goes to the Fondeo of the same cTrader account in one tap', async () => {
    let { el } = await render(fakeTrade([demo, live]));
    expect(el.querySelector('[data-testid="trade-to-funding"]')).toBeNull();
    TestBed.resetTestingModule();
    hasFunding.set(true);
    ({ el } = await render(fakeTrade([demo, live])));
    const link = el.querySelector('[data-testid="trade-to-funding"]')!;
    expect(link.getAttribute('href')).toBe('/academy/funding?ctid=1001');
    expect(link.textContent).toContain('Fondeos');
  });

  it('slows down while kept off screen and publishes its open positions', async () => {
    const trade = fakeTrade([demo, live]);
    const { fixture } = await render(trade);
    const keeper = TestBed.inject(TradeKeeper);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    await vi.waitFor(() => expect(keeper.open()?.count).toBeGreaterThan(0));
    expect(keeper.open()!.symbols).toContain('XAUUSD');
    const quotes = trade.quote.mock.calls.length;
    // Left for Fondeos: told during the navigation, with no change detection on this page (its
    // view is off screen then), the chart leaves full screen at once (Cris, 2026-12-22).
    keeper.keep({} as DetachedRouteHandle);
    expect(chart.hold).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 1100));
    expect(trade.quote.mock.calls.length).toBe(quotes);
    keeper.keep(null);
    expect(chart.resume).toHaveBeenCalledTimes(1);
    await fixture.whenStable();
    await vi.waitFor(() => expect(trade.quote.mock.calls.length).toBeGreaterThan(quotes));
  });

  it("shows the chart's AI in a tab of the ticket, so it never covers the chart", async () => {
    const { fixture, el } = await render(fakeTrade([demo]));
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    expect(chart.aiOutside()).toBe(true);
    const ticket = el.querySelector<HTMLElement>('aside.ticket')!;
    const tab = el.querySelector<HTMLButtonElement>('[data-testid="trade-ai-tab"]')!;
    const orderTab = el.querySelector<HTMLButtonElement>('[data-testid="trade-order-tab"]')!;
    const panel = () => el.querySelector<HTMLElement>('[data-testid="trade-ai-panel"]')!;
    const form = el.querySelector<HTMLFieldSetElement>('fieldset.ticket-fields')!;
    expect(tab.textContent).toContain('IA');
    expect(orderTab.textContent?.trim()).toBe('Operar');
    expect(orderTab.getAttribute('aria-pressed')).toBe('true');
    expect(panel().hidden).toBe(true);
    expect(form.hidden).toBe(false);

    // The tab starts a range on the chart and says what to mark.
    tab.click();
    await settle();
    expect(chart.startAi).toHaveBeenCalledTimes(1);
    expect(tab.getAttribute('aria-pressed')).toBe('true');
    expect(ticket.classList).toContain('ai-on');
    expect(orderTab.getAttribute('aria-pressed')).toBe('false');
    expect(panel().hidden).toBe(false);
    // The AI tab is the chat alone: the whole order form, prices included, waits in the other.
    expect(form.hidden).toBe(true);
    expect(panel().textContent).toContain('Marca en el gráfico la primera y la última vela');
    panel().querySelector<HTMLButtonElement>('[data-testid="trade-ai-history"]')!.click();
    expect(chart.openAiHistory).toHaveBeenCalled();
    panel().querySelector<HTMLButtonElement>('[data-testid="trade-ai-strategy"]')!.click();
    expect(chart.openStrategy).toHaveBeenCalled();

    // The range is picked: the chart's card shows in the tab.
    chart.aiPicking.set(false);
    chart.aiOpen.set(true);
    await settle();
    expect(panel().textContent).toContain('Tarjeta de la IA');
    expect(panel().textContent).not.toContain('Marca en el gráfico');

    // The other tab brings the whole order form back; the card stays on the page for the way back.
    orderTab.click();
    await settle();
    expect(orderTab.getAttribute('aria-pressed')).toBe('true');
    expect(ticket.classList).not.toContain('ai-on');
    expect(panel().hidden).toBe(true);
    expect(form.hidden).toBe(false);
    expect(el.querySelector('[data-testid="stub-ai-card"]')).not.toBeNull();
    tab.click();
    await settle();
    expect(chart.startAi).toHaveBeenCalledTimes(1);
    expect(panel().hidden).toBe(false);

    // Closed, the ticket shows the order; the chart's own AI button opens the tab again.
    chart.aiOpen.set(false);
    await settle();
    expect(panel().hidden).toBe(true);
    expect(orderTab.getAttribute('aria-pressed')).toBe('true');
    chart.aiPicking.set(true);
    await settle();
    expect(panel().hidden).toBe(false);
    chart.aiPicking.set(false);
    await settle();
    expect(ticket.classList).not.toContain('ai-on');
  });

  it('leaves no order on the chart while the AI tab is open (Cris, 2026-12-15)', async () => {
    const { fixture, el } = await render(fakeTrade([demo]));
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const tab = el.querySelector<HTMLButtonElement>('[data-testid="trade-ai-tab"]')!;
    const orderTab = el.querySelector<HTMLButtonElement>('[data-testid="trade-order-tab"]')!;
    // A tap on the tab focuses it, which used to start a buy order over the chart.
    tab.focus();
    tab.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    tab.click();
    await settle();
    expect(chart.draft()).toBeNull();
    // Nor does anything in the AI panel.
    const pick = el.querySelector<HTMLButtonElement>('[data-testid="trade-ai-history"]')!;
    pick.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await settle();
    expect(chart.draft()).toBeNull();
    // Back on the order tab, the order starts when the user works on the form.
    orderTab.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    orderTab.click();
    await settle();
    expect(chart.draft()).toBeNull();
    const buy = el.querySelector<HTMLButtonElement>('.side.buy')!;
    buy.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await settle();
    expect(chart.draft()).not.toBeNull();
    // An order in progress hides while the AI tab shows and comes back with the form.
    tab.click();
    await settle();
    expect(chart.draft()).toBeNull();
    orderTab.click();
    await settle();
    expect(chart.draft()).not.toBeNull();
  });

  it("offers the chart types and keeps the user's pick", async () => {
    chartType.set('heikin');
    const { fixture } = await render(fakeTrade([demo]));
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    expect(chart.chartTypes()).toBe(true);
    expect(chart.chartType()).toBe('heikin');
    chart.chartTypeChange.emit('area');
    expect(saveChartType).toHaveBeenCalledWith('area');
  });

  it("puts back each symbol's drawings and the timeframe the user left", async () => {
    settings.period.set('H1');
    drawingStore.set('XAUUSD', [{ id: 1, kind: 'hline', price: 2650 }]);
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    expect(trade.bars).toHaveBeenCalledWith(1001, 41, 'H1');
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    expect(chart.drawings()).toEqual([{ id: 1, kind: 'hline', price: 2650 }]);
    const drawn = [
      { id: 1, kind: 'hline', price: 2650 },
      { id: 2, kind: 'hline', price: 2660 },
    ];
    chart.drawingsChange.emit(drawn);
    expect(drawingsService.save).toHaveBeenCalledWith('XAUUSD', drawn);
    // Hiding or leaving the page writes what waits.
    document.dispatchEvent(new Event('visibilitychange'));
    expect(drawingsService.flush).toHaveBeenCalled();
  });

  it('shows lots for positions in any symbol, not only the one on the chart', async () => {
    const trade = fakeTrade([demo]);
    const euro = { ...state().positions[0], id: 11, symbolId: 1, volume: 5_000_000, entry: 1.1 };
    trade.state.mockResolvedValue(state({ positions: [euro] }));
    const { fixture, el } = await render(trade);
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(trade.symbol).toHaveBeenCalledWith(1001, 1);
    const row = el.querySelector('[data-testid="trade-positions"] tbody tr')!;
    expect(row.textContent).toContain('EURUSD');
    expect(row.textContent).toContain('0.5');
  });

  it("opens a row's symbol on the chart when it is tapped, in the book and the history", async () => {
    const trade = fakeTrade([demo]);
    const euro = { ...state().positions[0], id: 11, symbolId: 1, volume: 5_000_000, entry: 1.1 };
    trade.state.mockResolvedValue(state({ positions: [state().positions[0], euro] }));
    const { fixture, el } = await render(trade);
    const settle = async () => {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    const links = () => [
      ...el.querySelectorAll<HTMLButtonElement>('[data-testid="trade-symbol-link"]'),
    ];
    expect(links().map((l) => l.textContent!.trim())).toEqual(['XAUUSD', 'EURUSD']);
    expect(links()[1].getAttribute('aria-label')).toBe('Ver gráfico de EURUSD');
    expect(links().map((l) => l.getAttribute('aria-current'))).toEqual(['true', null]);

    trade.bars.mockClear();
    links()[1].click();
    await settle();
    expect(trade.bars).toHaveBeenCalledWith(1001, 1, 'M15');
    expect(links().map((l) => l.getAttribute('aria-current'))).toEqual([null, 'true']);

    // The symbol already on the chart only brings the chart into view.
    trade.bars.mockClear();
    links()[1].click();
    await settle();
    expect(trade.bars).not.toHaveBeenCalled();

    // A closed trade's symbol does the same.
    el.querySelector<HTMLButtonElement>('[data-testid="trade-history-tab"]')!.click();
    await settle();
    const closed = el.querySelector<HTMLButtonElement>(
      '[data-testid="trade-history"] [data-testid="trade-symbol-link"]',
    )!;
    expect(closed.textContent!.trim()).toBe('XAUUSD');
    closed.click();
    await settle();
    expect(trade.bars).toHaveBeenCalledWith(1001, 41, 'M15');
  });

  it('reads a symbol once more after the read limit (TOO_FAST) and keeps the latest pick', async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    const component = fixture.componentInstance;
    const tooFast = { code: 'functions/resource-exhausted', details: { code: 'TOO_FAST' } };
    vi.useFakeTimers();
    try {
      trade.symbol.mockClear();
      trade.symbol.mockRejectedValueOnce(tooFast);
      const pick = component['selectSymbol'](1);
      await vi.advanceTimersByTimeAsync(3_000);
      await pick;
      expect(trade.symbol).toHaveBeenCalledTimes(2);
      expect(component['symbol']()?.id).toBe(1);
      expect(component['error']()).toBeNull();

      // Gold waits for the limit, the euro is picked meanwhile: the euro stays, no error.
      trade.symbol.mockRejectedValueOnce(tooFast);
      const slow = component['selectSymbol'](41);
      const fast = component['selectSymbol'](1);
      await vi.advanceTimersByTimeAsync(3_000);
      await Promise.all([slow, fast]);
      expect(component['symbol']()?.id).toBe(1);
      expect(component['error']()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("never draws a new symbol's price on the old symbol's candles while its bars load", async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const component = fixture.componentInstance;
    const bars = () => component['bars']() as { time: number; low: number; close: number }[];
    const loading = () => el.querySelector('[data-testid="trade-bars-loading"]');
    expect(bars().length).toBeGreaterThan(0);
    expect(loading()).toBeNull();

    // The euro's bars take a while; its price comes in meanwhile.
    let answer!: (bars: unknown) => void;
    trade.bars.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)) as never);
    trade.state.mockResolvedValueOnce(state({ quote: { bid: 1.05, ask: 1.0501, at: Date.now() } }));
    const pick = component['selectSymbol'](1);
    await vi.waitFor(() => expect(component['symbol']()?.id).toBe(1));
    await fixture.whenStable();
    fixture.detectChanges();
    // Gold's candles are gone: none of them gets the euro's 1.05 as its low.
    expect(bars()).toEqual([]);
    expect(loading()?.textContent?.trim()).toBe('Cargando velas…');
    // The timeframe can still be changed while it loads.
    const menu = el.querySelector<HTMLButtonElement>('[data-testid="timeframe-menu"]')!;
    expect(menu.disabled).toBe(false);

    const time = Math.floor(Date.now() / 1000 / 900) * 900;
    answer([{ time, open: 1.04, high: 1.06, low: 1.04, close: 1.05 }]);
    await pick;
    await fixture.whenStable();
    fixture.detectChanges();
    expect(bars().every((b) => b.low < 2)).toBe(true);
    expect(bars().length).toBeGreaterThan(0);
    expect(loading()).toBeNull();
  });

  it('keeps the latest timeframe picked while an earlier one still loads', async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as {
      bars(): { time: number; close: number }[];
      loadingBars(): boolean;
      setPeriod(period: string): Promise<void>;
    };
    let late!: (bars: unknown) => void;
    trade.bars.mockReturnValueOnce(new Promise((resolve) => (late = resolve)) as never);
    const slow = page.setPeriod('H1');
    trade.bars.mockResolvedValueOnce([{ time: 3600, open: 1, high: 5, low: 1, close: 4 }]);
    await page.setPeriod('H4');
    // The hour's bars answer after the four hours': they are dropped.
    late([{ time: 7200, open: 1, high: 9, low: 1, close: 8 }]);
    await slow;
    expect(page.bars()[0]).toMatchObject({ time: 3600, close: 4 });
    expect(page.loadingBars()).toBe(false);
  });

  it("reads a timeframe's bars again after the read limit (TOO_FAST)", async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as {
      bars(): { time: number; close: number }[];
      error(): string | null;
      setPeriod(period: string): Promise<void>;
    };
    const tooFast = { code: 'functions/resource-exhausted', details: { code: 'TOO_FAST' } };
    vi.useFakeTimers();
    try {
      trade.bars.mockClear();
      trade.bars
        .mockRejectedValueOnce(tooFast)
        .mockResolvedValueOnce([{ time: 3600, open: 1, high: 5, low: 1, close: 4 }]);
      const pick = page.setPeriod('H1');
      await vi.advanceTimersByTimeAsync(3_000);
      await pick;
      expect(trade.bars).toHaveBeenCalledTimes(2);
      expect(page.bars()[0]).toMatchObject({ time: 3600, close: 4 });
      expect(page.error()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads an account's symbols again until the read limit (TOO_FAST) lets them through", async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    const component = fixture.componentInstance;
    vi.useFakeTimers();
    try {
      const tooFast = { code: 'functions/resource-exhausted', details: { code: 'TOO_FAST' } };
      trade.symbols.mockClear();
      trade.symbols.mockRejectedValueOnce(tooFast).mockRejectedValueOnce(tooFast);
      const pick = component['selectAccount'](demo.ctidTraderAccountId);
      await vi.advanceTimersByTimeAsync(6_000);
      await pick;
      expect(trade.symbols).toHaveBeenCalledTimes(3);
      expect(component['symbol']()).not.toBeNull();
      expect(component['error']()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('picks symbols from the search window, stars favourites and shows the market status', async () => {
    const trade = fakeTrade([demo]);
    trade.state.mockResolvedValue(
      state({ market: { state: 'closed', changeAt: Date.now() + 90 * 60_000, holiday: false } }),
    );
    const { fixture, el } = await render(trade);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="market-status"]')!.textContent).toContain(
      'Mercado cerrado · abre en 1 h 30 min',
    );
    const dialog = el.querySelector<HTMLDialogElement>('[data-testid="symbol-picker"]')!;
    dialog.showModal = vi.fn();
    dialog.close = vi.fn();
    el.querySelector<HTMLButtonElement>('[data-testid="trade-symbol"]')!.click();
    fixture.detectChanges();
    const search = dialog.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'eur';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const rows = dialog.querySelectorAll('.list li');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('EURUSD');
    expect(rows[0].textContent).toContain('Forex');
    rows[0].querySelector<HTMLButtonElement>('.star')!.click();
    fixture.detectChanges();
    expect(settings.toggleFavorite).toHaveBeenCalledWith('EURUSD');
    rows[0].querySelector<HTMLButtonElement>('.row')!.click();
    await fixture.whenStable();
    expect(trade.symbol).toHaveBeenLastCalledWith(1001, 1);
  });

  it('moves the price every second between account reads', async () => {
    localStorage.setItem('indab.trade.oneClick', '1');
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    expect(el.querySelector('.quick-buy')!.textContent).toContain('2,652.20');
    await (
      fixture.componentInstance as unknown as { refreshQuote(): Promise<void> }
    ).refreshQuote();
    fixture.detectChanges();
    // With the chart's bar size, so cTrader's forming bar comes along.
    expect(trade.quote).toHaveBeenCalledWith(1001, 41, 'M15');
    expect(el.querySelector('.quick-buy')!.textContent).toContain('2,660.20');
  });

  it('takes every price from the stream and offers seconds candles to the superadmin', async () => {
    localStorage.setItem('indab.trade.oneClick', '1');
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade, true);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="trade-stream"]')?.textContent).toContain(
        'Tiempo real',
      );
    });
    // A dot (with its words on big screens; phones hide them) that explains itself on tap.
    expect(el.querySelector('[data-testid="trade-stream"] .tip-button .dot')).not.toBeNull();
    expect(el.querySelector('[data-testid="trade-stream"] .words')?.textContent).toContain(
      'Tiempo real',
    );
    // In full screen the badge goes away, so the phone toolbar keeps its exit button in view.
    const full = (fixture.componentInstance as unknown as { full: { set(v: boolean): void } })
      .full;
    full.set(true);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="trade-stream"]')).toBeNull();
    full.set(false);
    fixture.detectChanges();
    const socket = StreamSocket.last!;
    expect(socket.sent[0]).toEqual({ t: 'auth', idToken: 'id-token', appCheck: 'app-check' });
    expect(socket.sent).toContainEqual({ t: 'watch', account: 1001, symbolId: 41 });
    // Prices come from the stream: the trade function is not asked every second any more.
    const page = fixture.componentInstance as unknown as {
      refreshQuote(): Promise<void>;
      pickTimeframe(v: string): Promise<void>;
      periodOptions(): { value: string }[];
      bars(): { time: number; close: number }[];
    };
    await page.refreshQuote();
    expect(trade.quote).not.toHaveBeenCalled();
    socket.say({ t: 'q', s: 41, a: 2670.4, p: [2669.9, 2670.2], at: Date.now() });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('.quick-buy')!.textContent).toContain('2,670.40');
    });
    // Seconds timeframes only while the stream is live; their bars come from the stream.
    expect(page.periodOptions().map((o) => o.value)).toEqual(
      expect.arrayContaining(['S1', 'S5', 'S15', 'S30', 'M1']),
    );
    const barsAsked = trade.bars.mock.calls.length;
    await page.pickTimeframe('S5');
    fixture.detectChanges();
    expect(socket.sent).toContainEqual(
      expect.objectContaining({ t: 'history', account: 1001, symbolId: 41, seconds: 5 }),
    );
    expect(
      page
        .bars()
        .slice(0, 2)
        .map((b) => b.close),
    ).toEqual([2650, 2651]);
    expect(trade.bars.mock.calls.length).toBe(barsAsked);
    // The seconds timeframe is never saved as the user's.
    expect(settings.setPeriod).not.toHaveBeenCalledWith('S5');
    // The stream lost: back to cTrader's timeframe.
    socket.close();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.periodOptions().some((o) => o.value === 'S5')).toBe(false);
    });
    expect(trade.bars.mock.calls.length).toBeGreaterThan(barsAsked);
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  it('sends a market buy with a stop loss from the ticket and refreshes', async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    stopSwitch(el).click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="trade-submit"]')!.click();
    await fixture.whenStable();
    expect(trade.order).toHaveBeenCalledWith(1001, {
      symbolId: 41,
      side: 'buy',
      kind: 'market',
      volume: 100,
      stopLoss: 2650.2,
    });
    fixture.detectChanges();
    expect(el.textContent).toContain('Orden ejecutada');
  });

  it('splits an order into partial take profits, each closing its share (Cris, 2026-12-21)', async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const q = <T extends Element = HTMLElement>(id: string) =>
      el.querySelector<T & HTMLElement>(`[data-testid="${id}"]`)!;
    fixture.componentInstance['setLots'](0.03);
    stopSwitch(el).click();
    fixture.detectChanges();
    // Four TPs can't share 0.03 lots: each part needs 0.01 at least.
    q('trade-tp-count-4').click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.tp-part')).toHaveLength(4);
    expect(q<HTMLButtonElement>('trade-submit').disabled).toBe(true);
    expect(el.textContent).toContain('necesita al menos el lote mínimo');
    // Three TPs: 33 / 33 / 34 % of 0.03 is 0.01 each, the TPs spread from the entry out.
    q('trade-tp-count-3').click();
    fixture.detectChanges();
    expect([...el.querySelectorAll('.tp-lots')].map((e) => e.textContent!.trim())).toEqual([
      '0.01 lotes',
      '0.01 lotes',
      '0.01 lotes',
    ]);
    // The TP1 typed farther than TP2 goes second: parts go nearest first.
    const tp = (n: number) => q<HTMLInputElement>(`trade-tp-price-${n}`);
    const [a, b, c] = [1, 2, 3].map((n) => Number(tp(n).value));
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
    tp(1).value = String(b + 0.5);
    tp(1).dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(q<HTMLButtonElement>('trade-submit').disabled).toBe(false);
    q<HTMLButtonElement>('trade-submit').click();
    await fixture.whenStable();
    const sent = (trade.order.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('takeProfit');
    expect(sent).toMatchObject({ symbolId: 41, side: 'buy', kind: 'market', volume: 300 });
    expect(sent['parts']).toEqual([
      { volume: 100, takeProfit: b },
      { volume: 100, takeProfit: b + 0.5 },
      { volume: 100, takeProfit: c },
    ]);
    fixture.detectChanges();
    expect(el.textContent).toContain('en 3 TP');
    // The ticket starts over with one TP.
    expect(el.querySelector('.tp-parts')).toBeNull();
  });

  it('says which part cTrader refused when a later one fails', async () => {
    const trade = fakeTrade([demo]);
    trade.order.mockResolvedValueOnce({
      status: 'filled',
      positionId: 10,
      orderId: null,
      parts: [{ positionId: 10, orderId: null }],
      failed: { part: 2, code: 'NOT_ENOUGH_MONEY' },
    } as never);
    const { fixture, el } = await render(trade);
    fixture.componentInstance['setLots'](0.02);
    el.querySelector<HTMLElement>('[data-testid="trade-tp-count-2"]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="trade-submit"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain(
      'Se abrieron 1 de 2 partes; la siguiente no: Margen insuficiente para esta orden.',
    );
  });

  it('lists the parts of an order as one row, moves their stop loss and closes them together', async () => {
    const trade = fakeTrade([demo]);
    const part = (id: number, n: number, takeProfit: number) => ({
      id,
      symbolId: 41,
      side: 'buy' as const,
      volume: 100,
      entry: 2650,
      stopLoss: 2640,
      takeProfit,
      openedAt: 0,
      pnl: 1.5,
      group: { id: 'abc123def456', part: n, count: 3 },
    });
    trade.state.mockResolvedValue(
      state({ positions: [part(21, 1, 2660), part(22, 2, 2670), part(23, 3, 2680)] }),
    );
    const { fixture, el } = await render(trade);
    const rows = () => el.querySelectorAll('[data-testid="trade-positions"] tbody tr');
    expect(rows()).toHaveLength(1);
    const row = rows()[0];
    expect(row.textContent).toContain('0.03');
    expect(row.textContent).toContain('3 TP');
    expect(row.textContent).toContain('+4.50');
    el.querySelector<HTMLButtonElement>('[data-testid="trade-parts-toggle"]')!.click();
    fixture.detectChanges();
    expect(
      [...el.querySelectorAll('[data-testid="trade-position-part"]')].map((r) =>
        r.querySelector('td')!.textContent!.trim(),
      ),
    ).toEqual(['TP1 de 3', 'TP2 de 3', 'TP3 de 3']);

    // A stop loss moved on the chart goes on every part; each keeps its own TP.
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    chart.levelsMoved.emit({ target: 'p21', levels: { stopLoss: 2645 } });
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
    expect(trade.amend.mock.calls.map((c) => c.slice(1))).toEqual([
      [21, 2645, 2660],
      [22, 2645, 2670],
      [23, 2645, 2680],
    ]);
    // A TP moved changes that part alone.
    trade.amend.mockClear();
    chart.levelsMoved.emit({ target: 'p22', levels: { takeProfit: 2672 } });
    await fixture.whenStable();
    expect(trade.amend.mock.calls.map((c) => c.slice(1))).toEqual([[22, 2640, 2672]]);

    // The row's Close closes every part; a part's own closes it alone.
    el.querySelector<HTMLButtonElement>('.row-actions button')!.click();
    await fixture.whenStable();
    expect(trade.close.mock.calls.map((c) => c.slice(1))).toEqual([
      [21, 100],
      [22, 100],
      [23, 100],
    ]);
    trade.close.mockClear();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>(
      '[data-testid="trade-position-part"] .row-actions button',
    )!.click();
    await fixture.whenStable();
    expect(trade.close.mock.calls.map((c) => c.slice(1))).toEqual([[21, 100]]);
  });

  it('shows margin, pip value and sizes lots by risk to the stop loss', async () => {
    const trade = fakeTrade([demo]);
    trade.state.mockResolvedValue(
      state({
        usedMargin: 53.04,
        currency: 'USD',
        symbolMoney: { marginPerLot: { buy: 2652.2, sell: 2652 }, quoteRate: 1 },
      }),
    );
    const { fixture, el } = await render(trade);
    const text = (id: string) => el.querySelector(`[data-testid="${id}"]`)!.textContent!.trim();
    expect(text('trade-margin')).toBe('26.52 USD de margen');
    expect(text('trade-pip-value')).toBe('0.10 USD');
    expect(text('trade-free-margin')).toBe('9,950.96 USD');
    expect(text('trade-used-margin')).toBe('53.04');
    expect(text('trade-no-stop')).toContain('Sin stop loss');
    const onePct = el.querySelector<HTMLButtonElement>('[data-testid="trade-risk-1"]')!;
    expect(onePct.disabled).toBe(true);
    // Stop loss 20 pips (2.00) under the ask: 200 USD a lot, so 1% of 10,000 is 0.5 lots.
    stopSwitch(el).click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="trade-no-stop"]')).toBeNull();
    expect(onePct.disabled).toBe(false);
    onePct.click();
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('[data-testid="trade-lots"]')!.value).toBe('0.5');
    expect(text('trade-margin')).toBe('1,326.10 USD de margen');
    expect(el.querySelector('.bracket .field span')!.textContent).toContain('−1.00% · −100.00 USD');
    expect(text('trade-submit')).toContain('Comprar 0.5 XAUUSD');
    expect(text('trade-submit')).toContain('MERCADO');
  });

  it('moves the stop loss instead of the lots when the risk buttons are set to', async () => {
    const trade = fakeTrade([demo]);
    trade.state.mockResolvedValue(
      state({
        currency: 'USD',
        symbolMoney: { marginPerLot: { buy: 2652.2, sell: 2652 }, quoteRate: 1 },
      }),
    );
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('[data-testid="trade-risk-mode-stop"]')!.click();
    fixture.detectChanges();
    expect(localStorage.getItem('indab.trade.riskMode')).toBe('stop');
    // No stop loss needed: 0.01 lots = 1 oz, so 1% of 10,000 is 100.00 under the ask.
    const onePct = el.querySelector<HTMLButtonElement>('[data-testid="trade-risk-1"]')!;
    expect(onePct.disabled).toBe(false);
    onePct.click();
    fixture.detectChanges();
    const stop = [...el.querySelectorAll('.bracket')].find((b) =>
      b.textContent!.includes('Stop loss'),
    )!;
    expect(stop.querySelector<HTMLInputElement>('.field input')!.value).toBe('2552.2');
    expect(el.querySelector<HTMLInputElement>('[data-testid="trade-lots"]')!.value).toBe('0.01');
  });

  it('loads older bars when the chart is scrolled back, until cTrader has no more', async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as { loadOlder(): Promise<void> };
    trade.bars.mockResolvedValueOnce([{ time: 0, open: 1, high: 2, low: 1, close: 1 }]);
    await page.loadOlder();
    expect(trade.bars).toHaveBeenLastCalledWith(1001, 41, 'M15', 500, 600_000);
    trade.bars.mockResolvedValueOnce([]);
    await page.loadOlder();
    expect(trade.bars).toHaveBeenLastCalledWith(1001, 41, 'M15', 500, 0);
    // Nothing older: no more asking for this symbol and timeframe.
    const calls = trade.bars.mock.calls.length;
    await page.loadOlder();
    expect(trade.bars.mock.calls.length).toBe(calls);
  });

  it("keeps a new bar and replaces the bars drawn from prices with cTrader's", async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const page = fixture.componentInstance as unknown as {
        bars(): { time: number; high: number }[];
        refreshQuote(): Promise<void>;
      };
      // The account read's price, after the last bar (600), started a bar of its own.
      const period = 900;
      const now = Math.floor(Date.now() / 1000 / period) * period;
      expect(page.bars().map((b) => b.time)).toEqual([600, now]);
      // A price two bars later starts another, kept as drawn so far.
      const later = now + 2 * period;
      trade.quote.mockResolvedValueOnce({ bid: 3, ask: 3.1, at: later * 1000 + 5_000 });
      await page.refreshQuote();
      expect(page.bars().map((b) => b.time)).toEqual([600, now, later]);
      // Two seconds later cTrader's bars take their place, the one missed included.
      trade.bars.mockResolvedValueOnce([
        { time: now, open: 2, high: 4, low: 2, close: 3 },
        { time: now + period, open: 3, high: 6, low: 3, close: 3 },
        { time: later, open: 3, high: 5, low: 3, close: 3 },
      ]);
      await vi.advanceTimersByTimeAsync(2000);
      expect(trade.bars).toHaveBeenCalledWith(1001, 41, 'M15', 4);
      expect(page.bars().map((b) => [b.time, b.high])).toEqual([
        [600, 2],
        [now, 4],
        [now + period, 6],
        [later, expect.any(Number)],
      ]);
      // The bar still forming takes cTrader's open and keeps the latest price as its close.
      expect(page.bars().at(-1)).toMatchObject({ open: 3, close: 3 });
    } finally {
      vi.useRealTimers();
    }
  });

  // Cris, 2026-12-14, XAUUSD 15m at 01:45 La Paz: the new candle opened at 3712.95 (a close
  // left over from an older read of cTrader's history) while gold traded at 3705, so the last
  // candle did not match TradingView's.
  it('opens a new bar at the last price seen, not at a close left over from an older read', async () => {
    const period = 900;
    const now = Math.floor(Date.now() / 1000 / period) * period;
    const trade = fakeTrade([demo]);
    // cTrader's history: the bar still forming came with a close from minutes ago.
    trade.bars.mockResolvedValue([
      { time: now - period, open: 3701.1, high: 3713.08, low: 3700.13, close: 3711.55 },
      { time: now, open: 3710.27, high: 3713.2, low: 3704.65, close: 3712.95 },
    ]);
    trade.state.mockResolvedValue(state({ quote: { bid: 3705.3, ask: 3705.42, at: Date.now() } }));
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as {
      bars(): { time: number; open: number; high: number; low: number; close: number }[];
      refreshQuote(): Promise<void>;
    };
    expect(page.bars().at(-1)).toMatchObject({ time: now, close: 3705.3 });
    // The first price of the next bar, without cTrader's live bar.
    trade.quote.mockResolvedValueOnce({
      bid: 3704.9,
      ask: 3705.02,
      at: (now + period) * 1000 + 800,
    });
    await page.refreshQuote();
    expect(page.bars().at(-1)).toEqual({
      time: now + period,
      open: 3705.3,
      high: 3705.3,
      low: 3704.9,
      close: 3704.9,
    });
  });

  it("draws the forming bar as cTrader's live bar, even after a lagging history read", async () => {
    const period = 900;
    const now = Math.floor(Date.now() / 1000 / period) * period;
    const trade = fakeTrade([demo]);
    trade.bars.mockResolvedValue([
      { time: now - period, open: 3709.9, high: 3712.9, low: 3704.4, close: 3705.3 },
    ]);
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as {
      bars(): { time: number; open: number; high: number; low: number; close: number }[];
      refreshQuote(): Promise<void>;
      syncBars(count: number): Promise<void>;
    };
    const live = { time: now, open: 3704.9, high: 3708.1, low: 3704.4, close: 3707.55 };
    trade.quote.mockResolvedValue({ bid: 3707.55, ask: 3707.67, at: Date.now() + 5, bar: live });
    await page.refreshQuote();
    expect(page.bars().at(-1)).toEqual(live);
    // cTrader's history read gives an older picture of that bar: the live one stays on screen.
    trade.bars.mockResolvedValueOnce([
      { time: now - period, open: 3709.9, high: 3712.9, low: 3704.4, close: 3705.3 },
      { time: now, open: 3704.9, high: 3712.95, low: 3704.9, close: 3712.95 },
    ]);
    await page.syncBars(2);
    expect(page.bars().at(-1)).toEqual(live);
    expect(page.bars().at(-2)!.close).toBe(3705.3);
  });

  it('ignores a live bar of another bar size and a price of the symbol just left', async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as {
      bars(): { time: number; open: number; close: number }[];
      quote(): { symbolId?: number; bar?: unknown } | null;
      refreshQuote(): Promise<void>;
      setPeriod(period: string): Promise<void>;
    };
    const hour = Math.floor(Date.now() / 1000 / 3600) * 3600;
    // Asked with M15, answered after the chart moved to H1: the 15-minute bar is left out.
    let answer!: (q: unknown) => void;
    trade.quote.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)) as never);
    const asking = page.refreshQuote();
    await page.setPeriod('H1');
    answer({
      bid: 2661,
      ask: 2661.2,
      at: Date.now() + 10,
      bar: { time: hour, open: 1, high: 9999, low: 1, close: 2661 },
    });
    await asking;
    expect(page.quote()!.bar).toBeUndefined();
    expect(page.quote()!.symbolId).toBe(41);
    expect(page.bars().at(-1)!.open).not.toBe(1);
  });

  // Cris, 2026-12-28, XAUUSD 5m on a phone: back from the lock screen, the price kept from before
  // the pause is as old as the pause, so only cTrader's last two bars were read. The bars between
  // were never read, and the chart showed a jump until the timeframe was changed.
  it('reads every bar missed while the phone slept as soon as the page is back', async () => {
    const period = 900;
    const now = Math.floor(Date.now() / 1000 / period) * period;
    const slept = now - 3 * period;
    const trade = fakeTrade([demo]);
    trade.bars.mockResolvedValue([{ time: slept, open: 1, high: 2, low: 1, close: 2 }]);
    trade.state.mockResolvedValue(
      state({ quote: { bid: 2, ask: 2.2, at: slept * 1000 + 60_000 } }),
    );
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as { onVisibility(): void };
    // The price is not back yet when the bars are asked for.
    trade.quote.mockReturnValue(new Promise(() => undefined) as never);
    trade.bars.mockClear();
    page.onVisibility();
    // From the bar before the pause to the one forming now: 3 bars later, plus a spare.
    expect(trade.bars).toHaveBeenCalledWith(1001, 41, 'M15', 5);
  });

  it("reads again when cTrader's answer does not reach back to the last bar it confirmed", async () => {
    const period = 900;
    const now = Math.floor(Date.now() / 1000 / period) * period;
    const at = (time: number, close: number) => ({
      time,
      open: close,
      high: close,
      low: close,
      close,
    });
    const trade = fakeTrade([demo]);
    trade.bars.mockResolvedValue([at(now - 3 * period, 10)]);
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as {
      bars(): { time: number; close: number }[];
      syncBars(count: number): Promise<void>;
    };
    trade.bars.mockClear();
    trade.bars
      .mockResolvedValueOnce([at(now - period, 13), at(now, 14)])
      .mockResolvedValueOnce([
        at(now - 3 * period, 10),
        at(now - 2 * period, 11),
        at(now - period, 13),
        at(now, 14),
      ]);
    await page.syncBars(2);
    expect(trade.bars).toHaveBeenLastCalledWith(1001, 41, 'M15', 5);
    expect(page.bars().map((b) => b.time)).toEqual(
      expect.arrayContaining([now - 3 * period, now - 2 * period, now - period, now]),
    );
    expect(page.bars().find((b) => b.time === now - 2 * period)!.close).toBe(11);
  });

  it('keeps the first answer when the second read comes back older', async () => {
    const period = 900;
    const now = Math.floor(Date.now() / 1000 / period) * period;
    const trade = fakeTrade([demo]);
    trade.bars.mockResolvedValue([{ time: now - 3 * period, open: 1, high: 1, low: 1, close: 1 }]);
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as {
      bars(): { time: number; high: number }[];
      syncBars(count: number): Promise<void>;
    };
    trade.bars.mockResolvedValueOnce([{ time: now, open: 1, high: 7, low: 1, close: 1 }]);
    await page.syncBars(2);
    // The second read gave the old bar only: the bar at `now` from the first one stays.
    expect(page.bars().find((b) => b.time === now)!.high).toBeGreaterThanOrEqual(7);
  });

  it("takes the forming bar's high and low from cTrader every few seconds", async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    const page = fixture.componentInstance as unknown as {
      bars(): { time: number; high: number }[];
      syncBars(count: number): Promise<void>;
    };
    const now = page.bars().at(-1)!.time;
    trade.bars.mockResolvedValueOnce([{ time: now, open: 1, high: 9000, low: 1, close: 2 }]);
    // What the timer does every BAR_SYNC_MS.
    await page.syncBars(2);
    expect(trade.bars).toHaveBeenCalledWith(1001, 41, 'M15', 2);
    expect(page.bars().at(-1)!.high).toBe(9000);
  });

  it('keeps live accounts read-only for non-admins', async () => {
    const trade = fakeTrade([{ ...live, tradable: false }]);
    const { el } = await render(trade);
    expect(el.textContent).toContain('solo lectura');
    expect(el.querySelector('.ticket')).toBeNull();
    expect(el.querySelector('.quick')).toBeNull();
    expect(el.querySelector('.row-actions button')).toBeNull();
  });

  it('shows no Sell/Buy or lots over the chart while one-click trading is off', async () => {
    const { el } = await render(fakeTrade([demo]));
    expect(el.querySelector('.quick')).toBeNull();
    expect(el.querySelector('.quick-size')).toBeNull();
    expect(el.querySelector('.ticket')).not.toBeNull();
  });

  it('asks before sending an order to a live account from the ticket', async () => {
    const trade = fakeTrade([live]);
    const ask = vi.spyOn(ConfirmDialog.prototype, 'ask').mockResolvedValueOnce(false);
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('[data-testid="trade-submit"]')!.click();
    await fixture.whenStable();
    expect(ask).toHaveBeenCalled();
    expect(trade.order).not.toHaveBeenCalled();
    ask.mockResolvedValueOnce(true);
    el.querySelector<HTMLButtonElement>('[data-testid="trade-submit"]')!.click();
    await fixture.whenStable();
    expect(trade.order).toHaveBeenCalledWith(1002, expect.objectContaining({ kind: 'market' }));
  });

  it('flags a live account under the chart and drops the red banner', async () => {
    const { el } = await render(fakeTrade([live]));
    expect(el.querySelector('.live-badge')).toBeNull();
    const tag = el.querySelector('[data-testid="trade-one-click-tag"]')!;
    expect(tag.textContent!.trim()).toBe('Cuenta real');
    // Alone in the corner: with one-click trading off there are no Sell/Buy above it.
    expect(tag.classList).toContain('alone');
  });

  it('shows no live tag on a demo account', async () => {
    const { el } = await render(fakeTrade([demo]));
    expect(el.querySelector('[data-testid="trade-one-click-tag"]')).toBeNull();
  });

  it('trades a live account in one click once one-click trading is on', async () => {
    const trade = fakeTrade([live]);
    const ask = vi.spyOn(ConfirmDialog.prototype, 'ask');
    const { fixture, el } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    const toggle = el.querySelector<HTMLInputElement>('[data-testid="trade-one-click"]')!;
    expect(toggle.checked).toBe(false);
    expect(chart.autoSave()).toBe(false);
    expect(el.querySelector('.quick')).toBeNull();

    // Turning it on asks once; saying no leaves it off.
    ask.mockResolvedValueOnce(false);
    toggle.click();
    await fixture.whenStable();
    expect(toggle.checked).toBe(false);
    expect(localStorage.getItem('indab.trade.oneClick')).toBeNull();

    ask.mockResolvedValueOnce(true);
    toggle.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(localStorage.getItem('indab.trade.oneClick')).toBe('1');
    expect(chart.autoSave()).toBe(true);
    expect(el.querySelector('[data-testid="trade-one-click-tag"]')!.textContent!.trim()).toBe(
      'Un toque · cuenta real',
    );
    expect(el.querySelector('[data-testid="trade-one-click-tag"]')!.classList).not.toContain(
      'alone',
    );
    // The chart's Sell/Buy and lots show now.
    expect(el.querySelector('.quick-size')).not.toBeNull();

    // The chart's Sell goes without asking.
    ask.mockClear();
    el.querySelector<HTMLButtonElement>('.quick-sell')!.click();
    await fixture.whenStable();
    expect(ask).not.toHaveBeenCalled();
    expect(trade.order).toHaveBeenCalledWith(
      1002,
      expect.objectContaining({ side: 'sell', kind: 'market' }),
    );

    // Turning it off needs no question, hides the chart's buttons and is remembered.
    toggle.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(ask).not.toHaveBeenCalled();
    expect(localStorage.getItem('indab.trade.oneClick')).toBeNull();
    expect(el.querySelector('.quick')).toBeNull();
  });

  it("sends the chart's order line from its Buy/Sell button without asking only with one-click trading on", async () => {
    const trade = fakeTrade([live]);
    const ask = vi.spyOn(ConfirmDialog.prototype, 'ask').mockResolvedValue(false);
    const { fixture } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    // Off: the line's button asks on a live account.
    chart.draftSubmitted.emit();
    await fixture.whenStable();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(trade.order).not.toHaveBeenCalled();
    TestBed.resetTestingModule();

    localStorage.setItem('indab.trade.oneClick', '1');
    ask.mockClear();
    const onTrade = fakeTrade([live]);
    const on = await render(onTrade);
    const onChart = on.fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    onChart.draftSubmitted.emit();
    await on.fixture.whenStable();
    expect(ask).not.toHaveBeenCalled();
    expect(onTrade.order).toHaveBeenCalledWith(1002, expect.objectContaining({ kind: 'market' }));
  });

  it("keeps asking on the ticket's own button with one-click trading on", async () => {
    localStorage.setItem('indab.trade.oneClick', '1');
    const trade = fakeTrade([live]);
    const ask = vi.spyOn(ConfirmDialog.prototype, 'ask').mockResolvedValueOnce(false);
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('.submit')!.click();
    await fixture.whenStable();
    expect(ask).toHaveBeenCalled();
    expect(trade.order).not.toHaveBeenCalled();
  });

  it('keeps the last screen in this browser when leaving the page', async () => {
    const { fixture } = await render(fakeTrade([demo]));
    fixture.destroy();
    expect(snapshots.write).toHaveBeenCalled();
    expect(kept).toMatchObject({
      v: 1,
      accountId: 1001,
      symbolId: 41,
      period: 'M15',
    });
    // The bars read from cTrader, then the live bar built from the quote.
    expect(kept!.bars.map((s) => s.key)).toEqual(['41:M15']);
    expect(kept!.bars[0].bars[0]).toEqual({ time: 600, open: 1, high: 2, low: 1, close: 2 });
    expect(kept!.state!.positions[0].id).toBe(9);
    expect(kept!.known.map((s) => s.name)).toContain('XAUUSD');
  });

  it('opens on the kept chart and trades, disabled, while cTrader is down, then reconnects', async () => {
    localStorage.setItem('indab.trade.oneClick', '1');
    // A first visit keeps the screen.
    const first = await render(fakeTrade([demo]));
    first.fixture.destroy();
    TestBed.resetTestingModule();
    const seen = kept!.at;
    const trade = fakeTrade([demo]);
    trade.accounts.mockRejectedValueOnce({ code: 'functions/internal' });
    trade.state.mockRejectedValueOnce({ code: 'functions/internal' });
    const { fixture, el } = await render(trade);
    expect(el.querySelector('[data-testid="trade-offline"]')!.textContent).toContain(
      'Sin conexión con cTrader',
    );
    expect(el.textContent).not.toContain('No se pudo conectar con cTrader');
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    expect(chart.candles().length).toBe(kept!.bars[0].bars.length);
    expect(chart.candles().length).toBeGreaterThan(0);
    expect(chart.trading()).toBe(false);
    expect(el.querySelector('[data-testid="trade-positions"] tbody tr')!.textContent).toContain(
      'XAUUSD',
    );
    // The ticket and every trading button stay on screen, disabled.
    expect(el.querySelector<HTMLFieldSetElement>('.ticket-fields')!.disabled).toBe(true);
    expect(el.querySelector('[data-testid="trade-ticket-offline"]')).not.toBeNull();
    expect(el.querySelector<HTMLButtonElement>('.quick-buy')!.disabled).toBe(true);
    expect(el.querySelector<HTMLButtonElement>('.row-actions button')!.disabled).toBe(true);
    // What it shows is never written back as new.
    snapshots.write.mockClear();
    const page = fixture.componentInstance as unknown as {
      refresh(): Promise<void>;
      keepDrawings(): void;
    };
    page.keepDrawings();
    expect(snapshots.write).not.toHaveBeenCalled();
    expect(kept!.at).toBe(seen);

    // A poll that still fails keeps the kept screen.
    await page.refresh();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="trade-offline"]')).not.toBeNull();
    expect(trade.accounts).toHaveBeenCalledTimes(1);

    // cTrader answers again: the page reads the account and goes live.
    await page.refresh();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(trade.accounts).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[data-testid="trade-offline"]')).toBeNull();
    expect(el.querySelector<HTMLFieldSetElement>('.ticket-fields')!.disabled).toBe(false);
    expect(chart.trading()).toBe(true);
  });

  it('disables trading but keeps everything on screen when the connection drops', async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const page = fixture.componentInstance as unknown as { refresh(): Promise<void> };
    trade.state.mockRejectedValue({ code: 'functions/internal' });
    for (let i = 0; i < 3; i++) await page.refresh();
    fixture.detectChanges();
    expect(el.textContent).toContain('Se perdió la conexión con cTrader');
    expect(el.querySelector<HTMLFieldSetElement>('.ticket-fields')!.disabled).toBe(true);
    expect(el.querySelector('[data-testid="trade-positions"] tbody tr')).not.toBeNull();
    // Even a line dropped on the chart sends nothing.
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    chart.levelsMoved.emit({ target: 'p9', levels: { takeProfit: 2670 } });
    await fixture.whenStable();
    expect(trade.amend).not.toHaveBeenCalled();
  });

  it("keeps trading when polls only pass the server's read limit (TOO_FAST)", async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const page = fixture.componentInstance as unknown as { refresh(): Promise<void> };
    trade.state.mockRejectedValue({
      code: 'functions/resource-exhausted',
      details: { code: 'TOO_FAST' },
    });
    for (let i = 0; i < 4; i++) await page.refresh();
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Se perdió la conexión con cTrader');
    expect(el.querySelector<HTMLFieldSetElement>('.ticket-fields')!.disabled).toBe(false);
  });

  it('closes a demo position from its row and shows cTrader errors in words', async () => {
    const trade = fakeTrade([demo]);
    trade.close.mockRejectedValueOnce({
      code: 'functions/failed-precondition',
      details: { code: 'MARKET_CLOSED' },
    });
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('.row-actions button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(trade.close).toHaveBeenCalledWith(1001, 9, 200);
    expect(el.textContent).toContain('El mercado de este símbolo está cerrado ahora.');
  });

  it('says cTrader or the broker is under maintenance when it cannot connect, and retries', async () => {
    const trade = fakeTrade([demo]);
    trade.accounts.mockRejectedValueOnce({
      code: 'functions/unavailable',
      details: { code: 'SERVER_IS_UNDER_MAINTENANCE' },
    });
    const { fixture, el } = await render(trade);
    expect(el.textContent).toContain('cTrader o tu broker están en mantenimiento');
    expect(el.textContent).not.toContain('No se pudo conectar con cTrader');
    [...el.querySelectorAll('button')]
      .find((b) => b.textContent!.includes('Intentar de nuevo'))!
      .click();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(trade.accounts).toHaveBeenCalledTimes(2);
    expect(el.textContent).not.toContain('en mantenimiento');
    expect(el.querySelector('.ticket')).not.toBeNull();
  });

  it('keeps the generic message for other connection failures', async () => {
    const trade = fakeTrade([demo]);
    trade.accounts.mockRejectedValueOnce({ code: 'functions/internal' });
    const { el } = await render(trade);
    expect(el.textContent).toContain('No se pudo conectar con cTrader');
    expect(el.textContent).not.toContain('en mantenimiento');
  });

  it('shows the maintenance notice while the account reads fail for it, until cTrader is back', async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const page = fixture.componentInstance as unknown as { refresh(): Promise<void> };
    trade.state.mockRejectedValueOnce({
      code: 'functions/unavailable',
      details: { code: 'CH_SERVER_NOT_REACHABLE' },
    });
    await page.refresh();
    fixture.detectChanges();
    expect(el.textContent).toContain('cTrader o tu broker están en mantenimiento');
    expect(el.textContent).toContain('Seguimos intentando conectar solos.');
    await page.refresh();
    fixture.detectChanges();
    expect(el.textContent).not.toContain('en mantenimiento');
  });

  it('explains a refused order during a maintenance in words', async () => {
    const trade = fakeTrade([demo]);
    trade.close.mockRejectedValueOnce({
      code: 'functions/unavailable',
      details: { code: 'SERVER_IS_UNDER_MAINTENANCE' },
    });
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('.row-actions button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain(
      'cTrader está en mantenimiento. Intenta de nuevo cuando termine.',
    );
  });

  it('rounds dragged levels, queues them and says why a level the price passed is refused', async () => {
    const trade = fakeTrade([demo]);
    let release!: () => void;
    trade.amend.mockImplementationOnce(
      () => new Promise<undefined>((r) => (release = () => r(undefined))),
    );
    const { fixture, el } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    // A take profit dropped between ticks goes with the symbol's digits.
    chart.levelsMoved.emit({ target: 'p9', levels: { takeProfit: 2670.123456 } });
    // A second move while the first is sending waits its turn instead of being lost.
    chart.levelsMoved.emit({ target: 'p9', levels: { stopLoss: 2640.5 } });
    await fixture.whenStable();
    expect(trade.amend).toHaveBeenCalledTimes(1);
    expect(trade.amend).toHaveBeenCalledWith(1001, 9, null, 2670.12);
    release();
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
    expect(trade.amend).toHaveBeenCalledTimes(2);
    // A buy's stop loss above the price it would close at is refused here, with the reason.
    chart.levelsMoved.emit({ target: 'p9', levels: { stopLoss: 2700 } });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(trade.amend).toHaveBeenCalledTimes(2);
    expect(el.textContent).toContain('El precio ya pasó ese stop loss');
    // The chart gets the same check for its ✓.
    const check = fixture.componentInstance['checkTrade']() as (t: unknown) => string | null;
    const position = { side: 'long', status: 'open', stopLoss: 2700, takeProfit: null };
    expect(check(position)).toContain('El precio ya pasó ese stop loss');
    expect(check({ ...position, stopLoss: 2600 })).toBeNull();
  });

  it('edits a position in the ticket when its size is clicked on the chart', async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const panel = () => el.querySelector<HTMLElement>('[data-testid="trade-edit"]');
    const form = () =>
      el.querySelector<HTMLFieldSetElement>('fieldset.ticket-fields:not(.ticket-edit)')!;
    const save = () => el.querySelector<HTMLButtonElement>('[data-testid="trade-edit-save"]')!;
    expect(chart.editable()).toBe(true);
    expect(panel()).toBeNull();

    chart.tradeEdit.emit('p9');
    await settle();
    expect(panel()!.textContent).toContain('Editar posición');
    expect(panel()!.textContent).toContain('0.02');
    expect(panel()!.textContent).toContain('Entrada 2,650.00');
    expect(form().hidden).toBe(true);
    // No order of the ticket on the chart meanwhile, and nothing to save yet.
    expect(chart.draft()).toBeNull();
    expect(save().disabled).toBe(true);

    // The TP's switch puts it 20 pips past the price it closes at (the entry is passed).
    el.querySelector<HTMLInputElement>('[data-testid="trade-edit-takeProfit-on"]')!.click();
    await settle();
    const tp = el.querySelector<HTMLInputElement>('[data-testid="trade-edit-takeProfit"]')!;
    expect(tp.value).toBe('2654');
    tp.value = '2670.123';
    tp.dispatchEvent(new Event('input'));
    await settle();
    // The chart shows the level as typed; a line moved on the chart lands in the form too.
    expect(chart.trades()).toContainEqual(
      expect.objectContaining({ id: 'p9', takeProfit: 2670.123 }),
    );
    chart.levelsMoved.emit({ target: 'p9', levels: { stopLoss: 2640.456 } });
    await settle();
    expect(trade.amend).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLInputElement>('[data-testid="trade-edit-stopLoss"]')!.value).toBe(
      '2640.46',
    );

    save().click();
    await settle();
    expect(trade.amend).toHaveBeenCalledWith(1001, 9, 2640.46, 2670.12);
    expect(panel()).toBeNull();
    expect(form().hidden).toBe(false);
  });

  it('edits a pending order: its price, SL and TP, and discards without sending', async () => {
    const trade = fakeTrade([demo]);
    const order = {
      id: 31,
      symbolId: 41,
      side: 'sell' as const,
      kind: 'limit' as const,
      volume: 100,
      price: 2670,
      stopLoss: 2680,
      takeProfit: null,
      createdAt: 0,
    };
    trade.state.mockImplementation(async () => state({ orders: [order] }));
    const { fixture, el } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    chart.tradeEdit.emit('o31');
    await settle();
    const panel = el.querySelector<HTMLElement>('[data-testid="trade-edit"]')!;
    expect(panel.textContent).toContain('Editar orden');
    expect(panel.textContent).toContain('Límite a 2,670.00');
    const price = el.querySelector<HTMLInputElement>('[data-testid="trade-edit-price"]')!;
    expect(price.value).toBe('2670');

    // A sell limit below the price is refused with the reason, as on the ticket.
    price.value = '2600';
    price.dispatchEvent(new Event('input'));
    await settle();
    expect(panel.querySelector('.order-error')).not.toBeNull();
    expect(el.querySelector<HTMLButtonElement>('[data-testid="trade-edit-save"]')!.disabled).toBe(
      true,
    );

    // Discard leaves the order as it was.
    panel.querySelector<HTMLButtonElement>('.discard')!.click();
    await settle();
    expect(el.querySelector('[data-testid="trade-edit"]')).toBeNull();
    expect(trade.amendOrder).not.toHaveBeenCalled();

    chart.tradeEdit.emit('o31');
    await settle();
    const again = el.querySelector<HTMLInputElement>('[data-testid="trade-edit-price"]')!;
    again.value = '2675';
    again.dispatchEvent(new Event('input'));
    await settle();
    el.querySelector<HTMLButtonElement>('[data-testid="trade-edit-save"]')!.click();
    await settle();
    // The size didn't change, so none is sent.
    expect(trade.amendOrder).toHaveBeenCalledWith(1001, 31, 2675, 2680, null, undefined);
  });

  it("changes a pending order's lots in its edit, kept to the symbol's steps (Cris, 2026-12-20)", async () => {
    const trade = fakeTrade([demo]);
    const order = {
      id: 31,
      symbolId: 41,
      side: 'buy' as const,
      kind: 'limit' as const,
      volume: 100,
      price: 2600,
      stopLoss: null,
      takeProfit: null,
      createdAt: 0,
    };
    trade.state.mockImplementation(async () => state({ orders: [order] }));
    const { fixture, el } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const save = () => el.querySelector<HTMLButtonElement>('[data-testid="trade-edit-save"]')!;
    chart.tradeEdit.emit('o31');
    await settle();
    const lots = el.querySelector<HTMLInputElement>('[data-testid="trade-edit-lots"]')!;
    expect(lots.value).toBe('0.01');
    expect(save().disabled).toBe(true);

    lots.value = '0.034';
    lots.dispatchEvent(new Event('change'));
    await settle();
    expect(lots.value).toBe('0.03');
    // The chart's label shows the new size while it is edited.
    expect(chart.trades()).toContainEqual(expect.objectContaining({ id: 'o31', quantity: 3 }));
    expect(save().disabled).toBe(false);

    // Nonsense is ignored: the last good size stays.
    lots.value = '-1';
    lots.dispatchEvent(new Event('change'));
    await settle();
    expect(save().disabled).toBe(false);

    save().click();
    await settle();
    expect(trade.amendOrder).toHaveBeenCalledWith(1001, 31, 2600, null, null, 300);
  });

  it("offers no size field when editing a position: its size can't change there", async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    chart.tradeEdit.emit('p9');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="trade-edit"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="trade-edit-lots"]')).toBeNull();
  });

  it('folds the order panel into a strip, keeps the choice and opens it for an edit', async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const toggle = () =>
      el.querySelector<HTMLButtonElement>('[data-testid="ticket-panel-toggle"]')!;
    const rail = () => el.querySelector<HTMLButtonElement>('[data-testid="ticket-panel-rail"]');
    const ticket = () => el.querySelector<HTMLElement>('.ticket')!;
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('Ocultar el panel de orden');
    expect(rail()).toBeNull();

    toggle().click();
    await settle();
    expect(ticket().classList).toContain('collapsed');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(toggle().getAttribute('aria-label')).toBe('Mostrar el panel de orden');
    expect(rail()!.textContent).toContain('Orden');
    expect(localStorage.getItem('indab.trade.ticketCollapsed')).toBe('1');

    // The strip opens it again.
    rail()!.click();
    await settle();
    expect(ticket().classList).not.toContain('collapsed');
    expect(localStorage.getItem('indab.trade.ticketCollapsed')).toBeNull();

    // Editing a position from the chart opens the folded panel, without forgetting the choice.
    toggle().click();
    await settle();
    chart.tradeEdit.emit('p9');
    await settle();
    expect(ticket().classList).not.toContain('collapsed');
    expect(el.querySelector('[data-testid="trade-edit"]')).not.toBeNull();
    expect(localStorage.getItem('indab.trade.ticketCollapsed')).toBe('1');
  });

  it('starts with the order panel folded when it was left that way', async () => {
    localStorage.setItem('indab.trade.ticketCollapsed', '1');
    const { el } = await render(fakeTrade([demo]));
    expect(el.querySelector('.ticket')!.classList).toContain('collapsed');
    expect(el.querySelector('[data-testid="ticket-panel-rail"]')).not.toBeNull();
  });

  it('ends the edit by itself when the position closes meanwhile', async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    const chart = fixture.debugElement.query(By.directive(StubChart))
      .componentInstance as StubChart;
    chart.tradeEdit.emit('p9');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="trade-edit"]')).not.toBeNull();
    trade.state.mockImplementation(async () => state({ positions: [] }));
    await (fixture.componentInstance as unknown as { refresh(): Promise<void> }).refresh();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="trade-edit"]')).toBeNull();
    expect(el.textContent).toContain('ya no está abierta');
  });

  it('says why cTrader refused an order in a snackbar over the chart', async () => {
    const trade = fakeTrade([demo]);
    trade.order.mockRejectedValueOnce({
      code: 'functions/failed-precondition',
      details: { code: 'NOT_ENOUGH_MONEY' },
    });
    const { fixture, el } = await render(trade);
    [...el.querySelectorAll<HTMLButtonElement>('.ticket button')]
      .find((b) => b.classList.contains('submit'))!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();
    const bar = el.querySelector('.workspace [data-testid="snackbar"]')!;
    expect(bar.getAttribute('role')).toBe('alert');
    expect(bar.textContent).toContain('Margen insuficiente para esta orden.');
    bar.querySelector<HTMLButtonElement>('button')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="snackbar"]')).toBeNull();
  });

  it('lists closed trades from cTrader in the history tab, by period', async () => {
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('[data-testid="trade-history-tab"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(trade.history).toHaveBeenCalledWith(1001, 7);
    const table = el.querySelector('[data-testid="trade-history"]')!;
    expect(table.textContent).toContain('Venta');
    expect(table.textContent).toContain('2,650.5');
    expect(table.textContent).toContain('+19.50');
    [...el.querySelectorAll<HTMLButtonElement>('.history-days button')]
      .find((b) => b.textContent!.includes('30'))!
      .click();
    await fixture.whenStable();
    expect(trade.history).toHaveBeenLastCalledWith(1001, 30);
  });

  it("shares a closed trade's picture from its history row (Cris, 2026-12-22)", async () => {
    shares.prepare.mockClear();
    const trade = fakeTrade([demo]);
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('[data-testid="trade-history-tab"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const button = el.querySelector<HTMLButtonElement>('[data-testid="trade-history-share"]')!;
    expect(button.getAttribute('aria-label')).toBe('Compartir imagen de XAUUSD');
    button.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(shares.prepare).toHaveBeenCalledWith(
      expect.objectContaining({
        account: 1001,
        trade: expect.objectContaining({ id: 77, symbolId: 41 }),
        symbol: expect.objectContaining({ name: 'XAUUSD' }),
        mode: 'money',
        balance: expect.any(Number),
      }),
    );
    const dialog = el.querySelector('[data-testid="trade-share-dialog"]')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector('img')!.getAttribute('src')).toBe('blob:share');
    dialog.querySelector<HTMLButtonElement>('[data-testid="trade-share-send"]')!.click();
    expect(shares.share).toHaveBeenCalledWith(shareImage);
  });

  it('reads the history one at a time and once more after the read limit (TOO_FAST)', async () => {
    const trade = fakeTrade([demo]);
    const { fixture } = await render(trade);
    const component = fixture.componentInstance as unknown as { loadHistory(): Promise<void> };
    trade.history.mockClear();
    // Three asks while one read runs: that read plus a single follow-up.
    await Promise.all([component.loadHistory(), component.loadHistory(), component.loadHistory()]);
    expect(trade.history).toHaveBeenCalledTimes(2);
    // Refused as too fast: one more try after a wait, and the tab shows the trades.
    vi.useFakeTimers();
    try {
      trade.history.mockClear();
      trade.history.mockRejectedValueOnce({
        code: 'functions/resource-exhausted',
        details: { code: 'TOO_FAST' },
      });
      const read = component.loadHistory();
      await vi.advanceTimersByTimeAsync(3_000);
      await read;
    } finally {
      vi.useRealTimers();
    }
    expect(trade.history).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance['historyFailed']()).toBe(false);
    expect(fixture.componentInstance['history']()).toHaveLength(1);
  });

  it('pages the history tab 20 trades at a time', async () => {
    const trade = fakeTrade([demo]);
    trade.history.mockResolvedValue(
      Array.from({ length: 45 }, (_, i) => ({
        id: i + 1,
        positionId: i + 1,
        symbolId: 41,
        side: 'sell' as const,
        volume: 100,
        entry: 2600,
        exit: 2600 + i,
        openedAt: null,
        closedAt: Date.UTC(2026, 11, 9, 15, 30) - i * 60_000,
        pnl: i,
      })),
    );
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('[data-testid="trade-history-tab"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const rows = () => el.querySelectorAll('[data-testid="trade-history"] tbody tr').length;
    const pager = () => el.querySelector('[data-testid="trade-history-pager"]')!;
    expect(rows()).toBe(20);
    expect(pager().textContent).toContain('1 de 3');
    const [, next] = pager().querySelectorAll<HTMLButtonElement>('button');
    next.click();
    fixture.detectChanges();
    next.click();
    fixture.detectChanges();
    expect(rows()).toBe(5);
    expect(pager().textContent).toContain('3 de 3');
    expect(next.disabled).toBe(true);
    // Another period starts again on the first page.
    [...el.querySelectorAll<HTMLButtonElement>('.history-days button')]
      .find((b) => b.textContent!.includes('30'))!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(pager().textContent).toContain('1 de 3');
    // A bigger page size shows them all on one page.
    const size = pager().querySelector<HTMLSelectElement>('[data-testid="pager-size"]')!;
    size.value = '50';
    size.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(rows()).toBe(45);
    expect(pager().textContent).toContain('1 de 1');
    localStorage.removeItem('indab.trade.historyPageSize');
  });

  // Cris, 2026-12-22: a net below the price move is explained by the broker's charges.
  it("splits each closed trade into gross, cTrader's commission and swap, and net", async () => {
    const trade = fakeTrade([demo]);
    const base = {
      positionId: 1,
      symbolId: 41,
      side: 'buy' as const,
      volume: 100,
      entry: 3594.35,
      exit: 3606.27,
      openedAt: null,
      closedAt: Date.UTC(2026, 11, 22, 23, 10),
    };
    trade.history.mockResolvedValue([
      { ...base, id: 2, pnl: 8.84, gross: 11.92, commission: -0.5, swap: -2.58 },
      // Kept from before the server sent the parts: a dash, and nothing added to the charges.
      { ...base, id: 1, pnl: 3 },
    ]);
    const { fixture, el } = await render(trade);
    el.querySelector<HTMLButtonElement>('[data-testid="trade-history-tab"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const heads = [...el.querySelectorAll('[data-testid="trade-history"] th')].map((th) =>
      th.textContent!.trim(),
    );
    // The last column holds the share button (#249).
    expect(heads.slice(-5, -1)).toEqual(['Bruto', 'Comisión (cTrader)', 'Swap (cTrader)', 'Neto']);
    const [first, second] = el.querySelectorAll('[data-testid="trade-history"] tbody tr');
    const cells = (row: Element) =>
      [...row.querySelectorAll('td')].slice(-5, -1).map((td) => td.textContent!.trim());
    expect(cells(first)).toEqual(['+11.92', '−0.50', '−2.58', '+8.84']);
    expect(cells(second)).toEqual(['—', '—', '—', '+3.00']);
    // The broker's charges carry their own label on phones too.
    expect(
      first.querySelector('[data-testid="trade-history-swap"]')!.getAttribute('data-label'),
    ).toBe('Swap (cTrader)');
    const fees = el.querySelector('[data-testid="trade-history-fees"]')!.textContent!;
    expect(fees.replace(/\s+/g, ' ')).toContain('Comisión y swap de cTrader: −3.08');
    expect(el.querySelector('[data-testid="trade-history-note"]')!.textContent).toContain(
      'los cobra tu broker en cTrader, no INDAB',
    );
  });
});
