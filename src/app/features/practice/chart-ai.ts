import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Candle } from '../../core/models/practice';
import { I18n } from '../../core/i18n/i18n.service';
import { formatAnswer, type AnswerBlock } from './chart-answer';
import { ChartAiService, type ChartAiAction } from './chart-ai.service';

/** Bars of the range the server takes, and bars before it sent for the indicators. */
export const AI_RANGE_MAX = 600;
export const AI_HISTORY = 300;
export const AI_QUESTION_MAX = 300;

type State =
  | { kind: 'idle' }
  | { kind: 'loading'; action: ChartAiAction; label: string }
  | { kind: 'answer'; label: string; blocks: AnswerBlock[] }
  | { kind: 'error'; message: string };

/**
 * The "Preguntar a la IA" card over a range picked on the chart (Operar only, Cris
 * 2026-12-11): three ready questions and a box for one's own, the answer below them.
 */
@Component({
  selector: 'app-chart-ai',
  imports: [FormsModule],
  templateUrl: './chart-ai.html',
  styleUrl: './chart-ai.scss',
})
export class ChartAi {
  protected readonly i18n = inject(I18n);
  private readonly ai = inject(ChartAiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly candles = input.required<Candle[]>();
  /** Open times (seconds) of the range's first and last bar. */
  readonly from = input.required<number>();
  readonly to = input.required<number>();
  readonly symbol = input('');
  readonly barSeconds = input(60);
  readonly closed = output<void>();

  protected readonly question = signal('');
  protected readonly state = signal<State>({ kind: 'idle' });
  protected readonly remaining = signal<{ left: number; limit: number } | null>(null);
  protected readonly questionMax = AI_QUESTION_MAX;
  protected readonly actions: Exclude<ChartAiAction, 'question'>[] = [
    'explain',
    'events',
    'technicals',
  ];
  /** Bars inside the range. */
  protected readonly count = computed(
    () => this.candles().filter((c) => c.time >= this.from() && c.time <= this.to()).length,
  );

  protected async ask(action: ChartAiAction): Promise<void> {
    const t = this.i18n.messages().chart.ai;
    const question = this.question().trim();
    if (this.state().kind === 'loading' || (action === 'question' && !question)) return;
    if (this.count() > AI_RANGE_MAX) {
      this.state.set({ kind: 'error', message: t.tooLong(AI_RANGE_MAX) });
      return;
    }
    const label = action === 'question' ? question : t.actions[action];
    this.state.set({ kind: 'loading', action, label });
    const candles = this.candles();
    const first = candles.findIndex((c) => c.time >= this.from());
    const bars = candles
      .slice(Math.max(0, first - AI_HISTORY))
      .filter((c) => c.time <= this.to())
      .map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume ?? 0]);
    try {
      const answer = await this.ai.ask({
        action,
        ...(action === 'question' ? { question } : {}),
        symbol: this.symbol(),
        barSeconds: this.barSeconds(),
        lang: this.i18n.language().slice(0, 2) as 'es' | 'en' | 'pt',
        from: this.from(),
        to: this.to(),
        bars,
      });
      this.remaining.set({ left: answer.remaining, limit: answer.limit });
      this.state.set({ kind: 'answer', label, blocks: formatAnswer(answer.text) });
      if (action === 'question') this.question.set('');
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
