import {
  BROKER_ADJUSTMENT_MAX,
  CashFlow,
  DEFAULT_CARRY_FROM,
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
import { addMonths, dayResults, type MonthCarry, monthOf } from './funding-metrics';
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

type CapitalAccount = Pick<FundingAccount, 'days' | 'sources' | 'size'> &
  Partial<Pick<FundingAccount, 'startDate'>>;

/** The first month ('YYYY-MM') an investor's unpaid returns join their capital, or null if never. */
export function reinvestFrom(
  source: Pick<FundingSource, 'reinvest' | 'reinvestFrom'>,
): string | null {
  return source.reinvest === false ? null : (source.reinvestFrom ?? DEFAULT_CARRY_FROM);
}

/** The first month ('YYYY-MM') whose close carries a cushion, or null if the account has it off. */
export function carryFrom(
  account: Pick<FundingAccount, 'carryCushion' | 'carryFrom'>,
): string | null {
  return account.carryCushion === false ? null : (account.carryFrom ?? DEFAULT_CARRY_FROM);
}

/** The account's first month: its start or its first recorded day, whichever is earlier. */
function firstMonth(account: CapitalAccount): string | null {
  const dates = Object.keys(account.days ?? {});
  if (account.startDate) dates.push(account.startDate);
  return dates.length ? monthOf(dates.sort()[0]) : null;
}

/** Months 'YYYY-MM' from `from` to `to`, both included (none if `to` comes first). */
function monthsFrom(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to && out.length < 600; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** Each month's result (the sum of its days'). */
function monthPnls(account: Pick<FundingAccount, 'size' | 'days'>): Map<string, number> {
  const pnls = new Map<string, number>();
  for (const r of dayResults(account)) {
    pnls.set(monthOf(r.date), round2((pnls.get(monthOf(r.date)) ?? 0) + r.pnl));
  }
  return pnls;
}

/** Returns paid to each investor in `month`, by source id. */
function paidIn(
  account: Pick<FundingAccount, 'days' | 'sources'>,
  month: string,
): Map<string, number> {
  const paid = new Map<string, number>();
  for (const m of accountMoves(account, month, month)) {
    if (m.type === 'payout' && m.sourceId) {
      paid.set(m.sourceId, round2((paid.get(m.sourceId) ?? 0) + m.amount));
    }
  }
  return paid;
}

/** Capital from deposits and cash outs alone (no reinvested returns). */
function movedCapital(
  account: CapitalAccount,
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

/** Adds each investor's reinvested returns to their capital and to the total. */
function withReinvested(
  base: { sources: FundingSource[]; total: number },
  reinvested: Map<string, number>,
): { sources: FundingSource[]; total: number } {
  let added = 0;
  const sources = base.sources.map((s) => {
    const amount = Math.max(0, round2(s.amount + (reinvested.get(s.id) ?? 0)));
    added += amount - s.amount;
    return { ...s, amount };
  });
  return { sources, total: Math.max(0, round2(base.total + added)) };
}

/**
 * What each investor and the whole account had in when `month` started: an investor's amount
 * plus their contributions minus their cash outs before the month (changes count from the next
 * month), and the account size plus every deposit minus every cash out. Investors who reinvest
 * (Cris, 2026-12-26) also have every closed month's return that was not paid in that month added
 * (a payout beyond it takes capital back); `reinvested` holds those sums by source id.
 */
export function capitalAt(
  account: CapitalAccount,
  month: string,
): { sources: FundingSource[]; total: number; reinvested: Map<string, number> } {
  const reinvested = new Map<string, number>();
  const froms = (account.sources ?? []).map(reinvestFrom).filter((f): f is string => !!f);
  const first = firstMonth(account);
  if (froms.length && first) {
    const start = [first, froms.sort()[0]].sort()[1];
    const pnls = monthPnls(account);
    for (const m of monthsFrom(start, addMonths(month, -1))) {
      const capital = withReinvested(movedCapital(account, m), reinvested);
      const split = splitMonth(capital.sources, capital.total, pnls.get(m) ?? 0);
      const paid = paidIn(account, m);
      for (const r of split.rows) {
        const from = reinvestFrom(r.source);
        if (!from || m < from) continue;
        // Never below what takes their capital to zero.
        const add = Math.max(-r.source.amount, round2(r.owed - (paid.get(r.source.id) ?? 0)));
        reinvested.set(r.source.id, round2((reinvested.get(r.source.id) ?? 0) + add));
      }
    }
  }
  return { ...withReinvested(movedCapital(account, month), reinvested), reinvested };
}

export interface MonthSplit extends SourceSplit {
  /** Returns paid to each investor during the month, by source id. */
  paid: Map<string, number>;
  paidTotal: number;
  /** Profit the trader took out during the month. */
  ownWithdrawn: number;
  /** Returns of earlier months reinvested in each investor's capital, by source id. */
  reinvested: Map<string, number>;
  /**
   * For investors who reinvest this month: what joins their capital when it closes (owed minus
   * paid so far; below 0 when paid beyond it), by source id.
   */
  atClose: Map<string, number>;
}

/** A month's result split among the capital each source had when it started, and what moved. */
export function monthSplit(account: CapitalAccount, month: string, monthPnl: number): MonthSplit {
  const capital = capitalAt(account, month);
  const split = splitMonth(capital.sources, capital.total, monthPnl);
  const inMonth = accountMoves(account, month, month);
  const paid = paidIn(account, month);
  const atClose = new Map<string, number>();
  for (const r of split.rows) {
    const from = reinvestFrom(r.source);
    if (from && month >= from) {
      atClose.set(r.source.id, round2(r.owed - (paid.get(r.source.id) ?? 0)));
    }
  }
  return {
    ...split,
    paid,
    paidTotal: round2([...paid.values()].reduce((s, v) => s + v, 0)),
    ownWithdrawn: round2(
      inMonth.filter((m) => m.type === 'profit').reduce((s, m) => s + m.amount, 0),
    ),
    reinvested: capital.reinvested,
    atClose,
  };
}

/**
 * The cushion `month` starts with (Cris, 2026-12-26): from the account's carry month on, what each
 * closed month left the trader (its result minus what the investors were owed, minus the profit
 * and other money taken out) adds up, never below zero. A month the owner started from zero
 * (`cushionUse`) uses none of it. Money taken out during the month comes off it first; what is
 * left covers what the investors are owed this month, and the rest counts toward the monthly
 * goal. `closing` is what it would be if the month closed now.
 */
export function monthCarry(
  account: CapitalAccount & Pick<FundingAccount, 'carryCushion' | 'carryFrom' | 'cushionUse'>,
  month: string,
): MonthCarry {
  const none: MonthCarry = { offered: 0, carried: 0, covered: 0, toGoal: 0, closing: 0 };
  const from = carryFrom(account);
  const first = firstMonth(account);
  if (!from || !first || month < from) return none;
  const pnls = monthPnls(account);
  const step = (m: string, offered: number): MonthCarry => {
    const carried = account.cushionUse?.[m] === false ? 0 : offered;
    const split = monthSplit(account, m, pnls.get(m) ?? 0);
    const out = round2(
      accountMoves(account, m, m)
        .filter((mv) => mv.type === 'profit' || mv.type === 'other')
        .reduce((s, mv) => s + mv.amount, 0),
    );
    const available = Math.max(0, round2(carried - out));
    const covered = Math.min(available, Math.max(0, split.owedTotal));
    return {
      offered,
      carried,
      covered,
      toGoal: round2(available - covered),
      closing: Math.max(0, round2(carried + split.keeps - out)),
    };
  };
  let offered = 0;
  for (const m of monthsFrom([first, from].sort()[1], addMonths(month, -1))) {
    offered = step(m, offered).closing;
  }
  return step(month, offered);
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
  account: CapitalAccount,
  months: { month: string; pnl: number }[],
  paidFrom: string,
  paidTo: string,
): LedgerRow[] {
  const sources = account.sources ?? [];
  // Months an investor reinvests settle themselves when they close, payouts included.
  const settles = (source: FundingSource, month: string) => {
    const from = reinvestFrom(source);
    return !!from && month >= from;
  };
  const owed = new Map<string, number>();
  for (const m of months) {
    for (const r of monthSplit(account, m.month, m.pnl).rows) {
      if (settles(r.source, m.month)) continue;
      owed.set(r.source.id, (owed.get(r.source.id) ?? 0) + r.owed);
    }
  }
  const moves = accountMoves(account, paidFrom, paidTo);
  const sum = (source: FundingSource, type: MoveType) =>
    round2(
      moves
        .filter(
          (m) =>
            m.sourceId === source.id &&
            m.type === type &&
            !(type === 'payout' && settles(source, monthOf(m.date))),
        )
        .reduce((s, m) => s + m.amount, 0),
    );
  return sources.map((source) => {
    const o = round2(owed.get(source.id) ?? 0);
    const paid = sum(source, 'payout');
    return {
      source,
      owed: o,
      paid,
      pending: round2(o - paid),
      contributed: sum(source, 'contribution'),
      cashedOut: sum(source, 'cashout'),
    };
  });
}

export type PayStatus = 'paid' | 'partial' | 'pending' | 'reinvested' | 'none';

export interface MonthPay {
  month: string;
  /** Capital they had in when the month started. */
  capital: number;
  owed: number;
  /** Payouts set against this month, oldest month first. */
  paid: number;
  /** What joined their capital when the month closed (months they reinvest). */
  reinvested: number;
  status: PayStatus;
}

/**
 * One investor's return month by month (`months` oldest first, from the account's first one),
 * with every payout made to them set against the oldest unpaid month first. A month they
 * reinvest takes only that month's payouts, and the rest of what they were owed joins their
 * capital.
 */
export function investorSchedule(
  account: CapitalAccount,
  sourceId: string,
  months: { month: string; pnl: number }[],
): MonthPay[] {
  const source = (account.sources ?? []).find((s) => s.id === sourceId);
  const from = source ? reinvestFrom(source) : null;
  const settles = (month: string) => !!from && month >= from;
  const payouts = accountMoves(account).filter(
    (m) => m.type === 'payout' && m.sourceId === sourceId,
  );
  let left = round2(
    payouts.filter((m) => !settles(monthOf(m.date))).reduce((s, m) => s + m.amount, 0),
  );
  return months.map(({ month, pnl }) => {
    const split = monthSplit(account, month, pnl);
    const row = split.rows.find((r) => r.source.id === sourceId);
    const owed = row?.owed ?? 0;
    const capital = row?.source.amount ?? 0;
    if (settles(month)) {
      const paidHere = split.paid.get(sourceId) ?? 0;
      const paid = round2(Math.min(owed, paidHere));
      const reinvested = round2(Math.max(0, owed - paidHere));
      const status: PayStatus = owed <= 0 ? 'none' : paid >= owed ? 'paid' : 'reinvested';
      return { month, capital, owed, paid, reinvested, status };
    }
    const paid = round2(Math.min(owed, left));
    left = round2(left - paid);
    const status: PayStatus =
      owed <= 0 ? 'none' : paid >= owed ? 'paid' : paid > 0 ? 'partial' : 'pending';
    return { month, capital, owed, paid, reinvested: 0, status };
  });
}
