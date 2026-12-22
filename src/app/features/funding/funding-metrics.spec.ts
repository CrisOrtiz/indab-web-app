import { FundingAccount } from '../../core/models/funding';
import {
  addMonths,
  combine,
  dateIn,
  dayResults,
  monthGrid,
  monthHistory,
  monthProgress,
  summarize,
  tradingDaysLeft,
  withLive,
} from './funding-metrics';

const account = (extra: Partial<FundingAccount> = {}): FundingAccount => ({
  id: 'a1',
  ownerId: 'ana',
  ownerName: 'Ana',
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
});

describe('funding metrics', () => {
  it('works out each day leaving money in and out aside', () => {
    const days = dayResults(account());
    expect(days.map((d) => d.pnl)).toEqual([500, 300, -200, 300]);
    expect(days[1].pct).toBeCloseTo((300 / 10500) * 100);
    expect(days[2].note).toBe('Sin plan');
  });

  it('measures the month against the balance it started with', () => {
    const month = monthProgress(account(), '2026-12');
    expect(month.startBalance).toBe(10500);
    expect(month.pnl).toBe(400);
    expect(month.goal).toBe(1050);
    expect(month.remaining).toBe(650);
    expect(month.ratio).toBeCloseTo(400 / 1050);
    expect(month.reached).toBe(false);
    expect(month.daysTraded).toBe(3);
    expect(month.winningDays).toBe(2);
    expect(month.best?.date).toBe('2026-12-01');
    expect(month.worst?.date).toBe('2026-12-02');
  });

  it('uses the size for the first month and marks a reached goal', () => {
    const month = monthProgress(account(), '2026-11');
    expect(month.startBalance).toBe(10000);
    expect(month.pnl).toBe(500);
    expect(monthProgress(account({ monthlyGoalPct: 5 }), '2026-11').reached).toBe(true);
  });

  it('counts the trading days left in the month', () => {
    // Friday 4 December 2026: 4, 7-11, 14-18, 21-25, 28-31.
    expect(tradingDaysLeft('2026-12-04')).toBe(20);
    expect(tradingDaysLeft('2026-12-31')).toBe(1);
    expect(tradingDaysLeft('2026-12-05')).toBe(19);
  });

  it('summarizes the account for today', () => {
    const s = summarize(account(), '2026-12-03');
    expect(s.balance).toBe(10400);
    expect(s.totalPnl).toBe(400);
    // Today already has its close, so it counts from tomorrow: 4, 7-11, ... 28-31.
    expect(s.daysLeft).toBe(20);
    expect(s.perDay).toBe(32.5);
    expect(s.daily).toEqual({ limit: 500, used: 0, ratio: 0, level: 'ok' });
    expect(s.drawdown).toMatchObject({ floor: 9000, used: 0, level: 'ok' });
    expect(s.target).toEqual({ amount: 1000, ratio: 0.4, reached: false });
  });

  it('warns as a loss gets near the daily limit and past it', () => {
    const near = account({ days: { '2026-12-04': { balance: 9600 } } });
    expect(summarize(near, '2026-12-04').daily).toMatchObject({ used: 400, level: 'danger' });
    const past = account({ days: { '2026-12-04': { balance: 9400 } } });
    expect(summarize(past, '2026-12-04').daily?.level).toBe('breached');
    expect(summarize(near, '2026-12-05').daily?.used).toBe(0);
  });

  it('counts open positions in the daily loss and the drawdown (Cris, 2026-12-15)', () => {
    const a = account();
    const base = summarize(a, '2026-12-04');
    const live = (floating: number, positions = 1) =>
      withLive(a, '2026-12-04', base, { balance: 10400, floating, positions });
    // Last close 10,400; 300 floating loss is 300 of the 500 allowed today.
    expect(live(-300).daily).toMatchObject({ used: 300, level: 'warn' });
    expect(live(-300).equity).toBe(10100);
    expect(live(-300).drawdown).toMatchObject({ used: 0, floor: 9000 });
    // Equity 9,100: past the day's limit and 900 of the 1,000 drawdown.
    expect(live(-1300).daily?.level).toBe('breached');
    expect(live(-1300).drawdown).toMatchObject({ used: 900, level: 'danger', floor: 9000 });
    // A floating gain leaves nothing used, and no open positions leave the closes alone.
    expect(live(250).daily?.used).toBe(0);
    expect(live(-300, 0)).toBe(base);
    // A day already closed with a withdrawal starts from the close before it, less the money out.
    const closed = summarize(a, '2026-12-03');
    const after = withLive(a, '2026-12-03', closed, {
      balance: 10400,
      floating: -350,
      positions: 2,
    });
    expect(after.daily?.used).toBe(50);
  });

  it('trails the drawdown floor behind the peak, up to the size', () => {
    const trailing = account({ drawdownMode: 'trailing' });
    // Peak 10,800 - 1,000 = 9,800.
    expect(summarize(trailing, '2026-12-03').drawdown).toMatchObject({ floor: 9800, used: 400 });
    // Peak 11,500 - 1,000 = 10,500 would pass the size, so the floor stops at 10,000.
    const high = account({ drawdownMode: 'trailing', days: { '2026-12-01': { balance: 11500 } } });
    expect(summarize(high, '2026-12-01').drawdown).toMatchObject({ floor: 10000 });
    const small = account({
      drawdownMode: 'trailing',
      days: { '2026-12-01': { balance: 10300 }, '2026-12-02': { balance: 9800 } },
    });
    expect(summarize(small, '2026-12-02').drawdown).toMatchObject({
      floor: 9300,
      used: 500,
      level: 'warn',
    });
  });

  it('leaves out limits the account does not have', () => {
    const s = summarize(
      account({ dailyLossPct: null, maxDrawdownPct: null, profitTargetPct: null }),
      '2026-12-03',
    );
    expect(s.daily).toBeNull();
    expect(s.drawdown).toBeNull();
    expect(s.target).toBeNull();
  });

  it('lists every month from the start, newest first', () => {
    const history = monthHistory(account(), '2027-01-10');
    expect(history.map((m) => m.month)).toEqual(['2027-01', '2026-12', '2026-11']);
    expect(history[0].pnl).toBe(0);
    expect(history[0].startBalance).toBe(10400);
  });

  it('adds accounts together', () => {
    const a = summarize(account(), '2026-12-03');
    const b = summarize(account({ size: 5000, days: {} }), '2026-12-03');
    const all = combine([a, b]);
    expect(all.balance).toBe(15400);
    expect(all.pnl).toBe(400);
    expect(all.goal).toBe(1550);
    expect(all.pct).toBeCloseTo((400 / 15500) * 100);
  });

  it('lays out a month Monday first', () => {
    const grid = monthGrid('2026-12');
    // 1 December 2026 is a Tuesday.
    expect(grid.slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(grid.length % 7).toBe(0);
    expect(grid.filter(Boolean)).toHaveLength(31);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });

  it('reads the date in a time zone', () => {
    const late = Date.UTC(2026, 11, 5, 2, 0);
    expect(dateIn('UTC', late)).toBe('2026-12-05');
    expect(dateIn('America/La_Paz', late)).toBe('2026-12-04');
  });
});
