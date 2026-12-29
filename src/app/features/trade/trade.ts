import { DatePipe, DecimalPipe, NgTemplateOutlet, PercentPipe } from '@angular/common';
import { PushPrompt } from '../notifications/push-prompt';
import { SheetDrag } from '../../shared/sheet-drag/sheet-drag';
import { TabSlider } from '../../shared/tab-slider/tab-slider';
import { FeatureFlags } from '../../core/features/feature-flags.service';
import { TimeframeMenu } from '../../shared/timeframe-menu/timeframe-menu';
import { Icon } from '../../shared/icon/icon';
import { InfoTip } from '../../shared/info-tip/info-tip';
import { Snackbar } from '../../shared/snackbar/snackbar';
import { PAGE_SIZES, Pager, storedPageSize } from '../../shared/pager/pager';
import { pageCount, pageOf } from '../../shared/pager/cursor-pages';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../../core/i18n/i18n.service';
import { SeasonPill } from '../../shared/season/season-decor';
import { SeasonService } from '../../core/season/season.service';
import { AuthService } from '../../core/auth/auth.service';
import { AWAY_POLL_MS, OpenSymbol, TradeKeeper } from '../../core/trade-keeper/trade-keeper';
import {
  ALERT_LABEL_MAX,
  ALERT_TTL_DAYS,
  MAX_ACTIVE_ALERTS,
  PriceAlert,
  alertDirection,
  newAlertPrice,
} from '../../core/models/price-alert';
import { PriceAlertsService } from './price-alerts.service';
import {
  MAX_TP_PARTS,
  TRADE_HISTORY_DAYS,
  TRADE_PERIODS,
  TradeAccount,
  TradeAccountState,
  TradeBar,
  TradeClosedTrade,
  TradeHistoryDays,
  TradeOrderKind,
  TradeOrderPart,
  TradePendingOrder,
  TradePeriod,
  TradePosition,
  TradeQuote,
  TradeSide,
  TradeSymbol,
  TradeSymbolItem,
  isBrokerDown,
} from '../../core/models/broker-trading';
import type { OrderType, PracticeTrade, TradeSide as ChartSide } from '../../core/models/practice';
import { ConfirmDialog } from '../../shared/confirm-dialog/confirm-dialog';
import { ChartSettingsService } from '../practice/chart-settings.service';
import { NewsService } from '../practice/news.service';
import {
  AlertMove,
  AlertRequest,
  ChartAlert,
  ChartMoney,
  Drawing,
  LevelRemove,
  LevelsMove,
  LevelMove,
  OrderAt,
  OrderDraft,
  ReplayChart,
} from '../practice/replay-chart';
import {
  bookRows,
  chartTrades,
  defaultShares,
  partsProblem,
  siblings,
  splitVolume,
  spreadTargets,
  lotStep,
  lotsToVolume,
  orderKey,
  pipSize,
  positionKey,
  RISK_SHARES,
  riskLots,
  riskStop,
  ticketProblem,
  chartTradeProblem,
  positionProblem,
  units,
  volumeToLots,
  barsToSync,
  mergeBars,
  syncShortfall,
  newerQuote,
  withQuote,
  barCloseTime,
  historyFees,
} from './trade-logic';
import { ServerClock } from '../practice/server-clock';
import { MarketDot } from './symbols/market-dot';
import { seenText, statusAt } from './symbols/market-day';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import { TradeSnapshot, seriesKey, withSeries } from './trade-snapshot';
import { TradeSnapshotService } from './trade-snapshot.service';
import { SymbolPicker } from './symbols/symbol-picker';
import { TradeSettingsService } from './symbols/trade-settings.service';
import { ChartDrawingsService } from './chart-drawings.service';
import { TRADE_CALLBACK_PATH, TradeService, tradeErrorCode } from './trade.service';
import { LiveStream, STREAM_SECONDS } from './live-stream.service';
import { TradeShareDialog } from './trade-share-dialog';
import { TradeShareService } from './trade-share.service';
import { balanceBefore } from './trade-share';
import {
  FINE_BARS_MAX,
  type ProfileBarsLoader,
  barsBetween,
  finerSeconds,
} from '../practice/volume-profile';

/** How often the open page asks for prices, positions and orders. */
export const POLL_MS = 2000;
/** How long after a new bar starts cTrader is asked for the bar just closed. */
export const SYNC_DELAY_MS = 2000;
/**
 * How often cTrader is asked for its last two bars, so the forming bar's high and low are the
 * broker's and not only the prices polled each second (Cris, 2026-12-10: "muy importante").
 */
export const BAR_SYNC_MS = 5000;
/** How far back seconds candles are read from the stream server (its most is 120 minutes). */
export const LIVE_HISTORY_MINUTES = 60;
/** The most bars the chart keeps when scrolling back (10 requests of 500). */
const MAX_HISTORY = 5000;
/** The timeframes a volume profile's lower bars are read in (cTrader's, up to 4 hours). */
const PROFILE_PERIODS = TRADE_PERIODS.filter((p) => p.seconds <= 14_400);
/** Wait before reading again (history, a symbol) after the server's read limit (10 s window). */
const READ_RETRY_MS = 3_000;
/**
 * Reads again while the server refuses only for its read limit (TOO_FAST): up to `tries` reads,
 * READ_RETRY_MS apart, while `still()` holds (the user hasn't moved on).
 */
async function readPastLimit<T>(
  read: () => Promise<T>,
  still: () => boolean,
  tries = 4,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (tradeErrorCode(error) !== 'TOO_FAST' || attempt >= tries || !still()) throw error;
      await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
      if (!still()) throw error;
    }
  }
}
/** Closed trades per page of the history tab until the user picks another size (Cris, 2026-12-12). */
export const HISTORY_PAGE_SIZE = 20;
/** The price alone is asked for every second (the server answers it from memory). */
export const QUOTE_MS = 1000;
const ACCOUNT_KEY = 'indab.trade.account';
const RISK_MODE_KEY = 'indab.trade.riskMode';
/** One-click trading on (Cris, 2026-12-16, asked by a user as in TradingView), in this browser. */
const ONE_CLICK_KEY = 'indab.trade.oneClick';
/** The order panel folded on a computer (Alejandro Peredo via Cris, 2026-12-16), in this browser. */
const TICKET_COLLAPSED_KEY = 'indab.trade.ticketCollapsed';
type RiskMode = 'lots' | 'stop';
/**
 * A placed position or pending order being edited in the ticket (Cris, 2026-12-16: tap its size
 * on the chart). `price` is the pending order's; a position keeps its entry.
 */
interface TicketEdit {
  key: string;
  price: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  /** A pending order's size (cTrader's volume) as typed; null for a position, whose size stays. */
  volume: number | null;
}
/** Where a level's P/L is measured from: the entry, the side and the size. */
interface LevelBase {
  entry: number | null;
  side: TradeSide;
  volume: number;
}
const SYMBOL_KEY = 'indab.trade.symbol';
/** How often, at most, the last screen is written to this browser while the page polls. */
export const SNAPSHOT_MS = 10_000;
/** Symbols the team trades most, offered first (Cris: gold, USD/JPY, NASDAQ). */
const FAVORITES = ['XAUUSD', 'USDJPY', 'NAS100', 'US100', 'USTEC'];

type Phase = 'loading' | 'connect' | 'ready' | 'failed';
type Level = 'stopLoss' | 'takeProfit';

/** One take profit of an order split in parts: its price and the share (%) it closes. */
interface TpRow {
  price: number | null;
  share: number;
}

/** Which TP of the order being set up a chart target is (0 for `draft`, 1 for `draft#2`…). */
function draftPart(target: string): number | null {
  if (target === 'draft') return 0;
  const match = /^draft#([2-4])$/.exec(target);
  return match ? Number(match[1]) - 1 : null;
}

/** Some parts of an order with partial take profits opened and a later one did not. */
class PartialOrderError extends Error {}
/** SL/TP (and a pending order's price) sent to cTrader, drawn until it answers. */
interface SentLevels {
  price?: number;
  volume?: number;
  stopLoss: number | null;
  takeProfit: number | null;
}

/**
 * "Operar" (/academy/trade, Cris 2026-12-09): the user trades their own cTrader account from
 * INDAB, on the practice chart (drawings, indicators, draggable SL/TP lines) with an order
 * ticket and their positions and orders. Everything goes through the trading Cloud Functions;
 * prices and positions refresh every couple of seconds while the page is visible. Demo accounts
 * and live accounts for everyone with the tool (Cris, 2026-12-15; live was admins only at first).
 */
@Component({
  selector: 'app-trade',
  imports: [SeasonPill, 
    PushPrompt,
    TabSlider,
    Icon,
    InfoTip,
    Pager,
    TimeframeMenu,
    SheetDrag,
    DatePipe,
    DecimalPipe,
    Snackbar,
    NgTemplateOutlet,
    PercentPipe,
    RouterLink,
    ReplayChart,
    ConfirmDialog,
    SymbolPicker,
    MarketDot,
    TradeShareDialog,
  ],
  providers: [LiveStream],
  host: {
    '(window:pagehide)': 'keepDrawings()',
    '(document:visibilitychange)': 'onVisibility()',
  },
  templateUrl: './trade.html',
  styleUrls: [
    './trade.scss',
    './trade-ai.scss',
    './trade-book.scss',
    './trade-edit.scss',
    './trade-links.scss',
    './trade-panel.scss',
    './trade-parts.scss',
    './trade-history.scss',
    '../practice/trading-panel.scss',
    '../practice/trading-account.scss',
  ],
})
export class Trade {
  protected readonly i18n = inject(I18n);
  protected readonly season = inject(SeasonService);
  /** "Preguntar a la IA" can be kept for the team while in development (`chartAi` flag). */
  protected readonly flags = inject(FeatureFlags);
  protected readonly chartSettings = inject(ChartSettingsService);
  protected readonly settings = inject(TradeSettingsService);
  private readonly trade = inject(TradeService);
  /** Real-time prices and seconds candles from INDAB's stream server (feature flag `liveCandles`). */
  protected readonly stream = inject(LiveStream);
  private readonly drawingStore = inject(ChartDrawingsService);
  private readonly snapshots = inject(TradeSnapshotService);
  /** Keeps this page alive while the user looks at another one (Fondeos), see `TradeKeeper`. */
  private readonly keeper = inject(TradeKeeper);
  private readonly auth = inject(AuthService);
  /** The "Fondeos" button next to the account, for who has that tool (Cris, 2026-12-16). */
  protected readonly fundingShown = computed(
    () => this.auth.hasFunding() && this.flags.shown('funding'),
  );
  /** The last account read while kept off screen (positions open: every AWAY_POLL_MS). */
  private awayPolled = 0;
  /** The last screen kept in this browser (read once; replaced on every write). */
  private snapshot: TradeSnapshot | null = this.snapshots.read();
  private snapshotWritten = 0;
  /**
   * The drawings on the chart: the symbol's, kept per user and symbol so they are there again
   * on coming back (Cris, 2026-12-11).
   */
  protected readonly drawings = signal<Drawing[]>([]);
  /** The symbol whose drawings are on the chart (none while they load). */
  private drawingsOf = '';
  /** The saved timeframe was put on the chart (once per visit; a later pick wins). */
  private periodRestored = false;
  private readonly confirm = viewChild.required(ConfirmDialog);
  private readonly shareDialog = viewChild.required(TradeShareDialog);
  private readonly shares = inject(TradeShareService);
  private readonly ticket = viewChild<ElementRef<HTMLElement>>('ticket');
  /** The chart, whose "Preguntar a la IA" card shows in the ticket's AI tab. */
  protected readonly chart = viewChild<ReplayChart>('chartRef');
  private readonly workspace = viewChild<ElementRef<HTMLElement>>('workspace');
  /**
   * What the order ticket shows: the order, or the AI tab with the chart's AI card, so the card
   * never covers the chart and the drawings it suggests (Cris, 2026-12-12).
   */
  protected readonly ticketTab = signal<'order' | 'ai'>('order');
  /** The AI is in use: its range being picked on the chart, or its card open. */
  private readonly aiActive = computed(() => {
    const chart = this.chart();
    return !!chart && (chart.aiOpen() || chart.aiPicking());
  });

  /** A phone's full screen shows the order ticket as a sheet from the bottom, when asked. */
  protected readonly sheet = signal(false);
  /**
   * On a computer the order panel can fold into a thin strip at the chart's right, so the chart
   * takes the width. Only the toolbar button and the strip keep the choice; the panel opening by
   * itself (an edit, the chart's "+", the AI) does not. Phones and tablets ignore it (CSS).
   */
  protected readonly ticketCollapsed = signal(
    globalThis.localStorage?.getItem(TICKET_COLLAPSED_KEY) === '1',
  );
  /** The chart is in full screen: the account and symbol move into its toolbar. */
  protected readonly full = signal(false);
  protected readonly periods = TRADE_PERIODS;
  /** The timeframes as the dropdown takes them. */
  protected readonly periodOptions = computed(() => {
    const t = this.i18n.messages().trade;
    return [
      // Seconds candles only while the stream server is live (flag `liveCandles`, Cris 2026-12-29).
      ...(this.streaming()
        ? STREAM_SECONDS.map((n) => ({
            value: `S${n}`,
            label: `${n}s`,
            group: t.timeframeGroups.seconds,
          }))
        : []),
      ...TRADE_PERIODS.map((p) => ({
        value: p.period as string,
        label: p.period === 'ALL' ? t.allTime : p.label,
        group: t.timeframeGroups[p.group],
      })),
    ];
  });
  protected readonly kinds: readonly TradeOrderKind[] = ['market', 'limit', 'stop'];
  protected readonly riskShares = RISK_SHARES;
  protected readonly riskModes: readonly RiskMode[] = ['lots', 'stop'];
  // Take profit first, as in the practice panel and TradingView.
  protected readonly levels: readonly Level[] = ['takeProfit', 'stopLoss'];

  protected readonly phase = signal<Phase>('loading');
  protected readonly consent = signal(false);
  protected readonly connecting = signal(false);
  protected readonly accounts = signal<TradeAccount[]>([]);
  protected readonly accountId = signal<number | null>(null);
  protected readonly symbols = signal<TradeSymbolItem[]>([]);
  protected readonly symbol = signal<TradeSymbol | null>(null);
  /** Details of every symbol the account has positions or orders in, for their lots. */
  private readonly known = signal<ReadonlyMap<number, TradeSymbol>>(new Map());
  private readonly asked = new Set<string>();
  protected readonly period = signal<TradePeriod>('M15');
  /**
   * A seconds timeframe (1, 5, 15, 30) built by the stream server, in place of `period` while it is
   * set; only offered while the stream is live (Cris, 2026-12-28). Never saved as the user's
   * timeframe: the next visit opens on `period`.
   */
  protected readonly liveSeconds = signal<number | null>(null);
  /** The timeframe on screen as the menu and the bar keys name it ("S5" for seconds). */
  protected readonly timeframe = computed(() => {
    const live = this.liveSeconds();
    return live ? `S${live}` : this.period();
  });
  /** The stream is connected: prices come from it, not from the trade function. */
  protected readonly streaming = computed(() => this.stream.status() === 'live');
  private readonly rawBars = signal<TradeBar[]>([]);
  protected readonly loadingBars = signal(false);
  protected readonly state = signal<TradeAccountState | null>(null);
  /** Failed refreshes in a row; a few mean the connection is down. */
  protected readonly misses = signal(0);
  /** cTrader or the broker is down (often a scheduled maintenance): the page says so. */
  protected readonly outage = signal(false);
  /**
   * cTrader couldn't be reached when the page opened, so it shows the last screen kept in this
   * browser: when that was read (ms), or null when the page shows live data.
   */
  protected readonly stale = signal<number | null>(null);
  /** When the account was last read from cTrader (ms). */
  private readonly lastSeen = signal<number | null>(null);
  private reconnecting = false;
  /**
   * Nothing reaches cTrader now: the chart, positions and orders stay on screen as last seen,
   * and everything that trades is disabled (Cris, 2026-12-12).
   */
  protected readonly offline = computed(
    () => this.stale() !== null || this.outage() || this.misses() >= 3,
  );
  /** When what is on screen was read, while offline; null while live. */
  protected readonly seenAt = computed(() =>
    this.offline() ? (this.stale() ?? this.lastSeen()) : null,
  );
  private readonly zones = inject(TimeZoneService);
  /** "15:40": when what is on screen was read, in the user's zone. */
  protected readonly seenTime = computed(() => {
    const at = this.seenAt();
    return at === null ? '' : seenText(at, this.now(), this.i18n.language(), this.zones.zone());
  });
  protected readonly tab = signal<'positions' | 'orders' | 'history' | 'alerts'>('positions');
  private readonly priceAlerts = inject(PriceAlertsService);
  /** The user's price alerts (Cris, 2026-12-15), live; the server marks them triggered. */
  protected readonly alerts = signal<PriceAlert[]>([]);
  protected readonly activeAlerts = computed(() =>
    this.alerts().filter((a) => a.status === 'active'),
  );
  /** The alerts waiting on the symbol on screen, drawn as dotted lines on the chart. */
  protected readonly chartAlerts = computed<ChartAlert[]>(() => {
    const name = this.symbol()?.name;
    return this.activeAlerts()
      .filter((a) => a.symbolName === name)
      .map((a) => ({ id: a.id, price: a.price, label: a.label }));
  });
  protected readonly alertLabelMax = ALERT_LABEL_MAX;
  protected readonly alertHint = (t: { hint: (n: number, days: number) => string }) =>
    t.hint(MAX_ACTIVE_ALERTS, ALERT_TTL_DAYS);
  protected readonly alertSaving = signal(false);
  /** Closed trades of the history tab (null until read), and how far back it looks. */
  protected readonly history = signal<TradeClosedTrade[] | null>(null);
  protected readonly historyDays = signal<TradeHistoryDays>(7);
  protected readonly historyOptions = TRADE_HISTORY_DAYS;
  protected readonly historyLoading = signal(false);
  protected readonly historyFailed = signal(false);
  /** Zero-based page of the history table; the chart still gets every closed trade. */
  protected readonly historyPage = signal(0);
  protected readonly historySizes = PAGE_SIZES;
  protected readonly historySize = storedPageSize('indab.trade.historyPageSize', HISTORY_PAGE_SIZE);
  private historyRequest = 0;
  /** Only the latest symbol asked for goes on the chart (a retry may finish after a newer one). */
  private symbolRequest = 0;
  /** The history read running now, and whether another was asked for meanwhile. */
  private historyRead: Promise<void> | null = null;
  private historyAgain = false;
  protected readonly historyPages = computed(() =>
    pageCount((this.history() ?? []).length, this.historySize()),
  );
  protected readonly historyRows = computed(() =>
    pageOf(
      this.history() ?? [],
      Math.min(this.historyPage(), this.historyPages() - 1),
      this.historySize(),
    ),
  );
  protected readonly historyPnl = computed(() =>
    (this.history() ?? []).reduce((sum, trade) => sum + trade.pnl, 0),
  );
  /** What cTrader's broker charged in the period: commission plus swap (Cris, 2026-12-22). */
  protected readonly historyCharges = computed(() => historyFees(this.history() ?? []));

  // The order ticket.
  protected readonly side = signal<TradeSide>('buy');
  protected readonly kind = signal<TradeOrderKind>('market');
  protected readonly lots = signal(0.01);
  protected readonly price = signal<number | null>(null);
  protected readonly stopLoss = signal<number | null>(null);
  protected readonly takeProfit = signal<number | null>(null);
  /**
   * Partial take profits (Cris, 2026-12-21): with 2 to 4, the order goes to cTrader as one part
   * per TP, each closing its share (`share`, percent) at its own price. With 1, `takeProfit` is
   * the order's only TP; with more, `tpParts` holds them all (the first mirrors `takeProfit`).
   */
  protected readonly tpCount = signal(1);
  protected readonly tpParts = signal<readonly TpRow[]>([]);
  protected readonly tpCounts = [1, 2, 3, 4] as const;
  /** The order's volume split by the TP shares, nearest TP first; null when it can't be. */
  protected readonly partVolumes = computed(() => {
    const s = this.symbol();
    if (this.tpCount() < 2 || !s) return null;
    return splitVolume(
      this.volume(),
      this.tpParts().map((p) => p.share),
      s,
    );
  });
  protected readonly partShareTotal = computed(() =>
    this.tpParts().reduce((sum, p) => sum + p.share, 0),
  );
  /** The ticket's order shows on the chart while the user works on it. */
  protected readonly drafting = signal(false);
  /**
   * The position or order being edited in the ticket, opened by clicking its size on the chart
   * (Cris, 2026-12-16, as in TradingView). It changes what cTrader lets change: a position's SL
   * and TP, a pending order's price, SL, TP and size (Cris, 2026-12-20). The ticket's own order
   * waits meanwhile.
   */
  protected readonly editing = signal<TicketEdit | null>(null);
  protected readonly editPosition = computed(() => {
    const key = this.editing()?.key;
    return key ? (this.positions().find((p) => positionKey(p.id) === key) ?? null) : null;
  });
  protected readonly editOrder = computed(() => {
    const key = this.editing()?.key;
    return key ? (this.orders().find((o) => orderKey(o.id) === key) ?? null) : null;
  });
  /** The position or order being edited, as cTrader has it now. */
  protected readonly editTarget = computed(() => this.editPosition() ?? this.editOrder());
  /** Where the edited trade's levels are measured from. */
  protected readonly editBase = computed<LevelBase | null>(() => {
    const target = this.editTarget();
    const edit = this.editing();
    if (!target || !edit) return null;
    const entry = this.editPosition()?.entry ?? edit.price;
    return { entry, side: target.side, volume: edit.volume ?? target.volume };
  });
  /** The lots of the order being edited, as typed (rounded to the symbol's steps). */
  protected readonly editLots = computed(() => {
    const volume = this.editing()?.volume;
    const s = this.symbol();
    return volume != null && s ? volumeToLots(volume, s) : null;
  });
  /** Why the edit can't be saved at the live price, as for a line moved on the chart. */
  protected readonly editProblem = computed(() => {
    const edit = this.editing();
    const quote = this.quote();
    const position = this.editPosition();
    if (edit && position) return positionProblem({ side: position.side, ...edit }, quote);
    const order = this.editOrder();
    if (!edit || !order) return null;
    return ticketProblem({ side: order.side, kind: order.kind, ...edit }, quote);
  });
  protected readonly editProblemText = computed(() => {
    const p = this.editProblem();
    return p ? this.i18n.messages().trade.problems[p] : null;
  });
  /** Something in the form differs from the trade as cTrader has it. */
  protected readonly editChanged = computed(() => {
    const edit = this.editing();
    const target = this.editTarget();
    if (!edit || !target) return false;
    const order = this.editOrder();
    return (
      edit.stopLoss !== target.stopLoss ||
      edit.takeProfit !== target.takeProfit ||
      (!!order && edit.price !== order.price) ||
      (!!order && edit.volume != null && edit.volume !== order.volume)
    );
  });
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected readonly account = computed(
    () => this.accounts().find((a) => a.ctidTraderAccountId === this.accountId()) ?? null,
  );
  protected readonly canTrade = computed(() => this.account()?.tradable === true);
  /** The price of the symbol on screen (one of the symbol just left is not drawn on its bars). */
  protected readonly quote = computed(() => {
    const quote = this.state()?.quote ?? null;
    const symbol = this.symbol()?.id;
    return quote && (quote.symbolId == null || quote.symbolId === symbol) ? quote : null;
  });
  protected readonly seconds = computed(
    () =>
      this.liveSeconds() ?? TRADE_PERIODS.find((p) => p.period === this.period())?.seconds ?? 60,
  );
  protected readonly bars = computed(() => withQuote(this.rawBars(), this.quote(), this.seconds()));
  /** The symbol on screen, by id: the same symbol read again is no change. */
  private readonly symbolId = computed(() => this.symbol()?.id ?? null);
  /**
   * Reads a fixed range volume profile's bars in a lower timeframe from cTrader (Cris,
   * 2026-12-16: more precision, as TradingView does), so its volume spreads over the prices it
   * traded at and not one chart bar's whole range. One read per range, of at most 500 bars.
   */
  protected readonly profileBars = computed<ProfileBarsLoader | null>(() => {
    const account = this.accountId();
    const symbol = this.symbolId();
    if (account == null || symbol == null) return null;
    return async (from, to, barSeconds) => {
      const seconds = finerSeconds(
        to - from,
        barSeconds,
        PROFILE_PERIODS.map((p) => p.seconds),
      );
      const period = PROFILE_PERIODS.find((p) => p.seconds === seconds)?.period;
      if (seconds == null || !period) return null;
      const count = Math.min(FINE_BARS_MAX, Math.ceil((to - from) / seconds) + 1);
      const bars = await this.trade.bars(account, symbol, period, count, to * 1000);
      return barsBetween(bars, from, to);
    };
  });
  private readonly clock = inject(ServerClock);
  /** UTC by a server's clock less this device's (ms), so a phone set off still counts right. */
  private readonly clockOffset = signal(0);
  /**
   * When the forming bar closes, on the browser's clock (ms), for the countdown beside the price
   * (Cris, 2026-12-16); none without a live price.
   */
  protected readonly barCloseAt = computed(() => {
    const last = this.bars().at(-1);
    if (!last || !this.quote() || this.offline()) return null;
    return barCloseTime(last.time, this.seconds()) * 1000 - this.clockOffset();
  });
  protected readonly digits = computed(() => this.symbol()?.digits ?? 2);
  protected readonly priceFormat = computed(() => `1.${this.digits()}-${this.digits()}`);
  protected readonly step = computed(() => {
    const s = this.symbol();
    return s ? lotStep(s) : 0.01;
  });
  protected readonly volume = computed(() => {
    const s = this.symbol();
    return s ? lotsToVolume(this.lots(), s) : 0;
  });
  protected readonly positions = computed(() => this.state()?.positions ?? []);
  protected readonly orders = computed(() => this.state()?.orders ?? []);
  protected readonly openPnl = computed(() => this.positions().reduce((sum, p) => sum + p.pnl, 0));
  /** The market status of the symbol on screen (null until the first poll). */
  protected readonly market = computed(() => {
    const s = this.state();
    return s ? (s.market ?? null) : null;
  });
  /** Updated by each poll, so the market dot's "opens in…" stays fresh. */
  protected readonly now = signal(Date.now());
  /**
   * The status the dot shows: cTrader's, or offline the one its sessions give for the time now,
   * so it keeps counting down to the next open.
   */
  protected readonly shownMarket = computed(() =>
    this.offline() ? statusAt(this.market(), this.now()) : this.market(),
  );
  /** INDAB's own economic news around the bars: always on in Operar (Cris, 2026-12-10). */
  protected readonly news = inject(NewsService).feed(() => this.bars());
  protected readonly symbolNames = computed(
    () => new Map(this.symbols().map((s) => [s.id, s.name])),
  );
  protected readonly sortedSymbols = computed(() => {
    const rank = (name: string) => {
      const i = FAVORITES.indexOf(name.replace(/[^A-Z0-9]/gi, '').toUpperCase());
      return i < 0 ? FAVORITES.length : i;
    };
    return [...this.symbols()].sort(
      (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name),
    );
  });
  protected readonly chartTrades = computed(() => {
    const s = this.symbol();
    if (!s) return [];
    const trades = chartTrades(
      this.positions(),
      this.orders(),
      s.id,
      this.seconds(),
      this.history() ?? [],
    );
    const sending = this.sendingLevels();
    const edit = this.editing();
    if (!sending.size && !edit) return trades;
    // A moved line stays where it was dropped while cTrader saves it, queued ones too. The
    // position or order being edited in the ticket shows its levels as typed.
    return trades.map((t) => {
      const levels = sending.get(t.id) ?? (edit?.key === t.id ? edit : undefined);
      if (!levels) return t;
      return {
        ...t,
        stopLoss: levels.stopLoss,
        takeProfit: levels.takeProfit,
        ...(levels.price != null ? { orderPrice: levels.price, entryPrice: levels.price } : {}),
        ...(levels.volume != null ? { quantity: units(levels.volume) } : {}),
      };
    });
  });
  /** Levels sent to cTrader and not saved yet, by chart trade key. */
  private readonly sendingLevels = signal<ReadonlyMap<string, SentLevels>>(new Map());
  /** Trading actions wait here for the one before them (Cris chose a queue, 2026-12-11). */
  private queue: Promise<void> = Promise.resolve();
  private waiting = 0;
  /**
   * Why a position or order with lines moved on the chart cannot be saved at the live price
   * (shown on its label, ✓ disabled, as TradingView does); null when it can.
   */
  protected readonly checkTrade = computed(() => {
    const quote = this.quote();
    const problems = this.i18n.messages().trade.problems;
    return (trade: PracticeTrade): string | null => {
      const problem = chartTradeProblem(trade, quote);
      return problem ? problems[problem] : null;
    };
  });
  /** The lots tip, with the symbol's lot size and minimum (they used to take two lines). */
  protected readonly lotsTip = computed(() => {
    const tips = this.i18n.messages().tradingTips;
    const s = this.symbol();
    const info = s
      ? ' ' + this.i18n.messages().trade.lotInfo(s.lotSize / 100, this.step()) + '.'
      : '';
    return `${tips.lots} ${tips.margin}${info}`;
  });
  protected readonly problem = computed(() => {
    const order = {
      side: this.side(),
      kind: this.kind(),
      price: this.price(),
      stopLoss: this.stopLoss(),
    };
    const s = this.symbol();
    if (this.tpCount() > 1 && s) {
      const parts = this.tpParts().map((p) => ({ takeProfit: p.price, share: p.share }));
      return (
        ticketProblem({ ...order, takeProfit: null }, this.quote()) ??
        partsProblem({ ...order, volume: this.volume() }, parts, s, this.quote())
      );
    }
    return ticketProblem({ ...order, takeProfit: this.takeProfit() }, this.quote());
  });
  protected readonly problemText = computed(() => {
    const p = this.problem();
    return p ? this.i18n.messages().trade.problems[p] : null;
  });
  protected readonly draft = computed<OrderDraft | null>(() => {
    if (!this.drafting() || !this.symbol() || !this.canTrade() || this.offline()) return null;
    // The AI tab keeps the chart clear: no order on it while the user reads or asks the AI
    // (Cris, 2026-12-15). Back on the order tab, a draft in progress shows again.
    if (this.ticketTab() === 'ai') return null;
    // Editing a placed position or order: only its lines, not the ticket's order too.
    if (this.editing()) return null;
    return {
      side: this.side() === 'buy' ? 'long' : 'short',
      orderType: this.kind(),
      price: this.kind() === 'market' ? null : this.price(),
      stopLoss: this.stopLoss(),
      takeProfit: this.tpCount() > 1 ? (this.tpParts()[0]?.price ?? null) : this.takeProfit(),
      quantity: units(this.volume()),
      error: this.problemText(),
      ...(this.tpCount() > 1 ? { parts: this.draftParts() } : {}),
    };
  });
  /** The TP lines of the order being set up in parts, each with its size. */
  private draftParts(): NonNullable<OrderDraft['parts']> {
    const volumes = this.partVolumes();
    const volume = this.volume();
    return this.tpParts().map((p, i) => ({
      takeProfit: p.price,
      quantity: units(volumes?.[i] ?? (volume * p.share) / 100),
    }));
  }

  /** Picks how many take profits the order has; 2 to 4 spread them from the entry out. */
  protected setTpCount(count: number): void {
    const n = Math.min(Math.max(Math.round(count), 1), MAX_TP_PARTS);
    const now = this.tpCount();
    if (n === now) return;
    this.drafting.set(true);
    const rows = this.tpParts();
    if (n === 1) {
      this.takeProfit.set(rows.at(-1)?.price ?? this.takeProfit());
      this.tpParts.set([]);
      this.tpCount.set(1);
      return;
    }
    const entry = this.entry();
    // The farthest TP so far stays the last one; without any, the default distance per TP.
    const last =
      (now > 1 ? rows.at(-1)?.price : this.takeProfit()) ??
      (entry == null ? null : entry + (this.side() === 'buy' ? 1 : -1) * this.distance() * n);
    const digits = this.symbol()?.digits ?? 2;
    const prices =
      entry == null || last == null
        ? Array.from({ length: n }, () => null)
        : spreadTargets(entry, last, n, digits);
    const shares = defaultShares(n);
    this.tpParts.set(prices.map((price, i) => ({ price, share: shares[i] })));
    this.tpCount.set(n);
  }

  protected setPartPrice(index: number, price: number | null): void {
    this.drafting.set(true);
    this.tpParts.update((rows) => rows.map((r, i) => (i === index ? { ...r, price } : r)));
  }

  protected setPartShare(index: number, value: number | null): void {
    const share = value == null ? 0 : Math.round(value * 100) / 100;
    this.tpParts.update((rows) => rows.map((r, i) => (i === index ? { ...r, share } : r)));
  }

  /** Equal shares again, the rest on the last TP. */
  protected evenShares(): void {
    const shares = defaultShares(this.tpCount());
    this.tpParts.update((rows) => rows.map((r, i) => ({ ...r, share: shares[i] })));
  }

  /** Lots of each part, for the rows of the ticket (a dash when the split doesn't work). */
  protected partLots(index: number): number | null {
    const s = this.symbol();
    const volume = this.partVolumes()?.[index];
    return s && volume != null ? volumeToLots(volume, s) : null;
  }

  /** A TP of the parts taken off the chart: the others keep their shares in equal parts. */
  private removePart(index: number): void {
    const rows = this.tpParts().filter((_, i) => i !== index);
    if (rows.length < 2) {
      this.takeProfit.set(rows[0]?.price ?? null);
      this.tpParts.set([]);
      this.tpCount.set(1);
      return;
    }
    const shares = defaultShares(rows.length);
    this.tpParts.set(rows.map((r, i) => ({ ...r, share: shares[i] })));
    this.tpCount.set(rows.length);
  }

  /** The positions and orders lists, the parts of an order with partial TPs as one row. */
  protected readonly positionRows = computed(() => bookRows(this.positions()));
  protected readonly orderRows = computed(() => bookRows(this.orders()));
  /** Rows of partial TPs opened to show their parts. */
  protected readonly openRows = signal<ReadonlySet<string>>(new Set());
  protected toggleRow(key: string): void {
    this.openRows.update((keys) => {
      const next = new Set(keys);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  /** The TP column of a row: its price, or each part's. */
  protected rowTargets(parts: readonly { takeProfit: number | null }[]): (number | null)[] {
    return parts.map((p) => p.takeProfit);
  }
  /** Whether the order being edited is one part of partial take profits. */
  protected readonly editGrouped = computed(() => !!this.editTarget()?.group);
  /** The account's currency, as cTrader names it (blank until known). */
  protected readonly currency = computed(() => this.state()?.currency ?? '');
  /** Account currency per unit of the symbol's quote currency; null when unknown. */
  protected readonly rate = computed(() => this.state()?.symbolMoney?.quoteRate ?? null);
  /** What the chart needs to show P/L in money and as a share of the balance. */
  protected readonly chartMoney = computed<ChartMoney | null>(() => {
    const s = this.state();
    const rate = this.rate();
    return s && rate ? { balance: s.balance, rate, currency: this.currency() || 'USD' } : null;
  });
  /** Units in one lot of the symbol on screen, for lot labels on the chart. */
  protected readonly lotUnits = computed(() => units(this.symbol()?.lotSize ?? 10_000));
  protected readonly usedMargin = computed(() => this.state()?.usedMargin ?? 0);
  protected readonly freeMargin = computed(() => {
    const s = this.state();
    return s ? Math.round((s.equity - this.usedMargin()) * 100) / 100 : 0;
  });
  /** Equity over used margin; null with nothing open. */
  protected readonly marginLevel = computed(() => {
    const s = this.state();
    return s && this.usedMargin() > 0 ? s.equity / this.usedMargin() : null;
  });
  /** Margin the ticket's order would hold (cTrader's expected margin); null when unknown. */
  protected readonly margin = computed(() => {
    const perLot = this.state()?.symbolMoney?.marginPerLot;
    const s = this.symbol();
    if (!perLot || !s) return null;
    return Math.round(perLot[this.side()] * volumeToLots(this.volume(), s) * 100) / 100;
  });
  /** Money a one-pip move makes or loses at the ticket's size. */
  protected readonly pipValue = computed(() => {
    const s = this.symbol();
    const rate = this.rate();
    return s && rate ? pipSize(s) * units(this.volume()) * rate : null;
  });
  protected readonly pipLabel = computed(() => {
    const s = this.symbol();
    return s ? pipSize(s).toFixed(s.pipPosition) : '';
  });
  /** Lots for each risk shortcut, or null while there is no stop loss to measure the risk to. */
  /**
   * What the risk buttons change (Cris, 2026-12-10, both with a selector): the lots, keeping the
   * stop loss, or the stop loss, keeping the lots. Remembered in this browser.
   */
  protected readonly riskMode = signal<RiskMode>(
    (globalThis.localStorage?.getItem(RISK_MODE_KEY) as RiskMode | null) === 'stop'
      ? 'stop'
      : 'lots',
  );
  protected readonly riskOptions = computed(() => {
    const s = this.symbol();
    const balance = this.state()?.balance ?? 0;
    const entry = this.entry();
    return this.riskShares.map((share) => {
      if (!s) return { share, lots: null, stop: null };
      if (this.riskMode() === 'stop') {
        const stop = riskStop(share, balance, entry, this.side(), this.volume(), this.rate(), s);
        return { share, lots: null, stop };
      }
      return {
        share,
        lots: riskLots(share, balance, entry, this.stopLoss(), this.rate(), s),
        stop: null,
      };
    });
  });

  /**
   * One-click trading (Cris, 2026-12-16, as in TradingView): the Sell/Buy buttons and their lots
   * show over the chart only while it is on, and then send the market order without the
   * confirmation, as does the Buy/Sell button on the line of an order set up on the chart (Cris,
   * 2026-12-16); lines moved on the chart are saved when dropped, without their ✓. Off until the
   * user turns it on in this browser; turning it on asks once. The ticket's button and closing a
   * position still ask.
   */
  protected readonly oneClick = signal(globalThis.localStorage?.getItem(ONE_CLICK_KEY) === '1');

  protected async setOneClick(input: HTMLInputElement): Promise<void> {
    const on = input.checked;
    if (on) {
      const t = this.i18n.messages().trade.oneClick;
      const ok = await this.confirm().ask({
        title: t.confirm.title,
        message: t.confirm.message,
        confirm: t.confirm.confirm,
        tone: 'danger',
        icon: 'bolt',
      });
      if (!ok) {
        input.checked = false;
        return;
      }
    }
    this.oneClick.set(on);
    if (on) localStorage.setItem(ONE_CLICK_KEY, '1');
    else localStorage.removeItem(ONE_CLICK_KEY);
  }

  protected toggleTicketPanel(): void {
    const collapsed = !this.ticketCollapsed();
    this.ticketCollapsed.set(collapsed);
    if (collapsed) localStorage.setItem(TICKET_COLLAPSED_KEY, '1');
    else localStorage.removeItem(TICKET_COLLAPSED_KEY);
  }

  /** Something needs the ticket in sight: the folded panel opens (without keeping the choice). */
  private showTicket(): void {
    this.sheet.set(true);
    this.ticketCollapsed.set(false);
  }

  protected setRiskMode(mode: RiskMode): void {
    this.riskMode.set(mode);
    localStorage.setItem(RISK_MODE_KEY, mode);
  }

  /** The ticket's order: where its levels' P/L is measured from. */
  private ticketBase(): LevelBase {
    return { entry: this.entry(), side: this.side(), volume: this.volume() };
  }

  /** One TP of partial take profits: its P/L is its own part's. */
  protected partBase(index: number): LevelBase {
    return { ...this.ticketBase(), volume: this.partVolumes()?.[index] ?? 0 };
  }

  /** P/L in the account's currency if the price reached a level. */
  protected levelPnl(level: number, base: LevelBase = this.ticketBase()): number {
    const { entry, side, volume } = base;
    if (entry == null) return 0;
    const sign = side === 'buy' ? 1 : -1;
    const rate = this.rate() ?? 1;
    return Math.round((level - entry) * sign * units(volume) * rate * 100) / 100;
  }

  /** "−1.25% · −125.00 USD": a level's P/L as a share of the balance and in money. */
  protected levelText(level: number, base: LevelBase = this.ticketBase()): string {
    const pnl = this.levelPnl(level, base);
    const money = `${this.signed(pnl)} ${this.currency()}`.trim();
    const balance = this.state()?.balance ?? 0;
    if (!this.rate() || !(balance > 0)) return money;
    const pct = (pnl / balance) * 100;
    return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct).toFixed(2)}% · ${money}`;
  }

  protected useRisk(option: { lots: number | null; stop: number | null }): void {
    if (option.lots != null) {
      this.drafting.set(true);
      this.setLots(option.lots);
    } else if (option.stop != null) {
      this.drafting.set(true);
      this.stopLoss.set(option.stop);
    }
  }

  private timer?: ReturnType<typeof setInterval>;
  private quoteTimer?: ReturnType<typeof setInterval>;
  private polling = false;
  private quoting = false;
  /** Bars belong to this symbol and period; a late answer for another is dropped. */
  private barsFor = '';
  private loadingOlder = false;
  private syncTimer?: ReturnType<typeof setTimeout>;
  private barTimer?: ReturnType<typeof setInterval>;
  private syncing = false;
  /** The newest bar cTrader gave for the bars on screen (`syncedFor`), so a missed sync is read again. */
  private syncedTo: number | null = null;
  private syncedFor = '';
  /** The symbol and period whose history cTrader has no more of. */
  private historyEnd = '';

  constructor() {
    // The ticket follows the AI: its tab when the AI starts (from the chart's button too), the
    // order again when it is closed. In a phone's full screen the ticket is a sheet: it slides up
    // when the card opens, and the user can pull it down to see the chart.
    let wasActive = false;
    let wasOpen = false;
    effect(() => {
      const active = this.aiActive();
      const open = this.chart()?.aiOpen() ?? false;
      untracked(() => {
        if (active && !wasActive) {
          this.ticketTab.set('ai');
          this.ticketCollapsed.set(false);
        } else if (!active && wasActive) this.ticketTab.set('order');
        if (open && !wasOpen && this.full()) this.sheet.set(true);
        wasActive = active;
        wasOpen = open;
      });
    });
    // The edit ends by itself when its position closes or its order fills or goes (cTrader says
    // so on the next read), or when the chart moves to another symbol or account.
    effect(() => {
      const edit = this.editing();
      if (!edit || !this.state()) return;
      const target = this.editTarget();
      if (!target || target.symbolId !== this.symbol()?.id || !this.canTrade()) {
        untracked(() => {
          this.editing.set(null);
          if (!target) this.notice.set(this.i18n.messages().trade.edit.ended);
        });
      }
    });
    // Kept off screen (TradeKeeper): the drawings and the screen are saved, the chart leaves its
    // full screen (it locks the page's scroll) and the polling slows down; back on screen,
    // everything is read again at once and the chart shows the same bars. Told by the keeper
    // during the navigation: an effect here would not run while the page is off screen.
    const stopWatching = this.keeper.watch((away) => (away ? this.onLeave() : this.onBack()));
    // The linked accounts, so the notice can also list the other accounts' positions.
    effect(() => {
      const list = this.accounts().map((a) => ({
        id: a.ctidTraderAccountId,
        label: this.i18n
          .messages()
          .trade.accountLabel(a.brokerName, a.traderLogin ?? a.ctidTraderAccountId, a.isLive),
      }));
      untracked(() => this.keeper.accounts.set(list));
    });
    // The open positions, for the notice that leads back here from other pages.
    effect(() => {
      const positions = this.positions();
      const names = this.symbolNames();
      const known = this.known();
      const pnl = this.openPnl();
      const currency = this.currency();
      const account = this.account();
      const label = account
        ? this.i18n
            .messages()
            .trade.accountLabel(
              account.brokerName,
              account.traderLogin ?? account.ctidTraderAccountId,
              account.isLive,
            )
        : undefined;
      untracked(() => {
        if (!positions.length) {
          this.keeper.open.set(
            account
              ? { symbols: [], count: 0, pnl: 0, currency, accountId: account.ctidTraderAccountId }
              : null,
          );
          return;
        }
        const nameOf = (id: number) => names.get(id) ?? known.get(id)?.name ?? '';
        const bySymbol = new Map<number, OpenSymbol>();
        for (const p of positions) {
          const row = bySymbol.get(p.symbolId) ?? {
            symbolId: p.symbolId,
            name: nameOf(p.symbolId) || `#${p.symbolId}`,
            count: 0,
            pnl: 0,
          };
          row.count++;
          row.pnl = Math.round((row.pnl + p.pnl) * 100) / 100;
          bySymbol.set(p.symbolId, row);
        }
        this.keeper.open.set({
          symbols: [...new Set(positions.map((p) => nameOf(p.symbolId)))].filter(Boolean),
          count: positions.length,
          pnl,
          currency,
          account: label,
          accountId: account?.ctidTraderAccountId,
          bySymbol: [...bySymbol.values()],
        });
      });
    });
    void this.chartSettings.load();
    void this.settings.load();
    void this.init();
    // The bar countdown counts on UTC from a server, not on the phone's clock.
    void this.clock.sync().then(() => this.clockOffset.set(this.clock.now() - Date.now()));
    const stopAlerts = this.priceAlerts.watch(
      (alerts) => this.alerts.set(alerts),
      () => this.alerts.set([]),
    );
    this.timer = setInterval(() => void this.refresh(), POLL_MS);
    this.quoteTimer = setInterval(() => void this.refreshQuote(), QUOTE_MS);
    this.barTimer = setInterval(() => {
      if (document.visibilityState === 'hidden' || this.keeper.away()) return;
      this.syncMissed();
    }, BAR_SYNC_MS);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(this.timer);
      clearInterval(this.quoteTimer);
      clearInterval(this.barTimer);
      clearTimeout(this.syncTimer);
      stopAlerts();
      stopWatching();
      this.keepDrawings();
      this.keeper.open.set(null);
      this.keeper.accounts.set([]);
    });
    // Every price goes into the bars kept (not only into those drawn): a new bar then opens at
    // the last price seen, never at a close left over from an older read (Cris, 2026-12-14: the
    // 01:45 candle opened at 3712.95, the high of the one before, while the price was 3705).
    // When the price starts a new bar, cTrader's own bars replace those drawn a moment later, so
    // closed candles match the broker's (Cris compared them with TradingView, 2026-12-10).
    effect(() => {
      const quote = this.quote();
      const seconds = this.seconds();
      untracked(() => this.applyQuote(quote, seconds));
    });
    this.watchStream();
  }

  /** One price into the bars kept; a new bar asks cTrader for the one just closed. */
  private applyQuote(quote: TradeQuote | null, seconds: number): void {
    const raw = this.rawBars();
    if (!quote || !raw.length || this.loadingBars()) return;
    const next = withQuote(raw, quote, seconds);
    if (next === raw) return;
    this.rawBars.set(next);
    const last = raw[raw.length - 1].time;
    const time = next[next.length - 1].time;
    if (time <= last) return;
    const missed = Math.ceil((time - last) / seconds) + 2;
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => void this.syncBars(missed), SYNC_DELAY_MS);
  }

  /**
   * The stream server, for everyone with Operar while the `liveCandles` flag lets them (Cris,
   * 2026-12-29; the server checks it too):
   * every price of the symbol on screen as it happens, and seconds candles. Without it (not set
   * up, lost) the page polls the trade function as before.
   */
  private watchStream(): void {
    if (!this.stream.configured) return;
    effect(() => {
      if (this.flags.shown('liveCandles')) untracked(() => this.stream.start());
      else untracked(() => this.stream.stop());
    });
    effect(() => {
      const account = this.accountId();
      const symbol = this.symbolId();
      const live = this.streaming();
      untracked(() => {
        if (!live) return;
        if (account == null || symbol == null) this.stream.unwatch();
        else this.stream.watch(account, symbol);
      });
    });
    // Seconds candles need the stream: when it goes, the chart goes back to cTrader's timeframe.
    effect(() => {
      if (this.streaming() || !untracked(this.liveSeconds)) return;
      untracked(() => {
        this.liveSeconds.set(null);
        void this.loadBars();
      });
    });
    this.stream.onPrices = (prices) => {
      const symbol = this.symbol();
      if (!symbol || prices.symbolId !== symbol.id || !this.state()) return;
      const seconds = this.seconds();
      let quote: TradeQuote | null = null;
      // Each price on its own, so a candle keeps every high and low between two messages.
      for (const bid of prices.bids) {
        quote = { bid, ask: prices.ask, at: prices.at, symbolId: symbol.id };
        this.applyQuote(quote, seconds);
      }
      if (quote) {
        const last = quote;
        this.state.update((s) => (s ? { ...s, quote: newerQuote(s.quote, last) } : s));
      }
    };
  }

  /** The latest `count` bars from cTrader, in place of those the chart drew from prices. */
  private async syncBars(count: number): Promise<void> {
    const account = this.accountId();
    const symbol = this.symbol();
    if (account == null || !symbol) return;
    const key = `${account}:${symbol.id}:${this.timeframe()}`;
    // Seconds candles come from the stream's prices only: cTrader has no such bars.
    if (this.liveSeconds()) return;
    if (this.barsFor !== key || this.loadingBars() || this.syncing) return;
    this.syncing = true;
    try {
      const asked = Math.min(count, 500);
      let fresh = await this.trade.bars(account, symbol.id, this.period(), asked);
      if (this.barsFor !== key || !fresh.length) return;
      // The answer must reach back to the last bar cTrader confirmed, or the bars between are
      // never read and the chart puts the bars on both sides together, with a jump.
      const synced = this.syncedFor === key ? this.syncedTo : null;
      const more = syncShortfall(synced, fresh, this.seconds(), asked);
      if (more) {
        const wider = await this.trade.bars(account, symbol.id, this.period(), more);
        if (this.barsFor !== key) return;
        // Only an answer at least as recent as the first one takes its place.
        if (wider.length && wider[wider.length - 1].time >= fresh[fresh.length - 1].time)
          fresh = wider;
      }
      this.rawBars.update((bars) => mergeBars(bars, fresh, this.formingTime()));
      this.noteSynced(key, fresh[fresh.length - 1].time);
    } catch {
      // The bars drawn from prices stay until the next sync.
    } finally {
      this.syncing = false;
    }
  }

  /** The start of the bar the latest price is in (cTrader's when its bar came along). */
  private formingTime(): number | null {
    const quote = this.quote();
    const seconds = this.seconds();
    if (!quote) return null;
    if (quote.bar && quote.barSeconds === seconds) return quote.bar.time;
    return Math.floor(quote.at / 1000 / seconds) * seconds;
  }

  private noteSynced(key: string, time: number): void {
    if (this.syncedFor !== key) {
      this.syncedFor = key;
      this.syncedTo = time;
    } else this.syncedTo = Math.max(this.syncedTo ?? time, time);
  }

  private async init(): Promise<void> {
    try {
      const accounts = await this.trade.accounts();
      this.accounts.set(accounts);
      if (!accounts.length) {
        this.phase.set('connect');
        return;
      }
      const saved = Number(localStorage.getItem(ACCOUNT_KEY));
      const first =
        accounts.find((a) => a.ctidTraderAccountId === saved) ??
        accounts.find((a) => a.tradable) ??
        accounts[0];
      this.phase.set('ready');
      await this.selectAccount(first.ctidTraderAccountId);
    } catch (e) {
      this.noteOutage(e);
      // The last screen kept in this browser, until cTrader answers again.
      if (this.restoreSnapshot()) return;
      this.phase.set('failed');
    }
  }

  /**
   * Shows what Operar last showed in this browser (chart, positions, orders, closed trades),
   * read only, like TradingView keeps its chart while the market or the feed is down. The
   * polling goes on; its first answer reconnects the page. False when nothing was kept.
   */
  private restoreSnapshot(): boolean {
    const snap = this.snapshot;
    if (!snap) return false;
    this.accounts.set(snap.accounts);
    this.accountId.set(snap.accountId);
    this.symbols.set(snap.symbols);
    this.known.set(new Map(snap.known.map((s) => [s.id, s])));
    this.period.set(snap.period);
    this.periodRestored = true;
    this.state.set(snap.state);
    this.history.set(snap.history);
    this.lastSeen.set(snap.at);
    this.stale.set(snap.at);
    const symbol = snap.known.find((s) => s.id === snap.symbolId) ?? null;
    this.symbol.set(symbol);
    if (symbol) {
      this.barsFor = `${snap.accountId}:${symbol.id}:${snap.period}`;
      this.rawBars.set(this.keptBars(symbol.id, snap.period) ?? []);
      void this.showDrawings(symbol.name);
    }
    this.phase.set('ready');
    return true;
  }

  /** The kept bars of a symbol and timeframe of the account on screen, if any. */
  private keptBars(symbolId: number, period: TradePeriod): TradeBar[] | null {
    const snap = this.snapshot;
    if (!snap || snap.accountId !== this.accountId()) return null;
    return snap.bars.find((s) => s.key === seriesKey(symbolId, period))?.bars ?? null;
  }

  /**
   * Writes the screen to this browser (every SNAPSHOT_MS while polling; `now` when leaving).
   * Never while showing a kept one: that would date old data as new.
   */
  protected keepSnapshot(now = false): void {
    const account = this.accountId();
    const state = this.state();
    const seen = this.lastSeen();
    if (account === null || !state || seen === null || this.stale() !== null) return;
    if (!now && Date.now() - this.snapshotWritten < SNAPSHOT_MS) return;
    this.snapshotWritten = Date.now();
    const symbol = this.symbol();
    const before = this.snapshot?.accountId === account ? this.snapshot.bars : [];
    const current = symbol ? `${account}:${symbol.id}:${this.timeframe()}` : '';
    const bars =
      symbol && this.barsFor === current && !this.loadingBars() && !this.liveSeconds()
        ? withSeries(before, seriesKey(symbol.id, this.period()), this.rawBars())
        : before;
    this.snapshot = {
      v: 1,
      at: seen,
      accounts: this.accounts(),
      accountId: account,
      symbols: this.symbols(),
      known: [...this.known().values()],
      symbolId: symbol?.id ?? null,
      period: this.period(),
      state,
      history: this.history(),
      bars,
    };
    this.snapshots.write(this.snapshot);
  }

  /**
   * cTrader answers again after the page opened on the kept screen: accounts, symbols, the
   * symbol's details and bars and the history are read again, keeping the chart in place.
   */
  private async reconnect(): Promise<void> {
    if (this.reconnecting) return;
    this.reconnecting = true;
    try {
      const accounts = await this.trade.accounts();
      if (!accounts.length) {
        this.stale.set(null);
        this.accounts.set([]);
        this.phase.set('connect');
        return;
      }
      this.accounts.set(accounts);
      const id = this.accountId();
      if (!accounts.some((a) => a.ctidTraderAccountId === id)) {
        this.stale.set(null);
        await this.selectAccount(
          (accounts.find((a) => a.tradable) ?? accounts[0]).ctidTraderAccountId,
        );
        return;
      }
      const symbols = await this.trade.symbols(id!);
      if (this.accountId() !== id) return;
      this.symbols.set(symbols);
      this.stale.set(null);
      const symbol = this.symbol();
      if (symbol) await this.selectSymbol(symbol.id);
      void this.loadHistory();
    } catch {
      // Still down: the next poll that answers tries again.
    } finally {
      this.reconnecting = false;
    }
  }

  /** The failed page's button: reads the accounts again (after a maintenance, say). */
  protected retry(): void {
    this.outage.set(false);
    this.stale.set(null);
    this.phase.set('loading');
    void this.init();
  }

  /** Remembers that cTrader or the broker can't be reached, for the maintenance notice. */
  private noteOutage(error: unknown): void {
    if (isBrokerDown(tradeErrorCode(error))) this.outage.set(true);
  }

  protected async connect(): Promise<void> {
    if (!this.consent() || this.connecting()) return;
    this.connecting.set(true);
    this.error.set(null);
    try {
      const url = await this.trade.start(`${location.origin}${TRADE_CALLBACK_PATH}`);
      location.assign(url);
    } catch (e) {
      this.error.set(this.errorText(e));
      this.connecting.set(false);
    }
  }

  protected async selectAccount(id: number): Promise<void> {
    this.editing.set(null);
    this.accountId.set(id);
    localStorage.setItem(ACCOUNT_KEY, String(id));
    this.state.set(null);
    this.known.set(new Map());
    this.history.set(null);
    this.historyPage.set(0);
    // Read even with the tab closed: the chart draws the closed trades (entry to exit).
    void this.loadHistory();
    this.symbols.set([]);
    this.symbol.set(null);
    this.rawBars.set([]);
    try {
      // A switch reads history, symbols, bars and state at once and can pass the read limit:
      // without the symbols the account would show no price, so they're read until accepted.
      const symbols = await readPastLimit(
        () => this.trade.symbols(id),
        () => this.accountId() === id,
      );
      if (this.accountId() !== id) return;
      this.symbols.set(symbols);
      const saved = localStorage.getItem(SYMBOL_KEY);
      await this.settings.load();
      if (!this.periodRestored) {
        this.periodRestored = true;
        this.period.set(this.settings.period());
      }
      const favorite = this.settings.favorites().find((n) => symbols.some((s) => s.name === n));
      const pick =
        symbols.find((s) => s.name === saved) ??
        symbols.find((s) => s.name === favorite) ??
        this.sortedSymbols()[0] ??
        symbols[0] ??
        null;
      if (pick) await this.selectSymbol(pick.id);
    } catch (e) {
      this.error.set(this.errorText(e));
    }
  }

  protected async selectSymbol(symbolId: number): Promise<void> {
    const account = this.accountId();
    if (account == null) return;
    this.discardDraft();
    const request = ++this.symbolRequest;
    try {
      const symbol = await this.trade.symbol(account, symbolId).catch(async (error: unknown) => {
        // Over the read limit after quick switches between symbols: one more try once it passed.
        if (tradeErrorCode(error) !== 'TOO_FAST') throw error;
        await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
        if (request !== this.symbolRequest) throw error;
        return this.trade.symbol(account, symbolId);
      });
      if (this.accountId() !== account || request !== this.symbolRequest) return;
      this.symbol.set(symbol);
      void this.showDrawings(symbol.name);
      this.known.update((map) => new Map(map).set(symbol.id, symbol));
      localStorage.setItem(SYMBOL_KEY, symbol.name);
      void this.settings.addRecent(symbol.name);
      this.lots.set(Math.max(this.lots(), volumeToLots(symbol.minVolume, symbol)));
      this.lots.set(volumeToLots(lotsToVolume(this.lots(), symbol), symbol));
      await Promise.all([this.loadBars(), this.refresh()]);
    } catch (e) {
      if (request !== this.symbolRequest) return;
      const message = this.errorText(e);
      // Offline, a symbol seen before comes back as it was kept.
      if (this.offline() && this.showKeptSymbol(account, symbolId)) return;
      this.error.set(message);
    }
  }

  /**
   * A symbol tapped in the positions, orders or history: its chart comes on screen, as if picked
   * in the symbol field (Cris, 2026-12-14). The page scrolls up to the chart, which is above the
   * table and often out of view on a phone.
   */
  protected async showSymbol(symbolId: number): Promise<void> {
    if (!this.full()) this.workspace()?.nativeElement.scrollIntoView?.({ block: 'start' });
    if (this.symbol()?.id !== symbolId) await this.selectSymbol(symbolId);
  }

  /** Puts a kept symbol and its bars on the chart while cTrader can't be reached. */
  private showKeptSymbol(account: number, symbolId: number): boolean {
    const symbol = this.known().get(symbolId);
    if (!symbol || this.accountId() !== account) return false;
    this.symbol.set(symbol);
    void this.showDrawings(symbol.name);
    // Kept bars are cTrader's timeframes only.
    this.liveSeconds.set(null);
    this.barsFor = `${account}:${symbol.id}:${this.period()}`;
    this.rawBars.set(this.keptBars(symbol.id, this.period()) ?? []);
    return true;
  }

  /** A pick in the timeframe menu: one of cTrader's, or a seconds one from the stream. */
  protected async pickTimeframe(value: string): Promise<void> {
    const seconds = /^S(\d+)$/.exec(value);
    if (seconds) {
      const n = Number(seconds[1]);
      if (!STREAM_SECONDS.includes(n) || !this.streaming()) return;
      this.liveSeconds.set(n);
      await this.loadBars();
      return;
    }
    await this.setPeriod(value as TradePeriod);
  }

  protected async setPeriod(period: TradePeriod): Promise<void> {
    this.liveSeconds.set(null);
    this.period.set(period);
    this.periodRestored = true;
    void this.settings.setPeriod(period);
    await this.loadBars();
  }

  /** Puts the symbol's saved drawings on the chart (the last symbol's are written first). */
  private async showDrawings(name: string): Promise<void> {
    if (this.drawingsOf === name) return;
    void this.drawingStore.flush();
    this.drawingsOf = '';
    this.drawings.set([]);
    const saved = await this.drawingStore.load(name);
    if (this.symbol()?.name !== name) return;
    this.drawingsOf = name;
    this.drawings.set(saved);
  }

  /** The user drew, moved or erased something: kept for the symbol on screen. */
  protected onDrawings(drawings: Drawing[]): void {
    this.drawings.set(drawings);
    if (this.drawingsOf) this.drawingStore.save(this.drawingsOf, drawings);
  }

  /** Leaving the page (or hiding it): what was drawn is written now. */
  protected keepDrawings(): void {
    void this.drawingStore.flush();
    this.keepSnapshot(true);
  }

  /**
   * Older bars when the chart is scrolled back to its first one (Cris, 2026-12-10: more history),
   * up to MAX_HISTORY bars; stops once cTrader has no more.
   */
  protected async loadOlder(): Promise<void> {
    const account = this.accountId();
    const symbol = this.symbol();
    const first = this.rawBars()[0];
    const key = this.barsFor;
    if (account == null || !symbol || !first || this.loadingOlder || this.historyEnd === key)
      return;
    // Seconds candles reach back as far as the stream's tick history (MAX minutes), no further.
    if (this.liveSeconds()) return;
    if (this.rawBars().length >= MAX_HISTORY) return;
    this.loadingOlder = true;
    try {
      const older = await this.trade.bars(
        account,
        symbol.id,
        this.period(),
        500,
        first.time * 1000,
      );
      if (this.barsFor !== key) return;
      const fresh = older.filter((b) => b.time < first.time);
      if (!fresh.length) {
        this.historyEnd = key;
        return;
      }
      this.rawBars.update((bars) => [...fresh, ...bars]);
    } catch {
      // Scrolling back again asks again.
    } finally {
      this.loadingOlder = false;
    }
  }

  /**
   * A question from the AI history (Cris, 2026-12-11): the chart goes to its symbol and
   * timeframe and loads older bars back to its range; the chart marks it once they are in.
   */
  protected async goToAiQuestion(entry: {
    symbol: string;
    barSeconds: number;
    from: number;
  }): Promise<void> {
    const item = this.symbols().find((s) => s.name === entry.symbol);
    const period = TRADE_PERIODS.find((p) => p.seconds === entry.barSeconds)?.period;
    // Not in this account: the chart's card says it couldn't go there.
    if (!item || !period) return;
    if (this.symbol()?.id !== item.id) {
      this.period.set(period);
      await this.selectSymbol(item.id);
    } else if (this.period() !== period) {
      await this.setPeriod(period);
    }
    for (let i = 0; i < 20; i++) {
      const first = this.rawBars()[0];
      if (!first || first.time <= entry.from || this.rawBars().length >= MAX_HISTORY) return;
      const before = this.rawBars().length;
      if (this.loadingOlder) {
        await new Promise((done) => setTimeout(done, 300));
        continue;
      }
      await this.loadOlder();
      if (this.rawBars().length === before) return;
    }
  }

  private async loadBars(): Promise<void> {
    const account = this.accountId();
    const symbol = this.symbol();
    if (account == null || !symbol) return;
    const key = `${account}:${symbol.id}:${this.timeframe()}`;
    // Another symbol, timeframe or account: the bars on screen are of the one just left, so they
    // go at once. Kept on screen, the new symbol's price was drawn into the old symbol's last
    // candle (a gold candle with a low of 1.05) and squashed the price scale (Cris, 2026-12-21).
    if (this.barsFor !== key) this.rawBars.set([]);
    this.barsFor = key;
    this.loadingBars.set(true);
    try {
      // Quick switches can pass the server's read limit (TOO_FAST): read again while still wanted.
      const live = this.liveSeconds();
      const bars = live
        ? await this.stream.history(account, symbol.id, live, LIVE_HISTORY_MINUTES)
        : await readPastLimit(
            () => this.trade.bars(account, symbol.id, this.period()),
            () => this.barsFor === key,
          );
      if (this.barsFor === key) {
        // The latest price goes in at once (cTrader's history may lag on the forming bar).
        this.rawBars.set(withQuote(bars, this.quote(), this.seconds()));
        if (bars.length) this.noteSynced(key, bars[bars.length - 1].time);
      }
    } catch (e) {
      if (this.barsFor !== key) return;
      const message = this.errorText(e);
      // The kept bars, if any, stay on the chart; offline, the banner already says why.
      const kept = this.liveSeconds() ? null : this.keptBars(symbol.id, this.period());
      if (kept) this.rawBars.set(kept);
      if (!kept || !this.offline()) this.error.set(message);
    } finally {
      if (this.barsFor === key) this.loadingBars.set(false);
    }
  }

  /** The page goes off screen, kept alive (TradeKeeper). */
  private onLeave(): void {
    this.keepDrawings();
    this.keepSnapshot(true);
    this.sheet.set(false);
    this.chart()?.hold();
  }

  /** A chart picked in the "Volver al gráfico" list: that account (if another), then the symbol. */
  private async showTarget(symbolId: number, account?: number): Promise<void> {
    if (account != null && account !== this.accountId()) {
      if (!this.accounts().some((a) => a.ctidTraderAccountId === account)) return;
      await this.selectAccount(account);
      if (this.accountId() !== account) return;
    }
    if (symbolId !== this.symbol()?.id) await this.selectSymbol(symbolId);
  }

  /** Back on screen from another page: the latest from cTrader now, and the same bars in view. */
  private onBack(): void {
    this.awayPolled = 0;
    // A symbol picked in the notice's list (Cris, 2026-12-29): its chart comes on screen.
    const target = this.keeper.takeTarget();
    if (target) void this.showTarget(target.symbolId, target.account);
    this.chart()?.resume();
    void this.refresh();
    void this.refreshQuote();
    this.syncMissed();
  }

  /**
   * The phone's screen or the app comes back (the page was frozen meanwhile): the price and the
   * bars missed are read at once, not on the next timer, so the last candle drawn before the
   * pause does not stand next to the new price as a jump (Cris, 2026-12-28).
   */
  protected onVisibility(): void {
    this.keepDrawings();
    if (document.visibilityState === 'hidden' || this.keeper.away()) return;
    void this.refreshQuote();
    this.syncMissed();
  }

  /**
   * Reads the bars since the last one cTrader confirmed: after a phone's tab comes back or a
   * refused read, the missed ones are read too, not just the last two. Counted to the later of
   * the last price's time and the clock: the price kept from before a pause is as old as the
   * pause, and counting to it read only the last two bars and left the ones between unread.
   */
  private syncMissed(): void {
    const synced = this.syncedFor === this.barsFor ? this.syncedTo : null;
    const now = Math.max(this.quote()?.at ?? 0, Date.now() + this.clockOffset());
    void this.syncBars(barsToSync(synced, now, this.seconds()));
  }

  /** Prices, positions and orders; skipped while hidden or while the last one is running. */
  protected async refresh(): Promise<void> {
    const account = this.accountId();
    if (account == null || this.polling || document.visibilityState === 'hidden') return;
    if (this.keeper.away()) {
      // Off screen, only the open positions' profit is wanted (the notice), and not as often.
      if (!this.positions().length || Date.now() - this.awayPolled < AWAY_POLL_MS) return;
      this.awayPolled = Date.now();
    }
    this.polling = true;
    try {
      const symbolId = this.symbol()?.id ?? null;
      const state = await this.trade.state(account, symbolId);
      if (this.accountId() === account) {
        // A position gone since the last read (stop loss, take profit, closed elsewhere).
        const before = this.state()?.positions ?? [];
        const gone = before.some((p) => !state.positions.some((q) => q.id === p.id));
        // The account read's price may be older than the one read every second meanwhile.
        const read = state.quote && symbolId != null ? { ...state.quote, symbolId } : null;
        const kept = this.state()?.quote ?? null;
        this.state.set({ ...state, quote: newerQuote(kept, read) });
        if (gone && !this.busy() && this.stale() === null) void this.loadHistory();
        this.lastSeen.set(Date.now());
        this.misses.set(0);
        this.outage.set(false);
        this.learnSymbols(account, state);
        if (this.stale() !== null) void this.reconnect();
        else this.keepSnapshot();
      }
    } catch (e) {
      // The server's read limit (TOO_FAST) after quick symbol or account switches answers from
      // cTrader's side of a working connection: the next poll reads again, nothing is lost.
      if (tradeErrorCode(e) !== 'TOO_FAST') this.misses.update((n) => n + 1);
      this.noteOutage(e);
    } finally {
      // Offline too, so the market's "opens in…" keeps counting.
      this.now.set(Date.now());
      this.polling = false;
    }
  }

  /** Positions and orders can be in any symbol (gold, USDJPY, NASDAQ…): fetch their lot sizes once. */
  private learnSymbols(account: number, state: TradeAccountState): void {
    this.learnSymbolIds(
      account,
      [...state.positions, ...state.orders].map((p) => p.symbolId),
    );
  }

  private learnSymbolIds(account: number, symbolIds: readonly number[]): void {
    const ids = new Set(symbolIds);
    for (const id of ids) {
      const key = `${account}:${id}`;
      if (this.known().has(id) || this.asked.has(key)) continue;
      this.asked.add(key);
      this.trade
        .symbol(account, id)
        .then((info) => {
          if (this.accountId() !== account) return;
          this.known.update((map) => new Map(map).set(id, info));
        })
        .catch(() => this.asked.delete(key));
    }
  }

  /**
   * A closed trade's picture, as cTrader's share button makes (Cris, 2026-12-22): the dialog opens
   * at once and shows it when ready, then the phone's share sheet or a download sends it.
   */
  protected shareTrade(trade: TradeClosedTrade): void {
    const account = this.accountId();
    if (account == null) return;
    const making = (async () => {
      const symbol =
        this.known().get(trade.symbolId) ?? (await this.trade.symbol(account, trade.symbolId));
      this.known.update((map) => new Map(map).set(symbol.id, symbol));
      return this.shares.prepare({
        account,
        trade,
        symbol,
        lots: volumeToLots(trade.volume, symbol),
        currency: this.currency(),
        balance: balanceBefore(trade, this.state()?.balance, this.history() ?? []),
        mode: this.shares.savedMode(),
      });
    })();
    void this.shareDialog().open(making);
  }

  /** The symbol's name for a row's labels, once known. */
  protected symbolName(symbolId: number): string {
    const known = this.known().get(symbolId);
    return known?.name ?? this.symbols().find((s) => s.id === symbolId)?.name ?? '';
  }

  /** Opens the history tab and reads the closed trades again. */
  protected openHistory(): void {
    this.tab.set('history');
    this.historyPage.set(0);
    void this.loadHistory();
  }

  protected setHistoryDays(days: TradeHistoryDays): void {
    this.historyDays.set(days);
    this.historyPage.set(0);
    void this.loadHistory();
  }

  protected setHistorySize(size: number): void {
    this.historySize.set(size);
    this.historyPage.set(0);
  }

  protected historyPageBy(step: number): void {
    const page = this.historyPage() + step;
    if (page >= 0 && page < this.historyPages()) this.historyPage.set(page);
  }

  /**
   * Reads the closed trades of the chosen period from cTrader. One read at a time: asks made
   * while one runs (a close, its refresh, the tab) share a single read after it, so a burst of
   * trades doesn't pass the server's read limit (TOO_FAST) and leave the tab failed.
   */
  protected loadHistory(): Promise<void> {
    if (this.historyRead) {
      this.historyAgain = true;
      return this.historyRead;
    }
    const read = (async () => {
      do {
        this.historyAgain = false;
        await this.readHistory();
      } while (this.historyAgain);
    })().finally(() => (this.historyRead = null));
    this.historyRead = read;
    return read;
  }

  private async readHistory(): Promise<void> {
    const account = this.accountId();
    if (account === null) return;
    const days = this.historyDays();
    // Only the latest read counts: an older one (sent before a close) must not overwrite it.
    const request = ++this.historyRequest;
    this.historyLoading.set(true);
    this.historyFailed.set(false);
    try {
      const trades = await this.trade.history(account, days).catch(async (error: unknown) => {
        // Over the read limit right after a burst of trades: one more try once it has passed.
        if (tradeErrorCode(error) !== 'TOO_FAST') throw error;
        await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
        return this.trade.history(account, days);
      });
      if (request !== this.historyRequest) return;
      if (this.accountId() !== account || this.historyDays() !== days) return;
      this.learnSymbolIds(
        account,
        trades.map((trade) => trade.symbolId),
      );
      this.history.set(trades);
      // A shorter list (e.g. another period) keeps the page inside it.
      this.historyPage.update((page) => Math.min(page, this.historyPages() - 1));
    } catch {
      if (request === this.historyRequest && this.accountId() === account) {
        this.historyFailed.set(true);
      }
    } finally {
      if (request === this.historyRequest) this.historyLoading.set(false);
    }
  }

  // The ticket.

  protected setSide(side: TradeSide): void {
    this.ticketTab.set('order');
    this.side.set(side);
    this.drafting.set(true);
    this.flipLevels();
  }

  /**
   * Focus in the ticket starts an order on the chart, but not from the tabs row or the AI
   * panel: tapping the AI tab drew a buy order over the chart (Cris, 2026-12-15).
   */
  protected onTicketFocus(event: FocusEvent): void {
    const target = event.target instanceof Element ? event.target : null;
    if (this.ticketTab() === 'ai' || target?.closest('.ticket-switch, .ticket-ai')) return;
    if (this.editing()) return;
    this.drafting.set(true);
  }

  /** The ticket's AI tab: shows the AI card, or starts picking a range on the chart. */
  protected openAiTab(): void {
    this.ticketTab.set('ai');
    if (!this.aiActive()) this.chart()?.startAi();
  }

  protected setKind(kind: TradeOrderKind): void {
    this.ticketTab.set('order');
    this.kind.set(kind);
    this.drafting.set(true);
    if (kind !== 'market' && this.price() == null) this.price.set(this.defaultEntry(kind));
  }

  protected setLots(value: string | number): void {
    const lots = Number(value);
    const symbol = this.symbol();
    if (!(lots > 0) || !symbol) return;
    this.lots.set(volumeToLots(lotsToVolume(lots, symbol), symbol));
  }

  protected number(value: string): number | null {
    const n = Number(value);
    return value.trim() === '' || !Number.isFinite(n) ? null : n;
  }

  /** A sensible pending price: a little away from the market on the side it must be. */
  private defaultEntry(kind: TradeOrderKind): number | null {
    const q = this.quote();
    if (!q) return null;
    const market = this.side() === 'buy' ? q.ask : q.bid;
    const below = kind === 'limit' ? this.side() === 'buy' : this.side() === 'sell';
    return this.round(market + (below ? -1 : 1) * this.distance());
  }

  /** Default SL/TP distance: 20 pips of the symbol. */
  private distance(): number {
    const pip = 10 ** -(this.symbol()?.pipPosition ?? 1);
    return pip * 20;
  }

  /** The chart's alerts button: the alerts tab, in view. */
  protected openAlerts(): void {
    this.tab.set('alerts');
    setTimeout(() =>
      document
        .querySelector('[data-testid="trade-alerts"]')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    );
  }

  /**
   * The alerts tab's button (Cris, 2026-12-15): an alert on the chart a little above the price,
   * to drag where wanted; its price and note are edited on the chart or in the list.
   */
  protected createAlert(): void {
    const current = this.bars().at(-1)?.close;
    if (current === undefined) return;
    const price = newAlertPrice(this.bars(), current, this.digits());
    void this.addAlert({ price, label: '', source: 'manual' });
  }

  /** From the form, the chart's "+" menu, or a suggestion of the AI the user kept. */
  protected async addAlert(request: AlertRequest): Promise<void> {
    const t = this.i18n.messages().trade.alerts;
    const account = this.accountId();
    const symbol = this.symbol();
    const current = this.bars().at(-1)?.close;
    if (!account || !symbol || current === undefined || this.alertSaving()) return;
    if (this.activeAlerts().length >= MAX_ACTIVE_ALERTS) {
      this.error.set(t.limit(MAX_ACTIVE_ALERTS));
      return;
    }
    const price = this.round(request.price);
    const direction = alertDirection(price, current);
    if (!direction) {
      this.error.set(t.atPrice);
      return;
    }
    this.alertSaving.set(true);
    try {
      await this.priceAlerts.add({
        ctid: account,
        symbolId: symbol.id,
        symbolName: symbol.name,
        price,
        direction,
        label: request.label,
        source: request.source,
      });
      this.notice.set(t.created(price.toFixed(symbol.digits)));
    } catch (error) {
      const { code, message } = (error ?? {}) as { code?: string; message?: string };
      this.error.set(
        code?.endsWith('resource-exhausted')
          ? message === 'FULL'
            ? t.full
            : t.limit(MAX_ACTIVE_ALERTS)
          : t.failed,
      );
    } finally {
      this.alertSaving.set(false);
    }
  }

  /**
   * An alert dragged on the chart to another price (Cris, 2026-12-15): saved with the direction
   * from the price now. If it can't move, the chart draws it back where it was.
   */
  protected moveAlert(move: AlertMove): Promise<void> {
    return this.editAlertPrice(move.id, move.price);
  }

  /** A new price for a waiting alert, from the chart or the list. */
  protected async editAlertPrice(
    id: string,
    raw: number | string,
    field?: HTMLInputElement,
  ): Promise<void> {
    const t = this.i18n.messages().trade.alerts;
    const alert = this.alerts().find((a) => a.id === id);
    const current = this.bars().at(-1)?.close;
    // A new list puts the chart's line back where the alert is, and the list's field too.
    const putBack = () => {
      this.alerts.update((list) => [...list]);
      if (field && alert) field.value = String(alert.price);
    };
    const typed = typeof raw === 'number' ? raw : Number(raw.replace(',', '.'));
    if (!alert || current === undefined || !(typed > 0)) {
      if (alert && !(typed > 0)) this.error.set(t.badPrice);
      putBack();
      return;
    }
    const price = this.round(typed);
    if (price === alert.price) return;
    const direction = alertDirection(price, current);
    if (!direction) {
      this.error.set(t.atPrice);
      putBack();
      return;
    }
    try {
      await this.priceAlerts.edit(alert.id, { price, direction });
      this.notice.set(t.moved(price.toFixed(this.digits())));
    } catch {
      this.error.set(t.failed);
      putBack();
    }
  }

  /** A new note for a waiting alert, from the list. */
  protected async editAlertNote(id: string, raw: string, field?: HTMLInputElement): Promise<void> {
    const alert = this.alerts().find((a) => a.id === id);
    const label = raw.trim().slice(0, ALERT_LABEL_MAX);
    if (!alert || label === alert.label) return;
    try {
      await this.priceAlerts.edit(alert.id, { label });
    } catch {
      this.error.set(this.i18n.messages().trade.alerts.failed);
      if (field) field.value = alert.label;
    }
  }

  /** The × of an alert's label on the chart. */
  protected removeAlertById(id: string): void {
    const alert = this.alerts().find((a) => a.id === id);
    if (alert) void this.removeAlert(alert);
  }

  protected async removeAlert(alert: PriceAlert): Promise<void> {
    try {
      await this.priceAlerts.remove(alert.id);
    } catch {
      this.error.set(this.i18n.messages().trade.alerts.failed);
    }
  }

  private round(price: number): number {
    return Number(price.toFixed(this.digits()));
  }

  protected entry(): number | null {
    const q = this.quote();
    if (this.kind() !== 'market') return this.price();
    return q ? (this.side() === 'buy' ? q.ask : q.bid) : null;
  }

  protected levelValue(level: Level): number | null {
    if (level === 'stopLoss') return this.stopLoss();
    // With partial take profits the switch stays on (its rows hold the prices).
    return this.tpCount() > 1 ? (this.tpParts()[0]?.price ?? 0) : this.takeProfit();
  }

  protected setLevelValue(level: Level, value: number | null): void {
    (level === 'stopLoss' ? this.stopLoss : this.takeProfit).set(value);
  }

  protected toggleLevel(level: Level, on: boolean): void {
    this.drafting.set(true);
    if (level === 'takeProfit' && !on && this.tpCount() > 1) {
      // Off with partial take profits: back to one TP, and none.
      this.tpParts.set([]);
      this.tpCount.set(1);
    }
    const target = level === 'stopLoss' ? this.stopLoss : this.takeProfit;
    if (!on) {
      target.set(null);
      return;
    }
    const entry = this.entry();
    if (entry == null) return;
    const up = this.side() === 'buy' ? 1 : -1;
    const sign = level === 'stopLoss' ? -up : up;
    target.set(this.round(entry + sign * this.distance()));
  }

  /** Switching side keeps the levels at the same distance, on the right sides. */
  private flipLevels(): void {
    for (const level of ['stopLoss', 'takeProfit'] as const) {
      if ((level === 'stopLoss' ? this.stopLoss() : this.takeProfit()) != null) {
        this.toggleLevel(level, true);
      }
    }
    // Partial take profits: each TP the same distance from the entry, on the winning side.
    const entry = this.entry();
    if (this.tpCount() > 1 && entry != null) {
      const up = this.side() === 'buy' ? 1 : -1;
      this.tpParts.update((rows) =>
        rows.map((r) =>
          r.price == null ? r : { ...r, price: this.round(entry + up * Math.abs(r.price - entry)) },
        ),
      );
    }
  }

  /** Clicking the size of a placed position or order on the chart edits it in the ticket. */
  protected onTradeEdit(key: string): void {
    const position = this.positions().find((p) => positionKey(p.id) === key);
    const order = this.orders().find((o) => orderKey(o.id) === key);
    const target = position ?? order;
    if (!target || !this.canTrade() || this.offline()) return;
    this.editing.set({
      key,
      price: order?.price ?? null,
      stopLoss: target.stopLoss,
      takeProfit: target.takeProfit,
      // A part of partial take profits keeps its size (the parts would no longer add up).
      volume: order && !order.group ? order.volume : null,
    });
    this.ticketTab.set('order');
    this.showTicket();
    this.ticket()?.nativeElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  protected editLevel(level: Level): number | null {
    const edit = this.editing();
    return edit ? edit[level] : null;
  }

  protected setEditLevel(level: Level, value: number | null): void {
    this.editing.update((e) => (e ? { ...e, [level]: value } : e));
  }

  protected setEditPrice(value: number | null): void {
    this.editing.update((e) => (e ? { ...e, price: value } : e));
  }

  /** A pending order's new size, kept to the symbol's minimum, maximum and steps. */
  protected setEditLots(value: string | number): void {
    const lots = Number(value);
    const symbol = this.symbol();
    if (!(lots > 0) || !symbol || !this.editOrder()) return;
    const volume = lotsToVolume(lots, symbol);
    this.editing.update((e) => (e ? { ...e, volume } : e));
  }

  /** A switch of the edit: off takes the level away, on puts it 20 pips from the entry. */
  protected toggleEditLevel(level: Level, on: boolean): void {
    const base = this.editBase();
    if (!on || !base || base.entry == null) {
      if (!on) this.setEditLevel(level, null);
      return;
    }
    this.setEditLevel(level, this.newLevel(level, base.entry, base.side, !!this.editPosition()));
  }

  /** Saves the edit to cTrader and puts the ticket's order back. */
  protected async saveEdit(): Promise<void> {
    const edit = this.editing();
    if (!edit || this.busy() || this.editProblem() || !this.editChanged()) return;
    const round = (p: number | null) => (p == null ? null : this.round(p));
    const position = this.editPosition();
    const order = this.editOrder();
    this.editing.set(null);
    if (position) {
      await this.amendPosition(position, round(edit.stopLoss), round(edit.takeProfit));
    } else if (order && edit.price != null) {
      await this.amendOrder(
        order,
        this.round(edit.price),
        round(edit.stopLoss),
        round(edit.takeProfit),
        edit.volume != null && edit.volume !== order.volume ? edit.volume : undefined,
      );
    }
  }

  protected discardEdit(): void {
    this.editing.set(null);
  }

  protected discardDraft(): void {
    this.drafting.set(false);
    this.stopLoss.set(null);
    this.takeProfit.set(null);
    this.tpParts.set([]);
    this.tpCount.set(1);
    this.price.set(null);
    this.kind.set('market');
  }

  /** Sends the ticket's order; live accounts ask first, unless `ask` is false (one click). */
  protected async submit(ask = true): Promise<void> {
    const account = this.account();
    const symbol = this.symbol();
    if (!account?.tradable || !symbol || this.busy() || this.problem()) return;
    const t = this.i18n.messages().trade;
    const split = this.tpCount() > 1 ? this.sentParts() : null;
    if (this.tpCount() > 1 && !split) return;
    const summary =
      t.orderSummary(t.sides[this.side()], t.kinds[this.kind()], this.lots(), symbol.name) +
      (split ? ` ${t.parts.summary(split.length)}` : '');
    if (account.isLive && ask) {
      const ok = await this.confirm().ask({
        title: t.liveConfirm.title,
        message: t.liveConfirm.message(summary, account.traderLogin ?? account.ctidTraderAccountId),
        confirm: t.liveConfirm.confirm,
        tone: 'danger',
      });
      if (!ok) return;
    }
    await this.act(async () => {
      const result = await this.trade.order(account.ctidTraderAccountId, {
        symbolId: symbol.id,
        side: this.side(),
        kind: this.kind(),
        volume: this.volume(),
        ...(this.kind() !== 'market' && this.price() != null ? { price: this.price()! } : {}),
        ...(this.stopLoss() != null ? { stopLoss: this.stopLoss()! } : {}),
        ...(split
          ? { parts: split }
          : this.takeProfit() != null
            ? { takeProfit: this.takeProfit()! }
            : {}),
      });
      this.discardDraft();
      this.tab.set(result.status === 'filled' ? 'positions' : 'orders');
      if (split && result.failed) {
        // The parts before it stay open (as cTrader has them); say so, and why the next one failed.
        const codes = t.errors.codes as Record<string, string>;
        throw new PartialOrderError(
          t.parts.failed(
            result.parts?.length ?? 0,
            split.length,
            codes[result.failed.code] ?? t.errors.other,
          ),
        );
      }
      return result.status === 'filled' ? t.done.filled(summary) : t.done.placed(summary);
    });
  }

  /**
   * The parts sent to cTrader: each TP with its share's volume, nearest TP first (the order of
   * TP1, TP2… on the chart and in cTrader's comments). Null when the split doesn't work.
   */
  private sentParts(): TradeOrderPart[] | null {
    const s = this.symbol();
    const entry = this.entry();
    if (!s || entry == null) return null;
    const rows = [...this.tpParts()].sort(
      (a, b) => Math.abs((a.price ?? 0) - entry) - Math.abs((b.price ?? 0) - entry),
    );
    if (rows.some((r) => r.price == null)) return null;
    const volumes = splitVolume(
      this.volume(),
      rows.map((r) => r.share),
      s,
    );
    if (!volumes) return null;
    return rows.map((r, i) => ({ volume: volumes[i], takeProfit: this.round(r.price!) }));
  }

  /**
   * One click buy or sell at market from over the chart, with the ticket's size. The buttons only
   * show with one-click trading on, so it goes without asking; were it off, a live account asks.
   */
  protected quick(side: TradeSide): void {
    this.side.set(side);
    this.kind.set('market');
    this.price.set(null);
    this.flipLevels();
    void this.submit(!this.oneClick());
  }

  /**
   * Closes a position; one with partial take profits closes with every part left, unless `only`
   * (a part's own button in the list).
   */
  protected async closePosition(position: TradePosition, only = false): Promise<void> {
    const account = this.account();
    if (!account?.tradable) return;
    const t = this.i18n.messages().trade;
    const name = this.symbolNames().get(position.symbolId) ?? '';
    const all = only ? [position] : [position, ...siblings(position, this.positions())];
    if (account.isLive) {
      const ok = await this.confirm().ask({
        title: t.closeConfirm.title,
        message:
          all.length > 1
            ? t.closeConfirm.groupMessage(t.sides[position.side], name, all.length)
            : t.closeConfirm.message(t.sides[position.side], name),
        confirm: t.closeConfirm.confirm,
        tone: 'danger',
      });
      if (!ok) return;
    }
    await this.act(async () => {
      for (const part of all) {
        await this.trade.close(account.ctidTraderAccountId, part.id, part.volume);
      }
      return t.done.closed(name);
    });
  }

  /** Cancels a pending order, with every part of one with partial take profits. */
  protected async cancelOrder(order: TradePendingOrder): Promise<void> {
    const account = this.account();
    if (!account?.tradable) return;
    const t = this.i18n.messages().trade;
    const all = [order, ...siblings(order, this.orders())];
    await this.act(async () => {
      for (const part of all) await this.trade.cancel(account.ctidTraderAccountId, part.id);
      return t.done.cancelled;
    });
  }

  /** Lines of a position or order moved on the chart and confirmed with ✓. */
  protected onLevelsMoved({ target, levels }: LevelsMove): void {
    // A dragged line lands between ticks; cTrader refuses prices with extra decimals.
    const round = (p: number | null | undefined) => (p == null ? p : this.round(p));
    if (this.editing()?.key === target) {
      // The trade being edited: the moved lines go into the form, saved with its button.
      this.editing.update((e) =>
        e
          ? {
              ...e,
              price: round(levels.price) ?? e.price,
              stopLoss: round(levels.stopLoss) ?? e.stopLoss,
              takeProfit: round(levels.takeProfit) ?? e.takeProfit,
            }
          : e,
      );
      return;
    }
    const position = this.positions().find((p) => positionKey(p.id) === target);
    if (position) {
      void this.amendPosition(
        position,
        round(levels.stopLoss) ?? position.stopLoss,
        round(levels.takeProfit) ?? position.takeProfit,
      );
      return;
    }
    const order = this.orders().find((o) => orderKey(o.id) === target);
    if (order) {
      void this.amendOrder(
        order,
        round(levels.price) ?? order.price,
        round(levels.stopLoss) ?? order.stopLoss,
        round(levels.takeProfit) ?? order.takeProfit,
      );
    }
  }

  protected onLevelMoved(move: LevelMove): void {
    const part = draftPart(move.target);
    if (part == null) return;
    const price = this.round(move.price);
    if (move.field === 'price') this.price.set(price);
    else if (move.field === 'takeProfit' && this.tpCount() > 1) this.setPartPrice(part, price);
    else (move.field === 'stopLoss' ? this.stopLoss : this.takeProfit).set(price);
  }

  protected onLevelRemoved({ target, field }: LevelRemove): void {
    const part = draftPart(target);
    if (part != null) {
      if (field === 'takeProfit' && this.tpCount() > 1) this.removePart(part);
      else (field === 'stopLoss' ? this.stopLoss : this.takeProfit).set(null);
      return;
    }
    if (this.editing()?.key === target) {
      this.setEditLevel(field, null);
      return;
    }
    this.changeLevel(target, field, null);
  }

  protected onLevelAdded({ target, field }: LevelRemove): void {
    if (target === 'draft') {
      this.toggleLevel(field, true);
      return;
    }
    if (this.editing()?.key === target) {
      this.toggleEditLevel(field, true);
      return;
    }
    const position = this.positions().find((p) => positionKey(p.id) === target);
    const order = this.orders().find((o) => orderKey(o.id) === target);
    const entry = position?.entry ?? order?.price;
    const side = position?.side ?? order?.side;
    if (entry == null || !side) return;
    this.changeLevel(target, field, this.newLevel(field, entry, side, !!position));
  }

  /**
   * Where a new TP/SL of a placed trade starts: 20 pips from its entry, or from the price it
   * closes at for a position the price moved far from, so it is valid.
   */
  private newLevel(field: Level, entry: number, side: TradeSide, position: boolean): number {
    const up = side === 'buy' ? 1 : -1;
    const sign = field === 'stopLoss' ? -up : up;
    let level = this.round(entry + sign * this.distance());
    const quote = this.quote();
    if (position && quote) {
      const levels = { side, stopLoss: null, takeProfit: null, [field]: level };
      if (positionProblem(levels, quote)) {
        const close = side === 'buy' ? quote.bid : quote.ask;
        level = this.round(close + sign * this.distance());
      }
    }
    return level;
  }

  private changeLevel(target: string, field: Level, value: number | null): void {
    const position = this.positions().find((p) => positionKey(p.id) === target);
    if (position) {
      void this.amendPosition(
        position,
        field === 'stopLoss' ? value : position.stopLoss,
        field === 'takeProfit' ? value : position.takeProfit,
      );
      return;
    }
    const order = this.orders().find((o) => orderKey(o.id) === target);
    if (order) {
      void this.amendOrder(
        order,
        order.price,
        field === 'stopLoss' ? value : order.stopLoss,
        field === 'takeProfit' ? value : order.takeProfit,
      );
    }
  }

  protected onTradeClosed(target: string): void {
    if (this.editing()?.key === target) this.editing.set(null);
    const position = this.positions().find((p) => positionKey(p.id) === target);
    if (position) {
      void this.closePosition(position);
      return;
    }
    const order = this.orders().find((o) => orderKey(o.id) === target);
    if (order) void this.cancelOrder(order);
  }

  /** The chart's "+" menu: a limit or stop at that price, ready to adjust on the ticket. */
  protected onOrderAt(order: OrderAt): void {
    this.showTicket();
    this.ticketTab.set('order');
    this.side.set(order.side === 'long' ? 'buy' : 'sell');
    this.kind.set(order.orderType);
    this.price.set(order.orderType === 'market' ? null : this.round(order.price));
    this.stopLoss.set(null);
    this.takeProfit.set(null);
    this.drafting.set(true);
    this.ticket()?.nativeElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  protected onDraftType(type: OrderType): void {
    this.setKind(type);
  }

  protected chartSide(side: TradeSide): ChartSide {
    return side === 'buy' ? 'long' : 'short';
  }

  private async amendPosition(
    position: TradePosition,
    stopLoss: number | null,
    takeProfit: number | null,
  ): Promise<void> {
    const account = this.account();
    if (!account?.tradable) return;
    if (position.symbolId === this.symbol()?.id) {
      // cTrader would refuse it as "too close": say why instead.
      const problem = positionProblem({ side: position.side, stopLoss, takeProfit }, this.quote());
      if (problem) {
        this.error.set(this.i18n.messages().trade.problems[problem]);
        return;
      }
    }
    // Partial take profits share one stop loss: a new one goes on every part (Cris, 2026-12-21).
    const others =
      stopLoss === position.stopLoss
        ? []
        : siblings(position, this.positions()).filter((p) => p.stopLoss !== stopLoss);
    const done = this.i18n.messages().trade.done.amended;
    await Promise.all([
      this.sendLevels(positionKey(position.id), { stopLoss, takeProfit }, async () => {
        await this.trade.amend(account.ctidTraderAccountId, position.id, stopLoss, takeProfit);
        return done;
      }),
      ...others.map((p) =>
        this.sendLevels(positionKey(p.id), { stopLoss, takeProfit: p.takeProfit }, async () => {
          await this.trade.amend(account.ctidTraderAccountId, p.id, stopLoss, p.takeProfit);
          return done;
        }),
      ),
    ]);
  }

  /** Sends moved levels in the queue, keeping their lines where they were dropped meanwhile. */
  private async sendLevels(
    key: string,
    levels: SentLevels,
    work: () => Promise<string>,
  ): Promise<void> {
    this.sendingLevels.update((map) => new Map(map).set(key, levels));
    try {
      await this.act(work, true);
    } finally {
      // Only if no later move of the same trade replaced it.
      this.sendingLevels.update((map) => {
        if (map.get(key) !== levels) return map;
        const next = new Map(map);
        next.delete(key);
        return next;
      });
    }
  }

  private async amendOrder(
    order: TradePendingOrder,
    price: number,
    stopLoss: number | null,
    takeProfit: number | null,
    volume?: number,
  ): Promise<void> {
    const account = this.account();
    if (!account?.tradable) return;
    if (order.symbolId === this.symbol()?.id) {
      const problem = ticketProblem(
        { side: order.side, kind: order.kind, price, stopLoss, takeProfit },
        this.quote(),
      );
      if (problem) {
        this.error.set(this.i18n.messages().trade.problems[problem]);
        return;
      }
    }
    // The parts of partial take profits share the entry and the stop loss; their sizes stay.
    const parts = siblings(order, this.orders());
    if (parts.length) volume = undefined;
    const others =
      price === order.price && stopLoss === order.stopLoss
        ? []
        : parts.filter((o) => o.price !== price || o.stopLoss !== stopLoss);
    const levels: SentLevels = { price, stopLoss, takeProfit, ...(volume ? { volume } : {}) };
    const done = this.i18n.messages().trade.done.amended;
    await Promise.all([
      this.sendLevels(orderKey(order.id), levels, async () => {
        await this.trade.amendOrder(
          account.ctidTraderAccountId,
          order.id,
          price,
          stopLoss,
          takeProfit,
          volume,
        );
        return done;
      }),
      ...others.map((o) =>
        this.sendLevels(orderKey(o.id), { price, stopLoss, takeProfit: o.takeProfit }, async () => {
          await this.trade.amendOrder(
            account.ctidTraderAccountId,
            o.id,
            price,
            stopLoss,
            o.takeProfit,
          );
          return done;
        }),
      ),
    ]);
  }

  /** Between the account reads, just the price, so the chart and buttons move every second. */
  protected async refreshQuote(): Promise<void> {
    const account = this.accountId();
    const symbol = this.symbol();
    if (account == null || !symbol || !this.state() || this.quoting) return;
    if (document.visibilityState === 'hidden' || this.keeper.away()) return;
    // The stream sends every price already.
    if (this.streaming()) return;
    this.quoting = true;
    try {
      const period = this.period();
      const read = await this.trade.quote(account, symbol.id, period);
      if (read && this.accountId() === account && this.symbol()?.id === symbol.id) {
        // cTrader's forming bar is of the bar size asked for; another one is on screen now.
        const seconds = TRADE_PERIODS.find((p) => p.period === period)?.seconds;
        const sameSize = period === this.period() && seconds != null;
        const quote: TradeQuote = { ...read, symbolId: symbol.id };
        if (read.bar && sameSize) quote.barSeconds = seconds;
        else delete quote.bar;
        this.state.update((s) => (s ? { ...s, quote: newerQuote(s.quote, quote) } : s));
      }
    } catch {
      // The next account read shows the problem, if there is one.
    } finally {
      this.quoting = false;
    }
  }

  /** The snackbar's × (or its timer). */
  protected clearMessages(): void {
    this.error.set(null);
    this.notice.set(null);
  }

  /**
   * Runs a trading action, one at a time, then reads the account again. A button press while
   * another action runs is ignored (no double orders); `queued` actions (lines moved on the
   * chart) wait their turn instead of being lost (Cris, 2026-12-11).
   */
  private act(work: () => Promise<string>, queued = false): Promise<void> {
    if (this.busy() && !queued) return Promise.resolve();
    // Offline nothing is sent: the controls are disabled, this covers the chart's lines too.
    if (this.offline()) {
      this.error.set(this.i18n.messages().trade.offline.ticket);
      return Promise.resolve();
    }
    this.waiting++;
    this.busy.set(true);
    // Said at once, so the press is felt before cTrader answers.
    this.notice.set(this.i18n.messages().trade.sending);
    const run = this.queue.then(() => this.run(work));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async run(work: () => Promise<string>): Promise<void> {
    this.error.set(null);
    this.notice.set(this.i18n.messages().trade.sending);
    try {
      this.notice.set(await work());
    } catch (e) {
      this.error.set(this.errorText(e));
    } finally {
      this.waiting--;
      this.busy.set(this.waiting > 0);
      this.polling = false;
      await this.refresh();
      // A close changes the history (its tab and the chart's closed trades).
      void this.loadHistory();
    }
  }

  protected async unlink(): Promise<void> {
    const t = this.i18n.messages().trade;
    const ok = await this.confirm().ask({
      title: t.unlink.title,
      message: t.unlink.message,
      confirm: t.unlink.confirm,
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await this.trade.unlink();
      localStorage.removeItem(ACCOUNT_KEY);
      this.snapshots.clear();
      this.snapshot = null;
      this.accounts.set([]);
      this.accountId.set(null);
      this.state.set(null);
      this.symbol.set(null);
      this.phase.set('connect');
    } catch (e) {
      this.error.set(this.errorText(e));
    }
  }

  /** Lots need the symbol's lot size; until it arrives, null (the table shows a dash). */
  protected lotsOf(volume: number, symbolId: number): number | null {
    const s = this.known().get(symbolId);
    return s ? volumeToLots(volume, s) : null;
  }

  /** A part of a closed trade's result, or a dash when old kept history lacks it. */
  protected part(value: number | undefined): string {
    return value === undefined ? '—' : this.signed(value);
  }

  protected signed(value: number): string {
    const text = Math.abs(value).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return `${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`;
  }

  private errorText(error: unknown): string {
    if (error instanceof PartialOrderError) return error.message;
    const errors = this.i18n.messages().trade.errors;
    const code = tradeErrorCode(error);
    // Every failure the user is told about goes through here: a maintenance also shows the notice.
    this.noteOutage(error);
    return (errors.codes as Record<string, string>)[code] ?? errors.other;
  }
}
