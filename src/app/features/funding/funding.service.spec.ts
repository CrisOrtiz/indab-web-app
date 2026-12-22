import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { CLOUD_FUNCTIONS, FIRESTORE } from '../../core/firebase/firebase.providers';
import { FundingAccountInput, FundingDay } from '../../core/models/funding';
import { FundingService, byPosition, cleanDay } from './funding.service';
import { fundingAccount } from './testing';

const fb = vi.hoisted(() => ({
  docs: {} as Record<string, { id: string; data: object }[]>,
  batch: { update: vi.fn(), commit: vi.fn(async () => undefined) },
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, path: string) => ({ path })),
  collectionGroup: vi.fn((_db, id: string) => ({ path: `**/${id}` })),
  doc: vi.fn((parent: { path?: string }, ...rest: string[]) => {
    const parts = [parent.path, ...rest].filter(Boolean);
    return rest.length
      ? { path: parts.join('/'), id: rest.at(-1) }
      : { path: `${parent.path}/new-id`, id: 'new-id' };
  }),
  query: vi.fn((ref, ...constraints) => ({ ...ref, constraints })),
  where: vi.fn((...args) => ['where', ...args]),
  limit: vi.fn((n) => ['limit', n]),
  getDoc: vi.fn(async (ref: { path: string; id: string }) => {
    const found = Object.entries(fb.docs)
      .flatMap(([path, list]) => list.map((d) => ({ ...d, path: `${path}/${d.id}` })))
      .find((d) => d.path === ref.path);
    return { id: ref.id, exists: () => !!found, data: () => found?.data };
  }),
  getDocs: vi.fn(async (ref: { path: string }) => ({
    docs: (fb.docs[ref.path] ?? []).map((d) => ({ id: d.id, data: () => d.data })),
  })),
  setDoc: vi.fn(async () => undefined),
  updateDoc: vi.fn(async () => undefined),
  deleteDoc: vi.fn(async () => undefined),
  deleteField: vi.fn(() => 'DELETE'),
  writeBatch: vi.fn(() => fb.batch),
  serverTimestamp: vi.fn(() => 'SERVER_TIMESTAMP'),
}));

import { deleteDoc, setDoc, updateDoc, where } from 'firebase/firestore';

describe('FundingService', () => {
  let service: FundingService;
  const isAdmin = signal(false);
  const call = vi.fn();
  const input: FundingAccountInput = {
    name: '  FTMO 100K ',
    firm: ' FTMO ',
    kind: 'evaluation',
    status: 'active',
    size: 100000,
    startDate: '2026-12-01',
    monthlyGoalPct: 10,
    profitTargetPct: 10,
    dailyLossPct: 5,
    maxDrawdownPct: 10,
    drawdownMode: 'static',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    fb.docs = {};
    isAdmin.set(false);
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: CLOUD_FUNCTIONS, useValue: { call } },
        {
          provide: AuthService,
          useValue: {
            user: signal({ uid: 'ana', email: 'ana@indab.test' }),
            profile: signal({ displayName: 'Ana Pérez' }),
            isAdmin,
          },
        },
      ],
    });
    service = TestBed.inject(FundingService);
  });

  it('reads the user accounts, active ones first', async () => {
    fb.docs['users/ana/fundingAccounts'] = [
      { id: 'b', data: { name: 'B', ownerName: 'Ana', status: 'failed' } },
      { id: 'a', data: { name: 'A', ownerName: 'Ana', status: 'active' } },
    ];
    const list = await service.mine('ana');
    expect(list.map((a) => a.id)).toEqual(['a', 'b']);
    expect(list[0]).toMatchObject({ ownerId: 'ana', days: {} });
  });

  it('reads one account or null', async () => {
    fb.docs['users/ana/fundingAccounts'] = [{ id: 'a', data: { name: 'A', days: { x: 1 } } }];
    expect(await service.get('ana', 'a')).toMatchObject({ id: 'a', ownerId: 'ana' });
    expect(await service.get('ana', 'zz')).toBeNull();
  });

  it('asks staff, admins too, only for the accounts shared with them', async () => {
    fb.docs['**/fundingAccounts'] = [
      { id: 'a', data: { ownerId: 'leo', ownerName: 'Leo', name: 'A', status: 'active' } },
    ];
    expect((await service.shared())[0]).toMatchObject({ id: 'a', ownerId: 'leo' });
    expect(where).toHaveBeenCalledWith('sharedWith', 'array-contains', 'ana');
    vi.mocked(where).mockClear();
    isAdmin.set(true);
    await service.shared();
    expect(where).toHaveBeenCalledWith('sharedWith', 'array-contains', 'ana');
  });

  it('lists who can be picked and shares with exactly them', async () => {
    const mentors = [{ uid: 't1', name: 'Luis', role: 'trainer', mine: true }];
    call.mockResolvedValueOnce({ mentors });
    expect(await service.mentorChoices()).toEqual(mentors);
    expect(call).toHaveBeenCalledWith('fundingMentors');
    await service.share('a1', [
      { uid: 't1', name: 'Luis' },
      { uid: 'ad', name: 'Ana Admin' },
    ]);
    expect(updateDoc).toHaveBeenLastCalledWith(
      { path: 'users/ana/fundingAccounts/a1', id: 'a1' },
      {
        sharedWith: ['t1', 'ad'],
        sharedNames: { t1: 'Luis', ad: 'Ana Admin' },
        visibleToMentors: 'DELETE',
        updatedAt: 'SERVER_TIMESTAMP',
      },
    );
  });

  it('creates an account with no days, signed with the owner name', async () => {
    expect(await service.save(input)).toBe('new-id');
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'users/ana/fundingAccounts/new-id', id: 'new-id' },
      expect.objectContaining({
        name: 'FTMO 100K',
        firm: 'FTMO',
        ownerId: 'ana',
        ownerName: 'Ana Pérez',
        days: {},
        createdAt: 'SERVER_TIMESTAMP',
        updatedAt: 'SERVER_TIMESTAMP',
      }),
    );
  });

  it('saves settings without touching the days', async () => {
    await service.save(input, 'a1');
    const [, fields] = vi.mocked(updateDoc).mock.calls[0] as unknown as [unknown, object];
    expect(fields).not.toHaveProperty('days');
    expect(fields).not.toHaveProperty('createdAt');
  });

  it('records and deletes single days', async () => {
    await service.saveDay('a1', '2026-12-02', { balance: 101200.456, deposit: 0, note: ' ok ' });
    expect(updateDoc).toHaveBeenCalledWith(
      { path: 'users/ana/fundingAccounts/a1', id: 'a1' },
      { 'days.2026-12-02': { balance: 101200.46, note: 'ok' }, updatedAt: 'SERVER_TIMESTAMP' },
    );
    await service.deleteDay('a1', '2026-12-02');
    expect(updateDoc).toHaveBeenLastCalledWith(expect.anything(), {
      'days.2026-12-02': 'DELETE',
      updatedAt: 'SERVER_TIMESTAMP',
    });
    await service.remove('a1');
    expect(deleteDoc).toHaveBeenCalledWith({ path: 'users/ana/fundingAccounts/a1', id: 'a1' });
  });

  it('cleans a day before saving it', () => {
    expect(cleanDay({ balance: 10, withdrawal: 50, deposit: -3, note: '   ' })).toEqual({
      balance: 10,
      withdrawal: 50,
    });
    // The trade summary the cTrader sync wrote stays when the owner fixes the day.
    const trades = { count: 1, wins: 1, losses: 0, net: 5 } as FundingDay['trades'];
    expect(cleanDay({ balance: 10, trades })).toEqual({ balance: 10, trades });
    // cTrader's movements stay too, and only a deposit can say it was the opening money.
    const flows = [{ kind: 'deposit' as const, amount: 10, time: 1, opening: true as const }];
    expect(
      cleanDay({
        balance: 10,
        flows,
        moves: [
          { type: 'contribution', amount: 10, sourceId: 's1', opening: true },
          { type: 'profit', amount: 5, opening: true },
        ],
      }),
    ).toEqual({
      balance: 10,
      flows,
      moves: [
        { type: 'contribution', amount: 10, sourceId: 's1', opening: true },
        { type: 'profit', amount: 5 },
      ],
    });
  });

  it('saves a new card order with one write per account that moved', async () => {
    fb.batch.update.mockClear();
    fb.batch.commit.mockClear();
    await service.reorder([
      fundingAccount({ id: 'b', position: 1 }),
      fundingAccount({ id: 'a', position: 0 }),
      fundingAccount({ id: 'c', position: 2 }),
    ]);
    expect(fb.batch.update.mock.calls.map(([ref, data]) => [ref.path, data.position])).toEqual([
      ['users/ana/fundingAccounts/b', 0],
      ['users/ana/fundingAccounts/a', 1],
    ]);
    expect(fb.batch.commit).toHaveBeenCalledTimes(1);

    fb.batch.commit.mockClear();
    await service.reorder([fundingAccount({ id: 'a', position: 0 })]);
    expect(fb.batch.commit).not.toHaveBeenCalled();
  });
});

describe('byPosition', () => {
  it("puts the owner's order first and the accounts never moved after it", () => {
    const list = byPosition([
      fundingAccount({ id: 'new' }),
      fundingAccount({ id: 'second', position: 1 }),
      fundingAccount({ id: 'first', position: 0 }),
    ]);
    expect(list.map((a) => a.id)).toEqual(['first', 'second', 'new']);
  });
});
