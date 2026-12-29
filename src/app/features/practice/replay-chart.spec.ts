import { NgTemplateOutlet } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { vi } from 'vitest';
import { NewsEvent, NewsMode } from '../../core/models/market-news';
import { Candle, OrderType, PracticeTrade } from '../../core/models/practice';
import { ThemeService } from '../../core/theme/theme.service';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import { ChartAiHistoryService, type AiHistoryEntry } from './chart-ai-history.service';
import { NO_PARTS } from '../../core/models/strategy';
import { StrategyService } from '../strategy/strategy.service';
import { AuthService } from '../../core/auth/auth.service';

/** No strategy sources, for the AI card. */
const quietStrategy = () => ({ list: vi.fn(async () => []), useOfficial: vi.fn(async () => true) });
import {
  LevelMove,
  LevelsMove,
  ChartMoney,
  LevelRemove,
  OrderAt,
  OrderDraft,
  ReplayChart,
  Tool,
  type AlertMove,
  type AlertRequest,
  type ChartAlert,
  fade,
  divergenceSegments,
  holdsAiRange,
  keepAbove,
  keepsOwnTouch,
  stackLabels,
  suggestionDrawing,
  volumeProfile,
  barStartOf,
  type ShapeDrawing,
  countdownWidth,
  pnlParts,
} from './replay-chart';
import type { ProfileBarsLoader } from './volume-profile';
import { IndicatorConfig, defaultConfig, findIndicator } from './indicators';
import type { DrawingLooks } from './drawing-style';
import type { DrawingTemplates } from './drawing-templates';
import { ChartOverlay } from './chart-overlay';
import { IndicatorTags } from './indicator-tags';
import { ChartAppearance } from './chart-appearance';

const lw = vi.hoisted(() => {
  const makeSeries = () => ({
    setData: vi.fn(),
    update: vi.fn(),
    createPriceLine: vi.fn((options) => ({ ...options, applyOptions: vi.fn() })),
    // y = 500 - price, so prices and pixels are easy to reason about.
    priceToCoordinate: vi.fn((price: number) => 500 - price),
    coordinateToPrice: vi.fn((y: number) => 500 - y),
    removePriceLine: vi.fn(),
    applyOptions: vi.fn(),
    setSeriesOrder: vi.fn(),
    attachPrimitive: vi.fn(),
    detachPrimitive: vi.fn(),
  });
  const series = makeSeries();
  const lines: (ReturnType<typeof makeSeries> & { type: string })[] = [];
  const timeScale = {
    scrollToRealTime: vi.fn(),
    fitContent: vi.fn(),
    subscribeVisibleLogicalRangeChange: vi.fn(),
    subscribeSizeChange: vi.fn(),
    // Bar i sits at x = 10 * i, in a 700 px wide pane.
    logicalToCoordinate: vi.fn((index: number) => index * 10),
    coordinateToLogical: vi.fn((x: number) => x / 10),
    width: () => 700,
    options: () => ({ barSpacing: 10 }),
    setVisibleLogicalRange: vi.fn(),
    getVisibleLogicalRange: vi.fn((): { from: number; to: number } | null => null),
  };
  const pane = { setHeight: vi.fn(), setStretchFactor: vi.fn(), getHeight: () => 420 };
  const priceScale = { width: () => 60, applyOptions: vi.fn() };
  const chart = {
    addSeries: vi.fn((type: string) => {
      if (type === 'Candlestick') {
        return series;
      }
      const line = { ...makeSeries(), type, priceScale: () => ({ applyOptions: vi.fn() }) };
      lines.push(line);
      return line;
    }),
    removeSeries: vi.fn(),
    applyOptions: vi.fn(),
    timeScale: () => timeScale,
    priceScale: () => priceScale,
    panes: () => [pane, pane],
    subscribeCrosshairMove: vi.fn(),
    remove: vi.fn(),
  };
  const markers = { setMarkers: vi.fn() };
  return { series, lines, chart, markers, pane, priceScale, timeScale };
});

vi.mock('lightweight-charts', () => ({
  CandlestickSeries: 'Candlestick',
  LineSeries: 'Line',
  HistogramSeries: 'Histogram',
  BaselineSeries: 'Baseline',
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
  createChart: vi.fn(() => lw.chart),
  // The candles' markers (entries and exits); indicators get their own.
  createSeriesMarkers: vi.fn((series: unknown) =>
    series === lw.series ? lw.markers : { setMarkers: vi.fn() },
  ),
}));

const c = (time: number, close = 1.5): Candle => ({ time, open: 1, high: 2, low: 0.5, close });

const position: PracticeTrade = {
  id: 'a',
  uid: 'u',
  side: 'long',
  orderType: 'market',
  orderPrice: null,
  placedTime: 1,
  quantity: 5,
  entryPrice: 120,
  entryTime: 1,
  stopLoss: 110,
  takeProfit: null,
  status: 'open',
};

@Component({
  imports: [ReplayChart, NgTemplateOutlet],
  template: `<app-replay-chart
      #chartRef
      [candles]="candles()"
      [trades]="trades()"
      [tradePaths]="paths()"
      [positionBoxes]="boxesOn()"
      [appearance]="look()"
      [draft]="draft()"
      [hideDates]="hide()"
      [barSeconds]="barSeconds()"
      [profileBars]="profileBars()"
      [barCloseAt]="closeAt()"
      [fitAll]="fitAll()"
      [trading]="trading()"
      [autoSave]="autoSave()"
      [editable]="editable()"
      (tradeEdit)="edited.push($event)"
      [focusTrade]="focus()"
      [startTime]="start()"
      [lots]="0.05"
      [money]="money()"
      (levelMoved)="moves.push($event)"
      (levelsMoved)="saved.push($event)"
      (levelRemoved)="removed.push($event)"
      (levelAdded)="added.push($event)"
      (tradeClosed)="closed.push($event)"
      (draftSubmitted)="submitted()"
      (draftDiscarded)="discarded = discarded + 1"
      (draftTypeChanged)="types.push($event)"
      (orderAt)="orders.push($event)"
      (lotsChanged)="lots.push($event)"
      (olderNeeded)="older = older + 1"
      [indicators]="indicators()"
      (indicatorsChange)="picked.push($event)"
      [news]="news()"
      [newsMode]="newsMode()"
      [showNews]="showNews()"
      [newsSwitch]="newsSwitch()"
      (showNewsChange)="newsSwitched.push($event)"
      [indicatorConfigs]="configs()"
      (indicatorConfigsChange)="setUps.push($event)"
      [symbol]="sym()"
      [ai]="ai()"
      [aiOutside]="aiOutside()"
      (aiGoTo)="goTo.push($event)"
      [favoriteIndicators]="favIndicators()"
      (favoriteIndicatorsChange)="starredIndicators.push($event)"
      [favoriteTools]="favTools()"
      (favoriteToolsChange)="starredTools.push($event)"
      [drawingStyles]="looks()"
      (drawingStylesChange)="looksKept.push($event); looks.set($event)"
      [drawingTemplates]="templates()"
      (drawingTemplatesChange)="templates.set($event)"
      [alerts]="alerts()"
      [alertable]="alertable()"
      (alertAdded)="alertsAdded.push($event)"
      (alertMoved)="alertMoves.push($event)"
      (alertRemoved)="alertsRemoved.push($event)"
    />
    @if (aiOutside()) {
      <div class="page-box"><ng-container *ngTemplateOutlet="chartRef.aiTemplate()" /></div>
    }`,
})
class Host {
  readonly boxesOn = signal(true);
  readonly ai = signal(false);
  readonly aiOutside = signal(false);
  readonly sym = signal('PAXGUSDT');
  readonly goTo: AiHistoryEntry[] = [];
  readonly candles = signal([c(1), c(2)]);
  readonly trades = signal<PracticeTrade[]>([]);
  readonly look = signal<ChartAppearance>({});
  readonly paths = signal(false);
  readonly draft = signal<OrderDraft | null>(null);
  readonly hide = signal(true);
  readonly barSeconds = signal(1);
  readonly profileBars = signal<ProfileBarsLoader | null>(null);
  readonly closeAt = signal<number | null>(null);
  readonly fitAll = signal(false);
  readonly trading = signal(true);
  readonly autoSave = signal(false);
  readonly editable = signal(false);
  readonly edited: string[] = [];
  readonly focus = signal<string | null>(null);
  readonly start = signal<number | null>(null);
  readonly money = signal<ChartMoney | null>(null);
  readonly moves: LevelMove[] = [];
  readonly saved: LevelsMove[] = [];
  readonly removed: LevelRemove[] = [];
  readonly added: LevelRemove[] = [];
  readonly types: OrderType[] = [];
  discarded = 0;
  older = 0;
  readonly closed: string[] = [];
  readonly orders: OrderAt[] = [];
  readonly lots: string[] = [];
  readonly indicators = signal<readonly string[] | null>(null);
  readonly picked: string[][] = [];
  readonly news = signal<NewsEvent[]>([]);
  readonly newsMode = signal<NewsMode>('full');
  readonly showNews = signal(true);
  readonly newsSwitch = signal(true);
  readonly newsSwitched: boolean[] = [];
  readonly configs = signal<Record<string, IndicatorConfig> | null>(null);
  readonly setUps: Record<string, IndicatorConfig>[] = [];
  readonly favIndicators = signal<readonly string[]>([]);
  readonly starredIndicators: string[][] = [];
  readonly favTools = signal<readonly Tool[]>([]);
  readonly starredTools: Tool[][] = [];
  readonly looks = signal<DrawingLooks>({});
  readonly looksKept: DrawingLooks[] = [];
  readonly templates = signal<DrawingTemplates>({});
  readonly alerts = signal<readonly ChartAlert[]>([]);
  readonly alertable = signal(false);
  readonly alertMoves: AlertMove[] = [];
  readonly alertsAdded: AlertRequest[] = [];
  readonly alertsRemoved: string[] = [];
  submitted = () => {};
}

/**
 * Presses the label of a line (the first whose text starts with `text`), at its top: orders, SL
 * and TP move only by their label, not by the line or the price scale (Cris). Returns how far the
 * label sits from its line at `lineY`, as a drag moves the line as much as the pointer.
 */
function grabLabel(el: HTMLElement, text: string, lineY: number): number {
  const label = [...el.querySelectorAll<HTMLElement>('.line-label')].find((l) =>
    l.textContent?.replace(/\s+/g, ' ').trim().startsWith(text),
  )!;
  const top = parseFloat(label.style.top);
  label.dispatchEvent(new MouseEvent('pointerdown', { clientY: top, bubbles: true }));
  return top - lineY;
}

describe('ReplayChart', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    lw.lines.length = 0;
  });

  const render = async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const button = (name: string) =>
      [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
    const click = async (name: string) => {
      button(name).click();
      await fixture.whenStable();
    };
    const labels = () =>
      [...el.querySelectorAll<HTMLElement>('.line-label')].map((l) =>
        l.textContent!.replace(/\s+/g, ' ').trim(),
      );
    return { fixture, el, host: fixture.componentInstance, button, click, labels };
  };

  it('draws the candles, updates the forming one, appends the next one and redraws otherwise', async () => {
    const { fixture, host } = await render();
    expect(lw.series.setData).toHaveBeenCalledWith([c(1), c(2)]);

    // The last candle grows (a new minute of the forming bar)...
    const first = host.candles()[0];
    host.candles.set([first, c(2, 1.7)]);
    await fixture.whenStable();
    expect(lw.series.update).toHaveBeenLastCalledWith(c(2, 1.7), false);
    // ...then completes and a new one starts.
    host.candles.set([first, c(2, 1.8), c(3)]);
    await fixture.whenStable();
    expect(lw.series.update.mock.calls.slice(-2)).toEqual([
      [c(2, 1.8), false],
      [c(3), false],
    ]);
    // The broker's bars put in place of the last two (Operar) change them in place too, so the
    // zoom and scroll stay (Cris, 2026-12-10).
    host.candles.set([first, c(2, 1.9), c(3, 1.6)]);
    await fixture.whenStable();
    expect(lw.series.update.mock.calls.slice(-2)).toEqual([
      [c(2, 1.9), true],
      [c(3, 1.6), false],
    ]);
    expect(lw.series.setData).toHaveBeenCalledTimes(1);

    // Other bars (another timeframe) are drawn from scratch with the price range fitted again.
    lw.priceScale.applyOptions.mockClear();
    host.candles.set([c(10)]);
    await fixture.whenStable();
    expect(lw.series.setData).toHaveBeenLastCalledWith([c(10)]);
    expect(lw.priceScale.applyOptions).toHaveBeenCalledWith({ autoScale: true });

    fixture.destroy();
    expect(lw.chart.remove).toHaveBeenCalled();
  });

  it("holds back Safari's page zoom on a pinch over the chart (Cris, 2026-12-16)", async () => {
    const { el } = await render();
    const chart = el.querySelector<HTMLElement>('app-replay-chart')!;
    for (const type of ['gesturestart', 'gesturechange']) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      el.querySelector('.canvas')!.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    // Ordinary touches stay free for the chart's own pan and zoom.
    const touch = new Event('touchmove', { bubbles: true, cancelable: true });
    chart.dispatchEvent(touch);
    expect(touch.defaultPrevented).toBe(false);
  });

  it('fits the whole history in view for "all time", once per set of bars', async () => {
    const { fixture, host } = await render();
    expect(lw.timeScale.fitContent).not.toHaveBeenCalled();
    // Turned on over the same bars: fitted.
    host.fitAll.set(true);
    await fixture.whenStable();
    expect(lw.timeScale.fitContent).toHaveBeenCalledTimes(1);
    // The forming bar moving keeps the user's zoom.
    host.candles.set([host.candles()[0], c(2, 1.7)]);
    await fixture.whenStable();
    expect(lw.timeScale.fitContent).toHaveBeenCalledTimes(1);
    // Another set of bars is fitted again, not scrolled to the latest one.
    lw.timeScale.scrollToRealTime.mockClear();
    host.candles.set([c(10), c(11)]);
    await fixture.whenStable();
    expect(lw.timeScale.fitContent).toHaveBeenCalledTimes(2);
    expect(lw.timeScale.scrollToRealTime).not.toHaveBeenCalled();
  });

  it('outlines the candle bodies in the border colours picked, the body colour otherwise', async () => {
    const { fixture, host } = await render();
    // No border picked: the outline is the body's colour, so the candles look as they did.
    expect(lw.series.applyOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ borderUpColor: '#089981', borderDownColor: '#f23645' }),
    );
    host.look.set({ candleUp: '#000000', borderUp: '#00e676', borderDown: '#ffffff' });
    await fixture.whenStable();
    expect(lw.series.applyOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        upColor: '#000000',
        borderUpColor: '#00e676',
        downColor: '#f23645',
        borderDownColor: '#ffffff',
      }),
    );
  });

  it("shows the forming bar's time left beside the last price until hidden or past its close", async () => {
    const { fixture, el, host } = await render();
    const countdown = () => el.querySelector<HTMLElement>('[data-testid="bar-countdown"]');
    host.barSeconds.set(300);
    // y = 500 - price: a close of 300 puts the last price at 200 px, inside the 420 px pane.
    host.candles.set([c(1), c(2, 300)]);
    await fixture.whenStable();
    expect(countdown()).toBeNull();
    host.closeAt.set(Date.now() + 65_000);
    await fixture.whenStable();
    expect(countdown()!.textContent!.trim()).toMatch(/^01:0[45]$/);
    // On the price's line, just left of its label, in the up bar's colour.
    expect(countdown()!.style.top).toBe('200px');
    expect(countdown()!.style.background).toBe('rgb(8, 153, 129)');
    // A market order on the last price leaves the countdown in sight, left of it; a label on
    // another row keeps its place by the scale (60 px wide) (Cris, 2026-12-17).
    host.draft.set({
      side: 'short',
      orderType: 'market',
      price: null,
      stopLoss: null,
      takeProfit: null,
      quantity: 5,
    });
    host.trades.set([{ ...position, stopLoss: null }]);
    await fixture.whenStable();
    const right = (order: boolean) =>
      [...el.querySelectorAll<HTMLElement>('.line-label')].find(
        (l) => l.textContent!.includes('Vender') === order,
      )!.style.right;
    expect(countdownWidth('01:05')).toBe(38);
    expect(right(true)).toBe('102px');
    expect(right(false)).toBe('88px');
    host.draft.set(null);
    host.trades.set([]);
    // Hidden from the appearance dialog.
    host.look.set({ countdown: false });
    await fixture.whenStable();
    expect(countdown()).toBeNull();
    host.look.set({});
    await fixture.whenStable();
    expect(countdown()).not.toBeNull();
    // Past its close (no new price yet, or the market shut): nothing.
    host.closeAt.set(Date.now() - 1000);
    await fixture.whenStable();
    expect(countdown()).toBeNull();
  });

  it('takes the colors of the light or dark theme, and again when it changes', async () => {
    document.documentElement.style.setProperty('--color-bg', '#ffffff');
    const { fixture } = await render();
    expect(lw.chart.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        layout: expect.objectContaining({ background: { color: '#ffffff' } }),
      }),
    );
    expect(lw.series.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ upColor: '#089981', downColor: '#f23645' }),
    );

    document.documentElement.style.setProperty('--color-bg', '#121212');
    TestBed.inject(ThemeService).use('dark');
    await fixture.whenStable();
    expect(lw.chart.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        layout: expect.objectContaining({ background: { color: '#121212' } }),
      }),
    );
    document.documentElement.style.removeProperty('--color-bg');
    TestBed.inject(ThemeService).use('system');
  });

  it('lets the crosshair follow the pointer unless the user sticks it to the candle', async () => {
    const { fixture, host } = await render();
    const mode = () =>
      lw.chart.applyOptions.mock.calls.filter(([o]) => o.crosshair).at(-1)?.[0].crosshair.mode;
    // Free (the library's Normal), not stuck to the close as the library does by itself.
    expect(mode()).toBe(0);
    host.look.set({ crosshair: 'close' });
    await fixture.whenStable();
    expect(mode()).toBe(1);
    host.look.set({ crosshair: 'ohlc' });
    await fixture.whenStable();
    expect(mode()).toBe(3);
    host.look.set({});
    await fixture.whenStable();
    expect(mode()).toBe(0);
  });

  it('hides dates while asked to', async () => {
    const { fixture, host } = await render();
    const hidden = lw.chart.applyOptions.mock.calls.at(-1)![0];
    expect(hidden.localization.timeFormatter()).toBe('');

    host.barSeconds.set(60);
    host.hide.set(false);
    await fixture.whenStable();
    const shown = lw.chart.applyOptions.mock.calls.at(-1)![0];
    // Times in the user's time zone (UTC in these tests).
    const time = Date.UTC(2026, 10, 3, 14, 30) / 1000;
    expect(shown.localization.timeFormatter(time)).toBe('mar 3 nov 2026, 14:30');
    expect(shown.timeScale.tickMarkFormatter(time, 3)).toBe('14:30');
    expect(shown.timeScale.tickMarkFormatter(time, 2)).toBe('3');
    expect(shown.timeScale.secondsVisible).toBe(false);

    // Seconds candles (Operar's stream) show the seconds.
    host.barSeconds.set(5);
    await fixture.whenStable();
    const seconds = lw.chart.applyOptions.mock.calls.at(-1)![0];
    expect(seconds.localization.timeFormatter(time + 5)).toBe('mar 3 nov 2026, 14:30:05');
    expect(seconds.timeScale.secondsVisible).toBe(true);
  });

  it("draws a dashed line from a closed trade's entry to its exit when asked", async () => {
    const { fixture, host } = await render();
    host.barSeconds.set(2);
    host.candles.set([c(2), c(4), c(6)]);
    const closed = {
      ...position,
      id: 'b',
      status: 'closed' as const,
      entryTime: 2,
      exitTime: 5,
      exitPrice: 90,
      pnl: -10,
    };
    host.trades.set([closed]);
    await fixture.whenStable();
    const dashed = () =>
      lw.chart.addSeries.mock.calls.filter(
        (call) => (call as unknown as [string, { lineStyle?: number }])[1]?.lineStyle === 2,
      );
    expect(dashed()).toHaveLength(0);

    host.paths.set(true);
    host.trades.set([{ ...closed }]);
    await fixture.whenStable();
    expect(dashed()).toHaveLength(1);
    const line = lw.chart.addSeries.mock.results.at(-1)!.value;
    expect(line.setData).toHaveBeenCalledWith([
      { time: 2, value: 120 },
      { time: 4, value: 90 },
    ]);
    // Black, with dots at both ends, and over the candles.
    expect((dashed()[0] as unknown as [string, object])[1]).toEqual(
      expect.objectContaining({ color: '#000000', pointMarkersVisible: true }),
    );
    expect(line.setSeriesOrder).toHaveBeenCalledWith(Number.MAX_SAFE_INTEGER);
    // The same trades again draw nothing new.
    host.trades.set([{ ...closed }]);
    await fixture.whenStable();
    expect(dashed()).toHaveLength(1);
    // On a dark background it turns white, where black got lost (Cris, 2026-12-11).
    host.look.set({ background: '#131722' });
    await fixture.whenStable();
    expect(dashed()).toHaveLength(2);
    expect((dashed()[1] as unknown as [string, object])[1]).toEqual(
      expect.objectContaining({ color: '#ffffff' }),
    );
  });

  it("draws Operar's closed trades as the user set them: arrows, amounts, line, box, filter", async () => {
    const { fixture, host, el } = await render();
    const won = {
      ...position,
      id: 'w',
      status: 'closed' as const,
      entryTime: 2,
      exitTime: 5,
      exitPrice: 130,
      pnl: 10,
    };
    const lost = { ...won, id: 'l', entryTime: 6, exitTime: 8, exitPrice: 90, pnl: -30 };
    const texts = () =>
      lw.markers.setMarkers.mock.calls.at(-1)![0].map((m: { text: string }) => m.text);
    const dashed = () =>
      lw.chart.addSeries.mock.results
        .map((r, i) => [r.value, lw.chart.addSeries.mock.calls[i]] as const)
        .filter(
          ([, call]) => (call as unknown as [string, { lineStyle?: number }])[1]?.lineStyle === 2,
        )
        .filter(([series]) => !lw.chart.removeSeries.mock.calls.some((c) => c[0] === series));
    host.paths.set(true);
    // As Operar: no position boxes unless the user asks for them.
    host.boxesOn.set(false);
    host.trades.set([won, lost]);
    await fixture.whenStable();
    // As it comes: both trades with arrows, amounts and line; small dots for precise prices.
    expect(texts()).toEqual(['Compra', '+10.00', 'Compra', '-30.00']);
    expect(dashed()).toHaveLength(2);
    expect((dashed()[0][1] as unknown as [string, object])[1]).toEqual(
      expect.objectContaining({ pointMarkersRadius: 1 }),
    );
    expect(el.querySelectorAll('.positions .position')).toHaveLength(0);

    // Only the amounts of the winners, drawn as long/short boxes.
    host.look.set({ tradeArrows: false, tradePath: false, tradeBoxes: true, tradeFilter: 'wins' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(texts()).toEqual(['+10.00']);
    expect(dashed()).toHaveLength(0);
    expect(el.querySelectorAll('.positions .position')).toHaveLength(1);
    // The close is drawn across the box in its own colour, apart from the TP and SL (Cris).
    expect(el.querySelectorAll('.positions .close')).toHaveLength(1);
    // Entry to close painted solid (won), the zones beyond it faded.
    expect(el.querySelectorAll('.positions .realized.won')).toHaveLength(1);
    expect(el.querySelectorAll('.positions .faded').length).toBeGreaterThan(0);

    // Only the lines of the losers.
    host.look.set({ tradeArrows: false, tradeAmounts: false, tradeFilter: 'losses' });
    await fixture.whenStable();
    expect(texts()).toEqual([]);
    expect(dashed()).toHaveLength(1);

    // The practice chart (no trade paths) keeps drawing every mark, whatever the look says.
    host.paths.set(false);
    host.trades.set([{ ...won }, { ...lost }]);
    await fixture.whenStable();
    expect(texts()).toEqual(['Compra', '+10.00', 'Compra', '-30.00']);
  });

  it('marks entries and exits on their bar and labels positions with size and live P/L', async () => {
    const { fixture, host, labels, el } = await render();
    host.barSeconds.set(2);
    host.trades.set([
      position,
      {
        ...position,
        id: 'b',
        side: 'short',
        stopLoss: null,
        status: 'closed',
        entryTime: 2,
        exitTime: 3,
        exitPrice: 90,
        pnl: 10,
      },
    ]);
    await fixture.whenStable();

    const markers = lw.markers.setMarkers.mock.calls.at(-1)![0];
    expect(markers.map((m: { time: number; text: string }) => [m.time, m.text])).toEqual([
      [0, 'Compra'],
      [2, 'Venta'],
      [2, '+10.00'],
    ]);
    expect(lw.series.createPriceLine).toHaveBeenCalledTimes(2);
    // 0.05 lots bought at 120, last close 1.5; stop loss at 110.
    // The position has no take profit yet: its TP tab hangs under the label.
    // Once placed, the side is no longer named: the size is filled in blue for a buy.
    expect(labels()).toEqual(['0.05 -592.50 USD × TP', 'SL 0.05 -50.00 USD ×']);
    const qty = el.querySelector('.line-label .qty')!;
    expect(qty.classList).toContain('buy');
    expect(qty.getAttribute('title')).toBe('Compra');
    expect(el.querySelector('.line-label .badge')).toBeNull();
    expect(lw.series.createPriceLine.mock.calls[0][0].color).toBe('#2962ff');

    // A new candle refreshes the position's P/L.
    host.candles.update((list) => [...list, c(3, 130)]);
    await fixture.whenStable();
    expect(labels()[0]).toBe('0.05 +50.00 USD × TP');

    host.trades.set([]);
    await fixture.whenStable();
    expect(lw.series.removePriceLine).toHaveBeenCalledTimes(2);
    expect(labels()).toEqual([]);
  });

  it('asks for older bars at the left edge and keeps the view when they arrive', async () => {
    const { fixture, host } = await render();
    const onRange = lw.timeScale.subscribeVisibleLogicalRangeChange.mock.calls.at(-1)![0];
    onRange({ from: 50, to: 100 });
    expect(host.older).toBe(0);
    onRange({ from: 5, to: 60 });
    expect(host.older).toBe(1);
    // Three older bars in front of the two the chart has: the view moves by three.
    lw.timeScale.getVisibleLogicalRange.mockReturnValue({ from: 5, to: 60 });
    lw.timeScale.scrollToRealTime.mockClear();
    host.candles.update((list) => [c(-2), c(-1), c(0), ...list]);
    await fixture.whenStable();
    expect(lw.timeScale.setVisibleLogicalRange).toHaveBeenLastCalledWith({ from: 8, to: 63 });
    expect(lw.timeScale.scrollToRealTime).not.toHaveBeenCalled();
    lw.timeScale.getVisibleLogicalRange.mockReturnValue(null);
  });

  it('fills the screen from the toolbar and shrinks back with Escape', async () => {
    const { fixture, el } = await render();
    const chart = el.querySelector('app-replay-chart')!;
    const toggle = el.querySelector<HTMLButtonElement>('[data-testid="chart-fullscreen"]')!;
    expect(toggle.getAttribute('aria-label')).toBe('Pantalla completa');
    toggle.click();
    await fixture.whenStable();
    expect(chart.classList).toContain('expanded');
    expect(document.body.style.overflow).toBe('hidden');
    expect(toggle.getAttribute('aria-label')).toBe('Salir de pantalla completa');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(chart.classList).not.toContain('expanded');
    expect(document.body.style.overflow).toBe('');
  });

  it('gives the page its scroll back when kept off screen in full screen (hold)', async () => {
    // Operar left from its full screen (Cris, 2026-12-22): Fondeos did not scroll on the iPhone
    // until the app was closed, because the page stayed locked behind the kept chart.
    const { fixture, el } = await render();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    el.querySelector<HTMLButtonElement>('[data-testid="chart-fullscreen"]')!.click();
    await fixture.whenStable();
    expect(document.body.style.overflow).toBe('hidden');
    chart.hold();
    await fixture.whenStable();
    expect(el.querySelector('app-replay-chart')!.classList).not.toContain('expanded');
    expect(document.body.style.overflow).toBe('');
    expect(getComputedStyle(document.body).overflow).not.toBe('hidden');
    expect(getComputedStyle(document.documentElement).overflow).not.toBe('hidden');
  });

  it('stays full screen when it goes out and straight back in', async () => {
    const { fixture, el } = await render();
    const chart = el.querySelector('app-replay-chart')!;
    const toggle = el.querySelector<HTMLButtonElement>('[data-testid="chart-fullscreen"]')!;
    const waiting: (() => void)[] = [];
    // jsdom has no full screen API: requests the browser answers only when the test says so.
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value: () => new Promise<void>((resolve) => waiting.push(resolve)),
    });
    try {
      toggle.click();
      await fixture.whenStable();
      toggle.click();
      toggle.click();
      // A leave's change event lands while the third click's request waits.
      document.dispatchEvent(new Event('fullscreenchange'));
      await fixture.whenStable();
      expect(chart.classList).toContain('expanded');
      waiting.forEach((grant) => grant());
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
      // Once the request is settled, leaving the browser's full screen shrinks it as before.
      document.dispatchEvent(new Event('fullscreenchange'));
      await fixture.whenStable();
      expect(chart.classList).not.toContain('expanded');
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).requestFullscreen;
    }
  });

  it('keeps Escape for its windows while the browser shows it full screen', async () => {
    const { fixture, el } = await render();
    const chart = el.querySelector('app-replay-chart')!;
    const toggle = el.querySelector<HTMLButtonElement>('[data-testid="chart-fullscreen"]')!;
    const keyboard = { lock: vi.fn(async () => undefined), unlock: vi.fn() };
    let inFullScreen: Element | null = null;
    const request = vi.fn(async function (this: HTMLElement) {
      inFullScreen = this;
    });
    // jsdom has neither the full screen API nor keyboard lock.
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value: request,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => inFullScreen,
    });
    Object.defineProperty(navigator, 'keyboard', { configurable: true, value: keyboard });
    try {
      toggle.click();
      await new Promise((resolve) => setTimeout(resolve));
      document.dispatchEvent(new Event('fullscreenchange'));
      await fixture.whenStable();
      expect(request).toHaveBeenCalledWith({ keyboardLock: 'browser' });
      expect(keyboard.lock).toHaveBeenCalledWith(['Escape']);

      // Escape inside an open window closes that window and nothing else.
      const dialog = document.createElement('dialog');
      const field = document.createElement('input');
      dialog.append(field);
      chart.append(dialog);
      dialog.setAttribute('open', '');
      const closed = vi.fn();
      dialog.addEventListener('close', closed);
      dialog.close = vi.fn(() => dialog.removeAttribute('open'));
      const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      field.dispatchEvent(key);
      await fixture.whenStable();
      expect(key.defaultPrevented).toBe(true);
      expect(dialog.close).toHaveBeenCalled();
      expect(chart.classList).toContain('expanded');

      // A window that refuses to close (its cancel event cancelled) stays open.
      dialog.setAttribute('open', '');
      dialog.addEventListener('cancel', (event) => event.preventDefault());
      vi.mocked(dialog.close).mockClear();
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(dialog.close).not.toHaveBeenCalled();
      dialog.remove();

      // With nothing on top, the next Escape leaves full screen as before.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await fixture.whenStable();
      expect(chart.classList).not.toContain('expanded');
      inFullScreen = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(keyboard.unlock).toHaveBeenCalled();
    } finally {
      delete (HTMLElement.prototype as Partial<HTMLElement>).requestFullscreen;
      delete (document as Partial<{ fullscreenElement: Element }>).fullscreenElement;
      delete (navigator as Partial<{ keyboard: unknown }>).keyboard;
    }
  });

  it('labels SL/TP with the share of a real account, filled with their color', async () => {
    const { fixture, host, labels, el } = await render();
    host.money.set({ balance: 1000, rate: 2, currency: 'EUR' });
    host.trades.set([{ ...position, takeProfit: 130 }]);
    await fixture.whenStable();
    // 5 units, 10 below the entry at 2 EUR a unit of price: −100 EUR, 10% of 1,000.
    expect(labels()).toContain('SL -10.00% (-100.00 EUR) ×');
    expect(labels()).toContain('TP +10.00% (+100.00 EUR) ×');
    const stop = [...el.querySelectorAll('.line-label')].find((l) =>
      l.textContent!.includes('SL'),
    )!;
    expect(stop.classList).toContain('level');
    expect(stop.classList).toContain('grip');
  });

  it("shows the labels' P/L as picked in the chart's look, SL/TP apart from the entry", async () => {
    const { fixture, host, labels, el } = await render();
    host.money.set({ balance: 1000, rate: 2, currency: 'EUR' });
    host.candles.set([c(1), c(2, 125)]);
    host.trades.set([{ ...position, takeProfit: 130 }]);
    await fixture.whenStable();
    // As before: the % and the amount alike on SL/TP, the amount alone on the entry.
    expect(labels()).toContain('SL -10.00% (-100.00 EUR) ×');
    expect(labels().some((l) => l.includes('+50.00 EUR') && !l.includes('%'))).toBe(true);
    expect(el.querySelector('.pnl-small')).toBeNull();

    host.look.set({ levelLabel: 'percentFirst', entryLabel: 'moneyFirst' });
    await fixture.whenStable();
    expect(labels()).toContain('SL -10.00% -100.00 EUR ×');
    expect(labels()).toContain('TP +10.00% +100.00 EUR ×');
    // The entry: 5 units 5 above the entry at 2 EUR, +50 EUR, 5% of 1,000.
    expect(labels().some((l) => l.includes('+50.00 EUR +5.00%'))).toBe(true);
    const small = [...el.querySelectorAll('.pnl-small')].map((s) => s.textContent!.trim());
    expect(small).toEqual(expect.arrayContaining(['-100.00 EUR', '+100.00 EUR', '+5.00%']));

    host.look.set({ levelLabel: 'money', entryLabel: 'percent' });
    await fixture.whenStable();
    expect(labels()).toContain('SL -100.00 EUR ×');
    expect(labels().some((l) => l.includes('+5.00%') && !l.includes('EUR'))).toBe(true);
    expect(el.querySelector('.pnl-small')).toBeNull();
  });

  it('draws pending sell orders in red, by their size and type', async () => {
    const { fixture, host, labels, el } = await render();
    host.trades.set([
      {
        ...position,
        side: 'short',
        orderType: 'limit',
        orderPrice: 130,
        stopLoss: null,
        status: 'pending',
      },
    ]);
    await fixture.whenStable();
    expect(labels()).toEqual(['0.05 Límite × TP SL']);
    expect(el.querySelector('.line-label .qty')!.classList).toContain('sell');
    expect(lw.series.createPriceLine.mock.calls.at(-1)![0].color).toBe('#f23645');

    // The order being set up keeps its Buy/Sell button, on a line of its side's color.
    host.trades.set([]);
    host.draft.set({
      side: 'short',
      orderType: 'limit',
      price: 90,
      stopLoss: null,
      takeProfit: null,
    });
    await fixture.whenStable();
    expect(el.querySelector('.line-label .badge')!.textContent!.trim()).toBe('Vender');
    expect(lw.series.createPriceLine.mock.calls.at(-1)![0].color).toBe('#f23645');
  });

  it('closes positions and removes levels from the × of their labels', async () => {
    const { fixture, host, el } = await render();
    host.trades.set([position]);
    host.draft.set({
      side: 'long',
      orderType: 'market',
      price: null,
      stopLoss: 1,
      takeProfit: null,
    });
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('button[aria-label="Cerrar posición"]')!.click();
    el.querySelectorAll<HTMLButtonElement>('button[aria-label="Quitar stop loss"]').forEach((b) =>
      b.click(),
    );
    expect(host.closed).toEqual(['a']);
    expect(host.removed).toEqual([
      { target: 'a', field: 'stopLoss' },
      { target: 'draft', field: 'stopLoss' },
    ]);
  });

  it('keeps a level label on the candles pane when its price is off it, never over the RSI', async () => {
    const { fixture, host, el } = await render();
    // The pane is 420 px tall and price p sits at y = 500 - p: a stop loss at 50 is at y = 450.
    host.draft.set({ side: 'long', orderType: 'limit', price: 98, stopLoss: 50, takeProfit: null });
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    const stop = [...el.querySelectorAll<HTMLElement>('.line-label')].find((l) =>
      l.textContent?.includes('SL'),
    )!;
    expect(parseFloat(stop.style.top)).toBeLessThanOrEqual(420 - 11);
    // Its shaded zone stops at the pane's edge too.
    const zone = el.querySelector<HTMLElement>('.zone')!;
    expect(parseFloat(zone.style.top) + parseFloat(zone.style.height)).toBeLessThanOrEqual(420);
  });

  it('keeps the "+" menu inside the chart: on its side, or as low as it fits', async () => {
    const { fixture } = await render();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as unknown as {
      stageHeight: { set(v: number): void };
      menuHeight: { set(v: number): void };
      menuPlace(y: number): { top: number | null; bottom: number | null; max: number | null };
    };
    chart.stageHeight.set(400);
    chart.menuHeight.set(250);
    // Upper half: below.
    expect(chart.menuPlace(100)).toEqual({ top: 114, bottom: null, max: null });
    // Lower half: above.
    expect(chart.menuPlace(300)).toEqual({ top: null, bottom: 114, max: null });
    // Fits neither side: as low as it fits, inside the chart.
    chart.menuHeight.set(300);
    expect(chart.menuPlace(200)).toEqual({ top: 96, bottom: null, max: 392 });
    // Taller than the chart: it scrolls.
    chart.menuHeight.set(500);
    expect(chart.menuPlace(200)).toEqual({ top: 4, bottom: null, max: 392 });
  });

  it('draws alerts in their colour, shows the note on a tap, drags them and deletes them with ×', async () => {
    const { fixture, host, el, labels } = await render();
    host.alerts.set([{ id: 'a1', price: 95, label: 'Rompe' }]);
    await fixture.whenStable();
    const alertLine = () =>
      lw.series.createPriceLine.mock.calls.filter(([o]) => o.price === 95).at(-1)?.[0];
    // White by default; this page has no theme colours, so the chart is white and the alert black.
    expect(alertLine()).toEqual(expect.objectContaining({ color: '#000000', lineStyle: 1 }));
    // Only the bell and ×: the note is not written on the chart (Cris, 2026-12-17).
    expect(labels()).toContain('×');
    const label = () => el.querySelector<HTMLElement>('.line-label.alert')!;
    expect(label().textContent).not.toContain('Rompe');
    const bell = label().querySelector<HTMLButtonElement>('.bell')!;
    expect(bell.getAttribute('aria-label')).toBe('Alerta: Rompe');
    expect(bell.classList).toContain('has-note');
    host.look.set({ background: '#131722' });
    await fixture.whenStable();
    expect(alertLine()!.color).toBe('#ffffff');
    host.look.set({ alert: '#ff0000' });
    await fixture.whenStable();
    expect(alertLine()!.color).toBe('#ff0000');

    // Dragged by its label from y = 405 (price 95) to 410 (price 90): one move, on the drop.
    const canvas = el.querySelector('.canvas')!;
    const pointer = (type: string, clientY: number) =>
      canvas.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));
    const grabAlert = () => {
      const top = parseFloat(label().style.top);
      label().dispatchEvent(new MouseEvent('pointerdown', { clientY: top, bubbles: true }));
      return top;
    };
    const tip = () => el.querySelector<HTMLElement>('[data-testid="chart-alert-tip"]');

    // A tap on the label shows the note in a tooltip, a second tap hides it.
    pointer('pointerup', grabAlert());
    await fixture.whenStable();
    expect(tip()!.textContent).toContain('Rompe');
    expect(tip()!.textContent).toContain('Alerta en 95.000');
    expect(host.alertMoves).toEqual([]);
    pointer('pointerup', grabAlert());
    await fixture.whenStable();
    expect(tip()).toBeNull();
    // The keyboard opens it from the bell; a press elsewhere on the page closes it.
    // A key press on a button clicks it with detail 0 (a pointer's click is the label's drop).
    label()
      .querySelector('.bell')!
      .dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
    await fixture.whenStable();
    expect(tip()).not.toBeNull();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await fixture.whenStable();
    expect(tip()).toBeNull();

    const off = grabAlert() - 405;
    pointer('pointermove', 410 + off);
    expect(host.alertMoves).toEqual([]);
    pointer('pointerup', 410 + off);
    expect(host.alertMoves).toEqual([{ id: 'a1', price: 90 }]);
    // A drag is not a tap: no tooltip.
    await fixture.whenStable();
    expect(tip()).toBeNull();

    const remove = [...el.querySelectorAll<HTMLButtonElement>('.line-label button.x')].find(
      (b) => b.getAttribute('aria-label') === 'Borrar alerta',
    )!;
    remove.click();
    expect(host.alertsRemoved).toEqual(['a1']);
  });

  it("saves a placed trade's moved line on the drop with one-click trading", async () => {
    const { fixture, host, el } = await render();
    host.autoSave.set(true);
    host.trades.set([position]);
    await fixture.whenStable();
    const canvas = el.querySelector('.canvas')!;
    const pointer = (type: string, clientY: number) =>
      canvas.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));
    // The open trade's stop loss (y = 390) dropped at 395: saved at once, with no ✓ to press.
    const off = grabLabel(el, 'SL 0.05', 390);
    pointer('pointermove', 395 + off);
    pointer('pointerup', 395 + off);
    expect(host.saved).toEqual([{ target: 'a', levels: { stopLoss: 105 } }]);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(el.querySelector('.line-label button.confirm')).toBeNull();
  });

  it('asks the page to edit a placed trade when its size is clicked, if editable', async () => {
    const { fixture, host, el } = await render();
    host.trades.set([position]);
    await fixture.whenStable();
    // Not editable (the practice): the size is plain text.
    expect(el.querySelector('[data-testid="chart-trade-edit"]')).toBeNull();
    host.editable.set(true);
    await fixture.whenStable();
    const size = el.querySelector<HTMLButtonElement>('[data-testid="chart-trade-edit"]')!;
    expect(size.textContent?.trim()).toBe('0.05');
    expect(size.getAttribute('aria-label')).toBe('Editar la orden o posición de 0.05 lotes');
    // Pressing it grabs no line.
    const down = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
    size.dispatchEvent(down);
    expect(el.querySelector('.stage')!.classList).not.toContain('grabbing');
    size.click();
    expect(host.edited).toEqual(['a']);
  });

  it('lets the student drag the draft and trade levels', async () => {
    const { fixture, host, el } = await render();
    host.draft.set({ side: 'long', orderType: 'limit', price: 98, stopLoss: 95, takeProfit: null });
    host.trades.set([position]);
    await fixture.whenStable();
    const canvas = el.querySelector('.canvas')!;
    const pointer = (type: string, clientY: number) =>
      canvas.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));

    // The stop loss of the draft sits at y = 405. The line and its price on the scale do not
    // move it, so a stray touch on a phone changes nothing (Cris)...
    const stage = el.querySelector<HTMLElement>('.stage')!;
    pointer('pointermove', 405);
    expect(stage.style.cursor).toBe('');
    pointer('pointerdown', 405);
    pointer('pointermove', 410);
    pointer('pointerup', 410);
    expect(host.moves).toEqual([]);
    // ...only its label does: a closed hand while it is dragged to 410 (price 90).
    let off = grabLabel(el, 'SL ×', 405);
    expect(lw.chart.applyOptions).toHaveBeenLastCalledWith({
      handleScroll: false,
      handleScale: false,
    });
    expect(stage.style.cursor).toBe('grabbing');
    expect(stage.classList).toContain('grabbing');
    pointer('pointermove', 410 + off);
    pointer('pointerup', 410 + off);
    expect(stage.classList).not.toContain('grabbing');
    expect(host.moves).toEqual([{ target: 'draft', field: 'stopLoss', price: 90 }]);
    expect(lw.chart.applyOptions).toHaveBeenLastCalledWith({
      handleScroll: true,
      handleScale: true,
    });

    // The open trade's stop loss (y = 390) moves; a click on its entry (y = 380) adds nothing.
    off = grabLabel(el, 'SL 0.05', 390);
    pointer('pointermove', 395 + off);
    pointer('pointerup', 395 + off);
    pointer('pointerdown', 380);
    pointer('pointerup', 370);
    // A placed trade's move waits for the ✓ next to its size, as in TradingView.
    expect(host.moves).toHaveLength(1);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    const confirm = el.querySelector<HTMLButtonElement>('.line-label button.confirm')!;
    expect(confirm.getAttribute('aria-label')).toBe('Confirmar cambio');
    // The ✓ sits left of the size, the ↺ after it (Cris).
    expect(confirm.nextElementSibling?.classList).toContain('qty');
    confirm.click();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(host.saved).toEqual([{ target: 'a', levels: { stopLoss: 105 } }]);
    expect(el.querySelector('.line-label button.confirm')).toBeNull();

    // On a touch screen, a finger dragging a line neither scrolls the page nor pans the chart.
    const touch = (type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      canvas.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(touch('touchmove')).toBe(false);
    off = grabLabel(el, 'SL 0.05', 390);
    expect(touch('touchstart')).toBe(true);
    expect(touch('touchmove')).toBe(true);
    pointer('pointerup', 390 + off);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('.line-label button.undo')!.click();

    // A label is a handle for its line too, even when it is drawn below it so it covers no
    // other label: the line moves as much as the pointer does.
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    const label = [...el.querySelectorAll<HTMLElement>('.line-label')].find((l) =>
      l.textContent?.includes('Límite'),
    )!;
    const top = parseFloat(label.style.top);
    // Stacked off its line (402), above it here, as the pane ends at 420.
    expect(Math.abs(top - 402)).toBeGreaterThan(10);
    label.dispatchEvent(new MouseEvent('pointerdown', { clientY: top, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent('pointermove', { clientY: top + 5, bubbles: true }));
    canvas.dispatchEvent(new MouseEvent('pointerup', { clientY: top + 5, bubbles: true }));
    expect(host.moves.at(-1)).toEqual({ target: 'draft', field: 'price', price: 93 });
  });

  it('puts back a moved line on ↺, and drops the move if the order fills meanwhile', async () => {
    const { fixture, host, el } = await render();
    const order = {
      ...position,
      id: 'p',
      orderType: 'limit' as const,
      orderPrice: 120,
      entryPrice: 120,
      status: 'pending' as const,
      stopLoss: null,
    };
    host.trades.set([order]);
    await fixture.whenStable();
    const canvas = el.querySelector('.canvas')!;
    const pointer = (type: string, clientY: number) =>
      canvas.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve));
      await fixture.whenStable();
    };
    const button = (name: string) => el.querySelector<HTMLButtonElement>(`.line-label .${name}`);

    // The order's price line (y = 380) moved to 100 waits for its ✓...
    let off = grabLabel(el, '0.05', 380);
    pointer('pointermove', 400 + off);
    pointer('pointerup', 400 + off);
    await settle();
    expect(button('confirm')).not.toBeNull();
    // ...and ↺ puts it back.
    button('undo')!.click();
    await settle();
    expect(button('confirm')).toBeNull();
    expect(host.moves).toEqual([]);
    expect(host.saved).toEqual([]);

    // A move left waiting is dropped once the order fills.
    off = grabLabel(el, '0.05', 380);
    pointer('pointermove', 400 + off);
    pointer('pointerup', 400 + off);
    await settle();
    expect(button('confirm')).not.toBeNull();
    host.trades.set([{ ...order, status: 'open' }]);
    await settle();
    expect(button('confirm')).toBeNull();
    expect(host.saved).toEqual([]);
  });

  it('draws partial take profits as one order: one entry and SL, a TP per part (Cris, 2026-12-21)', async () => {
    const { fixture, host, labels } = await render();
    const part = (n: number, takeProfit: number): PracticeTrade => ({
      ...position,
      id: `p${n}`,
      quantity: n === 1 ? 15 : 5,
      takeProfit,
      tpPart: { n, of: 3, lead: n === 1, quantity: 5 },
    });
    host.trades.set([part(1, 130), part(2, 140), part(3, 150)]);
    await fixture.whenStable();
    const shown = labels();
    // The entry and the stop loss carry the size of every part; each TP its own.
    expect(shown.filter((l) => l.startsWith('SL'))).toHaveLength(1);
    expect(shown.find((l) => l.startsWith('SL'))).toContain('0.15');
    expect(shown.filter((l) => l.startsWith('TP')).map((l) => l.split(' ').slice(0, 2))).toEqual([
      ['TP1', '0.05'],
      ['TP2', '0.05'],
      ['TP3', '0.05'],
    ]);
    expect(shown.filter((l) => l.startsWith('0.15'))).toHaveLength(1);
    expect(shown).toHaveLength(5);

    // The order being set up in parts shows one TP line per part, with its size.
    host.trades.set([]);
    host.draft.set({
      side: 'long',
      orderType: 'limit',
      price: 98,
      stopLoss: 90,
      takeProfit: 105,
      quantity: 5,
      parts: [
        { takeProfit: 105, quantity: 3 },
        { takeProfit: 110, quantity: 2 },
      ],
    });
    await fixture.whenStable();
    expect(
      labels()
        .filter((l) => l.startsWith('TP'))
        .map((l) => l.split(' ').slice(0, 2)),
    ).toEqual([
      ['TP1', '0.03'],
      ['TP2', '0.02'],
    ]);
  });

  it('marks every label of an operation with its color when several are open (Cris, 2026-12-21)', async () => {
    const { fixture, host, el } = await render();
    const marks = () =>
      [...el.querySelectorAll<HTMLElement>('.line-label')].map((l) => ({
        text: l.textContent!.replace(/\s+/g, ' ').trim().split(' ')[0],
        mark: l.classList.contains('marked')
          ? l.style.getPropertyValue('--operation-color').trim()
          : null,
      }));
    // One operation alone: no corner.
    host.trades.set([{ ...position, takeProfit: 140 }]);
    await fixture.whenStable();
    expect(marks().every((m) => m.mark === null)).toBe(true);

    // A second operation with partial take profits: all its parts share one color, and the
    // first operation's entry, TP and SL share another.
    const part = (n: number, takeProfit: number): PracticeTrade => ({
      ...position,
      id: `p${n}`,
      placedTime: 2,
      entryPrice: 200,
      stopLoss: 190,
      quantity: n === 1 ? 10 : 5,
      takeProfit,
      tpPart: { n, of: 2, lead: n === 1, quantity: 5 },
      operation: 'group:g',
    });
    host.trades.set([{ ...position, takeProfit: 140 }, part(1, 210), part(2, 220)]);
    await fixture.whenStable();
    const shown = marks();
    expect(shown).toHaveLength(7);
    expect(shown.every((m) => !!m.mark)).toBe(true);
    expect(new Set(shown.map((m) => m.mark)).size).toBe(2);
    const byText = (text: string) => shown.filter((m) => m.text === text).map((m) => m.mark);
    expect(new Set([...byText('TP1'), ...byText('TP2')]).size).toBe(1);
    const firstColor = byText('TP')[0];
    expect(byText('TP1')[0]).not.toBe(firstColor);
    expect(byText('SL').sort()).toEqual([firstColor, byText('TP1')[0]].sort());

    // The second closes: the first is alone again, with no corner, and gets its color back.
    host.trades.set([{ ...position, takeProfit: 140 }]);
    await fixture.whenStable();
    expect(marks().every((m) => m.mark === null)).toBe(true);
    host.trades.set([
      { ...position, takeProfit: 140 },
      { ...position, id: 'b', placedTime: 3 },
    ]);
    await fixture.whenStable();
    expect(marks().find((m) => m.text === 'TP')!.mark).toBe(firstColor);
  });

  it('stacks the labels of positions and orders at about the same price, joined to their lines', async () => {
    const { fixture, host, el } = await render();
    // Three positions at 250 and a pending order a pixel lower (y = 250 and 251), well inside
    // the 420 px pane so the stack goes down.
    const open = { ...position, entryPrice: 250, stopLoss: null, takeProfit: null };
    host.trades.set([
      open,
      { ...open, id: 'b', side: 'short' },
      { ...open, id: 'c' },
      { ...open, id: 'd', orderType: 'limit', orderPrice: 249, entryPrice: 249, status: 'pending' },
    ]);
    await fixture.whenStable();
    const tops = [...el.querySelectorAll<HTMLElement>('.line-label')]
      .map((l) => parseFloat(l.style.top))
      .sort((a, b) => a - b);
    // The first stays on its line; each other goes below the one above and its TP/SL tabs.
    expect(tops).toEqual([250, 294, 338, 382]);
    // Each moved label has a leader back to its line.
    expect(
      [...el.querySelectorAll<HTMLElement>('.leader')].map((l) => [l.style.top, l.style.height]),
    ).toEqual([
      ['250px', '44px'],
      ['250px', '88px'],
      ['251px', '131px'],
    ]);
  });

  it('moves labels stacked past the pane edge back up above it', () => {
    const labels = [{ y: 380 }, { y: 424 }, { y: 468, tabs: true }];
    keepAbove(labels, 409);
    expect(labels.map((l) => l.y)).toEqual([341, 365, 389]);
  });

  it('works out where stacked labels go', () => {
    expect(stackLabels([{ y: 100 }, { y: 50, tabs: true }, { y: 300 }]).map((l) => l.y)).toEqual([
      100, 50, 300,
    ]);
    expect(stackLabels([{ y: 100 }, { y: 105 }, { y: 104, tabs: true }]).map((l) => l.y)).toEqual([
      100, 168, 124,
    ]);
    // A pinned label keeps its place and the others ignore it.
    const pinned = { y: 101 };
    expect(stackLabels([{ y: 100 }, pinned], (l) => l === pinned).map((l) => l.y)).toEqual([
      100, 101,
    ]);
  });

  /** Drives drawings on the chart: menus, presses on the candles and the overlay. */
  const drawing = (r: Awaited<ReturnType<typeof render>>) => {
    const { fixture, el } = r;
    const canvas = el.querySelector('.canvas')!;
    const settle = () => fixture.whenStable();
    const openMenu = async (label: string) => {
      el.querySelector<HTMLButtonElement>(`.tools button[aria-label="${label}"]`)!.click();
      await settle();
    };
    const item = (name: string) =>
      [
        ...el.querySelectorAll<HTMLButtonElement>(
          '.tool-menu button, app-indicators-window .item, app-drawings-window .item, app-drawings-window footer button',
        ),
      ].find((b) => b.textContent!.replace('✓', '').replace(/\s+/g, ' ').trim() === name)!;
    const pick = async (name: string) => {
      await openMenu('Herramientas de dibujo');
      item(name).click();
      await settle();
    };
    const pointer = (type: string, x: number, y: number, touch = false, target = canvas) => {
      const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(event, 'pointerType', { value: touch ? 'touch' : 'mouse' });
      target.dispatchEvent(event);
    };
    /** A press at (x, y), dragged to (toX, toY) if given. */
    const press = async (x: number, y: number, to?: [number, number], touch = false) => {
      pointer('pointerdown', x, y, touch);
      if (to) {
        pointer('pointermove', (x + to[0]) / 2, (y + to[1]) / 2, touch);
        pointer('pointermove', to[0], to[1], touch);
      }
      pointer('pointerup', ...(to ?? [x, y]), touch);
      await settle();
    };
    const rect = () => {
      const r = el.querySelector('svg.shapes rect.rect');
      return r && ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a)));
    };
    const handles = () => [...el.querySelectorAll<HTMLElement>('.handle')];
    const levels = () =>
      // Each level's label and its price (y = 500 - price; labels sit 3 px above their line).
      [...el.querySelectorAll('svg.shapes .fib-text')].map(
        (t) => `${t.textContent!.trim()} (${+(497 - Number(t.getAttribute('y'))).toFixed(3)})`,
      );
    return { canvas, openMenu, item, pick, pointer, press, rect, handles, levels, settle };
  };

  it('starts with the RSI only, and switches indicators from their menu', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { openMenu, item } = drawing(r);
    host.candles.set(Array.from({ length: 250 }, (_, i) => c(i + 1, 100 + i)));
    await fixture.whenStable();

    // The RSI, in its own pane with its dotted guides, smoothing average, overbought and
    // oversold shades and its bullish and bearish divergence lines; no averages on the candles
    // until the user wants them.
    expect(lw.lines.map((line) => line.type)).toEqual([
      'Line',
      'Line',
      'Baseline',
      'Baseline',
      'Line',
      'Line',
    ]);
    expect(lw.chart.addSeries).toHaveBeenLastCalledWith('Line', expect.anything(), 1);
    expect(lw.pane.setHeight).toHaveBeenCalledWith(85);
    const [rsi, smoothing, overbought, oversold] = lw.lines;
    expect(rsi.createPriceLine.mock.calls.map(([line]) => [line.price, line.color])).toEqual([
      [70, '#f23645'],
      [60, expect.any(String)],
      [50, expect.any(String)],
      [40, expect.any(String)],
      [30, '#089981'],
    ]);
    // Red above 70, green below 30, over the RSI's own values.
    const zones = lw.chart.addSeries.mock.calls
      .filter(([type]) => type === 'Baseline')
      .map((call) => (call as unknown[])[1] as Record<string, unknown>);
    expect(zones).toEqual([
      expect.objectContaining({
        baseValue: { type: 'price', price: 70 },
        topFillColor1: 'rgba(242, 54, 69, 0.25)',
        bottomFillColor1: 'transparent',
      }),
      expect.objectContaining({
        baseValue: { type: 'price', price: 30 },
        topFillColor1: 'transparent',
        bottomFillColor1: 'rgba(8, 153, 129, 0.25)',
      }),
    ]);
    expect(overbought.setData.mock.calls.at(-1)![0]).toEqual(rsi.setData.mock.calls.at(-1)![0]);
    expect(oversold.setData.mock.calls.at(-1)![0]).toHaveLength(236);
    // 250 RSI values (from bar 15) averaged over 14: 223 values.
    expect(smoothing.setData.mock.calls.at(-1)![0]).toHaveLength(223);

    await openMenu('Indicadores');
    expect(
      [...el.querySelectorAll('app-indicators-window [role="checkbox"]')].map((b) =>
        b.textContent!.replace(/\s+/g, ' ').trim(),
      ),
    ).toEqual([
      'EMA 20',
      'EMA 50',
      'EMA 100',
      'EMA 200',
      'RSI 14 ✓',
      'Volumen',
      'Bandas de Bollinger 20 2',
      'MACD 12 26 9',
      'Estocástico 14 1 3',
      'Rango verdadero medio (ATR) 14',
      'ADX / DMI (fuerza de la tendencia) 14 14',
      'SuperTrend 10 3',
      'PRISM (trailing por volatilidad) 12 3',
      'VWAP',
      'Sesiones / Killzones (ICT)',
      'Puntos pivote',
      'Fair Value Gaps (FVG)',
      'Estructura de mercado (BOS / CHoCH) 5',
      'Máximos y mínimos anteriores (día, semana, mes)',
      'Order Blocks 5',
      'Liquidez (EQH / EQL y barridos) 5',
      'Premium / Discount y OTE (ICT) 5',
      'SMC Estructuras y FVG 3',
      'Noticias✓',
    ]);
    // Each one has its settings next to it.
    expect(el.querySelectorAll('app-indicators-window .gear')).toHaveLength(23);
    expect(el.querySelector('app-indicators-window .gear')!.getAttribute('aria-label')).toBe(
      'Ajustes de EMA 20',
    );
    expect(el.querySelector('.menu-trigger .count')!.textContent).toBe('1');

    // The window stays open to pick several; each change is reported, to be kept.
    item('EMA 200').click();
    await fixture.whenStable();
    // The indicators are drawn again in menu order: the average on the candles first.
    expect(lw.chart.addSeries).toHaveBeenCalledWith(
      'Line',
      expect.objectContaining({ color: '#2962ff', lineWidth: 2 }),
      0,
    );
    const ema200 = lw.lines[6];
    // 250 closes: 51 values of the 200-candle average, from bar 200 with the mean of the first.
    expect(ema200.setData.mock.calls.at(-1)![0]).toHaveLength(51);
    expect(ema200.setData.mock.calls.at(-1)![0][0]).toEqual({ time: 200, value: 199.5 });
    expect(item('EMA 200').getAttribute('aria-checked')).toBe('true');
    expect(host.picked.at(-1)).toEqual(['ema200', 'rsi14']);

    item('RSI 14').click();
    await fixture.whenStable();
    expect(lw.chart.removeSeries).toHaveBeenCalledWith(rsi);
    expect(lw.chart.removeSeries).toHaveBeenCalledWith(smoothing);
    expect(host.picked.at(-1)).toEqual(['ema200']);
    expect(el.querySelector('.menu-trigger .count')!.textContent).toBe('1');

    // Its × closes it.
    el.querySelector<HTMLButtonElement>('app-indicators-window .close')!.click();
    await fixture.whenStable();
    expect(el.querySelector('app-indicators-window')).toBeNull();
  });

  it("opens with the user's saved indicators", async () => {
    const { fixture, host } = await render();
    host.indicators.set(['ema100', 'ema200']);
    await fixture.whenStable();
    // The RSI and its five extras go, the two averages come.
    expect(lw.chart.removeSeries).toHaveBeenCalledTimes(6);
    expect(lw.lines.slice(6).map((line) => line.type)).toEqual(['Line', 'Line']);
    // Nothing was picked: nothing to save.
    expect(host.picked).toEqual([]);
  });

  it('sets an indicator up from its settings dialog, and keeps it', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { openMenu } = drawing(r);
    host.candles.set(Array.from({ length: 250 }, (_, i) => c(i + 1, 100 + i)));
    host.indicators.set(['ema100']);
    await fixture.whenStable();
    await openMenu('Indicadores');
    el.querySelector<HTMLButtonElement>(
      'app-indicators-window .gear[aria-label="Ajustes de EMA 100"]',
    )!.click();
    await fixture.whenStable();
    const dialog = () => el.querySelector('app-indicator-settings > dialog');
    expect(dialog()!.querySelector('h2')!.textContent).toContain('EMA 100');
    expect(el.querySelector('app-indicators-window')).toBeNull();

    const length = dialog()!.querySelector<HTMLInputElement>('input[type="number"]')!;
    length.value = '50';
    length.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(dialog()!.querySelector('h2')!.textContent).toContain('EMA 50');
    // Nothing changes on the chart until "Aceptar".
    expect(host.setUps).toEqual([]);
    [...dialog()!.querySelectorAll('button')]
      .find((b) => b.textContent!.trim() === 'Aceptar')!
      .click();
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(host.setUps.at(-1)!['ema100'].inputs).toEqual({ length: 50 });
    // 250 closes: 201 values of the 50-candle average.
    expect(lw.lines.at(-1)!.setData.mock.calls.at(-1)![0]).toHaveLength(201);

    // Back to how it comes: nothing left to keep.
    await openMenu('Indicadores');
    el.querySelector<HTMLButtonElement>('app-indicators-window .row.on .gear')!.click();
    await fixture.whenStable();
    const button = (name: string) =>
      [...dialog()!.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)!;
    button('Restablecer').click();
    await fixture.whenStable();
    // It asks first, against a mis-click.
    dialog()!.querySelectorAll<HTMLButtonElement>('dialog.confirm .actions button')[1].click();
    await fixture.whenStable();
    button('Aceptar').click();
    await fixture.whenStable();
    expect(host.setUps.at(-1)).toEqual({});
  });

  it('draws sessions, pivots, gaps and structure as shapes over the candles', async () => {
    const { fixture, host } = await render();
    host.candles.set(Array.from({ length: 250 }, (_, i) => c(i + 1, 100 + i)));
    await fixture.whenStable();
    const start = lw.lines.length;
    lw.series.attachPrimitive.mockClear();
    host.indicators.set(['fvg', 'structure']);
    await fixture.whenStable();
    // No series of their own: one overlay each on the candles' series.
    expect(lw.lines.length).toBe(start);
    expect(lw.series.attachPrimitive).toHaveBeenCalledTimes(2);
    const overlay = lw.series.attachPrimitive.mock.calls[0][0] as ChartOverlay;
    expect(overlay).toBeInstanceOf(ChartOverlay);
    host.indicators.set([]);
    await fixture.whenStable();
    expect(lw.series.detachPrimitive).toHaveBeenCalledWith(overlay);
  });

  it('names each indicator on the chart unless its setup switches it off', async () => {
    const { fixture, host } = await render();
    host.candles.set(Array.from({ length: 250 }, (_, i) => c(i + 1, 100 + i)));
    await fixture.whenStable();
    const start = lw.lines.length;
    lw.series.attachPrimitive.mockClear();
    host.indicators.set(['ema20', 'rsi14']);
    await fixture.whenStable();
    // The EMA's name follows its line, on the candles' pane.
    expect(lw.series.attachPrimitive).toHaveBeenCalledTimes(1);
    const onCandles = lw.series.attachPrimitive.mock.calls[0][0] as IndicatorTags;
    expect(onCandles).toBeInstanceOf(IndicatorTags);
    const ema = lw.lines[start];
    expect((onCandles as unknown as { tags: unknown[] }).tags).toEqual([
      { text: 'EMA 20', color: '#00bcd4', line: ema },
    ]);
    // The RSI's name sits on its own pane, on its line's series.
    const rsi = lw.lines.find((l, i) => i > start && l.attachPrimitive.mock.calls.length);
    expect((rsi!.attachPrimitive.mock.calls[0][0] as unknown as { tags: unknown[] }).tags).toEqual([
      { text: 'RSI 14', color: '#7e57c2' },
    ]);

    lw.series.attachPrimitive.mockClear();
    host.configs.set({
      ema20: {
        inputs: { length: 20 },
        colors: { ema: '#00bcd4' },
        widths: { ema: 1 },
        hidden: [],
        label: false,
        values: false,
      },
    });
    await fixture.whenStable();
    expect(lw.series.detachPrimitive).toHaveBeenCalledWith(onCandles);
    expect(lw.series.attachPrimitive).not.toHaveBeenCalled();
  });

  it('hides an indicator on the timeframes its setup leaves out', async () => {
    const { fixture, host } = await render();
    host.candles.set(Array.from({ length: 250 }, (_, i) => c(i + 1, 100 + i)));
    await fixture.whenStable();
    const start = lw.lines.length;
    host.indicators.set(['ema100']);
    host.barSeconds.set(60);
    host.configs.set({
      ema100: {
        inputs: { length: 100 },
        colors: { ema: '#ff9800' },
        widths: { ema: 2 },
        hidden: [60],
        label: true,
        values: false,
      },
    });
    await fixture.whenStable();
    expect(lw.lines.slice(start)).toEqual([]);
    host.barSeconds.set(900);
    await fixture.whenStable();
    expect(lw.lines.slice(start).map((l) => l.type)).toEqual(['Line']);
  });

  it("shows an indicator's last value on the price scale as its settings say", async () => {
    const { fixture, host } = await render();
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1, 100 + i)));
    await fixture.whenStable();
    let calls = lw.chart.addSeries.mock.calls.length;
    // Whether the first series of a pane (the indicator's main line) shows its last value.
    const shows = (pane: number) => {
      const call = lw.chart.addSeries.mock.calls
        .slice(calls)
        .find((c) => (c as unknown[])[2] === pane) as unknown as [
        string,
        { lastValueVisible?: boolean },
      ];
      return !!call[1].lastValueVisible;
    };
    // By default: on in a pane of its own (RSI), off on the candles (EMA).
    host.indicators.set(['rsi14', 'ema20']);
    await fixture.whenStable();
    expect(shows(1)).toBe(true);
    expect(shows(0)).toBe(false);

    calls = lw.chart.addSeries.mock.calls.length;
    const ema = findIndicator('ema20')!;
    const rsi = findIndicator('rsi14')!;
    host.configs.set({
      ema20: { ...defaultConfig(ema), values: true },
      rsi14: { ...defaultConfig(rsi), values: false },
    });
    await fixture.whenStable();
    expect(shows(1)).toBe(false);
    expect(shows(0)).toBe(true);
  });

  it('draws the MACD and the stochastic each in a pane of its own, and SuperTrend signals', async () => {
    const { fixture, host } = await render();
    host.candles.set(
      Array.from({ length: 120 }, (_, i) => {
        const close = i < 60 ? 100 + i : 220 - 2 * i;
        return { time: i + 1, open: close, high: close + 1, low: close - 1, close };
      }),
    );
    await fixture.whenStable();
    const calls = lw.chart.addSeries.mock.calls.length;
    const start = lw.lines.length;
    host.indicators.set(['macd', 'stochastic', 'supertrend']);
    await fixture.whenStable();
    const panes = lw.chart.addSeries.mock.calls.slice(calls).map((call) => {
      const [type, , pane] = call as unknown[];
      return `${type}@${pane}`;
    });
    expect(panes).toEqual([
      // MACD: its histogram, line and signal, under the candles.
      'Histogram@1',
      'Line@1',
      'Line@1',
      // Stochastic: %K and %D, in the next pane.
      'Line@2',
      'Line@2',
      // SuperTrend: one line on the candles, green or red by its trend.
      'Line@0',
    ]);
    const [histogram, macdLine, , k] = lw.lines.slice(start);
    expect(macdLine.createPriceLine).toHaveBeenCalledWith(expect.objectContaining({ price: 0 }));
    expect(histogram.setData.mock.calls.at(-1)![0][0]).toEqual(
      expect.objectContaining({ color: expect.any(String) }),
    );
    expect(k.createPriceLine.mock.calls.map(([l]) => l.price)).toEqual([80, 50, 20]);
    // A downtrend after the rise: the SuperTrend line flips, breaks there and labels it.
    const trend = lw.lines.at(-1)!.setData.mock.calls.at(-1)![0] as { color: string }[];
    expect(new Set(trend.map((p) => p.color))).toEqual(
      new Set(['#089981', '#f23645', 'transparent']),
    );
    const { createSeriesMarkers } = await import('lightweight-charts');
    const marks = vi.mocked(createSeriesMarkers).mock.results.at(-1)!.value;
    const texts = marks.setMarkers.mock.calls.at(-1)![0].map((m: { text: string }) => m.text);
    expect(texts).toContain('SELL');
  });

  it('draws volume bars at the foot of the candles, in their color', async () => {
    const r = await render();
    const { fixture, host } = r;
    const { openMenu, item } = drawing(r);
    host.candles.set([
      { time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
      { time: 2, open: 1.5, high: 2, low: 0.5, close: 1, volume: 4 },
    ]);
    await openMenu('Indicadores');
    item('Volumen').click();
    await fixture.whenStable();
    const volume = lw.lines.at(-1)!;
    expect(volume.type).toBe('Histogram');
    expect(lw.chart.addSeries).toHaveBeenLastCalledWith(
      'Histogram',
      expect.objectContaining({ priceScaleId: 'volume' }),
      0,
    );
    expect(volume.setData.mock.calls.at(-1)![0]).toEqual([
      { time: 1, value: 10, color: 'rgba(8, 153, 129, 0.5)' },
      { time: 2, value: 4, color: 'rgba(242, 54, 69, 0.5)' },
    ]);
  });

  it('draws horizontal and trend lines where the student clicks, and erases them', async () => {
    const r = await render();
    const { fixture, el, labels } = r;
    const { pick, press, pointer, openMenu, item, handles } = drawing(r);

    await pick('Línea horizontal');
    expect(el.textContent).toContain('Toca o haz clic donde va la línea.');
    // A tool keeps the chart from panning, so presses place points.
    expect(lw.chart.applyOptions).toHaveBeenLastCalledWith({
      handleScroll: false,
      handleScale: false,
    });
    expect(
      el.querySelector('.tools button[aria-label="Herramientas de dibujo"]')!.textContent,
    ).toContain('Línea horizontal');
    // Clicks on the price scale do not draw.
    await press(800, 400);
    expect(lw.series.createPriceLine).not.toHaveBeenCalled();
    await press(0, 400);
    expect(lw.series.createPriceLine).toHaveBeenLastCalledWith(
      expect.objectContaining({ price: 100 }),
    );
    expect(labels()).toEqual(['×']);
    expect(lw.chart.applyOptions).toHaveBeenLastCalledWith({
      handleScroll: true,
      handleScale: true,
    });

    // Bars 1 and 2 are at x 0 and 10; the line follows the mouse until the second click.
    await pick('Línea de tendencia');
    await press(10, 390);
    expect(el.textContent).toContain('Marca el segundo punto.');
    pointer('pointermove', 0, 370);
    await fixture.whenStable();
    expect(el.querySelector('svg.shapes .trend')!.getAttribute('y2')).toBe('370');
    await press(0, 380);
    const line = el.querySelector('svg.shapes .trend')!;
    expect(['x1', 'y1', 'x2', 'y2'].map((a) => line.getAttribute(a))).toEqual([
      '0',
      '380',
      '10',
      '390',
    ]);
    // The new line is selected, with a handle at each end.
    expect(handles()).toHaveLength(2);
    expect(el.querySelector('.tool-hint')).toBeNull();

    el.querySelector<HTMLButtonElement>('button[aria-label="Borrar línea"]')!.click();
    await fixture.whenStable();
    expect(labels()).toEqual([]);
    await openMenu('Herramientas de dibujo');
    item('Borrar dibujos').click();
    await fixture.whenStable();
    expect(el.querySelector('svg.shapes')).toBeNull();
    await openMenu('Herramientas de dibujo');
    expect(item('Borrar dibujos').disabled).toBe(true);
  });

  it('draws in the RSI pane too, clipped to it, and keeps those drawings off the candles', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, handles } = drawing(r);
    host.candles.set(Array.from({ length: 30 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    /** The newest drawing's main line, as [x1, y1, x2, y2], and the top of its pane. */
    const newest = () => {
      const clip = [...el.querySelectorAll('svg.shapes svg.pane-clip')].at(-1)!;
      const l = clip.querySelector('line')!;
      return {
        line: ['x1', 'y1', 'x2', 'y2'].map((a) => Number(l.getAttribute(a))),
        top: Number(clip.getAttribute('y')),
      };
    };

    // The candles' pane is 420 px tall; the RSI's starts below it and its separator.
    await pick('Línea de tendencia');
    await press(10, 450);
    // The second point stays in the RSI pane even if the click lands on the candles.
    await press(50, 300);
    expect(newest()).toEqual({ line: [10, 450, 50, 421], top: 421 });
    expect(chart.drawings().at(-1)).toMatchObject({ kind: 'trend', pane: 'rsi14' });
    // A tap on it selects it.
    await press(300, 200);
    expect(handles()).toHaveLength(0);
    await press(30, 436);
    expect(handles()).toHaveLength(2);

    // A horizontal line there is a level across the pane, not a price line of the candles.
    await pick('Línea horizontal');
    await press(100, 470);
    expect(newest().line).toEqual([0, 470, 700, 470]);
    expect(lw.series.createPriceLine).not.toHaveBeenCalled();
    // 470 px is 49 px down the RSI pane, value 500 - 49.
    expect(chart.drawings().at(-1)).toMatchObject({ kind: 'level', pane: 'rsi14' });
    expect((chart.drawings().at(-1) as { points: { price: number }[] }).points[0].price).toBe(451);

    // Positions and measures need prices: they only go on the candles.
    const count = chart.drawings().length;
    await pick('Posición larga');
    await press(100, 470);
    await press(150, 460);
    expect(chart.drawings()).toHaveLength(count);
    await press(100, 300);
    await press(150, 250);
    expect(chart.drawings()).toHaveLength(count + 1);
    expect(chart.drawings().at(-1)).not.toHaveProperty('pane');

    // With the RSI off its drawings wait, and come back with it.
    const shown = () => el.querySelectorAll('svg.shapes svg.pane-clip').length;
    expect(shown()).toBe(3);
    host.indicators.set(['ema100']);
    await fixture.whenStable();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await fixture.whenStable();
    expect(shown()).toBe(1);
    host.indicators.set(['rsi14']);
    await fixture.whenStable();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await fixture.whenStable();
    expect(shown()).toBe(3);
  });

  it('puts drawing points past the last candle, on the bars still to come', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press } = drawing(r);
    host.candles.set(Array.from({ length: 30 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    const line = () => {
      const l = [...el.querySelectorAll('svg.shapes line.trend')].at(-1)!;
      return ['x1', 'y1', 'x2', 'y2'].map((a) => Number(l.getAttribute(a)));
    };

    // The last candle (time 30) is at x 290; x 400 is 11 bars of a second later.
    await pick('Línea de tendencia');
    await press(250, 300);
    await press(400, 250);
    expect(line()).toEqual([250, 300, 400, 250]);
    expect(chart.drawings().at(-1)).toMatchObject({
      points: [
        { time: 26, price: 200 },
        { time: 41, price: 250 },
      ],
    });
    // The bars come: the point stays on its time.
    host.candles.set(Array.from({ length: 45 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    expect(line()).toEqual([250, 300, 400, 250]);
  });

  it('draws rectangles by dragging and Fibonacci retracements by clicking', async () => {
    const r = await render();
    const { fixture, el } = r;
    const { pick, press, rect, levels } = drawing(r);

    await pick('Rectángulo');
    expect(el.textContent).toContain('Marca una esquina del rectángulo.');
    await press(10, 300, [0, 380]);
    // Prices 120 and 200 sit at y 380 and 300.
    expect(rect()).toEqual([0, 300, 10, 80]);

    // A move from 100 up to 200: the 0 level sits at its end and 1 at its start.
    await pick('Retroceso de Fibonacci');
    await press(0, 400);
    expect(el.textContent).toContain('Marca el final del movimiento.');
    await press(10, 300);
    expect(levels()).toEqual([
      '-1 (300)',
      '-0.618 (261.8)',
      '-0.5 (250)',
      '-0.27 (227)',
      '0 (200)',
      '0.236 (176.4)',
      '0.382 (161.8)',
      '0.5 (150)',
      '0.618 (138.2)',
      '0.71 (129)',
      '0.786 (121.4)',
      '0.81 (119)',
      '1 (100)',
      '1.12 (88)',
      '1.1618 (83.82)',
      '1.272 (72.8)',
      '2.618 (-61.8)',
      '3.272 (-127.2)',
      '4.236 (-223.6)',
    ]);
    // Levels keep the colors Cris uses; the others take the drawing's. No background.
    const stroke = (i: number) => el.querySelectorAll('svg.shapes .fib')[i].getAttribute('stroke');
    expect([stroke(0), stroke(4), stroke(8)]).toEqual(['#f23645', '#2962ff', '#f23645']);
    expect(el.querySelectorAll('svg.shapes rect')).toHaveLength(1);

    // Escape puts a tool down halfway.
    await pick('Rectángulo');
    await press(0, 350);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(el.querySelector('.tool-hint')).toBeNull();
    expect(el.querySelectorAll('svg.shapes rect.rect')).toHaveLength(1);
  });

  it('draws a Gann box with a level every quarter, labelled on both sides', async () => {
    const r = await render();
    const { el } = r;
    const { pick, press } = drawing(r);

    await pick('Cuadrícula de Gann');
    expect(el.textContent).toContain('Marca una esquina de la cuadrícula.');
    // From price 100 (y 400) on the first bar to 200 (y 300) ten pixels on.
    await press(0, 400);
    expect(el.textContent).toContain('Marca la esquina opuesta.');
    await press(10, 300);

    // A level every quarter of the way from the first point (0) to the second (1), in the
    // drawing's color, its ratio on both sides, over a light fill.
    const rows = [...el.querySelectorAll('svg.shapes line.gann')];
    expect(rows.map((l) => Number(l.getAttribute('y1')))).toEqual([400, 375, 350, 325, 300]);
    expect(rows.map((l) => [l.getAttribute('x1'), l.getAttribute('x2')])).toEqual(
      Array(5).fill(['0', '10']),
    );
    const labels = [...el.querySelectorAll('svg.shapes .gann-text')].map((t) =>
      t.textContent!.trim(),
    );
    expect(labels).toEqual(['0', '0', '0.25', '0.25', '0.5', '0.5', '0.75', '0.75', '1', '1']);
    expect(el.querySelectorAll('svg.shapes rect.gann-box')).toHaveLength(1);
    expect(el.querySelector('svg.shapes .gann')!.closest('g')!.getAttribute('stroke')).toBe(
      '#2962ff',
    );
    // Selected, it has a handle on each corner to reshape it.
    expect(el.querySelectorAll('.handle')).toHaveLength(4);
  });

  it('keeps drawings on their prices when the price scale is stretched', async () => {
    const r = await render();
    const { fixture, el } = r;
    const { pick, press } = drawing(r);
    await pick('Línea de tendencia');
    await press(10, 390);
    await press(0, 380);
    const ends = () =>
      ['y1', 'y2'].map((a) => el.querySelector('svg.shapes .trend')!.getAttribute(a));
    expect(ends()).toEqual(['380', '390']);

    // Dragging the axis on the right stretches the scale without any chart event: prices 120
    // and 110 now sit at y 260 and 280.
    lw.series.priceToCoordinate.mockImplementation((price: number) => 500 - 2 * price);
    try {
      el.querySelector('.stage')!.dispatchEvent(new Event('pointermove'));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await fixture.whenStable();
      expect(ends()).toEqual(['260', '280']);
    } finally {
      lw.series.priceToCoordinate.mockImplementation((price: number) => 500 - price);
    }
  });

  it('stars drawing tools in their window and shows them in a bar on the chart', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { openMenu, item } = drawing(r);
    const win = () => el.querySelector('app-drawings-window');
    const bar = () =>
      [...el.querySelectorAll('.fav-tools .fav-tool')].map((b) => b.getAttribute('aria-label'));
    expect(el.querySelector('.fav-tools')).toBeNull();

    await openMenu('Herramientas de dibujo');
    // With no favourites yet it opens on every tool.
    expect(win()!.querySelector('.sections .on')!.textContent!.trim()).toBe('Todos');
    win()!
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Agregar Retroceso de Fibonacci a favoritos"]',
      )!
      .click();
    win()!
      .querySelector<HTMLButtonElement>('button[aria-label="Agregar Abanico de Gann a favoritos"]')!
      .click();
    await fixture.whenStable();
    expect(host.starredTools.at(-1)).toEqual(['fib', 'gannfan']);
    expect(bar()).toEqual(['Retroceso de Fibonacci', 'Abanico de Gann']);

    // The search finds tools whatever the accents and case.
    const search = win()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'ABANICO gann';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect([...win()!.querySelectorAll('.item')].map((b) => b.textContent!.trim())).toEqual([
      'Abanico de Gann',
    ]);

    // A tool picked in the window is on and the window closes.
    item('Abanico de Gann').click();
    await fixture.whenStable();
    expect(win()).toBeNull();
    expect(el.querySelector('.fav-tools button.on')!.getAttribute('aria-label')).toBe(
      'Abanico de Gann',
    );

    // The bar's buttons pick a tool, or put it down again.
    el.querySelector<HTMLButtonElement>('.fav-tools button[aria-label="Abanico de Gann"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('.fav-tools button.on')).toBeNull();
    el.querySelector<HTMLButtonElement>(
      '.fav-tools button[aria-label="Retroceso de Fibonacci"]',
    )!.click();
    await fixture.whenStable();
    expect(el.querySelector('.tool-hint')).not.toBeNull();

    // The window opens on the favourites once there are some, and unstarring takes one out.
    await openMenu('Herramientas de dibujo');
    expect(win()!.querySelector('.sections .on')!.textContent).toContain('Favoritos');
    expect([...win()!.querySelectorAll('.item')].map((b) => b.textContent!.trim())).toEqual([
      'Retroceso de Fibonacci',
      'Abanico de Gann',
    ]);
    win()!
      .querySelector<HTMLButtonElement>('button[aria-label="Quitar Abanico de Gann de favoritos"]')!
      .click();
    await fixture.whenStable();
    expect(host.starredTools.at(-1)).toEqual(['fib']);
    expect(bar()).toEqual(['Retroceso de Fibonacci']);
  });

  it('stars indicators in the indicators window and lists them under Favoritos', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { openMenu } = drawing(r);
    // No ★ button next to "Indicadores" (Cris): favourites live in the window.
    expect(el.querySelector('[data-testid="favorite-indicators"]')).toBeNull();

    await openMenu('Indicadores');
    const win = () => el.querySelector('app-indicators-window')!;
    const section = (name: string) =>
      [...win().querySelectorAll<HTMLButtonElement>('.sections button')]
        .find((b) => b.textContent!.includes(name))!
        .click();
    const rows = () =>
      [...win().querySelectorAll('[role="checkbox"]')].map((b) =>
        b.textContent!.replace(/\s+/g, ' ').replace('✓', '').trim(),
      );
    // Categories, as TradingView sorts them.
    section('Osciladores');
    await fixture.whenStable();
    expect(rows()).toEqual(['RSI 14', 'MACD 12 26 9', 'Estocástico 14 1 3']);
    win()
      .querySelector<HTMLButtonElement>('button[aria-label="Agregar MACD a favoritos"]')!
      .click();
    await fixture.whenStable();
    expect(host.starredIndicators.at(-1)).toEqual(['macd']);

    // Saved favourites come from the page.
    host.favIndicators.set(['vwap', 'ema100']);
    await fixture.whenStable();
    section('Favoritos');
    await fixture.whenStable();
    expect(rows()).toEqual(['VWAP', 'EMA 100']);
  });

  it('lists the drawing tools in sections, as TradingView does', async () => {
    const r = await render();
    const { el } = r;
    await drawing(r).openMenu('Herramientas de dibujo');
    const menu = [
      ...el.querySelectorAll(
        'app-drawings-window .list-heading, app-drawings-window .item, app-drawings-window footer button',
      ),
    ].map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
    expect(menu).toEqual([
      'Líneas',
      'Línea de tendencia',
      'Rayo',
      'Línea extendida',
      'Flecha',
      'Línea horizontal',
      'Rayo horizontal',
      'Línea vertical',
      'Canales y formas',
      'Canal paralelo',
      'Rectángulo',
      'Fibonacci',
      'Retroceso de Fibonacci',
      'Extensión de Fibonacci basada en tendencia',
      'Canal de Fibonacci',
      'Zonas de tiempo de Fibonacci',
      'Abanico de resistencia de velocidad de Fibonacci',
      'Tiempo de Fibonacci basado en tendencia',
      'Círculos de Fibonacci',
      'Espiral de Fibonacci',
      'Arcos de resistencia de velocidad de Fibonacci',
      'Cuña de Fibonacci',
      'Abanico de horquilla',
      'Gann',
      'Cuadrícula de Gann',
      'Cuadrado de Gann fijo',
      'Cuadrado de Gann',
      'Abanico de Gann',
      'Patrones',
      'Patrón XABCD',
      'Patrón Cypher',
      'Hombro-cabeza-hombro',
      'Patrón ABCD',
      'Patrón de triángulo',
      'Patrón de tres impulsos',
      'Ondas de Elliott',
      'Onda de impulso de Elliott (12345)',
      'Onda de corrección de Elliott (ABC)',
      'Onda triangular de Elliott (ABCDE)',
      'Combinación doble de Elliott (WXY)',
      'Combinación triple de Elliott (WXYXZ)',
      'Proyección y medición',
      'Posición larga',
      'Posición corta',
      'Rango de precio',
      'Volumen',
      'Perfil de volumen de rango fijo (FRVP)',
      'Borrar dibujos',
    ]);
  });

  it('draws Elliott impulse and correction waves point by point, labelled', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, handles } = drawing(r);
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    const wave = () => el.querySelector('svg.shapes polyline.wave')?.getAttribute('points');
    const texts = () =>
      [...el.querySelectorAll('svg.shapes .wave-text')].map(
        (t) => `${t.textContent!.trim()}@${t.getAttribute('y')}`,
      );

    await pick('Onda de impulso de Elliott (12345)');
    // Prices 100, 200, 150, 300, 250, 350 (y = 500 - price), one bar apart by 5.
    const points: [number, number][] = [
      [0, 400],
      [50, 300],
      [100, 350],
      [150, 200],
      [200, 250],
      [250, 150],
    ];
    for (const [i, [x, y]] of points.entries()) {
      await press(x, y);
      if (i === 2) {
        // While being placed, the wave follows its points so far.
        expect(el.querySelector('.tool-hint')!.textContent).toContain(
          'Marca el final de la onda 3.',
        );
      }
    }
    expect(el.querySelector('.tool-hint')).toBeNull();
    expect(wave()).toBe('0,400 50,300 100,350 150,200 200,250 250,150');
    // Labels above the highs and below the lows.
    expect(texts()).toEqual(['(1)@292', '(2)@366', '(3)@192', '(4)@266', '(5)@142']);
    expect(handles()).toHaveLength(6);

    await press(600, 50);
    await pick('Onda de corrección de Elliott (ABC)');
    for (const [x, y] of [
      [300, 150],
      [350, 300],
      [400, 250],
      [450, 400],
    ]) {
      await press(x, y);
    }
    expect(texts().slice(5)).toEqual(['(A)@316', '(B)@242', '(C)@416']);
    expect(handles()).toHaveLength(4);
  });

  it('labels an Elliott triple combination W-X-Y-X-Z, both X included', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, handles } = drawing(r);
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    await pick('Combinación triple de Elliott (WXYXZ)');
    expect(el.textContent).toContain('Marca el inicio de la corrección.');
    for (const [x, y] of [
      [0, 150],
      [50, 300],
      [100, 250],
      [150, 400],
      [200, 350],
      [250, 450],
    ]) {
      await press(x, y);
    }
    const texts = [...el.querySelectorAll('svg.shapes .wave-text')].map((t) =>
      t.textContent!.trim(),
    );
    expect(texts).toEqual(['(W)', '(X)', '(Y)', '(X)', '(Z)']);
    expect(handles()).toHaveLength(6);
  });

  it('draws an XABCD pattern with its legs, ratios and point names', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, handles } = drawing(r);
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    await pick('Patrón XABCD');
    expect(el.textContent).toContain('Marca el punto X.');
    // X 100, A 300, B 176.4 (0.618 of XA), C 250, D 142 (y = 500 - price).
    for (const [x, y] of [
      [0, 400],
      [50, 200],
      [100, 323.6],
      [150, 250],
      [200, 358],
    ]) {
      await press(x, y);
    }
    expect(el.querySelector('.tool-hint')).toBeNull();
    const texts = [...el.querySelectorAll('svg.shapes .fig-text')].map((t) =>
      t.textContent!.trim(),
    );
    expect(texts.slice(0, 4)).toEqual(['0.618', '0.595', '1.467', '0.79']);
    expect(texts.slice(4)).toEqual(['X', 'A', 'B', 'C', 'D']);
    // Two light triangles, X-A-B and B-C-D.
    expect(el.querySelectorAll('svg.shapes .fig-area')).toHaveLength(2);
    expect(handles()).toHaveLength(5);
  });

  it('places every Fibonacci, Gann and pattern figure and grabs it again', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, handles } = drawing(r);
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    const tools: [string, number][] = [
      ['Extensión de Fibonacci basada en tendencia', 3],
      ['Canal de Fibonacci', 3],
      ['Zonas de tiempo de Fibonacci', 2],
      ['Abanico de resistencia de velocidad de Fibonacci', 2],
      ['Tiempo de Fibonacci basado en tendencia', 3],
      ['Círculos de Fibonacci', 2],
      ['Espiral de Fibonacci', 2],
      ['Arcos de resistencia de velocidad de Fibonacci', 2],
      ['Cuña de Fibonacci', 3],
      ['Abanico de horquilla', 3],
      ['Cuadrado de Gann fijo', 2],
      ['Cuadrado de Gann', 2],
      ['Abanico de Gann', 2],
      ['Patrón Cypher', 5],
      ['Hombro-cabeza-hombro', 7],
      ['Patrón ABCD', 4],
      ['Patrón de triángulo', 4],
      ['Patrón de tres impulsos', 6],
    ];
    for (const [name, points] of tools) {
      await pick(name);
      // A zigzag, a bar (5 px) or more apart.
      for (let i = 0; i < points; i++) {
        await press(100 + i * 40, i % 2 ? 250 : 350);
      }
      expect(el.querySelector('.tool-hint'), name).toBeNull();
      expect(handles(), name).toHaveLength(points);
      expect(el.querySelectorAll('svg.shapes .fig-line').length, name).toBeGreaterThan(0);
      // Tapping off the drawing lets go of it; tapping on its first point picks it again.
      await press(5, 5);
      expect(handles(), name).toHaveLength(0);
      await press(101, 349);
      expect(handles(), name).toHaveLength(points);
      chart.drawings.set([]);
      await fixture.whenStable();
    }
  });

  it('draws a fixed range volume profile over the bars it spans', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press } = drawing(r);
    host.candles.set(
      Array.from({ length: 30 }, (_, i) => ({
        time: i + 1,
        open: 100,
        high: 200,
        low: 100,
        close: 150,
        volume: 1,
      })),
    );
    await fixture.whenStable();
    await pick('Perfil de volumen de rango fijo (FRVP)');
    await press(0, 350);
    await press(90, 350);

    // From the lowest low to the highest high of bars 0 to 9, in 24 rows.
    const range = el.querySelector('svg.shapes rect.profile-range')!;
    expect(['x', 'y', 'width', 'height'].map((a) => Number(range.getAttribute(a)))).toEqual([
      0, 300, 90, 100,
    ]);
    expect(el.querySelectorAll('svg.shapes rect.vp-up')).toHaveLength(24);
    expect(el.querySelectorAll('svg.shapes rect.vp-down')).toHaveLength(24);
    // All volume was buying, spread evenly: every row is as wide as the widest (40 px at least).
    expect(Number(el.querySelector('svg.shapes rect.vp-up')!.getAttribute('width'))).toBeCloseTo(
      40,
    );
    expect(el.querySelector('svg.shapes rect.vp-down')!.getAttribute('width')).toBe('0');
    expect(el.querySelector('svg.shapes line.poc')).not.toBeNull();
    // Its colors are fixed, as TradingView's: the bar only erases it.
    expect(el.querySelectorAll('.drawing-bar .color')).toHaveLength(0);
  });

  it('fades a long/short drawing after the candle that reached its target (Cris, 2026-12-28)', async () => {
    const { fixture, host, el } = await render();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    // Bar 6 is the first after the entry to trade up to 180.
    host.candles.set(
      Array.from({ length: 30 }, (_, i) => ({
        time: i + 1,
        open: 150,
        high: i + 1 === 6 ? 185 : 160,
        low: 140,
        close: 150,
        volume: 1,
      })),
    );
    const long = {
      id: 1,
      kind: 'long' as const,
      color: '#2962ff',
      points: [
        { time: 2, price: 150 },
        { time: 12, price: 180 },
      ],
      stop: 120,
    };
    chart.drawings.set([long]);
    await fixture.whenStable();
    const rects = (cls: string) => [
      ...el.querySelectorAll<SVGRectElement>(`svg.shapes rect.${cls}`),
    ];
    const x = (r: SVGRectElement) => Number(r.getAttribute('x'));
    const width = (r: SVGRectElement) => Number(r.getAttribute('width'));
    // In full colour from the entry (bar 2) to bar 6, faded from there to the end (bar 12).
    const [profit] = rects('profit:not(.faded)');
    const [faded] = rects('profit.faded');
    expect(x(profit)).toBeCloseTo(10);
    expect(width(profit)).toBeCloseTo(40);
    expect(x(faded)).toBeCloseTo(50);
    expect(width(faded)).toBeCloseTo(60);
    expect(rects('loss.faded')).toHaveLength(1);

    // Never reached: the whole box in full colour.
    chart.drawings.set([{ ...long, points: [long.points[0], { time: 12, price: 190 }] }]);
    await fixture.whenStable();
    expect(rects('profit.faded')).toHaveLength(0);
  });

  it("draws a volume profile by its settings, closer with the page's lower bars", async () => {
    const { fixture, host, el } = await render();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    host.candles.set(
      Array.from({ length: 30 }, (_, i) => ({
        time: i + 1,
        open: 100,
        high: 200,
        low: 100,
        close: 150,
        volume: 1,
      })),
    );
    // Every bar of the range traded only between 190 and 200, by its minutes.
    const loader = vi.fn(async (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => ({
        time: from + i,
        open: 190,
        high: 200,
        low: 190,
        close: 200,
        volume: 1,
      })),
    );
    host.profileBars.set(loader);
    chart.drawings.set([
      {
        id: 1,
        kind: 'vprofile',
        points: [
          { time: 1, price: 150 },
          { time: 10, price: 150 },
        ],
        color: '#2962ff',
        profile: { side: 'right', vaLines: true, poc: false, up: '#00ff00' },
      },
    ]);
    await fixture.whenStable();

    // From the right side of bars 0 to 9 (x 0 to 90), with its value area and no POC.
    const up = el.querySelector<SVGRectElement>('svg.shapes rect.vp-up')!;
    expect(Number(up.getAttribute('x'))).toBeCloseTo(50);
    expect(el.querySelector('svg.shapes line.poc')).toBeNull();
    expect(el.querySelectorAll('svg.shapes line.va-line')).toHaveLength(2);
    const range = () =>
      ['y', 'height'].map((a) =>
        Number(el.querySelector('svg.shapes rect.profile-range')!.getAttribute(a)),
      );
    expect(range()).toEqual([300, 100]);

    // Once the drawing stops moving, its bars are read once, up to the bar after its last.
    await new Promise((done) => setTimeout(done, 450));
    await fixture.whenStable();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledWith(1, 11, 1);
    expect(range()).toEqual([300, 10]);
  });

  it('reopens a saved AI question: its range on the chart, on its symbol', async () => {
    const saved = (over: Partial<AiHistoryEntry>): AiHistoryEntry => ({
      id: 'q1',
      symbol: 'PAXGUSDT',
      barSeconds: 1,
      from: 10,
      to: 20,
      bars: 11,
      action: 'explain',
      question: null,
      text: 'Subió **mucho**.',
      askedAt: Date.now(),
      ...NO_PARTS,
      ...over,
    });
    const list = vi.fn(async () => [saved({}), saved({ id: 'q2', symbol: 'XAUUSD' })]);
    TestBed.configureTestingModule({
      providers: [
        { provide: CLOUD_FUNCTIONS, useValue: { call: vi.fn() } },
        { provide: ChartAiHistoryService, useValue: { list, remove: vi.fn() } },
        { provide: StrategyService, useValue: quietStrategy() },
      ],
    });
    const { fixture, host, el } = await render();
    host.ai.set(true);
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-tool"]')!.click();
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-open-history"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('.tool-hint')).toBeNull();
    const entries = () => el.querySelectorAll<HTMLElement>('[data-testid="chart-ai-entry"]');
    expect(entries()).toHaveLength(2);

    // Same symbol and timeframe: straight to the range, with the saved answer.
    entries()[0].click();
    await fixture.whenStable();
    expect(el.querySelector('svg.shapes rect.ai-range')).not.toBeNull();
    expect(el.querySelector('[data-testid="chart-ai-answer"]')!.textContent).toContain('mucho');
    expect(host.goTo).toEqual([]);

    // Another symbol: the page switches, the range comes back once its bars are in.
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-back"]')!.click();
    await fixture.whenStable();
    entries()[1].click();
    await fixture.whenStable();
    expect(host.goTo.map((e) => e.id)).toEqual(['q2']);
    expect(el.querySelector('svg.shapes rect.ai-range')).toBeNull();
    expect(el.querySelector('app-chart-ai')!.textContent).toContain('Llevando el gráfico');
    host.sym.set('XAUUSD');
    await fixture.whenStable();
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1, 3)));
    await fixture.whenStable();
    expect(el.querySelector('svg.shapes rect.ai-range')).not.toBeNull();
    expect(el.querySelector('app-chart-ai')!.textContent).not.toContain('Llevando el gráfico');
  });

  it('knows when bars hold a saved range at its timeframe', () => {
    const entry = { from: 900, to: 2700, barSeconds: 900 } as AiHistoryEntry;
    const at = (step: number) => Array.from({ length: 10 }, (_, i) => c(i * step));
    expect(holdsAiRange(at(900), entry)).toBe(true);
    expect(holdsAiRange(at(300), entry)).toBe(false);
    expect(holdsAiRange(at(900).slice(2), entry)).toBe(false);
  });

  it('picks a range for the AI (Operar only) and opens its card beside it', async () => {
    const call = vi
      .fn()
      .mockResolvedValue({ text: 'Hola', provider: 'x', remaining: 19, limit: 20 });
    TestBed.configureTestingModule({
      providers: [
        { provide: CLOUD_FUNCTIONS, useValue: { call } },
        { provide: ChartAiHistoryService, useValue: { list: vi.fn(), remove: vi.fn() } },
        { provide: StrategyService, useValue: quietStrategy() },
      ],
    });
    const r = await render();
    const { fixture, host, el } = r;
    const { press } = drawing(r);
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    const trigger = () => el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-tool"]');
    // Only where the page asks for it: not on the practice chart.
    expect(trigger()).toBeNull();
    host.ai.set(true);
    await fixture.whenStable();

    trigger()!.click();
    await fixture.whenStable();
    expect(el.querySelector('.tool-hint')!.textContent).toContain(
      'Marca la primera vela del rango.',
    );
    // The drawings menu's button stays as it was: the AI has its own.
    expect(
      el.querySelector('.tools button[aria-label="Herramientas de dibujo"]')!.textContent,
    ).toContain('Dibujar');
    await press(90, 350);
    await press(0, 350);

    // A band the pane's whole height, left to right, that is not a drawing.
    const band = el.querySelector('svg.shapes rect.ai-range')!;
    expect(['x', 'width'].map((a) => Number(band.getAttribute(a)))).toEqual([0, 90]);
    expect(host.trades()).toEqual([]);
    expect(el.querySelector('.tool-hint')).toBeNull();
    const card = el.querySelector<HTMLElement>('app-chart-ai')!;
    expect(card.textContent).toContain('Analizar los técnicos de esta zona');
    expect(card.textContent).toContain('10 velas');
    expect(Number(card.style.left.replace('px', ''))).toBeGreaterThan(90);

    // Escape closes it.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(el.querySelector('app-chart-ai')).toBeNull();
    expect(el.querySelector('svg.shapes rect.ai-range')).toBeNull();
  });

  it("shows the AI card in the page's own box when asked, never over the chart", async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: CLOUD_FUNCTIONS, useValue: { call: vi.fn() } },
        { provide: ChartAiHistoryService, useValue: { list: vi.fn(), remove: vi.fn() } },
        { provide: StrategyService, useValue: quietStrategy() },
      ],
    });
    const r = await render();
    const { fixture, host, el } = r;
    const { press } = drawing(r);
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    host.ai.set(true);
    host.aiOutside.set(true);
    await fixture.whenStable();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    expect(chart.aiOpen()).toBe(false);

    // The page starts the range (its own AI tab), as the chart's button does.
    chart.startAi();
    await fixture.whenStable();
    expect(chart.aiPicking()).toBe(true);
    chart.startAi();
    expect(chart.aiPicking()).toBe(true);
    await press(90, 350);
    await press(0, 350);
    expect(chart.aiPicking()).toBe(false);
    expect(chart.aiOpen()).toBe(true);
    expect(el.querySelector('app-replay-chart app-chart-ai')).toBeNull();
    const card = el.querySelector<HTMLElement>('.page-box app-chart-ai')!;
    expect(card.classList).toContain('inline');
    expect(card.style.left).toBe('');
    expect(card.querySelector('.ai-card')!.getAttribute('role')).toBe('region');
    expect(card.textContent).toContain('10 velas');

    // Escape closes it as before.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(chart.aiOpen()).toBe(false);
    expect(el.querySelector('app-chart-ai')).toBeNull();
  });

  it('keeps the range hint for a finger to one thin row', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: ChartAiHistoryService, useValue: { list: vi.fn(), remove: vi.fn() } },
        { provide: StrategyService, useValue: quietStrategy() },
      ],
    });
    const { fixture, host, el } = await render();
    host.ai.set(true);
    await fixture.whenStable();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as unknown as { touchInput: { set(on: boolean): void } };
    chart.touchInput.set(true);
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-tool"]')!.click();
    await fixture.whenStable();
    const hint = el.querySelector<HTMLElement>('.tool-hint.banner')!;
    expect(hint.querySelector('.step')!.textContent!.trim()).toBe('1/2');
    expect(hint.querySelector('.step')!.getAttribute('aria-label')).toBe('1 de 2');
    expect(hint.querySelector('.hint-text')!.textContent).toContain('Marca la primera vela');
    // History and strategy as icons, named for screen readers.
    const history = hint.querySelector<HTMLButtonElement>('[data-testid="chart-ai-open-history"]')!;
    expect(history.classList).toContain('icon-button');
    expect(history.getAttribute('aria-label')).toBe('Historial');
    expect(history.textContent!.trim()).toBe('');
    const strategy = hint.querySelector('[data-testid="chart-ai-open-strategy"]')!;
    expect(strategy.getAttribute('aria-label')).toBe('Mi estrategia');
  });

  it("draws the AI's suggestions dashed, keeps them on request and applies its fixes", async () => {
    const call = vi.fn().mockResolvedValue({
      text: 'Hola',
      provider: 'x',
      remaining: 19,
      limit: 20,
      review: [
        {
          id: 1,
          status: 'bad',
          note: 'Off',
          fix: [
            { time: 3, price: 1.8 },
            { time: 8, price: 0.6 },
          ],
        },
      ],
      draw: [
        { kind: 'hray', label: 'Soporte', points: [{ time: 5, price: 1 }], stop: null },
        {
          kind: 'rect',
          label: 'FVG',
          points: [
            { time: 2, price: 1.2 },
            { time: 6, price: 1.4 },
          ],
          stop: null,
        },
      ],
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: CLOUD_FUNCTIONS, useValue: { call } },
        { provide: ChartAiHistoryService, useValue: { list: vi.fn(), remove: vi.fn() } },
        { provide: StrategyService, useValue: quietStrategy() },
      ],
    });
    const r = await render();
    const { fixture, host, el, click } = r;
    const { press } = drawing(r);
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    host.ai.set(true);
    await fixture.whenStable();
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    chart.drawings.set([
      {
        id: 1,
        kind: 'trend',
        points: [
          { time: 2, price: 1.5 },
          { time: 7, price: 0.8 },
        ],
        color: '#2962ff',
      },
    ]);
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-tool"]')!.click();
    await fixture.whenStable();
    await press(90, 350);
    await press(0, 350);
    await click('Revisar mis dibujos');
    expect(call.mock.calls[0][1].drawings).toEqual([
      {
        id: 1,
        kind: 'trend',
        points: [
          { time: 2, price: 1.5 },
          { time: 7, price: 0.8 },
        ],
      },
    ]);
    expect(el.querySelectorAll('svg.shapes g.suggested')).toHaveLength(2);
    expect(chart.drawings()).toHaveLength(1);

    // Keep the first, discard the other: only the kept one stays, as a drawing of the user, with
    // the AI's name as its label (Cris, 2026-12-15).
    const items = () => el.querySelectorAll('[data-testid="chart-ai-suggestion"]');
    // A tap on one in the list makes it stand out on the chart (Cris, 2026-12-15).
    const show = '[data-testid="chart-ai-suggestion-show"]';
    items()[1].querySelector<HTMLButtonElement>(show)!.click();
    await fixture.whenStable();
    const focused = el.querySelectorAll('svg.shapes g.suggested.focused');
    expect(focused).toHaveLength(1);
    expect(focused[0].querySelector('.suggest-num')!.textContent!.trim()).toBe('2');
    expect(items()[1].classList).toContain('focused');
    items()[0].querySelectorAll('button')[1].click();
    await fixture.whenStable();
    items()[0].querySelectorAll('button')[2].click();
    await fixture.whenStable();
    expect(el.querySelectorAll('svg.shapes g.suggested')).toHaveLength(0);
    expect(chart.drawings()).toEqual([
      expect.objectContaining({ id: 1 }),
      {
        id: 2,
        kind: 'hray',
        points: [{ time: 5, price: 1 }],
        color: '#7c4dff',
        label: 'Soporte',
      },
    ]);

    // "Corregir en el gráfico" moves the drawing; "Deshacer" puts it back.
    el.querySelector<HTMLButtonElement>('[data-testid="chart-ai-fix"]')!.click();
    await fixture.whenStable();
    expect(chart.drawings()[0]).toMatchObject({
      points: [
        { time: 3, price: 1.8 },
        { time: 8, price: 0.6 },
      ],
    });
    await click('Deshacer');
    expect(chart.drawings()[0]).toMatchObject({
      points: [
        { time: 2, price: 1.5 },
        { time: 7, price: 0.8 },
      ],
    });
  });

  it('draws rays, extended lines, arrows and horizontal rays and vertical lines', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, handles } = drawing(r);
    host.candles.set(Array.from({ length: 30 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    /** The main line of the newest drawing, as [x1, y1, x2, y2]. */
    const line = () => {
      const l = [...el.querySelectorAll('svg.shapes g')].at(-1)!.querySelector('line')!;
      return ['x1', 'y1', 'x2', 'y2'].map((a) => Number(l.getAttribute(a)));
    };

    // A ray runs from its first point through the second to the edge of the pane (700 px).
    await pick('Rayo');
    expect(el.textContent).toContain('Marca dónde empieza el rayo.');
    await press(20, 390);
    await press(10, 400);
    expect(line()).toEqual([20, 390, 0, 410]);
    await pick('Rayo');
    await press(10, 400);
    await press(20, 390);
    expect(line()).toEqual([10, 400, 700, -290]);

    // An extended line runs through both points to both edges.
    await pick('Línea extendida');
    await press(20, 390);
    await press(10, 400);
    expect(line()).toEqual([0, 410, 700, -290]);

    await pick('Flecha');
    await press(10, 400);
    await press(50, 400);
    expect(line()).toEqual([10, 400, 50, 400]);
    const head = [...el.querySelectorAll('svg.shapes polygon.head')].at(-1)!;
    expect(head.getAttribute('points')!.startsWith('50,400 ')).toBe(true);

    // One click each: a horizontal ray to the right edge, a vertical line across the pane.
    await pick('Rayo horizontal');
    expect(el.textContent).toContain('Toca o haz clic donde empieza el rayo.');
    await press(50, 300);
    expect(line()).toEqual([50, 300, 700, 300]);
    expect(handles()).toHaveLength(1);
    await pick('Línea vertical');
    await press(52, 300);
    expect(line()).toEqual([50, 0, 50, 420]);
    expect(el.querySelector('.tool-hint')).toBeNull();

    // A tap near the horizontal ray, far right of its start, picks it.
    await press(300, 200);
    expect(handles()).toHaveLength(0);
    await press(400, 303);
    expect(handles()).toHaveLength(1);
  });

  it('draws a parallel channel in three points and widens it by its middle handle', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, pointer, handles } = drawing(r);
    host.candles.set(Array.from({ length: 30 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    const lines = () =>
      [...el.querySelectorAll('svg.shapes .channel-line')].map((l) =>
        ['x1', 'y1', 'x2', 'y2'].map((a) => Number(l.getAttribute(a))),
      );

    await pick('Canal paralelo');
    await press(10, 400);
    expect(el.textContent).toContain('Marca el segundo punto.');
    await press(50, 380);
    expect(el.textContent).toContain('Marca el ancho del canal.');
    // The line at bar 3 (x 30) is at 390: the third point 40 px above sets the width.
    await press(30, 350);
    expect(lines()).toEqual([
      [10, 400, 50, 380],
      [10, 360, 50, 340],
    ]);
    expect(el.querySelector('svg.shapes .channel-middle')!.getAttribute('y1')).toBe('380');
    expect(handles()).toHaveLength(3);

    const middle = handles().find((h) => h.style.left === '30px')!;
    pointer('pointerdown', 30, 350, false, middle);
    pointer('pointermove', 30, 340);
    pointer('pointerup', 30, 340);
    await fixture.whenStable();
    expect(lines()[1]).toEqual([10, 350, 50, 330]);

    // A tap inside the channel selects it.
    await press(300, 100);
    expect(handles()).toHaveLength(0);
    await press(30, 370);
    expect(handles()).toHaveLength(3);
  });

  it('measures long positions and price ranges, as TradingView does', async () => {
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, pointer, handles } = drawing(r);
    // Candles that never reach the position's target or stop, so its box keeps full colour.
    host.candles.set(
      Array.from({ length: 30 }, (_, i) => ({ ...c(i + 1, 103), open: 103, high: 104, low: 102 })),
    );
    await fixture.whenStable();
    const texts = () =>
      [...el.querySelectorAll('svg.shapes .measure-text')].map((t) => t.textContent!.trim());
    const band = (name: string) => {
      const b = el.querySelector(`svg.shapes rect.${name}`)!;
      return ['x', 'y', 'width', 'height'].map((a) => Number(b.getAttribute(a)));
    };

    // Entry at 100; the second point, under it, is the stop: the target mirrors it.
    await pick('Posición larga');
    expect(el.textContent).toContain('Marca la entrada de la compra.');
    await press(10, 400);
    await press(60, 420);
    expect(band('profit')).toEqual([10, 380, 50, 20]);
    expect(band('loss')).toEqual([10, 400, 50, 20]);
    expect(texts()).toEqual([
      'Objetivo: 20.000 (20.00%)',
      'Stop: 20.000 (20.00%)',
      'Riesgo/beneficio: 1.00',
    ]);
    // Its colors are the target's and the stop's: the bar only deletes it.
    expect(el.querySelector('.drawing-bar .color')).toBeNull();
    expect(handles()).toHaveLength(4);

    // The stop handle moves the stop up to 90: risk 10 for a reward of 20.
    const stop = handles().find((h) => h.style.top === '420px')!;
    pointer('pointerdown', 10, 420, false, stop);
    pointer('pointermove', 10, 410);
    pointer('pointerup', 10, 410);
    await fixture.whenStable();
    expect(texts()).toEqual([
      'Objetivo: 20.000 (20.00%)',
      'Stop: 10.000 (10.00%)',
      'Riesgo/beneficio: 2.00',
    ]);

    // A tap elsewhere puts it down; a tap inside picks it again.
    await press(300, 100);
    expect(handles()).toHaveLength(0);
    await press(30, 395);
    expect(handles()).toHaveLength(4);

    // Moved whole, it takes its stop along.
    pointer('pointerdown', 30, 395);
    pointer('pointermove', 30, 385);
    pointer('pointerup', 30, 385);
    await fixture.whenStable();
    expect(band('loss')).toEqual([10, 390, 50, 10]);
    expect(texts()[2]).toBe('Riesgo/beneficio: 2.00');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
    await fixture.whenStable();

    // A price range from 100 to 150 over 5 bars.
    await pick('Rango de precio');
    await press(10, 400);
    await press(60, 350);
    expect(texts()).toEqual(['+50.000 (+50.00%) · 5 velas']);
    expect(el.querySelector('svg.shapes rect.range')).not.toBeNull();
  });

  it('places points on a phone with a cursor dragged from anywhere, as in TradingView', async () => {
    const r = await render();
    const { fixture, el } = r;
    const { pick, pointer, levels, canvas } = drawing(r);
    const tap = async (x: number, y: number) => {
      pointer('pointerdown', x, y, true);
      pointer('pointerup', x, y, true);
      await fixture.whenStable();
    };
    const price = () => el.querySelector('.cursor-price')!.textContent!.trim();

    await pick('Retroceso de Fibonacci');
    // The first touch shows the crosshair, which moves as much as the finger does.
    pointer('pointerdown', 30, 300, true);
    await fixture.whenStable();
    expect(el.querySelectorAll('svg.shapes .crosshair')).toHaveLength(2);
    expect(price()).toBe('200.000');
    const touch = new Event('touchmove', { bubbles: true, cancelable: true });
    canvas.dispatchEvent(touch);
    expect(touch.defaultPrevented).toBe(true);
    pointer('pointermove', 0, 200, true);
    pointer('pointerup', 0, 200, true);
    await fixture.whenStable();
    // Lifting the finger only moved it: TradingView's banner still asks for the start.
    expect(price()).toBe('300.000');
    const banner = () => el.querySelector('.tool-hint.banner')!;
    expect(banner().querySelector('.step')!.textContent!.trim()).toBe('1/2');
    expect(banner().textContent).toContain('Marca el inicio del movimiento.');
    // Its date and time show on the time scale (the dates are hidden in this host).
    expect(el.querySelector('.cursor-time')).toBeNull();

    // A tap anywhere sets the point where the cursor is, not under the finger.
    await tap(250, 100);
    expect(price()).toBe('300.000');
    expect(banner().querySelector('.step')!.textContent!.trim()).toBe('2/2');
    expect(el.textContent).toContain('Marca el final del movimiento.');

    // The next drag moves the cursor from the first point, wherever the finger lands.
    pointer('pointerdown', 200, 350, true);
    pointer('pointermove', 205, 400, true);
    pointer('pointermove', 210, 450, true);
    await fixture.whenStable();
    expect(el.querySelector('svg.shapes .anchor-dot')).not.toBeNull();
    pointer('pointerup', 210, 450, true);
    await fixture.whenStable();
    await tap(40, 40);
    expect(levels()[4]).toBe('0 (200)');
    expect(levels()[12]).toBe('1 (300)');
    expect(el.querySelector('svg.shapes .crosshair')).toBeNull();

    // From now on a tool shows the cursor at once, and the bin puts it down.
    await pick('Línea horizontal');
    expect(el.querySelectorAll('svg.shapes .crosshair')).toHaveLength(2);
    expect(banner().querySelector('.step')!.textContent!.trim()).toBe('1/1');
    const at = Number(price().replace(/,/g, ''));
    await tap(5, 20);
    expect(lw.series.createPriceLine).toHaveBeenLastCalledWith(
      expect.objectContaining({ price: at }),
    );
    await pick('Línea horizontal');
    el.querySelector<HTMLButtonElement>('.tool-hint .bin')!.click();
    await fixture.whenStable();
    expect(el.querySelector('.tool-hint')).toBeNull();
    expect(el.querySelector('svg.shapes .crosshair')).toBeNull();

    // With dates shown, the cursor's date and time sit on the time scale.
    r.host.hide.set(false);
    await pick('Línea horizontal');
    expect(el.querySelector('.cursor-time')).not.toBeNull();
  });

  it('moves and folds the bar of starred tools, and keeps it so on this device', async () => {
    localStorage.removeItem('indab.chartFavBar');
    const r = await render();
    const { fixture, host, el } = r;
    host.favTools.set(['trend', 'fib']);
    await fixture.whenStable();
    const bar = () => el.querySelector<HTMLElement>('.fav-tools')!;
    expect(bar().querySelectorAll('.fav-tool')).toHaveLength(2);

    el.querySelector<HTMLButtonElement>('[data-testid="favorite-tools-fold"]')!.click();
    await fixture.whenStable();
    expect(bar().querySelectorAll('.fav-tool')).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem('indab.chartFavBar')!).collapsed).toBe(true);
    el.querySelector<HTMLButtonElement>('[data-testid="favorite-tools-fold"]')!.click();
    await fixture.whenStable();
    expect(bar().querySelectorAll('.fav-tool')).toHaveLength(2);

    // The grip drags it inside the chart.
    const stage = el.querySelector<HTMLElement>('.stage')!;
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 }) as DOMRect;
    bar().getBoundingClientRect = () => ({ left: 6, top: 6, width: 40, height: 100 }) as DOMRect;
    const grip = el.querySelector<HTMLElement>('[data-testid="favorite-tools-grip"]')!;
    const fire = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      grip.dispatchEvent(event);
    };
    fire('pointerdown', 10, 10);
    fire('pointermove', 204, 154);
    fire('pointerup', 204, 154);
    await fixture.whenStable();
    expect(bar().style.left).toContain('50.00%');
    expect(bar().style.top).toContain('50.00%');
    expect(JSON.parse(localStorage.getItem('indab.chartFavBar')!)).toEqual({
      x: 0.5,
      y: 0.5,
      collapsed: false,
      hidden: false,
    });

    // Only the first five starred tools show, and the drawings window switches the bar off.
    host.favTools.set(['trend', 'ray', 'hline', 'rect', 'fib', 'gannfan', 'long']);
    await fixture.whenStable();
    expect(
      [...bar().querySelectorAll('.fav-tool')].map((b) => b.getAttribute('aria-label')),
    ).toEqual([
      'Línea de tendencia',
      'Rayo',
      'Línea horizontal',
      'Rectángulo',
      'Retroceso de Fibonacci',
    ]);
    await drawing(r).openMenu('Herramientas de dibujo');
    const toggle = el.querySelector<HTMLInputElement>('[data-testid="favorite-bar-switch"]')!;
    expect(toggle.checked).toBe(true);
    toggle.click();
    await fixture.whenStable();
    expect(el.querySelector('.fav-tools')).toBeNull();
    expect(JSON.parse(localStorage.getItem('indab.chartFavBar')!).hidden).toBe(true);
    toggle.click();
    await fixture.whenStable();
    expect(el.querySelector('.fav-tools')).not.toBeNull();
    localStorage.removeItem('indab.chartFavBar');
  });

  it('selects a drawing to reshape, move, recolor or delete it', async () => {
    const r = await render();
    const { fixture, el } = r;
    const { pick, press, pointer, rect, handles } = drawing(r);
    await pick('Rectángulo');
    await press(0, 380, [10, 300]);
    expect(handles()).toHaveLength(8);

    // A tap elsewhere puts the selection down; a tap on the rectangle picks it again.
    await press(300, 100);
    expect(handles()).toHaveLength(0);
    expect(el.querySelector('.drawing-bar')).toBeNull();
    await press(5, 340, undefined, true);
    expect(handles()).toHaveLength(8);

    // The top right handle moves the top and the right side.
    const corner = handles().find((h) => h.style.left === '10px' && h.style.top === '300px')!;
    pointer('pointerdown', 10, 300, false, corner);
    pointer('pointermove', 10, 250);
    pointer('pointerup', 10, 250);
    await fixture.whenStable();
    expect(rect()).toEqual([0, 250, 10, 130]);

    // Dragging the body moves it whole, without panning the chart.
    pointer('pointerdown', 5, 320);
    expect(lw.chart.applyOptions).toHaveBeenLastCalledWith({
      handleScroll: false,
      handleScale: false,
    });
    pointer('pointermove', 5, 330);
    await fixture.whenStable();
    expect(rect()).toEqual([0, 260, 10, 130]);
    pointer('pointerup', 5, 330);
    await fixture.whenStable();
    expect(rect()).toEqual([0, 260, 10, 130]);

    // The bar's gear opens its settings (Cris, 2026-12-15): red, 3 px, dashed, a stronger fill.
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    expect(el.querySelectorAll('.drawing-bar .color')).toHaveLength(0);
    el.querySelector<HTMLButtonElement>('.drawing-bar .drawing-gear')!.click();
    await fixture.whenStable();
    const dialog = () => el.querySelector('[data-testid="drawing-settings"]');
    expect(dialog()!.querySelector('h2')!.textContent!.trim()).toBe('Rectángulo');
    const pickValue = (testId: string, value: string, type = 'change') => {
      const field = dialog()!.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!;
      field.value = value;
      field.dispatchEvent(new Event(type));
    };
    dialog()!
      .querySelector<HTMLButtonElement>('button[aria-label="Usar el color #f23645"]')!
      .click();
    await fixture.whenStable();
    pickValue('drawing-width', '3');
    pickValue('drawing-dash', 'dashed');
    pickValue('drawing-fill', '40', 'input');
    await fixture.whenStable();
    // Nothing changes until "Aceptar".
    const group = () => el.querySelector<SVGGElement>('svg.shapes g')!;
    expect(group().getAttribute('stroke')).toBe('#2962ff');
    dialog()!.querySelector<HTMLButtonElement>('[data-testid="drawing-settings-ok"]')!.click();
    await fixture.whenStable();
    expect(dialog()).toBeNull();
    expect(group().getAttribute('stroke')).toBe('#f23645');
    expect(group().classList).toContain('own-width');
    expect(group().classList).toContain('dashed-lines');
    expect(group().style.getPropertyValue('--draw-width')).toBe('3px');
    expect(group().style.getPropertyValue('--draw-fill')).toBe('0.4');
    expect(chart.drawings()[0]).toMatchObject({
      color: '#f23645',
      width: 3,
      dash: 'dashed',
      fill: 0.4,
    });

    // "Restablecer" puts back how the tool draws it, where it is.
    el.querySelector<HTMLButtonElement>('.drawing-bar .drawing-gear')!.click();
    await fixture.whenStable();
    [...dialog()!.querySelectorAll<HTMLButtonElement>('footer button')]
      .find((b) => b.textContent!.trim() === 'Restablecer')!
      .click();
    await fixture.whenStable();
    // It asks first, against a mis-click.
    dialog()!.querySelectorAll<HTMLButtonElement>('dialog.confirm .actions button')[1].click();
    await fixture.whenStable();
    dialog()!.querySelector<HTMLButtonElement>('[data-testid="drawing-settings-ok"]')!.click();
    await fixture.whenStable();
    expect(group().getAttribute('stroke')).toBe('#2962ff');
    expect(group().classList).not.toContain('own-width');
    expect(chart.drawings()[0]).not.toHaveProperty('width');
    expect(rect()).toEqual([0, 260, 10, 130]);

    // "T" opens a box for its label (Cris, 2026-12-15), written at its top left...
    const labelButton = () => el.querySelector<HTMLButtonElement>('.drawing-bar .label-toggle')!;
    expect(labelButton().getAttribute('aria-label')).toBe('Poner etiqueta');
    labelButton().click();
    await fixture.whenStable();
    const box = el.querySelector<HTMLInputElement>('[data-testid="drawing-label"]')!;
    box.value = '  OB   4h ';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await fixture.whenStable();
    expect(el.querySelector('svg.shapes .drawing-label')!.textContent!.trim()).toBe('OB 4h');
    expect(el.querySelector('[data-testid="drawing-label"]')).toBeNull();
    // ...that the same box changes or removes.
    labelButton().click();
    await fixture.whenStable();
    expect(labelButton().getAttribute('aria-label')).toBe('Cambiar etiqueta');
    const again = el.querySelector<HTMLInputElement>('[data-testid="drawing-label"]')!;
    expect(again.value).toBe('OB 4h');
    el.querySelector<HTMLButtonElement>('.drawing-bar .label-remove')!.click();
    await fixture.whenStable();
    expect(el.querySelector('svg.shapes .drawing-label')).toBeNull();

    // Delete erases it, as the bar's trash button does.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
    await fixture.whenStable();
    expect(el.querySelector('svg.shapes')).toBeNull();
  });

  it('moves or hides values, locks a drawing and draws the next ones as the user left it', async () => {
    localStorage.removeItem('indab.drawingBar');
    const r = await render();
    const { fixture, host, el } = r;
    const { pick, press, pointer, handles } = drawing(r);
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    const settle = () => fixture.whenStable();
    const texts = () => [...el.querySelectorAll('svg.shapes .fib-text')];
    await pick('Retroceso de Fibonacci');
    await press(0, 400);
    await press(10, 300);
    expect(texts().length).toBeGreaterThan(0);
    expect(texts()[0].getAttribute('text-anchor')).toBeNull();

    // Its settings put the values at the right of the levels, and the next ones there too.
    el.querySelector<HTMLButtonElement>('.drawing-bar .drawing-gear')!.click();
    await settle();
    const side = el.querySelector<HTMLSelectElement>('[data-testid="drawing-values-side"]')!;
    side.value = 'right';
    side.dispatchEvent(new Event('change'));
    el.querySelector<HTMLButtonElement>('[data-testid="drawing-settings-ok"]')!.click();
    await settle();
    expect(texts()[0].getAttribute('text-anchor')).toBe('end');
    expect(host.looksKept).toEqual([{ fib: { valuesSide: 'right' } }]);

    // The bar's lock: no handles, and dragging over it pans instead of moving it.
    const lock = () => el.querySelector<HTMLButtonElement>('[data-testid="drawing-lock"]')!;
    expect(lock().getAttribute('aria-label')).toBe('Bloquear dibujo');
    const handleCount = handles().length;
    expect(handleCount).toBeGreaterThan(0);
    lock().click();
    await settle();
    expect(lock().getAttribute('aria-pressed')).toBe('true');
    expect(lock().getAttribute('aria-label')).toBe('Desbloquear dibujo');
    expect(handles()).toHaveLength(0);
    expect(chart.drawings()[0]).toMatchObject({ kind: 'fib', locked: true, valuesSide: 'right' });
    const placed = JSON.stringify(chart.drawings()[0]);
    pointer('pointerdown', 5, 350);
    pointer('pointermove', 5, 370);
    pointer('pointerup', 5, 370);
    await settle();
    expect(JSON.stringify(chart.drawings()[0])).toBe(placed);
    lock().click();
    await settle();
    expect(chart.drawings()[0]).not.toHaveProperty('locked');
    expect(handles()).toHaveLength(handleCount);

    // Hidden values: the levels' lines without their text.
    el.querySelector<HTMLButtonElement>('.drawing-bar .drawing-gear')!.click();
    await settle();
    el.querySelector<HTMLInputElement>('[data-testid="drawing-values"]')!.click();
    el.querySelector<HTMLButtonElement>('[data-testid="drawing-settings-ok"]')!.click();
    await settle();
    expect(texts()).toHaveLength(0);
    expect(el.querySelectorAll('svg.shapes .fib').length).toBeGreaterThan(0);
    expect(host.looks()).toEqual({ fib: { valuesHidden: true, valuesSide: 'right' } });

    // A new retracement starts that way.
    await pick('Retroceso de Fibonacci');
    await press(100, 400);
    await press(110, 300);
    expect(chart.drawings()[1]).toMatchObject({ valuesHidden: true, valuesSide: 'right' });
    expect(chart.drawings()[1]).not.toHaveProperty('locked');

    // A default template wins over the last look used (Alejandro Peredo via Cris, 2026-12-17).
    host.templates.set({
      fib: [{ id: 't', name: 'Morado', look: { color: '#9c27b0' }, isDefault: true }],
    });
    await settle();
    await pick('Retroceso de Fibonacci');
    await press(150, 400);
    await press(160, 300);
    expect(chart.drawings()[2]).toMatchObject({ kind: 'fib', color: '#9c27b0' });
    expect(chart.drawings()[2]).not.toHaveProperty('valuesHidden');
    host.templates.set({});
    await settle();

    // The bar's grip drags it within the chart, kept on this device; a double click resets it.
    const bar = () => el.querySelector<HTMLElement>('.drawing-bar')!;
    const stage = el.querySelector<HTMLElement>('.stage')!;
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 }) as DOMRect;
    bar().getBoundingClientRect = () =>
      ({ left: 150, top: 260, width: 100, height: 30 }) as DOMRect;
    const grip = el.querySelector<HTMLElement>('[data-testid="drawing-bar-grip"]')!;
    const fire = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      grip.dispatchEvent(event);
    };
    fire('pointerdown', 160, 270);
    fire('pointermove', 10, 10);
    fire('pointerup', 10, 10);
    await settle();
    expect(bar().classList).toContain('placed');
    expect(bar().style.left).toBe('0%');
    expect(bar().style.top).toBe('0%');
    expect(JSON.parse(localStorage.getItem('indab.drawingBar')!)).toEqual({ x: 0, y: 0 });
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await settle();
    expect(bar().style.left).toBe('5%');
    grip.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(bar().classList).not.toContain('placed');
    expect(localStorage.getItem('indab.drawingBar')).toBeNull();
  });

  it('moves a drawing over or under the others, from its bar or its settings', async () => {
    const r = await render();
    const { fixture, el } = r;
    const { pick, press } = drawing(r);
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    await pick('Rectángulo');
    await press(0, 380, [10, 300]);
    await pick('Rectángulo');
    await press(100, 380, [110, 300]);
    await pick('Rectángulo');
    await press(200, 380, [210, 300]);
    const order = () => chart.drawings().map((d) => d.id);
    const [a, b, c] = order();
    // The first one, at the bottom: its bar's order button shows the four moves.
    await press(5, 340, undefined, true);
    const move = (name: string) =>
      el.querySelector<HTMLButtonElement>(`.drawing-bar .layer-move[data-move="${name}"]`);
    expect(move('up')).toBeNull();
    el.querySelector<HTMLButtonElement>('.drawing-bar .layers-toggle')!.click();
    await fixture.whenStable();
    expect(move('down')!.disabled).toBe(true);
    expect(move('back')!.disabled).toBe(true);
    move('up')!.click();
    await fixture.whenStable();
    expect(order()).toEqual([b, a, c]);
    move('front')!.click();
    await fixture.whenStable();
    expect(order()).toEqual([b, c, a]);
    expect(move('up')!.disabled).toBe(true);
    move('down')!.click();
    await fixture.whenStable();
    expect(order()).toEqual([b, a, c]);
    // The settings move it too, at once.
    el.querySelector<HTMLButtonElement>('.drawing-bar .drawing-gear')!.click();
    await fixture.whenStable();
    const dialog = el.querySelector('[data-testid="drawing-settings"]')!;
    dialog.querySelector<HTMLButtonElement>('.move[data-move="back"]')!.click();
    await fixture.whenStable();
    expect(order()).toEqual([a, b, c]);
    expect(dialog.querySelector<HTMLButtonElement>('.move[data-move="back"]')!.disabled).toBe(true);
    // Drawn in that order: the last on top.
    const lefts = () =>
      [...el.querySelectorAll('svg.shapes rect.rect')].map((r) => Number(r.getAttribute('x')));
    expect(lefts()).toEqual([0, 100, 200]);
  });

  it("sets up a retracement's levels, prices and points from its settings", async () => {
    const r = await render();
    const { fixture, el } = r;
    const { pick, press, levels } = drawing(r);
    const chart = fixture.debugElement.query(By.directive(ReplayChart))
      .componentInstance as ReplayChart;
    await pick('Retroceso de Fibonacci');
    await press(0, 400);
    await press(10, 300);
    el.querySelector<HTMLButtonElement>('.drawing-bar .drawing-gear')!.click();
    await fixture.whenStable();
    const dialog = () => el.querySelector('[data-testid="drawing-settings"]')!;
    const tab = async (name: string) => {
      [...dialog().querySelectorAll<HTMLButtonElement>('[role="tab"]')]
        .find((t) => t.textContent!.trim() === name)!
        .click();
      await fixture.whenStable();
    };
    expect(
      [...dialog().querySelectorAll('[role="tab"]')].map((t) => t.textContent!.trim()),
    ).toEqual(['Estilo', 'Niveles', 'Coordenadas', 'Texto']);
    const prices = dialog().querySelector<HTMLInputElement>('[data-testid="drawing-prices"]')!;
    prices.checked = true;
    prices.dispatchEvent(new Event('change'));
    await tab('Niveles');
    // Every level but 0, 0.5 and 1 hidden; 0.5 becomes 0.65.
    const rows = () => [...dialog().querySelectorAll('.levels li')];
    expect(rows()).toHaveLength(19);
    rows().forEach((row, i) => {
      const ratio = Number(row.querySelector<HTMLInputElement>('.ratio')!.value);
      if (![0, 0.5, 1].includes(ratio)) {
        const box = row.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        box.checked = false;
        box.dispatchEvent(new Event('change'));
      }
      void i;
    });
    await fixture.whenStable();
    const half = rows().find(
      (row) => row.querySelector<HTMLInputElement>('.ratio')!.value === '0.5',
    )!;
    const ratio = half.querySelector<HTMLInputElement>('.ratio')!;
    ratio.value = '0.65';
    ratio.dispatchEvent(new Event('change'));
    await tab('Coordenadas');
    // The move now ends at 250.
    const end = dialog().querySelector<HTMLInputElement>('[data-testid="drawing-point-1"]')!;
    expect(Number(end.value)).toBe(200);
    end.value = '250';
    end.dispatchEvent(new Event('change'));
    await tab('Texto');
    const label = dialog().querySelector<HTMLInputElement>(
      '[data-testid="drawing-settings-label"]',
    )!;
    label.value = '  Retroceso   diario ';
    label.dispatchEvent(new Event('input'));
    dialog().querySelector<HTMLButtonElement>('[data-testid="drawing-settings-ok"]')!.click();
    await fixture.whenStable();
    expect(levels()).toEqual(['0 (250.000) (250)', '0.65 (152.500) (152.5)', '1 (100.000) (100)']);
    expect(el.querySelector('svg.shapes .drawing-label')!.textContent!.trim()).toBe(
      'Retroceso diario',
    );
    const saved = chart.drawings()[0] as ShapeDrawing;
    expect(saved.levels).toHaveLength(19);
    expect(saved.prices).toBe(true);
    expect(saved.points[1].price).toBe(250);
  });

  it('pulls a take profit or stop loss out of an entry line, as in TradingView', async () => {
    const { fixture, host, el, labels } = await render();
    // A market order being set up sits on the last close (1.5, y = 498.5).
    host.draft.set({
      side: 'short',
      orderType: 'market',
      price: null,
      stopLoss: null,
      takeProfit: null,
      quantity: 5,
    });
    host.trades.set([position]);
    await fixture.whenStable();
    expect(labels()).toContain('Vender 0.05 Mercado × TP SL');
    const canvas = el.querySelector('.canvas')!;
    const pointer = (type: string, clientY: number) =>
      canvas.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));

    // From the long position's entry label (120, y = 380): up is a take profit, with its P/L
    // live. The line itself pulls nothing.
    pointer('pointerdown', 380);
    pointer('pointermove', 360);
    pointer('pointerup', 360);
    expect(host.moves).toEqual([]);
    // A click on that label (its size), or a press that barely moves, adds nothing: it used to
    // put a take profit at the label, away from the entry (Cris, 2026-12-16).
    let off = grabLabel(el, '0.05 -592.50 USD', 380);
    pointer('pointermove', 382 + off);
    pointer('pointerup', 382 + off);
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(labels().some((l) => l.startsWith('TP'))).toBe(false);
    expect(el.querySelector('.line-label button.confirm')).toBeNull();
    // A drag moves the new level as much as the pointer, from the entry.
    off = grabLabel(el, '0.05 -592.50 USD', 380);
    pointer('pointermove', 360 + off);
    await fixture.whenStable();
    expect(labels()).toContain('TP 0.05 +100.00 USD ×');
    pointer('pointerup', 360 + off);
    // ...and down a stop loss.
    off = grabLabel(el, '0.05 -592.50 USD', 380);
    pointer('pointermove', 400 + off);
    pointer('pointerup', 400 + off);
    // For the short order being set up, down is its take profit (the entry sits 1.5 above zero,
    // closer than a drag: the scale answers 1 wherever the pointer goes).
    lw.series.coordinateToPrice.mockImplementation(() => 1);
    off = grabLabel(el, 'Vender', 498.5);
    pointer('pointermove', 490 + off);
    pointer('pointerup', 490 + off);
    lw.series.coordinateToPrice.mockImplementation((y: number) => 500 - y);
    expect(host.moves).toEqual([{ target: 'draft', field: 'takeProfit', price: 1 }]);
    // The position's new levels count once its ✓ is pressed.
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('.line-label button.confirm')!.click();
    expect(host.saved).toEqual([{ target: 'a', levels: { takeProfit: 140, stopLoss: 100 } }]);

    // The side button on the order line places it.
    let submitted = 0;
    fixture.componentInstance.submitted = () => submitted++;
    el.querySelector<HTMLButtonElement>('.line-label button.badge')!.click();
    expect(submitted).toBe(1);
  });

  it('offers orders and a horizontal line at the price under the pointer', async () => {
    const { fixture, host, el, labels } = await render();
    host.candles.set([c(1), c(2, 100)]);
    host.draft.set({
      side: 'long',
      orderType: 'market',
      price: null,
      stopLoss: null,
      takeProfit: null,
      quantity: 5,
    });
    await fixture.whenStable();
    const stage = el.querySelector('.stage')!;
    // y = 410 is price 90, below the market (100).
    stage.dispatchEvent(
      new MouseEvent('pointermove', { clientX: 50, clientY: 410, bubbles: true }),
    );
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('button.plus')!.click();
    await fixture.whenStable();
    const items = () =>
      [...el.querySelectorAll<HTMLButtonElement>('.plus-menu button')].map((b) =>
        b.textContent!.replace(/\s+/g, ' ').trim(),
      );
    expect(items()).toEqual([
      'Comprar 0.05 PAXGUSDT @ 90.000 límite',
      'Vender 0.05 PAXGUSDT @ 90.000 stop',
      'Comprar a mercado…',
      'Vender a mercado…',
      'Añadir orden en 90.000…',
      'Dibujar línea horizontal en 90.000',
    ]);
    // With alerts on the page the menu adds one, at that price, worded short (Cris, 2026-12-15).
    host.alertable.set(true);
    await fixture.whenStable();
    expect(items().at(-1)).toBe('Añadir alerta');
    // It asks for a note on the chart first; the note can stay empty.
    el.querySelector<HTMLButtonElement>('[data-testid="chart-alert-at"]')!.click();
    await fixture.whenStable();
    expect(el.querySelector('.plus-menu')).toBeNull();
    const noteForm = el.querySelector<HTMLFormElement>('[data-testid="chart-alert-note"]')!;
    expect(noteForm.textContent).toContain('Alerta en 90.000');
    noteForm.querySelector('input')!.value = ' Rompe el rango ';
    noteForm.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(host.alertsAdded).toEqual([{ price: 90, label: 'Rompe el rango', source: 'manual' }]);
    expect(el.querySelector('[data-testid="chart-alert-note"]')).toBeNull();
    host.alertable.set(false);
    el.querySelector<HTMLButtonElement>('button.plus')!.click();
    await fixture.whenStable();
    el.querySelectorAll<HTMLButtonElement>('.plus-menu button')[1].click();
    await fixture.whenStable();
    expect(el.querySelector('.plus-menu')).toBeNull();

    el.querySelector<HTMLButtonElement>('button.plus')!.click();
    await fixture.whenStable();
    el.querySelectorAll<HTMLButtonElement>('.plus-menu button')[2].click();
    el.querySelector<HTMLButtonElement>('button.plus')!.click();
    await fixture.whenStable();
    el.querySelectorAll<HTMLButtonElement>('.plus-menu button')[3].click();
    el.querySelector<HTMLButtonElement>('button.plus')!.click();
    await fixture.whenStable();
    el.querySelectorAll<HTMLButtonElement>('.plus-menu button')[4].click();
    el.querySelector<HTMLButtonElement>('button.plus')!.click();
    await fixture.whenStable();
    el.querySelectorAll<HTMLButtonElement>('.plus-menu button')[5].click();
    await fixture.whenStable();
    // Nothing is placed from the menu: the page draws the order's line to adjust and place.
    expect(host.orders).toEqual([
      { side: 'short', orderType: 'stop', price: 90 },
      { side: 'long', orderType: 'market', price: 90 },
      { side: 'short', orderType: 'market', price: 90 },
      { side: 'long', orderType: 'limit', price: 90 },
    ]);
    expect(labels()).toContain('×');

    // Clicking elsewhere closes the menu; outside the candles there is no "+".
    el.querySelector<HTMLButtonElement>('button.plus')!.click();
    await fixture.whenStable();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await fixture.whenStable();
    expect(el.querySelector('.plus-menu')).toBeNull();
    stage.dispatchEvent(
      new MouseEvent('pointermove', { clientX: 750, clientY: 410, bubbles: true }),
    );
    await fixture.whenStable();
    expect(el.querySelector('button.plus')).toBeNull();

    // On a phone a tap shows the "+", which stays when the finger lifts.
    const touch = (type: string, target: Element) => {
      // Away from the lines, which a tap would grab.
      const event = new MouseEvent(type, { clientX: 50, clientY: 300, bubbles: true });
      Object.defineProperty(event, 'pointerType', { value: 'touch' });
      target.dispatchEvent(event);
    };
    touch('pointerdown', el.querySelector('.canvas')!);
    touch('pointerleave', stage);
    await fixture.whenStable();
    expect(el.querySelector<HTMLElement>('button.plus')!.style.top).toBe('300px');

    // A replay that is over (or the admin review) offers no "+".
    host.trading.set(false);
    await fixture.whenStable();
    stage.dispatchEvent(
      new MouseEvent('pointermove', { clientX: 50, clientY: 410, bubbles: true }),
    );
    await fixture.whenStable();
    expect(el.querySelector('button.plus')).toBeNull();
  });

  it('sets up the order on its line: quantity pad, order type, warning and discard', async () => {
    const { fixture, host, el, labels } = await render();
    host.candles.set([c(1), c(2, 100)]);
    host.draft.set({
      side: 'long',
      orderType: 'stop',
      price: 110,
      stopLoss: null,
      takeProfit: null,
      quantity: 5,
    });
    await fixture.whenStable();
    expect(labels()).toEqual(['Comprar 0.05 Stop × TP SL']);
    const query = (selector: string) => el.querySelector<HTMLElement>(selector)!;

    // The lots open a quantity pad: typed, stepped or picked.
    query('button[aria-label="Lotes de la orden: 0.05"]').click();
    await fixture.whenStable();
    const pad = query('[role="dialog"][aria-label="Cantidad (lotes)"]');
    const input = pad.querySelector('input')!;
    expect(input.value).toBe('0.05');
    input.value = '0.2';
    input.dispatchEvent(new Event('change'));
    query('button[aria-label="Más lotes"]').click();
    query('button[aria-label="Menos lotes"]').click();
    [...pad.querySelectorAll('button')].find((b) => b.textContent?.trim() === '0.50')!.click();
    expect(host.lots).toEqual(['0.20', '0.06', '0.04', '0.50']);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await fixture.whenStable();
    expect(el.querySelector('[role="dialog"]')).toBeNull();

    // The order type opens a menu.
    query('button[aria-label="Tipo de orden: Stop"]').click();
    await fixture.whenStable();
    const types = [...el.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(types.map((b) => [b.textContent!.trim(), b.getAttribute('aria-checked')])).toEqual([
      ['Mercado', 'false'],
      ['Límite', 'false'],
      ['Stop', 'true'],
    ]);
    types[1].click();
    await fixture.whenStable();
    expect(host.types).toEqual(['limit']);
    expect(el.querySelector('[role="menu"]')).toBeNull();

    // An order that cannot be placed says why, and its button is off.
    host.draft.update((d) => ({ ...d!, orderType: 'limit', error: 'Precio incorrecto' }));
    await fixture.whenStable();
    expect(query('.warning[aria-label="Precio incorrecto"]').textContent.trim()).toBe('⚠');
    expect(query('.line-label button.badge').hasAttribute('disabled')).toBe(true);

    // The × discards it.
    query('button[aria-label="Descartar orden"]').click();
    expect(host.discarded).toBe(1);
  });

  it('drags TP and SL out of their tabs, shades them, and drops them on the entry to remove', async () => {
    const { fixture, host, el, labels } = await render();
    host.candles.set([c(1), c(2, 100)]);
    host.draft.set({
      side: 'long',
      orderType: 'limit',
      price: 98,
      stopLoss: null,
      takeProfit: null,
      quantity: 5,
    });
    await fixture.whenStable();
    const canvas = el.querySelector('.canvas')!;
    const tab = (name: string) =>
      el.querySelector<HTMLElement>(`button.tab[aria-label="Añadir ${name}"]`)!;
    const grab = (name: string, clientY: number) =>
      tab(name).dispatchEvent(new MouseEvent('pointerdown', { clientY, bubbles: true }));
    const pointer = (type: string, clientY: number) =>
      canvas.dispatchEvent(new MouseEvent(type, { clientY, bubbles: true }));

    // The entry is at 98 (y = 402). Pulling the TP tab up to 110 shows its band and P/L.
    grab('take profit', 402);
    pointer('pointermove', 390);
    await fixture.whenStable();
    expect(labels()).toContain('TP 0.05 +60.00 USD ×');
    const zone = el.querySelector<HTMLElement>('.zone.profit')!;
    expect([zone.style.top, zone.style.height]).toEqual(['390px', '12px']);
    pointer('pointerup', 390);
    // A click on the SL tab asks for it at its default distance.
    grab('stop loss', 402);
    pointer('pointerup', 402);
    expect(host.moves).toEqual([{ target: 'draft', field: 'takeProfit', price: 110 }]);
    expect(host.added).toEqual([{ target: 'draft', field: 'stopLoss' }]);

    // With a stop loss at 90 (y = 410) the band is red; dragging it back onto the entry
    // removes it.
    host.draft.update((d) => ({ ...d!, stopLoss: 90 }));
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(el.querySelector('.zone.loss')).not.toBeNull();
    // Turned off in the chart's appearance, the bands go; the lines and labels stay.
    host.look.set({ zones: false });
    await fixture.whenStable();
    expect(el.querySelector('.zone')).toBeNull();
    expect(labels().some((l) => l.startsWith('SL'))).toBe(true);
    host.look.set({});
    await fixture.whenStable();
    expect(el.querySelector('.zone.loss')).not.toBeNull();
    const off = grabLabel(el, 'SL', 410);
    pointer('pointermove', 403 + off);
    pointer('pointerup', 403 + off);
    expect(host.removed).toEqual([{ target: 'draft', field: 'stopLoss' }]);
    expect(host.moves).toHaveLength(1);
  });

  describe('position boxes', () => {
    // Bars 1..20; bar i sits at x = 10 * (i - 1).
    const candles = Array.from({ length: 20 }, (_, i) => c(i + 1));
    const won: PracticeTrade = {
      ...position,
      id: 'won',
      entryTime: 3,
      entryPrice: 120,
      stopLoss: 110,
      takeProfit: 140,
      status: 'closed',
      exitPrice: 140,
      exitTime: 8,
      exitReason: 'takeProfit',
      pnl: 100,
    };
    // A short without TP or SL that lost: only a red zone, from the entry to the exit.
    const lost: PracticeTrade = {
      ...position,
      id: 'lost',
      side: 'short',
      entryTime: 10,
      entryPrice: 100,
      stopLoss: null,
      takeProfit: null,
      status: 'closed',
      exitPrice: 105,
      exitTime: 10,
      exitReason: 'manual',
      pnl: -25,
    };
    const open: PracticeTrade = { ...position, id: 'open', entryTime: 15 };

    const boxes = (el: HTMLElement) =>
      [...el.querySelectorAll('.positions .position')].map((g) => ({
        focused: g.classList.contains('focused'),
        profit: [...g.querySelectorAll('rect.profit')].map((r) =>
          ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a))),
        ),
        loss: [...g.querySelectorAll('rect.loss')].map((r) =>
          ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a))),
        ),
        exit: !!g.querySelector('.exit'),
        result: g.querySelector('.result')?.textContent?.trim(),
      }));

    it('draws filled trades from entry to exit, green to the target and red to the stop', async () => {
      const { fixture, el, host } = await render();
      host.trading.set(false);
      host.candles.set(candles);
      host.trades.set([open, lost, won, { ...position, id: 'p', status: 'pending' }]);
      await fixture.whenStable();
      expect(boxes(el)).toEqual([
        // In order of entry; y = 500 - price.
        {
          focused: false,
          profit: [[20, 360, 50, 20]],
          loss: [[20, 380, 50, 10]],
          exit: true,
          result: undefined,
        },
        // Opened and closed in the same bar: one bar wide.
        { focused: false, profit: [], loss: [[90, 395, 10, 5]], exit: true, result: undefined },
        // Still open: it runs to the last bar and has no exit.
        { focused: false, profit: [], loss: [[140, 380, 50, 10]], exit: false, result: undefined },
      ]);
    });

    it('shows only closed trades as boxes while trading', async () => {
      const { fixture, el, host } = await render();
      host.candles.set(candles);
      host.trades.set([won, open]);
      await fixture.whenStable();
      expect(boxes(el)).toHaveLength(1);
      expect(boxes(el)[0].profit).toEqual([[20, 360, 50, 20]]);
    });

    it('scrolls to the focused trade and fits its levels in the price scale', async () => {
      const { fixture, el, host } = await render();
      host.trading.set(false);
      host.candles.set(candles);
      host.trades.set([won, lost]);
      await fixture.whenStable();
      const options = (lw.chart.addSeries.mock.calls[0] as unknown[])[1] as {
        autoscaleInfoProvider: (base: () => unknown) => unknown;
      };
      const provider = options.autoscaleInfoProvider;
      const base = () => ({ priceRange: { minValue: 115, maxValue: 130 } });
      expect(provider(base)).toEqual(base());

      host.focus.set('won');
      await fixture.whenStable();
      // Bars 3..8 are indexes 2..7, with 20 bars of room before and 10 after.
      expect(lw.timeScale.setVisibleLogicalRange).toHaveBeenLastCalledWith({ from: -18, to: 17 });
      expect(provider(base)).toEqual({ priceRange: { minValue: 110, maxValue: 140 } });
      expect(boxes(el).map((b) => b.focused)).toEqual([true, false]);
      expect(boxes(el)[0].result).toBe('+100.00 USD');
    });

    it('scrolls to a trade once, not again on every new bar', async () => {
      const { fixture, host } = await render();
      host.candles.set(candles.slice(0, 19));
      host.trades.set([won]);
      host.focus.set('won');
      await fixture.whenStable();
      expect(lw.timeScale.setVisibleLogicalRange).toHaveBeenCalledTimes(1);
      host.candles.set(candles);
      await fixture.whenStable();
      expect(lw.timeScale.setVisibleLogicalRange).toHaveBeenCalledTimes(1);
    });
  });

  it('marks the replay start with a dotted line half a bar before its first bar', async () => {
    const { fixture, el, host } = await render();
    host.candles.set(Array.from({ length: 10 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    expect(el.querySelector('.replay-start')).toBeNull();
    // Bar 5 sits at x = 40 and bars are 10 px apart.
    host.start.set(5);
    await fixture.whenStable();
    expect(el.querySelector('.replay-start')!.getAttribute('x1')).toBe('35');
    expect(el.querySelector('.replay-start-text')!.textContent).toContain('Inicio del replay');
    // Not while it is outside the bars drawn.
    host.start.set(20);
    await fixture.whenStable();
    expect(el.querySelector('.replay-start')).toBeNull();
  });

  it('puts the replay start line before the first bar replayed when the start had none', async () => {
    const { fixture, el, host } = await render();
    // The market was closed from 5 to 8: the replay's first bar is 8, the fourth (x = 30).
    host.candles.set([1, 2, 3, 8, 9].map((t) => c(t)));
    host.start.set(5);
    await fixture.whenStable();
    expect(el.querySelector('.replay-start')!.getAttribute('x1')).toBe('25');
  });

  it('shows a finished replay whole, from a little before its first bar', async () => {
    const { fixture, host } = await render();
    host.start.set(101);
    host.candles.set(Array.from({ length: 300 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    // Bars 100 to 299 were replayed: 5% of them as margin on each side.
    expect(lw.timeScale.setVisibleLogicalRange).toHaveBeenLastCalledWith({ from: 90, to: 309 });
  });

  it('keeps some history in view around a short finished replay', async () => {
    const { fixture, host } = await render();
    host.candles.set(Array.from({ length: 300 }, (_, i) => c(i + 1)));
    await fixture.whenStable();
    host.start.set(291);
    await fixture.whenStable();
    expect(lw.timeScale.setVisibleLogicalRange).toHaveBeenLastCalledWith({ from: 239, to: 302 });
  });

  // Cris, 2026-12-12: on an iPhone the "Texto" of a note in "Mi estrategia" took no text. The
  // window opens from the AI's range hint, so the AI tool stays on, and the chart held back every
  // touch on its stage that was not a button or an input: Safari never focused the textarea.
  it('leaves the touches in "Mi estrategia" to its fields while the AI tool is on', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: CLOUD_FUNCTIONS, useValue: { call: vi.fn() } },
        { provide: ChartAiHistoryService, useValue: { list: vi.fn(), remove: vi.fn() } },
        { provide: StrategyService, useValue: quietStrategy() },
        { provide: AuthService, useValue: { isAdmin: signal(false) } },
      ],
    });
    const { fixture, host, el } = await render();
    host.candles.set(Array.from({ length: 60 }, (_, i) => c(i + 1)));
    host.ai.set(true);
    await fixture.whenStable();
    const testId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    testId('chart-ai-tool').click();
    await fixture.whenStable();
    testId('chart-ai-open-strategy').click();
    await fixture.whenStable();
    testId('strategy-add-note').click();
    await fixture.whenStable();
    const touch = (type: string, target: Element) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const form = testId('strategy-form');
    const text = form.querySelector('textarea')!;
    const title = form.querySelector('input')!;
    // The AI tool is still on: a finger on the candles places its range, without scrolling...
    expect(el.querySelector('.tool-hint')).not.toBeNull();
    expect(touch('touchstart', el.querySelector('.canvas')!)).toBe(true);
    // ...but in the window the text, the title and the scrolling are the window's.
    expect(touch('touchstart', text)).toBe(false);
    expect(touch('touchstart', title)).toBe(false);
    expect(touch('touchmove', text)).toBe(false);
    expect(touch('touchstart', form)).toBe(false);
  });
});

describe('barStartOf', () => {
  it('finds the start of the bar a time falls in', () => {
    const times = [100, 200, 350];
    expect(barStartOf(times, 50)).toBe(50);
    expect(barStartOf(times, 100)).toBe(100);
    expect(barStartOf(times, 199)).toBe(100);
    expect(barStartOf(times, 300)).toBe(200);
    expect(barStartOf(times, 9999)).toBe(350);
    expect(barStartOf([], 5)).toBe(5);
  });
});

describe('volumeProfile', () => {
  const bar = (low: number, high: number, up: boolean, volume?: number): Candle => ({
    time: 1,
    open: up ? low : high,
    high,
    low,
    close: up ? high : low,
    volume,
  });

  it('spreads each bar over its rows, finds the point of control and the value area', () => {
    const profile = volumeProfile([bar(0, 10, true, 100), bar(0, 2, false, 50)], 5)!;
    expect(profile.low).toBe(0);
    expect(profile.high).toBe(10);
    expect(profile.rows.map((r) => [r.up, r.down])).toEqual([
      [20, 50],
      [20, 0],
      [20, 0],
      [20, 0],
      [20, 0],
    ]);
    expect(profile.poc).toBe(0);
    // 70% of 150 is 105: rows 0 (70), 1 (90) and 2 (110).
    expect(profile.rows.map((r) => r.value)).toEqual([true, true, true, false, false]);
  });

  it('is null without bars or volume', () => {
    expect(volumeProfile([], 24)).toBeNull();
    expect(volumeProfile([bar(0, 10, true)], 24)).toBeNull();
  });
});

describe('divergenceSegments', () => {
  const at = (time: number, value = time) => ({ time, value });
  const green = '#089981';
  const hidden = 'transparent';

  it('colors only the line from pivot to pivot of each divergence, never across them', () => {
    expect(
      divergenceSegments(
        [
          { kind: 'bull', from: at(2), to: at(10) },
          { kind: 'bull', from: at(10), to: at(20) },
          { kind: 'bull', from: at(15), to: at(25) },
          { kind: 'bull', from: at(30), to: at(38) },
        ],
        green,
      ),
    ).toEqual([
      { time: 2, value: 2, color: green },
      // Shares its pivot with the one before: the line goes on.
      { time: 10, value: 10, color: green },
      // (Starting before the previous ended: left out.) Hidden up to the next one.
      { time: 20, value: 20, color: hidden },
      { time: 30, value: 30, color: green },
      { time: 38, value: 38, color: hidden },
    ]);
  });

  it('is empty without divergences', () => {
    expect(divergenceSegments([], green)).toEqual([]);
  });
});

describe('suggestionDrawing', () => {
  it('draws the AI’s chart patterns with the chart’s tools, a channel with its offset', () => {
    const pts = (n: number) => Array.from({ length: n }, (_, i) => ({ time: i * 60, price: i }));
    const hs = suggestionDrawing(
      { kind: 'headshoulders', label: 'HCH', points: pts(7), stop: null },
      -100,
    );
    // It keeps the AI's name as its label, which shows on the chart and goes back to the AI.
    expect(hs).toEqual({
      id: -100,
      kind: 'headshoulders',
      points: pts(7),
      color: '#7c4dff',
      label: 'HCH',
    });
    const channel = suggestionDrawing(
      { kind: 'channel', label: 'Canal', points: pts(2), stop: null, offset: 4 },
      -101,
    );
    expect(channel.offset).toBe(4);
    expect(channel.points).toEqual(pts(2));
  });
});

describe('fade', () => {
  it('halves the opacity of hex colors and leaves others alone', () => {
    expect(fade('#089981')).toBe('rgba(8, 153, 129, 0.5)');
    expect(fade('red')).toBe('red');
  });
});

describe('ReplayChart economic news', () => {
  beforeEach(() => vi.clearAllMocks());

  const render = async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const click = async (name: string) => {
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.trim().startsWith(name))!
        .click();
      await fixture.whenStable();
    };
    return { fixture, el, host: fixture.componentInstance, click };
  };

  const release = (time: number, extra: Partial<NewsEvent> = {}): NewsEvent => ({
    id: `n${time}`,
    time,
    name: 'Nonfarm Payrolls',
    country: 'US',
    impact: 'high',
    actual: '254K',
    forecast: '180K',
    previous: '150K',
    ...extra,
  });
  const marks = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.news-mark')];
  /** The card's text, with a space between its pieces. */
  const card = (el: HTMLElement) => {
    const root = el.querySelector('.news-card');
    if (!root) {
      return '';
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    while (walker.nextNode()) {
      parts.push(walker.currentNode.textContent!.trim());
    }
    return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ');
  };

  it('puts an icon on the bar of each release, and opens its card with the figures', async () => {
    const { fixture, el, host } = await render();
    host.hide.set(false);
    host.candles.set([c(0), c(60), c(120)]);
    host.barSeconds.set(60);
    host.news.set([release(70), release(75, { id: 'cpi', name: 'CPI', impact: 'medium' })]);
    await fixture.whenStable();

    const [mark] = marks(el);
    expect(marks(el)).toHaveLength(1);
    expect(mark.style.left).toBe('10px');
    expect(mark.classList).toContain('high');
    expect(mark.textContent?.trim()).toBe('2');
    expect(mark.getAttribute('aria-label')).toBe('2 noticias, impacto alto');

    mark.click();
    await fixture.whenStable();
    expect(card(el)).toContain('Nonfarm Payrolls');
    expect(card(el)).toContain('jue 1 ene, 00:01 · US · Impacto alto');
    expect(card(el)).toContain('Actual 254K');
    expect(card(el)).toContain('Previsión 180K');
    expect(card(el)).toContain('Anterior 150K');
    expect(card(el)).toContain('CPI');
    expect(card(el)).not.toContain('Dato oficial');
    expect(el.querySelector('.news-card a')).toBeNull();

    // Escape closes it.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(el.querySelector('.news-card')).toBeNull();
  });

  it('names the agency of a figure the server filled in', async () => {
    const { fixture, el, host } = await render();
    host.hide.set(false);
    host.candles.set([c(0), c(60), c(120)]);
    host.barSeconds.set(60);
    host.news.set([release(70, { source: 'BLS' })]);
    await fixture.whenStable();
    marks(el)[0].click();
    await fixture.whenStable();
    expect(card(el)).toContain('Dato oficial: BLS (EE. UU.)');
  });

  it('keeps the figure of a release the replay has not reached', async () => {
    const { fixture, el, host } = await render();
    host.hide.set(false);
    host.candles.set([c(0), c(60)]);
    host.barSeconds.set(60);
    host.news.set([release(200)]);
    await fixture.whenStable();

    const [mark] = marks(el);
    expect(mark.classList).toContain('upcoming');
    expect(mark.style.left).toBe('30px');
    mark.click();
    await fixture.whenStable();
    expect(card(el)).toContain('Actual Por publicarse');
    expect(card(el)).not.toContain('254');

    // The replay gets there: the figure is out.
    host.candles.set([c(0), c(60), c(120), c(180), c(240)]);
    await fixture.whenStable();
    expect(marks(el)[0].classList).not.toContain('upcoming');
    expect(card(el)).toContain('Actual 254K');
  });

  it('with dates hidden, reveals each release at its time, never its date', async () => {
    const { fixture, el, host } = await render();
    host.newsMode.set('reveal');
    host.candles.set([c(0), c(60)]);
    host.barSeconds.set(60);
    host.news.set([release(50), release(200, { id: 'cpi', name: 'CPI' })]);
    await fixture.whenStable();

    // Passed: name and figures, without the time.
    marks(el)[0].click();
    await fixture.whenStable();
    expect(card(el)).toContain('Nonfarm Payrolls');
    expect(card(el)).toContain('Actual 254K');
    expect(card(el)).not.toContain('ene');
    expect(card(el)).toContain('se revelan cuando el replay llega a su hora');
    // Still to come: only the impact.
    marks(el)[1].click();
    await fixture.whenStable();
    expect(card(el)).toContain('Noticia de impacto alto Por publicarse');
    expect(card(el)).not.toContain('CPI');
    expect(card(el)).not.toContain('180K');

    // Once the replay reaches it, it shows too.
    host.candles.set([c(0), c(60), c(120), c(180), c(240)]);
    await fixture.whenStable();
    expect(card(el)).toContain('CPI');
    expect(card(el)).toContain('Actual 254K');
  });

  it('shows only the impact, or no news, as an evaluation says', async () => {
    const { fixture, el, host } = await render();
    host.newsMode.set('impact');
    host.candles.set([c(0), c(60), c(120)]);
    host.barSeconds.set(60);
    host.news.set([release(70)]);
    await fixture.whenStable();

    marks(el)[0].click();
    await fixture.whenStable();
    expect(card(el)).toContain('Noticia de impacto alto Publicada');
    expect(card(el)).toContain('solo se muestra el impacto');
    for (const hidden of ['Nonfarm', '254', '150', '180']) {
      expect(card(el)).not.toContain(hidden);
    }

    host.newsMode.set('off');
    await fixture.whenStable();
    expect(marks(el)).toHaveLength(0);
  });

  it('switches the news off and on from the indicators menu', async () => {
    const { fixture, el, host, click } = await render();
    host.hide.set(false);
    host.candles.set([c(0), c(60), c(120)]);
    host.barSeconds.set(60);
    host.news.set([release(70)]);
    await fixture.whenStable();
    expect(marks(el)).toHaveLength(1);

    el.querySelector<HTMLButtonElement>('[aria-label="Indicadores"]')!.click();
    await fixture.whenStable();
    await click('Noticias');
    expect(host.newsSwitched).toEqual([false]);
    expect(marks(el)).toHaveLength(0);

    // A saved choice from the settings is followed too.
    host.showNews.set(false);
    await fixture.whenStable();
    host.showNews.set(true);
    await fixture.whenStable();
    expect(marks(el)).toHaveLength(1);
  });

  it('leaves the news switch out of the menu when asked (Operar shows them always)', async () => {
    const { fixture, el, host } = await render();
    host.hide.set(false);
    host.newsSwitch.set(false);
    host.candles.set([c(0), c(60), c(120)]);
    host.barSeconds.set(60);
    host.news.set([release(70)]);
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[aria-label="Indicadores"]')!.click();
    await fixture.whenStable();
    const items = [...el.querySelectorAll('[role="menuitemcheckbox"]')].map((b) => b.textContent);
    expect(items.some((text) => text!.includes('Noticias'))).toBe(false);
    expect(marks(el)).toHaveLength(1);
  });
});

describe('keepsOwnTouch', () => {
  const inStage = (html: string) => {
    const stage = document.createElement('div');
    stage.innerHTML = html;
    return stage;
  };

  it('keeps every touch inside a window over the chart', () => {
    const stage = inStage('<dialog open><p>Fuentes</p><textarea></textarea></dialog>');
    expect(keepsOwnTouch(stage.querySelector('textarea'), 'touchstart')).toBe(true);
    expect(keepsOwnTouch(stage.querySelector('p'), 'touchstart')).toBe(true);
    expect(keepsOwnTouch(stage.querySelector('p'), 'touchmove')).toBe(true);
  });

  it("keeps the first touch on the chart's controls and fields, not their drags", () => {
    const stage = inStage(
      '<button>x</button><textarea></textarea><div contenteditable="true"><b>n</b></div>' +
        '<div class="tool-hint"><p>Marca</p></div><canvas></canvas>',
    );
    for (const selector of ['button', 'textarea', '[contenteditable] b', '.tool-hint p']) {
      expect(keepsOwnTouch(stage.querySelector(selector), 'touchstart')).toBe(true);
      expect(keepsOwnTouch(stage.querySelector(selector), 'touchmove')).toBe(false);
    }
    expect(keepsOwnTouch(stage.querySelector('canvas'), 'touchstart')).toBe(false);
    expect(keepsOwnTouch(null, 'touchstart')).toBe(false);
  });
});

describe('pnlParts', () => {
  const money = { balance: 2000, rate: 1, currency: 'USD' };

  it('splits a P/L into its big and small parts by mode', () => {
    expect(pnlParts(50, money, 'equal')).toEqual({ main: '+2.50% (+50.00 USD)', small: null });
    expect(pnlParts(50, money, 'moneyFirst')).toEqual({ main: '+50.00 USD', small: '+2.50%' });
    expect(pnlParts(-50, money, 'percentFirst')).toEqual({ main: '-2.50%', small: '-50.00 USD' });
    expect(pnlParts(50, money, 'money')).toEqual({ main: '+50.00 USD', small: null });
    expect(pnlParts(50, money, 'percent')).toEqual({ main: '+2.50%', small: null });
  });

  it('shows only the amount without an account or a balance', () => {
    expect(pnlParts(50, null, 'percent')).toEqual({ main: '+50.00 USD', small: null });
    expect(pnlParts(50, { ...money, balance: 0 }, 'percentFirst')).toEqual({
      main: '+50.00 USD',
      small: null,
    });
  });
});
