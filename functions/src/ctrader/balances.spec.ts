import { describe, expect, it } from 'vitest';
import { dailyCloses, dateIn, toEvents } from './balances.js';

const t = (iso: string) => Date.parse(iso);

describe('balances', () => {
  it('turns closing deals and cash flows into each day close in the account zone', () => {
    const events = toEvents(
      [
        {
          dealId: 1,
          executionTimestamp: t('2026-12-01T15:00:00Z'),
          closePositionDetail: { balance: 1005000, moneyDigits: 2 },
        },
        {
          dealId: 2,
          executionTimestamp: t('2026-12-01T20:00:00Z'),
          closePositionDetail: { balance: '1012345', moneyDigits: 2 },
        },
        // Opening deal: no balance change.
        { dealId: 3, executionTimestamp: t('2026-12-02T14:00:00Z') },
        // 02:00 UTC on the 3rd is still the 2nd in La Paz (UTC-4).
        {
          dealId: 4,
          executionTimestamp: t('2026-12-03T02:00:00Z'),
          closePositionDetail: { balance: 990000 },
        },
      ],
      [
        {
          operationType: 0,
          balance: 1000000,
          delta: 1000000,
          changeBalanceTimestamp: t('2026-12-01T12:00:00Z'),
          moneyDigits: 2,
        },
        {
          operationType: 1,
          balance: 890000,
          delta: -100000,
          changeBalanceTimestamp: t('2026-12-04T13:00:00Z'),
          moneyDigits: 2,
        },
        // A commission adjustment moves the balance but is neither deposit nor withdrawal.
        {
          operationType: 3,
          balance: 889000,
          delta: -1000,
          changeBalanceTimestamp: t('2026-12-04T14:00:00Z'),
          moneyDigits: 2,
        },
      ],
    );
    expect(dailyCloses(events, 'America/La_Paz', { date: '2026-12-05', balance: 8900.5 })).toEqual({
      '2026-12-01': { balance: 10123.45, deposit: 10000 },
      '2026-12-02': { balance: 9900 },
      '2026-12-04': { balance: 8890, withdrawal: 1000 },
      '2026-12-05': { balance: 8900.5 },
    });
  });

  it('keeps today deposits when it sets the current balance', () => {
    const events = toEvents(
      [],
      [
        {
          operationType: 0,
          balance: 500000,
          delta: 500000,
          changeBalanceTimestamp: t('2026-12-05T13:00:00Z'),
          moneyDigits: 2,
        },
      ],
    );
    expect(dailyCloses(events, 'UTC', { date: '2026-12-05', balance: 5010 })).toEqual({
      '2026-12-05': { balance: 5010, deposit: 5000 },
    });
  });

  it('formats dates in a zone', () => {
    expect(dateIn('America/La_Paz', t('2026-12-03T02:00:00Z'))).toBe('2026-12-02');
    expect(dateIn('UTC', t('2026-12-03T02:00:00Z'))).toBe('2026-12-03');
  });
});
