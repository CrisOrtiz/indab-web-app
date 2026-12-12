import { Injectable, inject } from '@angular/core';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  type Timestamp,
} from 'firebase/firestore';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import { answerParts, type AnswerParts } from '../../core/models/strategy';
import type { ChartAiAction } from './chart-ai.service';

/** Questions the server keeps per user (functions/src/ai/service.ts HISTORY_KEEP). */
export const AI_HISTORY_KEEP = 25;

/** A question asked on the Operar chart and its answer (users/{uid}/aiQuestions/{id}). */
export interface AiHistoryEntry extends AnswerParts {
  id: string;
  symbol: string;
  barSeconds: number;
  /** Open times (seconds) of the range's first and last bar. */
  from: number;
  to: number;
  bars: number;
  action: ChartAiAction;
  question: string | null;
  text: string;
  /** When it was asked (ms). */
  askedAt: number;
}

/**
 * "Mis preguntas a la IA" (Cris, 2026-12-11): the user's last questions and answers, written by
 * the chartAsk Cloud Function; the user only reads and deletes them.
 */
@Injectable({ providedIn: 'root' })
export class ChartAiHistoryService {
  private readonly firestore = inject(FIRESTORE);
  private readonly auth = inject(AuthService);

  /** Newest first. */
  async list(): Promise<AiHistoryEntry[]> {
    const uid = this.auth.user()?.uid;
    if (!uid) return [];
    const snap = await getDocs(
      query(
        collection(this.firestore, 'users', uid, 'aiQuestions'),
        orderBy('createdAt', 'desc'),
        limit(AI_HISTORY_KEEP),
      ),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      const created = data['createdAt'] as Timestamp | null | undefined;
      return {
        id: d.id,
        symbol: String(data['symbol'] ?? ''),
        barSeconds: Number(data['barSeconds'] ?? 60),
        from: Number(data['from'] ?? 0),
        to: Number(data['to'] ?? 0),
        bars: Number(data['bars'] ?? 0),
        action: (data['action'] as ChartAiAction) ?? 'question',
        question: (data['question'] as string | null) ?? null,
        text: String(data['text'] ?? ''),
        askedAt: created?.toMillis?.() ?? Date.now(),
        ...answerParts(data),
      };
    });
  }

  async remove(id: string): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) return;
    await deleteDoc(doc(this.firestore, 'users', uid, 'aiQuestions', id));
  }
}
