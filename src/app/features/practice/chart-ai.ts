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
import { formatAnswer, type AnswerBlock } from './chart-answer';
import {
  AI_HISTORY_KEEP,
  ChartAiHistoryService,
  type AiHistoryEntry,
} from './chart-ai-history.service';
import { ChartAiService, type ChartAiAction } from './chart-ai.service';

/** Bars of the range the server takes, and bars before it sent for the indicators. */
export const AI_RANGE_MAX = 600;
export const AI_HISTORY = 300;
export const AI_QUESTION_MAX = 300;

type State =
  | { kind: 'idle' }
  | { kind: 'loading'; action: ChartAiAction; label: string }
  | { kind: 'answer'; label: string; blocks: AnswerBlock[]; askedAt?: number }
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
  imports: [FormsModule, NgTemplateOutlet],
  templateUrl: './chart-ai.html',
  styleUrl: './chart-ai.scss',
})
export class ChartAi {
  protected readonly i18n = inject(I18n);
  private readonly ai = inject(ChartAiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly history = inject(ChartAiHistoryService);
  private readonly timeZones = inject(TimeZoneService);

  readonly candles = input.required<Candle[]>();
  /** Open times (seconds) of the range's first and last bar; null opens the history alone. */
  readonly from = input<number | null>(null);
  readonly to = input<number | null>(null);
  readonly symbol = input('');
  readonly barSeconds = input(60);
  /** A question from the history, shown with its saved answer. */
  readonly saved = input<AiHistoryEntry | null>(null);
  /** The chart is still going to the saved question's range. */
  readonly waiting = input(false);
  /** The chart could not go to it (symbol not in this account, too far back). */
  readonly unreachable = input(false);
  readonly closed = output<void>();
  readonly reopen = output<AiHistoryEntry>();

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
  protected readonly actions: Exclude<ChartAiAction, 'question'>[] = [
    'explain',
    'events',
    'technicals',
  ];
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
        });
      });
    });
    effect(() => {
      if (this.historyView()) untracked(() => void this.loadHistory());
    });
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
    const candles = this.candles();
    const first = candles.findIndex((c) => c.time >= from);
    const bars = candles
      .slice(Math.max(0, first - AI_HISTORY))
      .filter((c) => c.time <= to)
      .map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume ?? 0]);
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
      });
      this.remaining.set({ left: answer.remaining, limit: answer.limit });
      this.state.set({ kind: 'answer', label, blocks: formatAnswer(answer.text) });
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
