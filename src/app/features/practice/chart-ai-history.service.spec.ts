import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import { ChartAiHistoryService } from './chart-ai-history.service';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, ...path: string[]) => ({ path: path.join('/') })),
  doc: vi.fn((_db, ...path: string[]) => ({ path: path.join('/') })),
  query: vi.fn((ref, ...parts: unknown[]) => ({ ref, parts })),
  orderBy: vi.fn((field: string, dir: string) => `${field} ${dir}`),
  limit: vi.fn((n: number) => `limit ${n}`),
  getDocs: vi.fn(),
  deleteDoc: vi.fn(async () => undefined),
}));

import { deleteDoc, getDocs, query } from 'firebase/firestore';

describe('ChartAiHistoryService', () => {
  let service: ChartAiHistoryService;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
      ],
    });
    service = TestBed.inject(ChartAiHistoryService);
  });

  it("reads the user's last 25 questions, newest first", async () => {
    vi.mocked(getDocs).mockResolvedValue({
      docs: [
        {
          id: 'q1',
          data: () => ({
            symbol: 'XAUUSD',
            barSeconds: 900,
            from: 100,
            to: 200,
            bars: 12,
            action: 'question',
            question: '¿Por qué?',
            text: 'Porque sí',
            createdAt: { toMillis: () => 5000 },
          }),
        },
      ],
    } as never);
    expect(await service.list()).toEqual([
      {
        id: 'q1',
        symbol: 'XAUUSD',
        barSeconds: 900,
        from: 100,
        to: 200,
        bars: 12,
        action: 'question',
        question: '¿Por qué?',
        text: 'Porque sí',
        askedAt: 5000,
        // Answers from before "Mi estrategia" have none of its parts.
        review: [],
        checklist: [],
        verdict: null,
        draw: [],
        sources: [],
      },
    ]);
    expect(query).toHaveBeenCalledWith(
      { path: 'users/ana/aiQuestions' },
      'createdAt desc',
      'limit 25',
    );
  });

  it('deletes one question', async () => {
    await service.remove('q1');
    expect(deleteDoc).toHaveBeenCalledWith({ path: 'users/ana/aiQuestions/q1' });
  });
});
