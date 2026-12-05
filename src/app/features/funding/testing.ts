import { vi } from 'vitest';
import { FundingAccount } from '../../core/models/funding';

/** A funded account for specs: 10K evaluation with a few December 2026 days. */
export function fundingAccount(extra: Partial<FundingAccount> = {}): FundingAccount {
  return {
    id: 'a1',
    ownerId: 'ana',
    ownerName: 'Ana Pérez',
    name: 'FTMO 10K',
    firm: 'FTMO',
    kind: 'evaluation',
    status: 'active',
    size: 10000,
    startDate: '2026-11-20',
    monthlyGoalPct: 10,
    profitTargetPct: 10,
    dailyLossPct: 5,
    maxDrawdownPct: 10,
    drawdownMode: 'static',
    visibleToMentors: false,
    days: {
      '2026-11-27': { balance: 10500 },
      '2026-12-01': { balance: 10800 },
      '2026-12-02': { balance: 10600, note: 'Sin plan' },
      '2026-12-03': { balance: 10400, withdrawal: 500 },
    },
    ...extra,
  };
}

/** A FundingService fake whose methods are spies. */
export function fakeFundingService() {
  return {
    mine: vi.fn(async () => [] as FundingAccount[]),
    shared: vi.fn(async () => [] as FundingAccount[]),
    get: vi.fn(async () => null as FundingAccount | null),
    save: vi.fn(async () => 'new-id'),
    saveDay: vi.fn(async () => undefined),
    deleteDay: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
  };
}
