import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import type { Drawing } from '../practice/replay-chart';
import {
  ChartDrawingsService,
  DRAWINGS_SAVE_MS,
  drawingsId,
  readDrawings,
} from './chart-drawings.service';

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, ...path: string[]) => ({ path: path.join('/') })),
  getDoc: vi.fn(),
  setDoc: vi.fn(async () => undefined),
  deleteDoc: vi.fn(async () => undefined),
  serverTimestamp: vi.fn(() => 'NOW'),
}));

import { deleteDoc, getDoc, setDoc } from 'firebase/firestore';

const line: Drawing = { id: 1, kind: 'hline', price: 2650 };
const trend: Drawing = {
  id: 2,
  kind: 'trend',
  points: [
    { time: 1, price: 2 },
    { time: 3, price: 4 },
  ],
  color: '#2962ff',
};

describe('ChartDrawingsService', () => {
  let service: ChartDrawingsService;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
      ],
    });
    service = TestBed.inject(ChartDrawingsService);
  });

  afterEach(() => vi.useRealTimers());

  it('reads a symbol once and keeps only drawings it can put back', async () => {
    vi.mocked(getDoc).mockResolvedValue({
      data: () => ({ drawings: [line, { id: 'x' }, { id: 3, kind: 'trend' }, trend] }),
    } as never);
    expect(await service.load('XAUUSD')).toEqual([line, trend]);
    expect(getDoc).toHaveBeenCalledWith({ path: 'users/ana/chartDrawings/XAUUSD' });
    await service.load('XAUUSD');
    expect(getDoc).toHaveBeenCalledTimes(1);
  });

  it('writes once after a burst of edits, and deletes when none are left', async () => {
    vi.mocked(getDoc).mockResolvedValue({ data: () => undefined } as never);
    await service.load('XAUUSD');
    service.save('XAUUSD', [line]);
    service.save('XAUUSD', [line, trend]);
    expect(setDoc).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(DRAWINGS_SAVE_MS);
    expect(setDoc).toHaveBeenCalledTimes(1);
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/ana/chartDrawings/XAUUSD' },
      { symbol: 'XAUUSD', drawings: [line, trend], updatedAt: 'NOW' },
    );
    // Coming back to the symbol reads what was drawn, without Firestore.
    expect(await service.load('XAUUSD')).toEqual([line, trend]);
    expect(getDoc).toHaveBeenCalledTimes(1);
    service.save('XAUUSD', []);
    await service.flush();
    expect(deleteDoc).toHaveBeenCalledWith({ path: 'users/ana/chartDrawings/XAUUSD' });
  });

  it('writes nothing when the drawings did not change', async () => {
    vi.mocked(getDoc).mockResolvedValue({ data: () => ({ drawings: [line] }) } as never);
    await service.load('EURUSD');
    service.save('EURUSD', [line]);
    await service.flush();
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('gives back what is waiting to be written before reading', async () => {
    service.save('NAS100', [trend]);
    expect(await service.load('NAS100')).toEqual([trend]);
    expect(getDoc).not.toHaveBeenCalled();
  });

  it('names documents so any symbol fits in a path', () => {
    expect(drawingsId('XAUUSD')).toBe('XAUUSD');
    expect(drawingsId('EUR/USD')).toBe('EUR%2FUSD');
    expect(drawingsId('US.500')).toBe('US%2E500');
    expect(readDrawings('x')).toEqual([]);
  });
});
