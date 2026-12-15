import { Injectable, inject } from '@angular/core';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import type { AnswerParts } from '../../core/models/strategy';
import type { AiIndicator } from './chart-ai-indicators';

export type ChartAiAction =
  | 'explain'
  | 'events'
  | 'technicals'
  | 'patterns'
  | 'candles'
  | 'drawings'
  | 'plan'
  | 'question';

/** A drawing of the chart as the AI reads it. */
export interface AiDrawing {
  id: number;
  kind: string;
  points: { time: number; price: number }[];
  stop?: number;
  /** The user's label for it ("OB 4h"), which tells the AI what it is. */
  label?: string;
}

/** What the chart sends to the `chartAsk` function (functions/src/ai/prompt.ts). */
export interface ChartAiRequest {
  action: ChartAiAction;
  question?: string;
  symbol: string;
  barSeconds: number;
  lang: 'es' | 'en' | 'pt';
  from: number;
  to: number;
  /** [time, open, high, low, close, volume], oldest first: history, the range, 5 bars after. */
  bars: number[][];
  /** The chart's RSI length (the AI reads the same RSI and divergences). */
  rsiLength?: number;
  /** The indicators on the chart, as drawn over the range. */
  indicators?: AiIndicator[];
  /** The user's drawings in or around the range. */
  drawings?: AiDrawing[];
  /** A small JPEG of the chart around the range (data URL), for the questions about shapes. */
  image?: string;
}

export interface ChartAiAnswer extends AnswerParts {
  text: string;
  provider: string;
  remaining: number;
  limit: number;
  /** The question in the user's history, null if it couldn't be saved. */
  id: string | null;
}

/** "Preguntar a la IA" on the Operar chart, through the `chartAsk` Cloud Function. */
@Injectable({ providedIn: 'root' })
export class ChartAiService {
  private readonly functions = inject(CLOUD_FUNCTIONS);

  ask(request: ChartAiRequest): Promise<ChartAiAnswer> {
    return this.functions.call<ChartAiRequest, ChartAiAnswer>('chartAsk', request);
  }
}
