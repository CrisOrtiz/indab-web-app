import { DayTrades, FundingAccount, FundingDay, LiveEquity } from '../../core/models/funding';

// The numbers of the funded accounts tool, worked out from the closing balance of each day.
// Pure functions on 'YYYY-MM-DD' strings (calendar days in the user's time zone), so they test
// without a clock.

/** One recorded day with its result: the change in balance that was not money in or out. */
export interface DayResult {
  date: string;
  balance: number;
  /** Profit or loss of the day. */
  pnl: number;
  /** pnl in percent of the balance the day started with. */
  pct: number;
  deposit: number;
  withdrawal: number;
  note: string;
  /** The day's closed trades, when the cTrader sync brought them. */
  trades: DayTrades | null;
}

/** green under half the limit, yellow up to 80 %, red up to it, breached past it. */
export type RiskLevel = 'ok' | 'warn' | 'danger' | 'breached';

export interface RiskMeter {
  /** Money the limit allows. */
  limit: number;
  /** Money of it used (0 when nothing is lost). */
  used: number;
  /** used / limit, from 0. */
  ratio: number;
  level: RiskLevel;
}

/**
 * The cushion a month starts with (Cris, 2026-12-26): what earlier months left the trader beyond
 * the investors' returns and was not taken out. It covers what the investors are owed this month
 * (`covered`), and never counts toward the trader's own goal, which is already measured on the
 * balance the month starts with (Cris, 2026-12-26).
 */
export interface MonthCarry {
  /** The cushion earlier months left. */
  carried: number;
  covered: number;
  /** The cushion the month would leave if it closed now. */
  closing: number;
}

export interface MonthProgress {
  /** 'YYYY-MM'. */
  month: string;
  /** Balance when the month started (the last close before it, or the size). */
  startBalance: number;
  endBalance: number;
  pnl: number;
  pct: number;
  /** Money the monthly goal asks for. */
  goal: number;
  goalPct: number;
  /** pnl / goal, from 0 (can pass 1). */
  ratio: number;
  reached: boolean;
  /** Money still needed (0 once reached). */
  remaining: number;
  daysTraded: number;
  winningDays: number;
  best: DayResult | null;
  worst: DayResult | null;
}

export interface AccountSummary {
  balance: number;
  /** Balance minus size (all-time result, money in and out left aside). */
  totalPnl: number;
  lastDate: string | null;
  month: MonthProgress;
  /** Trading days (Monday to Friday) left in the month to reach the goal, today included if it has no close yet. */
  daysLeft: number;
  /** Money needed per remaining trading day, or 0. */
  perDay: number;
  daily: RiskMeter | null;
  drawdown: (RiskMeter & { floor: number }) | null;
  /** Evaluation progress toward its profit target, or null. */
  target: { amount: number; ratio: number; reached: boolean } | null;
  /** Balance plus the open positions' floating result, when the meters count them. */
  equity?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The account's days in date order, each with its result. */
export function dayResults(account: Pick<FundingAccount, 'size' | 'days'>): DayResult[] {
  const dates = Object.keys(account.days ?? {}).sort();
  let previous = account.size;
  return dates.map((date) => {
    const day: FundingDay = account.days[date];
    const deposit = day.deposit ?? 0;
    const withdrawal = day.withdrawal ?? 0;
    const pnl = round2(day.balance - previous - deposit + withdrawal);
    const base = previous + deposit;
    const result: DayResult = {
      date,
      balance: day.balance,
      pnl,
      pct: base > 0 ? (pnl / base) * 100 : 0,
      deposit,
      withdrawal,
      note: day.note ?? '',
      trades: day.trades ?? null,
    };
    previous = day.balance;
    return result;
  });
}

export const monthOf = (date: string) => date.slice(0, 7);

/** Monday to Friday from `from` to the end of its month, both included. */
export function tradingDaysLeft(from: string): number {
  const [y, m, d] = from.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let count = 0;
  for (let day = d; day <= last; day++) {
    const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      count++;
    }
  }
  return count;
}

/** The day after `date`. */
export function nextDay(date: string): string {
  return addDays(date, 1);
}

/** `date` moved by `days` (negative goes back). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function level(ratio: number): RiskLevel {
  if (ratio >= 1) return 'breached';
  if (ratio >= 0.8) return 'danger';
  if (ratio >= 0.5) return 'warn';
  return 'ok';
}

function meter(limit: number, used: number): RiskMeter {
  const u = Math.max(0, round2(used));
  const ratio = limit > 0 ? u / limit : 0;
  return { limit: round2(limit), used: u, ratio, level: level(ratio) };
}

/** How the account did in `month` ('YYYY-MM') against its monthly goal. */
export function monthProgress(
  account: Pick<FundingAccount, 'size' | 'days' | 'monthlyGoalPct'>,
  month: string,
  results = dayResults(account),
): MonthProgress {
  const before = results.filter((r) => monthOf(r.date) < month);
  const inMonth = results.filter((r) => monthOf(r.date) === month);
  const startBalance = before.length ? before[before.length - 1].balance : account.size;
  const endBalance = inMonth.length ? inMonth[inMonth.length - 1].balance : startBalance;
  const pnl = round2(inMonth.reduce((sum, r) => sum + r.pnl, 0));
  const goal = round2((startBalance * account.monthlyGoalPct) / 100);
  const traded = inMonth.filter((r) => r.pnl !== 0);
  const sorted = [...traded].sort((a, b) => b.pnl - a.pnl);
  return {
    month,
    startBalance,
    endBalance,
    pnl,
    pct: startBalance > 0 ? (pnl / startBalance) * 100 : 0,
    goal,
    goalPct: account.monthlyGoalPct,
    ratio: goal > 0 ? Math.max(0, pnl / goal) : 0,
    reached: goal > 0 && pnl >= goal,
    remaining: Math.max(0, round2(goal - pnl)),
    daysTraded: traded.length,
    winningDays: traded.filter((r) => r.pnl > 0).length,
    best: sorted.length && sorted[0].pnl > 0 ? sorted[0] : null,
    worst: sorted.length && sorted[sorted.length - 1].pnl < 0 ? sorted[sorted.length - 1] : null,
  };
}

/** How an account's calendar year went, for the New Year theme's "Tu 2026" (core/season). */
export interface YearRecap {
  year: number;
  /** Balance the year started with (the last close before it, or the size). */
  startBalance: number;
  endBalance: number;
  /** Sum of the days' results, money in and out left aside. */
  pnl: number;
  /** pnl over the start balance plus the year's deposits. */
  pct: number;
  daysTraded: number;
  winningDays: number;
  /** Months with recorded days, and how many of them reached the goal. */
  months: number;
  monthsMet: number;
}

/** Fewer recorded trading days than this in the year say too little to sum it up. */
export const RECAP_MIN_DAYS = 5;

/** The account's `year`, or null when it has fewer than `RECAP_MIN_DAYS` traded days in it. */
export function yearRecap(
  account: Pick<FundingAccount, 'size' | 'days' | 'monthlyGoalPct'>,
  year: number,
): YearRecap | null {
  const results = dayResults(account);
  const prefix = `${year}-`;
  const inYear = results.filter((r) => r.date.startsWith(prefix));
  const traded = inYear.filter((r) => r.pnl !== 0);
  if (traded.length < RECAP_MIN_DAYS) {
    return null;
  }
  const before = results.filter((r) => r.date < prefix);
  const startBalance = before.length ? before[before.length - 1].balance : account.size;
  const deposits = inYear.reduce((sum, r) => sum + r.deposit, 0);
  const pnl = round2(inYear.reduce((sum, r) => sum + r.pnl, 0));
  const base = startBalance + deposits;
  const months = [...new Set(inYear.map((r) => monthOf(r.date)))];
  return {
    year,
    startBalance,
    endBalance: inYear[inYear.length - 1].balance,
    pnl,
    pct: base > 0 ? (pnl / base) * 100 : 0,
    daysTraded: traded.length,
    winningDays: traded.filter((r) => r.pnl > 0).length,
    months: months.length,
    monthsMet: months.filter((m) => monthProgress(account, m, results).reached).length,
  };
}

/** Every month from the account's first day to `today`'s, newest first. */
export function monthHistory(
  account: Pick<FundingAccount, 'size' | 'days' | 'monthlyGoalPct' | 'startDate'>,
  today: string,
): MonthProgress[] {
  const results = dayResults(account);
  const first = [account.startDate, ...results.map((r) => r.date)].sort()[0];
  const months: MonthProgress[] = [];
  let [y, m] = monthOf(first).split('-').map(Number);
  const end = monthOf(today);
  for (let guard = 0; guard < 240; guard++) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month > end) break;
    months.push(monthProgress(account, month, results));
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return months.reverse();
}

/** Everything the account page and card show, as of `today` (YYYY-MM-DD). */
export function summarize(account: FundingAccount, today: string): AccountSummary {
  const results = dayResults(account);
  const last = results.length ? results[results.length - 1] : null;
  const balance = last?.balance ?? account.size;
  const month = monthProgress(account, monthOf(today), results);
  const closedToday = last?.date === today;
  const from = closedToday ? nextDay(today) : today;
  const daysLeft = monthOf(from) === monthOf(today) ? tradingDaysLeft(from) : 0;

  const todayResult = results.find((r) => r.date === today);
  const daily = account.dailyLossPct
    ? meter((account.size * account.dailyLossPct) / 100, -(todayResult?.pnl ?? 0))
    : null;

  let drawdown: AccountSummary['drawdown'] = null;
  if (account.maxDrawdownPct) {
    const limit = (account.size * account.maxDrawdownPct) / 100;
    const peak = Math.max(account.size, ...results.map((r) => r.balance));
    // Trailing floors follow the peak but, as at most firms, stop at the starting balance.
    const floor =
      account.drawdownMode === 'trailing'
        ? Math.min(peak - limit, account.size)
        : account.size - limit;
    const top = floor + limit;
    drawdown = { ...meter(limit, top - balance), floor: round2(floor) };
  }

  const target = account.profitTargetPct
    ? (() => {
        const amount = round2((account.size * account.profitTargetPct) / 100);
        const ratio = Math.max(0, (balance - account.size) / amount);
        return { amount, ratio, reached: ratio >= 1 };
      })()
    : null;

  return {
    balance,
    totalPnl: round2(balance - account.size),
    lastDate: last?.date ?? null,
    month,
    daysLeft,
    perDay: daysLeft > 0 ? round2(month.remaining / daysLeft) : 0,
    daily,
    drawdown,
    target,
  };
}

/**
 * The risk meters with the open positions counted (Cris, 2026-12-15): today's loss and the
 * drawdown are judged on the equity (cTrader's balance now plus the floating result) instead of
 * the last close. Without open positions the summary stays as it is.
 */
export function withLive(
  account: Pick<FundingAccount, 'size' | 'days'>,
  today: string,
  summary: AccountSummary,
  live: Pick<LiveEquity, 'balance' | 'floating' | 'positions'>,
): AccountSummary {
  if (!live.positions) return summary;
  const equity = round2(live.balance + live.floating);
  const results = dayResults(account);
  const before = results.filter((r) => r.date < today);
  const start = before.length ? before[before.length - 1].balance : account.size;
  const todayResult = results.find((r) => r.date === today);
  const moved = todayResult ? todayResult.deposit - todayResult.withdrawal : 0;
  const daily = summary.daily ? meter(summary.daily.limit, start + moved - equity) : null;
  const drawdown = summary.drawdown
    ? {
        ...meter(summary.drawdown.limit, summary.drawdown.floor + summary.drawdown.limit - equity),
        floor: summary.drawdown.floor,
      }
    : null;
  return { ...summary, daily, drawdown, equity };
}

/** All the user's active accounts together for this month. */
export function combine(summaries: AccountSummary[]): {
  balance: number;
  pnl: number;
  pct: number;
  goal: number;
  ratio: number;
} {
  const balance = round2(summaries.reduce((s, a) => s + a.balance, 0));
  const pnl = round2(summaries.reduce((s, a) => s + a.month.pnl, 0));
  const start = summaries.reduce((s, a) => s + a.month.startBalance, 0);
  const goal = round2(summaries.reduce((s, a) => s + a.month.goal, 0));
  return {
    balance,
    pnl,
    pct: start > 0 ? (pnl / start) * 100 : 0,
    goal,
    ratio: goal > 0 ? Math.max(0, pnl / goal) : 0,
  };
}

/** Days of `month` laid out Monday-first for the calendar, with null padding. */
export function monthGrid(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) {
    cells.push(`${month}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** `month` ('YYYY-MM') moved by `delta` months. */
export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** The calendar day (YYYY-MM-DD) clocks in `zone` show at `time` (ms). */
export function dateIn(zone: string, time = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(time));
}
