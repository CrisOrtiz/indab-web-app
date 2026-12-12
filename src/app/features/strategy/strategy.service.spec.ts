import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { CLOUD_FUNCTIONS, FIRESTORE } from '../../core/firebase/firebase.providers';
import { StrategyService } from './strategy.service';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, ...path: string[]) => ({ path: path.join('/') })),
  doc: vi.fn((_db, ...path: string[]) => ({ path: path.join('/') })),
  getDocs: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(async () => undefined),
  updateDoc: vi.fn(async () => undefined),
  deleteDoc: vi.fn(async () => undefined),
  serverTimestamp: vi.fn(() => 'now'),
}));

import { deleteDoc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

describe('StrategyService', () => {
  let service: StrategyService;
  const call = vi.fn(async () => ({}));

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: CLOUD_FUNCTIONS, useValue: { call } },
        { provide: AuthService, useValue: { user: signal({ uid: 'ana' }) } },
      ],
    });
    service = TestBed.inject(StrategyService);
  });

  it("lists the user's sources by slot, and INDAB's", async () => {
    vi.mocked(getDocs).mockResolvedValue({
      docs: [
        { id: 's2', data: () => ({ title: 'B', kind: 'note', text: 't', status: 'ready' }) },
        {
          id: 's1',
          data: () => ({ title: 'A', kind: 'pdf', text: 't', pages: 3, enabled: false, rules: [] }),
        },
      ],
    } as never);
    const list = await service.list();
    expect(getDocs).toHaveBeenCalledWith({ path: 'users/ana/strategySources' });
    expect(list.map((s) => [s.id, s.enabled, s.status])).toEqual([
      ['s1', false, 'pending'],
      ['s2', true, 'ready'],
    ]);
    await service.list(true);
    expect(getDocs).toHaveBeenLastCalledWith({ path: 'strategySources' });
  });

  it('adds a source in the first free slot, cut to the text limit, and digests it', async () => {
    const id = await service.add(
      { title: ' Mi plan ', kind: 'text', text: 'x'.repeat(40_010), pages: 0 },
      ['s1', 's3'],
    );
    expect(id).toBe('s2');
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/ana/strategySources/s2' },
      expect.objectContaining({ title: 'Mi plan', status: 'pending', summary: '', rules: [] }),
    );
    expect(vi.mocked(setDoc).mock.calls[0][1]).toMatchObject({ text: 'x'.repeat(40_000) });
    await expect(
      service.add({ title: 'x', kind: 'note', text: 'y', pages: 0 }, [
        's1',
        's2',
        's3',
        's4',
        's5',
      ]),
    ).rejects.toThrow();
    await service.digest('s2', 'es');
    expect(call).toHaveBeenCalledWith('strategyDigest', { id: 's2', official: false, lang: 'es' });
  });

  it("edits, deletes and keeps whether to use INDAB's sources", async () => {
    await service.update('i1', { enabled: false }, true);
    expect(updateDoc).toHaveBeenCalledWith(
      { path: 'strategySources/i1' },
      {
        enabled: false,
        updatedAt: 'now',
      },
    );
    await service.remove('s1');
    expect(deleteDoc).toHaveBeenCalledWith({ path: 'users/ana/strategySources/s1' });
    vi.mocked(getDoc).mockResolvedValue({ get: () => false } as never);
    expect(await service.useOfficial()).toBe(false);
    await service.setUseOfficial(true);
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/ana/settings/strategy' },
      { useOfficial: true, updatedAt: 'now' },
    );
  });
});
