import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { FIRESTORE } from '../../core/firebase/firebase.providers';
import { LoadingService } from '../../core/loading/loading.service';
import { newCopyAccount } from '../../core/models/copier';
import { CopierService } from './copier.service';

const fb = vi.hoisted(() => ({
  docs: [] as unknown[],
  set: [] as { path: string; data: Record<string, unknown> }[],
  added: [] as { path: string; data: Record<string, unknown> }[],
  deleted: [] as string[],
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, path: string) => ({ path })),
  doc: vi.fn((_db, ...segments: string[]) => ({ path: segments.join('/') })),
  orderBy: vi.fn((...args: unknown[]) => ({ orderBy: args })),
  limit: vi.fn((n: number) => ({ limit: n })),
  startAfter: vi.fn((cursor: unknown) => ({ startAfter: cursor })),
  query: vi.fn((ref, ...parts: unknown[]) => ({ ref, parts })),
  getDocs: vi.fn(async () => ({ docs: fb.docs })),
  onSnapshot: vi.fn(() => () => undefined),
  serverTimestamp: vi.fn(() => 'SERVER_TIME'),
  setDoc: vi.fn(async (ref: { path: string }, data: Record<string, unknown>) =>
    fb.set.push({ path: ref.path, data }),
  ),
  addDoc: vi.fn(async (ref: { path: string }, data: Record<string, unknown>) =>
    fb.added.push({ path: ref.path, data }),
  ),
  deleteDoc: vi.fn(async (ref: { path: string }) => void fb.deleted.push(ref.path)),
}));

import * as firestore from 'firebase/firestore';

describe('CopierService', () => {
  let service: CopierService;

  beforeEach(() => {
    vi.clearAllMocks();
    fb.docs = [];
    fb.set = [];
    fb.added = [];
    fb.deleted = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: LoadingService, useValue: { track: <T>(p: Promise<T>) => p } },
        { provide: AuthService, useValue: { user: signal({ uid: 'cris' }) } },
      ],
    });
    service = TestBed.inject(CopierService);
  });

  it('saves the settings signed by their owner, who owns the tokens the bot uses', async () => {
    await service.saveSettings({
      mode: 'dryRun',
      paused: false,
      masterAccountId: 1001,
      stops: 'distance',
      maxEntryDelaySec: 30,
    });
    expect(fb.set).toEqual([
      {
        path: 'copiers/cris',
        data: {
          mode: 'dryRun',
          paused: false,
          masterAccountId: 1001,
          stops: 'distance',
          maxEntryDelaySec: 30,
          ownerUid: 'cris',
          updatedAt: 'SERVER_TIME',
          updatedBy: 'cris',
        },
      },
    ]);
  });

  it('signs the firm rules check only when it is ticked now, and keeps it otherwise', async () => {
    const account = newCopyAccount(2002, '  Demo 2  ', false);
    await service.saveAccount(account, { checkRules: true });
    expect(fb.set[0].path).toBe('copiers/cris/copierAccounts/2002');
    expect(fb.set[0].data).toMatchObject({
      label: 'Demo 2',
      rulesCheckedAt: 'SERVER_TIME',
      rulesCheckedBy: 'cris',
    });
    const checked = { ...account, rulesCheckedAt: { kept: true } as never, rulesCheckedBy: 'cris' };
    await service.saveAccount(checked);
    expect(fb.set[1].data).toMatchObject({
      rulesCheckedAt: { kept: true },
      rulesCheckedBy: 'cris',
    });
    await service.saveAccount(checked, { clearRules: true });
    expect(fb.set[2].data).toMatchObject({ rulesCheckedAt: null, rulesCheckedBy: null });
  });

  it('removes an account and sends panic commands, "Cerrar todo" with its word', async () => {
    await service.removeAccount(2002);
    await service.command('closeAll');
    await service.command('unlinkAll');
    expect(fb.deleted).toEqual(['copiers/cris/copierAccounts/2002']);
    expect(fb.added.map((a) => a.data)).toEqual([
      { kind: 'closeAll', confirm: 'CERRAR', by: 'cris', at: 'SERVER_TIME' },
      { kind: 'unlinkAll', by: 'cris', at: 'SERVER_TIME' },
    ]);
  });

  it('reads the log newest first, one extra to know if more follow', async () => {
    fb.docs = ['b', 'a', 'z'].map((id) => ({ id, data: () => ({ action: 'open', at: 1 }) }));
    const page = await service.logPage(2);
    expect(page.items.map((e) => e.id)).toEqual(['b', 'a']);
    expect(page.hasMore).toBe(true);
    expect(firestore.orderBy).toHaveBeenCalledWith('at', 'desc');
    expect(firestore.limit).toHaveBeenCalledWith(3);
  });
});
