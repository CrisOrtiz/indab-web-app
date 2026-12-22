import {
  BROKER_ADJUSTMENT_MAX,
  CashFlow,
  DEPOSIT_MOVES,
  FundingAccount,
  FundingDay,
  FundingMove,
  FundingSource,
  INVESTOR_MOVES,
  MOVE_TYPES,
  MoveType,
} from '../../core/models/funding';
import type { Messages } from '../../core/i18n/messages/es';
import { money } from './funding-format';
import { monthOf } from './funding-metrics';
import { SourceSplit, splitMonth } from './funding-sources';

// Money in and out of a funded account by purpose: own deposits, investors' capital, returns
// paid to investors, investors' cash outs and the trader's own profit withdrawals.

const round2 = (n: number) => Math.round(n * 100) / 100;

export const isDeposit = (type: MoveType) => DEPOSIT_MOVES.includes(type);
export const isInvestorMove = (type: MoveType) => INVESTOR_MOVES.includes(type);

/**
 * The day's moves: the typed ones, plus what the totals hold beyond them (an own deposit or
 * another withdrawal), e.g. days saved before moves existed or totals from a broker sync. A move
 * on the deposit that opened a connected account stays in the list but outside the totals.
 */
export function movesOf(day: FundingDay): FundingMove[] {
  const typed = (day.moves ?? []).filter(
    (m) => MOVE_TYPES.includes(m.type) && Number.isFinite(m.amount) && m.amount > 0,
  );
  const sum = (deposit: boolean) =>
    typed
      .filter((m) => !m.opening && isDeposit(m.type) === deposit)
      .reduce((s, m) => s + m.amount, 0);
  const moves = [...typed];
  const ownLeft = round2((day.deposit ?? 0) - sum(true));
  if (ownLeft > 0) moves.push({ type: 'own', amount: ownLeft });
  const otherLeft = round2((day.withdrawal ?? 0) - sum(false));
  if (otherLeft > 0) moves.push({ type: 'other', amount: otherLeft });
  return moves;
}

/** Deposit and withdrawal totals of a list of moves (the opening deposit is the size, not one). */
export function moveTotals(moves: FundingMove[]): { deposit: number; withdrawal: number } {
  let deposit = 0;
  let withdrawal = 0;
  for (const m of moves) {
    if (m.opening) continue;
    if (isDeposit(m.type)) deposit += m.amount;
    else withdrawal += m.amount;
  }
  return { deposit: round2(deposit), withdrawal: round2(withdrawal) };
}

/**
 * A deposit or withdrawal of a connected account's day as cTrader recorded it, with what the
 * owner said it was for. The amount comes from cTrader; only `type` and `sourceId` are theirs.
 */
export interface BrokerRow {
  kind: CashFlow['kind'];
  amount: number;
  /** When cTrader recorded it (ms); null when only the day's total is known. */
  time: number | null;
  /** The deposit that opened the account (its size). */
  opening: boolean;
  /** The note the broker wrote on it in cTrader. */
  note?: string;
  type: MoveType;
  sourceId?: string;
}

const sameAmount = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * What a cTrader movement is until the owner says: a withdrawal is another withdrawal; a deposit
 * is an own deposit, unless it is a few cents cTrader recorded on its own (not the opening
 * deposit), which is the broker's adjustment. Both count the same; only the label differs.
 */
function defaultType(slot: Pick<BrokerRow, 'kind' | 'amount' | 'time' | 'opening'>): MoveType {
  if (slot.kind === 'withdrawal') return 'other';
  return !slot.opening && slot.time != null && slot.amount < BROKER_ADJUSTMENT_MAX
    ? 'broker'
    : 'own';
}

/**
 * The money moves of a connected account's day, one row per deposit or withdrawal cTrader
 * recorded, each with the category the owner gave it (an own deposit or another withdrawal until
 * they say). Days synced before each movement was kept show one row per total, or the moves typed
 * for it when they add up to it.
 */
export function brokerRows(day: FundingDay | undefined): BrokerRow[] {
  if (!day) return [];
  const typed = (day.moves ?? []).filter(
    (m) => MOVE_TYPES.includes(m.type) && Number.isFinite(m.amount) && m.amount > 0,
  );
  const flows = day.flows ?? [];
  const sumFlows = (kind: CashFlow['kind']) =>
    round2(flows.filter((f) => f.kind === kind && !f.opening).reduce((s, f) => s + f.amount, 0));
  const exact =
    flows.length > 0 &&
    sumFlows('deposit') === round2(day.deposit ?? 0) &&
    sumFlows('withdrawal') === round2(day.withdrawal ?? 0);
  type Slot = Pick<BrokerRow, 'kind' | 'amount' | 'time' | 'opening' | 'note'>;
  const slots: Slot[] = flows
    .filter((f) => exact || f.opening)
    .map((f) => ({
      kind: f.kind,
      amount: f.amount,
      time: f.time,
      opening: !!f.opening,
      ...(f.note ? { note: f.note } : {}),
    }));
  if (!exact) {
    for (const kind of ['deposit', 'withdrawal'] as const) {
      const total = round2((kind === 'deposit' ? day.deposit : day.withdrawal) ?? 0);
      if (total <= 0) continue;
      const parts = typed.filter((m) => !m.opening && isDeposit(m.type) === (kind === 'deposit'));
      const split = sameAmount(
        parts.reduce((s, m) => s + m.amount, 0),
        total,
      );
      for (const amount of split ? parts.map((m) => m.amount) : [total]) {
        slots.push({ kind, amount, time: null, opening: false });
      }
    }
  }
  const used = new Set<FundingMove>();
  return slots.map((slot) => {
    const deposit = slot.kind === 'deposit';
    const move = typed.find(
      (m) =>
        !used.has(m) &&
        isDeposit(m.type) === deposit &&
        !!m.opening === slot.opening &&
        sameAmount(m.amount, slot.amount),
    );
    if (move) used.add(move);
    return {
      ...slot,
      type: move?.type ?? defaultType(slot),
      ...(move?.sourceId ? { sourceId: move.sourceId } : {}),
    };
  });
}

/** One money move of a day as a short label's parts, for the day list and its summary. */
export interface MoveTag extends FundingMove {
  sourceName?: string;
}

/** What a day's money was for, with investors' names. */
export function dayMoveTags(
  account: Pick<FundingAccount, 'days' | 'sources'>,
  date: string,
): MoveTag[] {
  const day = account.days?.[date];
  if (!day) return [];
  const names = new Map((account.sources ?? []).map((s) => [s.id, s.name]));
  // cTrader's movements show one by one, the opening deposit included.
  const moves: FundingMove[] = day.flows?.length
    ? brokerRows(day).map((r) => ({
        type: r.type,
        amount: r.amount,
        ...(r.sourceId ? { sourceId: r.sourceId } : {}),
        ...(r.opening ? { opening: true as const } : {}),
      }))
    : movesOf(day);
  return moves.map((m) => ({
    ...m,
    ...(m.sourceId && names.has(m.sourceId) ? { sourceName: names.get(m.sourceId) } : {}),
  }));
}

/** "Apertura · Aporte de inversor · Abner Aliaga $250.00": a day's money, one label per move. */
export function dayMoveLabels(
  account: Pick<FundingAccount, 'days' | 'sources'>,
  date: string,
  t: Messages['funding']['moves'],
): string[] {
  return dayMoveTags(account, date).map((m) =>
    t.tag(t.types[m.type], money(m.amount), m.sourceName ?? '', !!m.opening),
  );
}

export interface AccountMove extends FundingMove {
  date: string;
  /** The investor's name, for investor moves. */
  sourceName?: string;
}

/** Every move of the account in date order, optionally only months `from` to `to`. */
export function accountMoves(
  account: Pick<FundingAccount, 'days' | 'sources'>,
  from = '',
  to = '9999-99',
): AccountMove[] {
  const names = new Map((account.sources ?? []).map((s) => [s.id, s.name]));
  return Object.keys(account.days ?? {})
    .sort()
    .filter((date) => monthOf(date) >= from && monthOf(date) <= to)
    .flatMap((date) =>
      movesOf(account.days[date]).map((m) => ({
        ...m,
        date,
        ...(m.sourceId && names.has(m.sourceId) ? { sourceName: names.get(m.sourceId) } : {}),
      })),
    );
}

/**
 * What each investor and the whole account had in when `month` started: an investor's amount
 * plus their contributions minus their cash outs before the month (changes count from the next
 * month), and the account size plus every deposit minus every cash out.
 */
export function capitalAt(
  account: Pick<FundingAccount, 'days' | 'sources' | 'size'>,
  month: string,
): { sources: FundingSource[]; total: number } {
  const before = accountMoves(account).filter((m) => monthOf(m.date) < month);
  // The opening deposit is already the size (and the investors' amounts), never capital added.
  const delta = (m: AccountMove) =>
    m.opening ? 0 : m.type === 'cashout' ? -m.amount : isDeposit(m.type) ? m.amount : 0;
  const total = round2(account.size + before.reduce((s, m) => s + delta(m), 0));
  const sources = (account.sources ?? []).map((s) => ({
    ...s,
    amount: Math.max(
      0,
      round2(
        s.amount + before.filter((m) => m.sourceId === s.id).reduce((t, m) => t + delta(m), 0),
      ),
    ),
  }));
  return { sources, total: Math.max(0, total) };
}

export interface MonthSplit extends SourceSplit {
  /** Returns paid to each investor during the month, by source id. */
  paid: Map<string, number>;
  paidTotal: number;
  /** Profit the trader took out during the month. */
  ownWithdrawn: number;
}

/** A month's result split among the capital each source had when it started, and what moved. */
export function monthSplit(
  account: Pick<FundingAccount, 'days' | 'sources' | 'size'>,
  month: string,
  monthPnl: number,
): MonthSplit {
  const capital = capitalAt(account, month);
  const split = splitMonth(capital.sources, capital.total, monthPnl);
  const inMonth = accountMoves(account, month, month);
  const paid = new Map<string, number>();
  for (const m of inMonth) {
    if (m.type === 'payout' && m.sourceId) {
      paid.set(m.sourceId, round2((paid.get(m.sourceId) ?? 0) + m.amount));
    }
  }
  return {
    ...split,
    paid,
    paidTotal: round2([...paid.values()].reduce((s, v) => s + v, 0)),
    ownWithdrawn: round2(
      inMonth.filter((m) => m.type === 'profit').reduce((s, m) => s + m.amount, 0),
    ),
  };
}

export interface LedgerRow {
  source: FundingSource;
  /** Owed over the months, by the same rules as each month's split. */
  owed: number;
  /** Returns paid (payouts) over the same time. */
  paid: number;
  /** owed - paid (negative = paid ahead). */
  pending: number;
  contributed: number;
  cashedOut: number;
}

/**
 * What each investor was owed over `months` (results by 'YYYY-MM') and what was paid to them
 * between the first of those months and `paidTo` ('YYYY-MM', included).
 */
export function investorLedger(
  account: Pick<FundingAccount, 'days' | 'sources' | 'size'>,
  months: { month: string; pnl: number }[],
  paidFrom: string,
  paidTo: string,
): LedgerRow[] {
  const sources = account.sources ?? [];
  const owed = new Map<string, number>();
  for (const m of months) {
    for (const r of monthSplit(account, m.month, m.pnl).rows) {
      owed.set(r.source.id, (owed.get(r.source.id) ?? 0) + r.owed);
    }
  }
  const moves = accountMoves(account, paidFrom, paidTo);
  const sum = (id: string, type: MoveType) =>
    round2(
      moves.filter((m) => m.sourceId === id && m.type === type).reduce((s, m) => s + m.amount, 0),
    );
  return sources.map((source) => {
    const o = round2(owed.get(source.id) ?? 0);
    const paid = sum(source.id, 'payout');
    return {
      source,
      owed: o,
      paid,
      pending: round2(o - paid),
      contributed: sum(source.id, 'contribution'),
      cashedOut: sum(source.id, 'cashout'),
    };
  });
}

export type PayStatus = 'paid' | 'partial' | 'pending' | 'none';

export interface MonthPay {
  month: string;
  /** Capital they had in when the month started. */
  capital: number;
  owed: number;
  /** Payouts set against this month, oldest month first. */
  paid: number;
  status: PayStatus;
}

/**
 * One investor's return month by month (`months` oldest first, from the account's first one),
 * with every payout made to them set against the oldest unpaid month first.
 */
export function investorSchedule(
  account: Pick<FundingAccount, 'days' | 'sources' | 'size'>,
  sourceId: string,
  months: { month: string; pnl: number }[],
): MonthPay[] {
  let left = round2(
    accountMoves(account)
      .filter((m) => m.type === 'payout' && m.sourceId === sourceId)
      .reduce((s, m) => s + m.amount, 0),
  );
  return months.map(({ month, pnl }) => {
    const split = monthSplit(account, month, pnl);
    const row = split.rows.find((r) => r.source.id === sourceId);
    const owed = row?.owed ?? 0;
    const paid = round2(Math.min(owed, left));
    left = round2(left - paid);
    const status: PayStatus =
      owed <= 0 ? 'none' : paid >= owed ? 'paid' : paid > 0 ? 'partial' : 'pending';
    return { month, capital: row?.source.amount ?? 0, owed, paid, status };
  });
}
