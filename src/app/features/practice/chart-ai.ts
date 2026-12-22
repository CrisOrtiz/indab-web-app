import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet, formatDate } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TRADE_PERIODS } from '../../core/models/broker-trading';
import type { Candle } from '../../core/models/practice';
import { I18n } from '../../core/i18n/i18n.service';
// Registers the es-419 and pt-BR month names formatDate needs.
import '../../core/i18n/local-date.pipe';
import { TimeZoneService } from '../../core/time-zone/time-zone.service';
import {
  NO_PARTS,
  type AnswerParts,
  type DrawingReview,
  type SuggestedDrawing,
} from '../../core/models/strategy';
import { StrategyService } from '../strategy/strategy.service';
import { answerRuns, formatAnswer, type AnswerBlock, type AnswerRun } from './chart-answer';
import {
  AI_HISTORY_KEEP,
  ChartAiHistoryService,
  type AiHistoryEntry,
} from './chart-ai-history.service';
import { ChartAiService, type AiDrawing, type ChartAiAction } from './chart-ai.service';
import { PIVOT_BARS } from './indicators';
import type { ShownIndicator } from './chart-indicators';
import { aiIndicators } from './chart-ai-indicators';
import { InfoTip } from '../../shared/info-tip/info-tip';

/** Bars of the range the server takes, and bars before it sent for the indicators. */
export const AI_RANGE_MAX = 600;
export const AI_HISTORY = 300;
/** Bars after the range sent too: the chart marks an RSI divergence 5 bars after its pivot. */
export const AI_AFTER = PIVOT_BARS;
export const AI_QUESTION_MAX = 300;
/**
 * Questions sent with a picture of the chart (functions/src/ai/prompt.ts IMAGE_ACTIONS): not
 * "¿Cumple mi plan?", which reads the rules against the data (Cris, 2026-12-15).
 */
export const AI_PICTURE_ACTIONS: readonly ChartAiAction[] = [
  'technicals',
  'patterns',
  'candles',
  'drawings',
  'question',
];
/** Drawings sent with one question (functions/src/ai/strategy.ts DRAWINGS_MAX). */
export const AI_DRAWINGS_MAX = 40;

/** A suggested drawing waiting on the chart for the user to keep or discard it. */
export interface PendingSuggestion {
  key: number;
  drawing: SuggestedDrawing;
}

/** The drawings that touch the range: a point inside it, or a level within its prices. */
export function drawingsInRange(
  drawings: readonly AiDrawing[],
  from: number,
  to: number,
  low: number,
  high: number,
): AiDrawing[] {
  const room = (high - low) * 0.5;
  return drawings
    .filter((d) =>
      d.kind === 'hline'
        ? d.points[0].price >= low - room && d.points[0].price <= high + room
        : d.points.some((p) => p.time >= from && p.time <= to),
    )
    .slice(-AI_DRAWINGS_MAX);
}

type State =
  | { kind: 'idle' }
  | { kind: 'loading'; action: ChartAiAction; label: string }
  | {
      kind: 'answer';
      label: string;
      blocks: AnswerBlock[];
      askedAt?: number;
      parts: AnswerParts;
    }
  | { kind: 'error'; message: string };

/** "15m", "1h"… for a bar length in seconds. */
export function timeframeName(seconds: number): string {
  return TRADE_PERIODS.find((p) => p.seconds === seconds)?.label ?? `${seconds}s`;
}

/**
 * The "Preguntar a la IA" card over a range picked on the chart (Operar only, Cris
 * 2026-12-11): three ready questions and a box for one's own, the answer below them. Its
 * history ("Mis preguntas a la IA") lists the user's last questions; picking one asks the chart
 * to go back to that range (`reopen`) and shows the saved answer (`saved`).
 */
@Component({
  selector: 'app-chart-ai',
  imports: [FormsModule, NgTemplateOutlet, InfoTip],
  templateUrl: './chart-ai.html',
  styleUrls: ['./chart-ai.scss', './chart-ai-strategy.scss'],
  host: { '[class.inline]': 'inline()' },
})
export class ChartAi {
  protected readonly i18n = inject(I18n);
  private readonly ai = inject(ChartAiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly history = inject(ChartAiHistoryService);
  private readonly timeZones = inject(TimeZoneService);
  private readonly strategy = inject(StrategyService);

  readonly candles = input.required<Candle[]>();
  /** In a page's own box (Operar's order ticket) instead of a card over the chart. */
  readonly inline = input(false);
  /** Open times (seconds) of the range's first and last bar; null opens the history alone. */
  readonly from = input<number | null>(null);
  readonly to = input<number | null>(null);
  readonly symbol = input('');
  readonly barSeconds = input(60);
  /** The RSI length on the chart, so the AI reads the same RSI and divergences. */
  readonly rsiLength = input(14);
  /** The indicators drawn on the chart, with the user's setup: the AI reads them as they are. */
  readonly indicators = input<readonly ShownIndicator[]>([]);
  /** A question from the history, shown with its saved answer. */
  readonly saved = input<AiHistoryEntry | null>(null);
  /** The chart is still going to the saved question's range. */
  readonly waiting = input(false);
  /** The chart could not go to it (symbol not in this account, too far back). */
  readonly unreachable = input(false);
  /** The user's drawings on the chart (the AI reviews the ones in the range). */
  readonly drawings = input<readonly AiDrawing[]>([]);
  /** Drawings the AI suggested that are still on the chart, waiting for keep or discard. */
  readonly suggestions = input<readonly PendingSuggestion[]>([]);
  /** The suggestion shown on the chart after a tap on it in the list. */
  readonly focusedSuggestion = input<number | null>(null);
  /** Suggested alerts are kept as alerts (Operar): their button says so. */
  readonly alertable = input(false);
  /** Drawings fixed from the review, by id (their "Deshacer" shows). */
  readonly fixedIds = input<ReadonlySet<number>>(new Set());
  /** Bumped when "Mi estrategia" closes, to count the sources again. */
  readonly sourcesVersion = input(0);
  /** Takes a small picture of the chart around a range (a data URL), or null. */
  readonly picture = input<((from: number, to: number) => string | null) | null>(null);
  readonly closed = output<void>();
  readonly reopen = output<AiHistoryEntry>();
  readonly openStrategy = output<void>();
  /** A new answer's suggested drawings, to show dashed on the chart. */
  readonly suggested = output<SuggestedDrawing[]>();
  readonly keepSuggestion = output<number | 'all'>();
  /** A tap on a suggestion in the list: show it on the chart. */
  readonly focusSuggestion = output<number>();
  readonly discardSuggestion = output<number | 'all'>();
  /** "Corregir en el gráfico": a drawing moved to the AI's points, or put back. */
  readonly fix = output<{ id: number; points: { time: number; price: number }[] }>();
  readonly undoFix = output<number>();

  /** The history list instead of the questions. */
  protected readonly showHistory = signal(false);
  protected readonly entries = signal<AiHistoryEntry[] | null>(null);
  protected readonly historyFailed = signal(false);
  /** A range is picked: questions can be asked. */
  protected readonly hasRange = computed(() => this.from() !== null && this.to() !== null);
  protected readonly historyView = computed(
    () => this.showHistory() || (!this.hasRange() && !this.saved()),
  );

  protected readonly question = signal('');
  protected readonly state = signal<State>({ kind: 'idle' });
  protected readonly remaining = signal<{ left: number; limit: number } | null>(null);
  protected readonly questionMax = AI_QUESTION_MAX;
  protected readonly keep = AI_HISTORY_KEEP;
  // "Explicar" and "Buscar eventos" left the list (Cris, 2026-12-15); old answers keep their names.
  protected readonly actions: Exclude<ChartAiAction, 'question'>[] = [
    'technicals',
    'patterns',
    'candles',
    'drawings',
    'plan',
  ];
  /** Enabled sources the AI will read: the user's and INDAB's. */
  protected readonly sourceCount = signal<{ own: number; official: number } | null>(null);
  /** The drawings sent with a question: those in the picked range. */
  protected readonly rangeDrawings = computed(() => {
    const from = this.from();
    const to = this.to();
    if (from === null || to === null) return [];
    const range = this.candles().filter((c) => c.time >= from && c.time <= to);
    if (!range.length) return [];
    return drawingsInRange(
      this.drawings(),
      from,
      to,
      Math.min(...range.map((c) => c.low)),
      Math.max(...range.map((c) => c.high)),
    );
  });
  /** Bars inside the range. */
  protected readonly count = computed(() => {
    const from = this.from();
    const to = this.to();
    if (from === null || to === null) return 0;
    return this.candles().filter((c) => c.time >= from && c.time <= to).length;
  });

  constructor() {
    effect(() => {
      const entry = this.saved();
      untracked(() => {
        if (!entry) return;
        this.showHistory.set(false);
        this.state.set({
          kind: 'answer',
          label: this.labelOf(entry),
          blocks: formatAnswer(entry.text),
          askedAt: entry.askedAt,
          parts: entry,
        });
        // A saved answer's drawings come back as suggestions too.
        this.suggested.emit(entry.draw);
      });
    });
    effect(() => {
      if (this.historyView()) untracked(() => void this.loadHistory());
    });
    effect(() => {
      this.sourcesVersion();
      untracked(() => void this.countSources());
    });
  }

  /** How many sources the AI will read (a failure just leaves the chip out). */
  private async countSources(): Promise<void> {
    try {
      const [own, official, useOfficial] = await Promise.all([
        this.strategy.list(),
        this.strategy.list(true).catch(() => []),
        this.strategy.useOfficial().catch(() => true),
      ]);
      this.sourceCount.set({
        own: own.filter((s) => s.enabled).length,
        official: useOfficial ? official.filter((s) => s.enabled).length : 0,
      });
    } catch {
      this.sourceCount.set(null);
    }
  }

  /** The name of a reviewed drawing, by its kind on the chart. */
  protected drawingName(review: DrawingReview): string {
    const names = this.i18n.messages().chart.ai.review.names;
    const kind = this.drawings().find((d) => d.id === review.id)?.kind ?? 'other';
    return (names as Record<string, string>)[kind] ?? names.other;
  }

  /** Whether a reviewed drawing is still on the chart (it can be fixed). */
  protected onChart(review: DrawingReview): boolean {
    return this.drawings().some((d) => d.id === review.id);
  }

  /** "4 de 5": the checklist's rules met. */
  protected metCount(parts: AnswerParts): string {
    const met = parts.checklist.filter((c) => c.status === 'ok').length;
    return this.i18n.messages().chart.ai.plan.met(met, parts.checklist.length);
  }

  /** A review note's text with its citations. */
  protected cites(text: string): AnswerRun[] {
    return answerRuns(text);
  }

  /** A source's title, for a citation's tooltip. */
  protected citeTitle(parts: AnswerParts, ref: string): string {
    const source = parts.sources.find((s) => s.ref === ref);
    return source ? this.i18n.messages().chart.ai.citeOf(source.title) : ref;
  }

  /** The question as the user saw it: their words or the ready question's name. */
  protected labelOf(entry: AiHistoryEntry): string {
    const t = this.i18n.messages().chart.ai;
    return entry.action === 'question' ? (entry.question ?? '') : t.actions[entry.action];
  }

  protected timeframe(seconds: number): string {
    return timeframeName(seconds);
  }

  private date(seconds: number, pattern: string): string {
    const ms = seconds * 1000;
    return formatDate(ms, pattern, this.i18n.language(), this.timeZones.offset(ms));
  }

  /** "9 dic 14:00 → 10 dic 18:15", "5 dic 08:30 → 10:10", or days alone for daily bars. */
  protected rangeText(entry: AiHistoryEntry): string {
    if (entry.barSeconds >= 86_400) {
      return `${this.date(entry.from, 'd MMM')} → ${this.date(entry.to, 'd MMM')}`;
    }
    const sameDay = this.date(entry.from, 'yyyy-MM-dd') === this.date(entry.to, 'yyyy-MM-dd');
    const end = this.date(entry.to, sameDay ? 'HH:mm' : 'd MMM HH:mm');
    return `${this.date(entry.from, 'd MMM HH:mm')} → ${end}`;
  }

  /** "Hoy 01:52", "Ayer 22:14" or "8 dic 19:05". */
  protected askedText(ms: number): string {
    const t = this.i18n.messages().chart.ai.history;
    const seconds = Math.floor(ms / 1000);
    const day = this.date(seconds, 'yyyy-MM-dd');
    const now = Math.floor(Date.now() / 1000);
    const time = this.date(seconds, 'HH:mm');
    if (day === this.date(now, 'yyyy-MM-dd')) return `${t.today} ${time}`;
    if (day === this.date(now - 86_400, 'yyyy-MM-dd')) return `${t.yesterday} ${time}`;
    return this.date(seconds, 'd MMM HH:mm');
  }

  protected toggleHistory(): void {
    this.showHistory.update((on) => !on);
  }

  private async loadHistory(): Promise<void> {
    this.historyFailed.set(false);
    try {
      this.entries.set(await this.history.list());
    } catch {
      this.historyFailed.set(true);
    }
  }

  protected pickEntry(entry: AiHistoryEntry): void {
    this.showHistory.set(false);
    this.reopen.emit(entry);
  }

  protected async removeEntry(entry: AiHistoryEntry, event: Event): Promise<void> {
    event.stopPropagation();
    this.entries.update((list) => list?.filter((e) => e.id !== entry.id) ?? null);
    try {
      await this.history.remove(entry.id);
    } catch {
      void this.loadHistory();
    }
  }

  protected async ask(action: ChartAiAction): Promise<void> {
    const t = this.i18n.messages().chart.ai;
    const question = this.question().trim();
    const from = this.from();
    const to = this.to();
    if (from === null || to === null || this.waiting()) return;
    if (this.state().kind === 'loading' || (action === 'question' && !question)) return;
    if (this.count() > AI_RANGE_MAX) {
      this.state.set({ kind: 'error', message: t.tooLong(AI_RANGE_MAX) });
      return;
    }
    const label = action === 'question' ? question : t.actions[action];
    this.state.set({ kind: 'loading', action, label });
    this.suggested.emit([]);
    const candles = this.candles();
    const first = candles.findIndex((c) => c.time >= from);
    const after = candles.findIndex((c) => c.time > to);
    const end = after < 0 ? candles.length : after + AI_AFTER;
    const bars = candles
      .slice(Math.max(0, first - AI_HISTORY), end)
      .map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume ?? 0]);
    // The picture helps see shapes; the question still goes without one.
    const image = AI_PICTURE_ACTIONS.includes(action) ? this.picture()?.(from, to) : null;
    try {
      const answer = await this.ai.ask({
        action,
        ...(action === 'question' ? { question } : {}),
        symbol: this.symbol(),
        barSeconds: this.barSeconds(),
        lang: this.i18n.language().slice(0, 2) as 'es' | 'en' | 'pt',
        from,
        to,
        bars,
        rsiLength: this.rsiLength(),
        indicators: aiIndicators(this.indicators(), candles, from, to),
        drawings: this.rangeDrawings(),
        ...(image ? { image } : {}),
      });
      this.remaining.set({ left: answer.remaining, limit: answer.limit });
      const parts: AnswerParts = { ...NO_PARTS, ...answer };
      this.state.set({ kind: 'answer', label, blocks: formatAnswer(answer.text), parts });
      this.suggested.emit(parts.draw);
      if (action === 'question') this.question.set('');
      // The next look at the history reads it again, with this question first.
      this.entries.set(null);
      // On a phone the card is short: bring the answer up, under the buttons.
      afterNextRender(() => this.showAnswer(), { injector: this.injector });
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      const message = code.endsWith('resource-exhausted')
        ? t.errors.limit
        : code.endsWith('unavailable')
          ? t.errors.busy
          : t.errors.generic;
      this.state.set({ kind: 'error', message });
    }
  }

  private showAnswer(): void {
    const card = this.host.nativeElement.querySelector<HTMLElement>('.ai-card');
    const result = card?.querySelector<HTMLElement>('.ai-result');
    if (card && result && card.scrollHeight > card.clientHeight) {
      card.scrollTo?.({ top: result.offsetTop - 8, behavior: 'smooth' });
    }
  }

  protected submit(event: Event): void {
    event.preventDefault();
    void this.ask('question');
  }
}
