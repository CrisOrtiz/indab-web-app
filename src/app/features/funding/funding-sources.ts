import { FundingSource } from '../../core/models/funding';

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface SourceShare {
  source: FundingSource;
  /** Part of the account size, 0 to 1. */
  share: number;
  /** What the month owes this investor (never negative). */
  owed: number;
}

export interface SourceSplit {
  rows: SourceShare[];
  /** The trader's own capital and share. */
  own: { amount: number; share: number };
  /** Owed to all investors this month. */
  owedTotal: number;
  /** The month's result minus what is owed: what the trader keeps (can be negative). */
  keeps: number;
  /** What fixed returns alone need this month, profit or not. */
  fixedTotal: number;
}

/**
 * Splits a month's result among the account's capital sources. Each investor's share is their
 * amount over the account size. Fixed returns are owed whatever the month did; profit returns
 * are a % of the investor's share of a positive month (a losing month owes them nothing).
 */
export function splitMonth(sources: FundingSource[], size: number, monthPnl: number): SourceSplit {
  const rows = sources.map((source) => {
    const share = size > 0 ? source.amount / size : 0;
    const owed =
      source.mode === 'fixed'
        ? (source.amount * source.pct) / 100
        : (Math.max(0, monthPnl) * share * source.pct) / 100;
    return { source, share, owed: round2(owed) };
  });
  const invested = sources.reduce((sum, s) => sum + s.amount, 0);
  const owedTotal = round2(rows.reduce((sum, r) => sum + r.owed, 0));
  const fixedTotal = round2(
    rows.filter((r) => r.source.mode === 'fixed').reduce((s, r) => s + r.owed, 0),
  );
  const ownAmount = Math.max(0, size - invested);
  return {
    rows,
    own: { amount: ownAmount, share: size > 0 ? ownAmount / size : 0 },
    owedTotal,
    keeps: round2(monthPnl - owedTotal),
    fixedTotal,
  };
}
