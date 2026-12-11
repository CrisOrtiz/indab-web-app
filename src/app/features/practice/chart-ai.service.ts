import { Injectable, inject } from '@angular/core';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';

export type ChartAiAction = 'explain' | 'events' | 'technicals' | 'question';

/** What the chart sends to the `chartAsk` function (functions/src/ai/prompt.ts). */
export interface ChartAiRequest {
  action: ChartAiAction;
  question?: string;
  symbol: string;
  barSeconds: number;
  lang: 'es' | 'en' | 'pt';
  from: number;
  to: number;
  /** [time, open, high, low, close, volume], oldest first. */
  bars: number[][];
}

export interface ChartAiAnswer {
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
