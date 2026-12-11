import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { FIRESTORE } from '../../../core/firebase/firebase.providers';
import { TradeSettingsService } from './trade-settings.service';

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, ...path: string[]) => ({ path: path.join('/') })),
  getDoc: vi.fn(),
  setDoc: vi.fn(async () => undefined),
  serverTimestamp: vi.fn(() => 'NOW'),
}));

import { getDoc, setDoc } from 'firebase/firestore';

describe('TradeSettingsService', () => {
  let service: TradeSettingsService;

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
      ],
    });
    service = TestBed.inject(TradeSettingsService);
  });

  it('loads the lists, drops bad entries and keeps favourites and recents in order', async () => {
    vi.mocked(getDoc).mockResolvedValue({
      data: () => ({ favorites: ['XAUUSD', 5], recents: ['EURUSD'] }),
    } as never);
    await service.load();
    expect(getDoc).toHaveBeenCalledWith({ path: 'users/ana/settings/trade' });
    expect(service.favorites()).toEqual(['XAUUSD']);
    await service.toggleFavorite('NAS100');
    await service.toggleFavorite('XAUUSD');
    expect(service.favorites()).toEqual(['NAS100']);
    for (const n of ['A', 'B', 'C', 'D', 'E', 'F']) await service.addRecent(n);
    expect(service.recents()).toEqual(['F', 'E', 'D', 'C', 'B']);
    vi.mocked(setDoc).mockClear();
    await service.addRecent('F');
    expect(setDoc).not.toHaveBeenCalled();
    await service.addRecent('C');
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/ana/settings/trade' },
      {
        favorites: ['NAS100'],
        recents: ['C', 'F', 'E', 'D', 'B'],
        period: 'M15',
        updatedAt: 'NOW',
      },
    );
  });

  it('keeps the timeframe the user left, once per change, and ignores unknown ones', async () => {
    vi.mocked(getDoc).mockResolvedValue({ data: () => ({ period: 'H4' }) } as never);
    await service.load();
    expect(service.period()).toBe('H4');
    await service.setPeriod('H4');
    expect(setDoc).not.toHaveBeenCalled();
    await service.setPeriod('M5');
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/ana/settings/trade' },
      { favorites: [], recents: [], period: 'M5', updatedAt: 'NOW' },
    );
  });

  it('opens on 15 minutes when the saved timeframe is unknown', async () => {
    vi.mocked(getDoc).mockResolvedValue({ data: () => ({ period: 'M2' }) } as never);
    await service.load();
    expect(service.period()).toBe('M15');
  });
});
