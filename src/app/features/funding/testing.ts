import { signal } from '@angular/core';
import { vi } from 'vitest';
import {
  FundingAccount,
  LinkedBrokerAccount,
  LiveFunding,
  MentorChoice,
} from '../../core/models/funding';
import type { FundingStreamStatus } from './funding-stream.service';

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
    mentorChoices: vi.fn(async () => [] as MentorChoice[]),
    share: vi.fn(async () => undefined),
    saveGoalLines: vi.fn(async () => undefined),
    setInMonthGoal: vi.fn(async () => undefined),
    setInLiveTotal: vi.fn(async () => undefined),
    reorder: vi.fn(async (_accounts: FundingAccount[]) => undefined),
  };
}

/** A BrokerLinkService fake whose methods are spies; no cTrader link by default. */
export function fakeBrokerLinkService() {
  const broker = {
    provider: 'ctrader' as const,
    ctidTraderAccountId: 1001,
    traderLogin: 5550001,
    isLive: false,
    brokerName: 'Pepperstone',
    zone: 'America/La_Paz',
    syncedAt: Date.parse('2026-12-04T10:00:00Z'),
    error: null as string | null,
  };
  return {
    linked: vi.fn(async () => null as LinkedBrokerAccount[] | null),
    start: vi.fn(async () => 'https://id.ctrader.com/my/settings/openapi/grantingaccess/?x=1'),
    complete: vi.fn(async () => [] as LinkedBrokerAccount[]),
    preview: vi.fn(async () => ({ balance: 10250, openedOn: '2026-11-20' as string | null })),
    attach: vi.fn(async () => broker),
    sync: vi.fn(async () => broker),
    equity: vi.fn(async () => ({
      balance: 10400,
      floating: 0,
      positions: 0,
      time: Date.parse('2026-12-04T15:00:00Z'),
    })),
    detach: vi.fn(async () => undefined),
    unlink: vi.fn(async () => undefined),
  };
}

/** A FundingStream for specs (Fondeos in real time): the page reads its signals. */
export function fakeStream(live: Record<string, LiveFunding> = {}) {
  return {
    available: () => true,
    live: signal<ReadonlyMap<string, LiveFunding>>(new Map(Object.entries(live))),
    status: signal<FundingStreamStatus>('live'),
    failed: signal<ReadonlySet<string>>(new Set()),
    follow: vi.fn(),
    stop: vi.fn(),
    onClosed: undefined as ((id: string) => void) | undefined,
  };
}
