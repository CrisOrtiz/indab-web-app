import { describe, expect, it } from 'vitest';
import {
  MAX_DAY_FLOWS,
  MAX_DAY_SYMBOLS,
  MAX_NOTE,
  type SyncedDay,
  cleanNote,
  dailyCloses,
  dateIn,
  dayTrades,
  dropOpening,
  fitMoves,
  keepEarlierFlows,
  opening,
  toEvents,
} from './balances.js';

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
      '2026-12-01': {
        balance: 10123.45,
        deposit: 10000,
        flows: [{ kind: 'deposit', amount: 10000, time: t('2026-12-01T12:00:00Z') }],
      },
      '2026-12-02': { balance: 9900 },
      '2026-12-04': {
        balance: 8890,
        withdrawal: 1000,
        flows: [{ kind: 'withdrawal', amount: 1000, time: t('2026-12-04T13:00:00Z') }],
      },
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
      '2026-12-05': {
        balance: 5010,
        deposit: 5000,
        flows: [{ kind: 'deposit', amount: 5000, time: t('2026-12-05T13:00:00Z') }],
      },
    });
  });

  it('formats dates in a zone', () => {
    expect(dateIn('America/La_Paz', t('2026-12-03T02:00:00Z'))).toBe('2026-12-02');
    expect(dateIn('UTC', t('2026-12-03T02:00:00Z'))).toBe('2026-12-03');
  });

  it('finds where an account created from cTrader starts', () => {
    const events = toEvents(
      [
        {
          dealId: 1,
          executionTimestamp: t('2026-12-03T15:00:00Z'),
          closePositionDetail: {
            balance: 1020000,
            grossProfit: 21000,
            swap: -500,
            commission: -500,
            moneyDigits: 2,
          },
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
      ],
    );
    // Opened in range: the first deposit is the size, from that day.
    expect(opening(events, 'UTC', '2026-11-01', 10200)).toEqual({
      size: 10000,
      startDate: '2026-12-01',
      openingDeposit: 10000,
    });
    // Started later: the balance before the first trade on or after the start.
    expect(opening(events, 'UTC', '2026-12-02', 10200)).toEqual({
      size: 10000,
      startDate: '2026-12-02',
      openingDeposit: 0,
    });
    // Nothing happened since: the current balance.
    expect(opening(events, 'UTC', '2026-12-04', 10200)).toEqual({
      size: 10200,
      startDate: '2026-12-04',
      openingDeposit: 0,
    });
  });

  it('sums each day closed trades in the account zone, by symbol, with the best and worst', () => {
    const close = (
      id: number,
      iso: string,
      symbolId: number,
      tradeSide: number,
      gross: number,
      extra: { swap?: number; commission?: number } = {},
    ) => ({
      dealId: id,
      executionTimestamp: t(iso),
      symbolId,
      tradeSide,
      closePositionDetail: {
        balance: 0,
        grossProfit: gross * 100,
        swap: (extra.swap ?? 0) * 100,
        commission: (extra.commission ?? 0) * 100,
        moneyDigits: 2,
      },
    });
    const days = dayTrades(
      [
        close(1, '2026-12-08T13:00:00Z', 41, 2, 120, { commission: -2 }),
        close(2, '2026-12-08T15:30:00Z', 41, 1, -50, { swap: -1, commission: -2 }),
        close(3, '2026-12-08T18:00:00Z', 1, 2, 10),
        // Opening deals don't count.
        { dealId: 4, executionTimestamp: t('2026-12-08T19:00:00Z'), symbolId: 41, tradeSide: 1 },
        // 02:00 UTC on the 9th is the 8th in La Paz.
        close(5, '2026-12-09T02:00:00Z', 7, 1, 0),
        close(6, '2026-12-09T14:00:00Z', 41, 1, -30),
      ],
      'America/La_Paz',
      { 41: 'XAUUSD', 1: 'EURUSD' },
    );
    expect(Object.keys(days)).toEqual(['2026-12-08', '2026-12-09']);
    expect(days['2026-12-08']).toEqual({
      count: 4,
      wins: 2,
      losses: 1,
      net: 75,
      gross: 80,
      swap: -1,
      costs: -4,
      best: { symbol: 'XAUUSD', side: 'buy', net: 118, time: t('2026-12-08T13:00:00Z') },
      worst: { symbol: 'XAUUSD', side: 'sell', net: -53, time: t('2026-12-08T15:30:00Z') },
      symbols: [
        { symbol: 'XAUUSD', trades: 2, net: 65 },
        { symbol: 'EURUSD', trades: 1, net: 10 },
        { symbol: '#7', trades: 1, net: 0 },
      ],
      moreSymbols: 0,
      first: t('2026-12-08T13:00:00Z'),
      last: t('2026-12-09T02:00:00Z'),
    });
    expect(days['2026-12-09']).toMatchObject({ count: 1, wins: 0, best: null, net: -30 });
  });

  it('keeps the most traded symbols of a day and counts the rest', () => {
    const deals = Array.from({ length: MAX_DAY_SYMBOLS + 2 }, (_, i) => ({
      dealId: i,
      executionTimestamp: t('2026-12-08T15:00:00Z') + i,
      symbolId: i,
      tradeSide: 2,
      closePositionDetail: { balance: 0, grossProfit: 100, moneyDigits: 2 },
    }));
    const day = dayTrades(deals, 'UTC')['2026-12-08'];
    expect(day.symbols).toHaveLength(MAX_DAY_SYMBOLS);
    expect(day.moreSymbols).toBe(2);
  });

  it('keeps the note the broker wrote on a cash flow, as one short line', () => {
    const events = toEvents(
      [],
      [
        {
          operationType: 0,
          balance: 28995,
          delta: 12,
          changeBalanceTimestamp: t('2026-12-22T22:49:00Z'),
          moneyDigits: 2,
          externalNote: '  Commission\n correction ',
        },
        {
          operationType: 0,
          balance: 53995,
          delta: 25000,
          changeBalanceTimestamp: t('2026-12-22T23:00:00Z'),
          moneyDigits: 2,
          externalNote: '   ',
        },
      ],
    );
    expect(dailyCloses(events, 'America/La_Paz')['2026-12-22'].flows).toEqual([
      {
        kind: 'deposit',
        amount: 0.12,
        time: t('2026-12-22T22:49:00Z'),
        note: 'Commission correction',
      },
      { kind: 'deposit', amount: 250, time: t('2026-12-22T23:00:00Z') },
    ]);
    expect(cleanNote(undefined)).toBeUndefined();
    expect(cleanNote(42)).toBeUndefined();
    const long = cleanNote('x'.repeat(500))!;
    expect(long).toHaveLength(MAX_NOTE);
    expect(long.endsWith('…')).toBe(true);
  });

  it('keeps a move marked as a broker adjustment as a deposit of the day', () => {
    const day = { deposit: 0.12, flows: [{ kind: 'deposit' as const, amount: 0.12, time: 1 }] };
    expect(fitMoves([{ type: 'broker', amount: 0.12 }], day)).toEqual([
      { type: 'broker', amount: 0.12 },
    ]);
  });

  it('keeps only the totals of a day with too many cash flows', () => {
    const flows = Array.from({ length: MAX_DAY_FLOWS + 1 }, (_, i) => ({
      operationType: 0,
      balance: (i + 1) * 100,
      delta: 100,
      changeBalanceTimestamp: t('2026-12-05T13:00:00Z') + i,
      moneyDigits: 2,
    }));
    const days = dailyCloses(toEvents([], flows), 'UTC');
    expect(days['2026-12-05']).toEqual({ balance: 11, deposit: 11 });
  });

  it('marks the deposit that opened the account instead of counting it', () => {
    const day: SyncedDay = {
      balance: 10500,
      deposit: 10500,
      flows: [
        { kind: 'deposit', amount: 10000, time: 1 },
        { kind: 'deposit', amount: 500, time: 2 },
      ],
    };
    dropOpening(day, 10000);
    expect(day).toEqual({
      balance: 10500,
      deposit: 500,
      flows: [
        { kind: 'deposit', amount: 10000, time: 1, opening: true },
        { kind: 'deposit', amount: 500, time: 2 },
      ],
    });
  });

  it('keeps the typed moves that fit what cTrader recorded that day', () => {
    const day: SyncedDay = {
      balance: 1,
      deposit: 500,
      withdrawal: 100,
      flows: [
        { kind: 'deposit', amount: 250, time: 1, opening: true },
        { kind: 'deposit', amount: 500, time: 2 },
        { kind: 'withdrawal', amount: 100, time: 3 },
      ],
    };
    expect(
      fitMoves(
        [
          { type: 'contribution', amount: 250, sourceId: 's1', opening: true },
          // Typed on top of the opening deposit: cTrader never saw it.
          { type: 'contribution', amount: 250, sourceId: 's1', opening: true },
          { type: 'own', amount: 500 },
          { type: 'contribution', amount: 1, sourceId: 's1' },
          { type: 'payout', amount: 100, sourceId: 's1' },
          { type: 'other', amount: 0 },
        ],
        day,
      ),
    ).toEqual([
      { type: 'contribution', amount: 250, sourceId: 's1', opening: true },
      { type: 'own', amount: 500 },
      { type: 'payout', amount: 100, sourceId: 's1' },
    ]);
    expect(fitMoves(undefined, day)).toEqual([]);
  });

  it('turns a deposit typed for the opening money into its category', () => {
    const day: SyncedDay = {
      balance: 250,
      flows: [{ kind: 'deposit', amount: 250, time: 1, opening: true }],
    };
    expect(fitMoves([{ type: 'contribution', amount: 250, sourceId: 's1' }], day)).toEqual([
      { type: 'contribution', amount: 250, sourceId: 's1', opening: true },
    ]);
    expect(fitMoves([{ type: 'own', amount: 300 }], day)).toEqual([]);
  });

  it('keeps the cash flows a re-read that starts partway through the day missed', () => {
    const day: SyncedDay = {
      balance: 900,
      withdrawal: 100,
      flows: [{ kind: 'withdrawal', amount: 100, time: 50 }],
    };
    keepEarlierFlows(
      day,
      {
        balance: 1000,
        deposit: 300,
        flows: [
          { kind: 'deposit', amount: 700, time: 5, opening: true },
          { kind: 'deposit', amount: 300, time: 10 },
          { kind: 'withdrawal', amount: 100, time: 50 },
        ],
      },
      40,
    );
    expect(day).toEqual({
      balance: 900,
      deposit: 300,
      withdrawal: 100,
      flows: [
        { kind: 'deposit', amount: 700, time: 5, opening: true },
        { kind: 'deposit', amount: 300, time: 10 },
        { kind: 'withdrawal', amount: 100, time: 50 },
      ],
    });
  });
});
