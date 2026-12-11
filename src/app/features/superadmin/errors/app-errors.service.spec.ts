import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { FIRESTORE } from '../../../core/firebase/firebase.providers';
import { LoadingService } from '../../../core/loading/loading.service';
import { AppErrorsService } from './app-errors.service';

const fb = vi.hoisted(() => ({ docs: [] as unknown[], deleted: [] as string[] }));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, path: string) => ({ path })),
  doc: vi.fn((_db, ...segments: string[]) => ({ path: segments.join('/') })),
  where: vi.fn((...args: unknown[]) => ({ where: args })),
  orderBy: vi.fn((...args: unknown[]) => ({ orderBy: args })),
  limit: vi.fn((n: number) => ({ limit: n })),
  startAfter: vi.fn((cursor: unknown) => ({ startAfter: cursor })),
  query: vi.fn((ref, ...parts: unknown[]) => ({ ref, parts })),
  getDocs: vi.fn(async () => ({ docs: fb.docs })),
  deleteDoc: vi.fn(async (ref: { path: string }) => void fb.deleted.push(ref.path)),
  writeBatch: vi.fn(() => ({
    delete: (ref: { path: string }) => fb.deleted.push(ref.path),
    commit: vi.fn(async () => undefined),
  })),
}));

import * as firestore from 'firebase/firestore';

const snap = (id: string, at: number) => ({
  id,
  data: () => ({ uid: 'ana', source: 'app', message: id, at: { toMillis: () => at } }),
});

describe('AppErrorsService', () => {
  let service: AppErrorsService;

  beforeEach(() => {
    vi.clearAllMocks();
    fb.docs = [];
    fb.deleted = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: LoadingService, useValue: { track: <T>(p: Promise<T>) => p } },
      ],
    });
    service = TestBed.inject(AppErrorsService);
  });

  it('reads one page newest first, asking one extra to know if more follow', async () => {
    fb.docs = [snap('b', 2), snap('a', 1), snap('z', 0)];
    const page = await service.page('', 2);
    expect(page.items.map((e) => [e.id, e.at])).toEqual([
      ['b', 2],
      ['a', 1],
    ]);
    expect(page.hasMore).toBe(true);
    expect(firestore.orderBy).toHaveBeenCalledWith('at', 'desc');
    expect(firestore.limit).toHaveBeenCalledWith(3);
    expect(firestore.where).not.toHaveBeenCalled();
  });

  it('filters by source', async () => {
    await service.page('server', 50);
    expect(firestore.where).toHaveBeenCalledWith('source', '==', 'server');
  });

  it('deletes one entry or a whole page', async () => {
    await service.remove('a');
    await service.removeAll(['b', 'c']);
    expect(fb.deleted).toEqual(['appErrors/a', 'appErrors/b', 'appErrors/c']);
  });
});
