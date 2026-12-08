import { FundingAccount, FundingGoalLine, FundingSource } from '../../core/models/funding';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A goal line placed on the chart. */
export interface ChartGoal {
  id: string;
  label: string;
  /** Balance the line sits at. */
  level: number;
  /** 0-based color slot (`--color-goal-1` to `--color-goal-6`). */
  tone: number;
}

export const GOAL_TONES = 6;

/** Lines that follow the month (shown in the month view only). */
export function isMonthlyGoal(line: Pick<FundingGoalLine, 'kind'>): boolean {
  return line.kind !== 'balance';
}

/**
 * The month's profit an investor needs the account to make so they earn `amount` USD: the same
 * amount for a fixed return, or `amount` over their share of a % of the profit. Null when the
 * investor gets nothing from profit (no capital or 0 %).
 */
export function profitFor(source: FundingSource, size: number, amount: number): number | null {
  if (source.mode === 'fixed') return amount;
  const part = (size > 0 ? source.amount / size : 0) * (source.pct / 100);
  return part > 0 ? round2(amount / part) : null;
}

/** What a fixed-return investor is owed each month; null for a % of the profit. */
export function agreedReturn(source: FundingSource): number | null {
  return source.mode === 'fixed' ? round2((source.amount * source.pct) / 100) : null;
}

/** Balance a line sits at, given the month's starting balance; null if it can't be placed. */
export function goalLevel(
  line: FundingGoalLine,
  account: Pick<FundingAccount, 'size' | 'sources'>,
  monthStart: number,
): number | null {
  switch (line.kind) {
    case 'balance':
      return line.value;
    case 'pct':
      return round2(monthStart * (1 + line.value / 100));
    case 'investor': {
      const source = account.sources?.find((s) => s.id === line.sourceId);
      const profit = source ? profitFor(source, account.size, line.value) : null;
      return profit === null ? null : round2(monthStart + profit);
    }
  }
}

/**
 * The account's goal lines for one chart view: monthly lines only in the month view, fixed
 * balances in both. Each line keeps its color slot from its place in the list.
 */
export function chartGoals(
  account: Pick<FundingAccount, 'size' | 'sources' | 'goalLines'>,
  monthStart: number,
  monthView: boolean,
): ChartGoal[] {
  const goals: ChartGoal[] = [];
  (account.goalLines ?? []).forEach((line, i) => {
    if (!monthView && isMonthlyGoal(line)) return;
    const level = goalLevel(line, account, monthStart);
    if (level === null || !Number.isFinite(level)) return;
    goals.push({ id: line.id, label: line.label, level, tone: i % GOAL_TONES });
  });
  return goals;
}
