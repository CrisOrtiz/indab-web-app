import {
  SNAPSHOT_BARS,
  SNAPSHOT_PREFIX,
  SNAPSHOT_SERIES,
  TradeSnapshot,
  clearSnapshots,
  readSnapshot,
  seriesKey,
  withSeries,
  writeSnapshot,
} from './trade-snapshot';

const bar = (time: number) => ({ time, open: 1, high: 2, low: 1, close: 2 });

const snap = (extra: Partial<TradeSnapshot> = {}): TradeSnapshot => ({
  v: 1,
  at: Date.UTC(2026, 11, 12, 15, 40),
  accounts: [
    {
      ctidTraderAccountId: 1001,
      isLive: false,
      traderLogin: 5550001,
      brokerName: 'Pepperstone',
      tradable: true,
    },
  ],
  accountId: 1001,
  symbols: [{ id: 41, name: 'XAUUSD', description: '' }],
  known: [],
  symbolId: 41,
  period: 'M15',
  state: null,
  history: null,
  bars: [{ key: '41:M15', bars: [bar(600)] }],
  ...extra,
});

describe('trade snapshot', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the last bars of the newest series only', () => {
    const many = Array.from({ length: SNAPSHOT_BARS + 50 }, (_, i) => bar(i * 60));
    let series = withSeries([], seriesKey(41, 'M15'), many);
    expect(series).toHaveLength(1);
    expect(series[0].bars).toHaveLength(SNAPSHOT_BARS);
    expect(series[0].bars.at(-1)!.time).toBe((SNAPSHOT_BARS + 49) * 60);

    // Nothing read: what was kept stays.
    expect(withSeries(series, '41:M15', [])).toBe(series);

    for (let id = 1; id <= SNAPSHOT_SERIES + 2; id++) {
      series = withSeries(series, seriesKey(id, 'H1'), [bar(id)]);
    }
    expect(series).toHaveLength(SNAPSHOT_SERIES);
    expect(series.map((s) => s.key)).not.toContain('41:M15');
    expect(series.at(-1)!.key).toBe(`${SNAPSHOT_SERIES + 2}:H1`);

    // A series read again moves to the end.
    series = withSeries(series, '3:H1', [bar(9)]);
    expect(series.at(-1)).toEqual({ key: '3:H1', bars: [bar(9)] });
    expect(series).toHaveLength(SNAPSHOT_SERIES);
  });

  it('reads back what it wrote, per user', () => {
    writeSnapshot('u1', snap());
    expect(readSnapshot('u1')).toEqual(snap());
    expect(readSnapshot('u2')).toBeNull();
    expect(readSnapshot(null)).toBeNull();
    writeSnapshot(null, snap());
    expect(localStorage.length).toBe(1);
  });

  it('ignores kept data it cannot trust', () => {
    localStorage.setItem(SNAPSHOT_PREFIX + 'u1', '{not json');
    expect(readSnapshot('u1')).toBeNull();
    localStorage.setItem(SNAPSHOT_PREFIX + 'u1', JSON.stringify({ ...snap(), v: 2 }));
    expect(readSnapshot('u1')).toBeNull();
    localStorage.setItem(SNAPSHOT_PREFIX + 'u1', JSON.stringify(snap({ accountId: 9 })));
    expect(readSnapshot('u1')).toBeNull();
    localStorage.setItem(SNAPSHOT_PREFIX + 'u1', JSON.stringify({ ...snap(), bars: null }));
    expect(readSnapshot('u1')).toBeNull();
  });

  it('forgets every user on sign-out, leaving other keys alone', () => {
    writeSnapshot('u1', snap());
    writeSnapshot('u2', snap());
    localStorage.setItem('indab.timeZone', 'UTC');
    clearSnapshots();
    expect(readSnapshot('u1')).toBeNull();
    expect(readSnapshot('u2')).toBeNull();
    expect(localStorage.getItem('indab.timeZone')).toBe('UTC');
  });
});
