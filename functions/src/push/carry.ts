// The cushion a month brings toward its goal (Cris, 2026-12-26), worked out on the server for the
// "month goal reached" notice. It mirrors `monthCarry` and `capitalAt` in the web app
// (src/app/features/funding/funding-moves.ts); keep both in step.

/** A money move of a day, as the web app stores it. */
export interface CarryMove {
  type: string;
  amount: number;
  sourceId?: string;
  opening?: boolean;
}

/** An investor in the account, as the web app stores it. */
export interface CarrySource {
  id: string;
  amount: number;
  mode: 'fixed' | 'profit';
  pct: number;
  reinvest?: boolean;
  reinvestFrom?: string;
}

/** What the cushion reads from a funded account. */
export interface CarryAccount {
  size: number;
  startDate?: string;
  days?: Record<
    string,
    { balance: number; deposit?: number; withdrawal?: number; moves?: CarryMove[] }
  >;
  sources?: CarrySource[];
  carryCushion?: boolean;
  carryFrom?: string;
  cushionUse?: Record<string, boolean>;
}

/** Where the cushion and reinvesting start when an account or investor has no month of its own. */
export const DEFAULT_CARRY_FROM = '2026-12';

const DEPOSITS = ['own', 'contribution', 'broker'];
const TYPES = [...DEPOSITS, 'payout', 'cashout', 'profit', 'other'];

const round2 = (n: number) => Math.round(n * 100) / 100;
const monthOf = (date: string) => date.slice(0, 7);

function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

function monthsFrom(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to && out.length < 600; m = addMonths(m, 1)) out.push(m);
  return out;
}

const reinvestFrom = (s: CarrySource) =>
  s.reinvest === false ? null : (s.reinvestFrom ?? DEFAULT_CARRY_FROM);

const carryFrom = (a: CarryAccount) =>
  a.carryCushion === false ? null : (a.carryFrom ?? DEFAULT_CARRY_FROM);

function firstMonth(account: CarryAccount): string | null {
  const dates = Object.keys(account.days ?? {});
  if (account.startDate) dates.push(account.startDate);
  return dates.length ? monthOf(dates.sort()[0]) : null;
}

/** Each month's result, as the account page works it out. */
function monthPnls(account: CarryAccount): Map<string, number> {
  const days = account.days ?? {};
  const pnls = new Map<string, number>();
  let previous = account.size;
  for (const date of Object.keys(days).sort()) {
    const day = days[date];
    if (typeof day?.balance !== 'number') continue;
    const pnl = round2(day.balance - previous - (day.deposit ?? 0) + (day.withdrawal ?? 0));
    pnls.set(monthOf(date), round2((pnls.get(monthOf(date)) ?? 0) + pnl));
    previous = day.balance;
  }
  return pnls;
}

/** Every move with its date: the typed ones, plus what the day's totals hold beyond them. */
function accountMoves(account: CarryAccount): (CarryMove & { month: string })[] {
  const days = account.days ?? {};
  return Object.keys(days)
    .sort()
    .flatMap((date) => {
      const day = days[date];
      const typed = (day.moves ?? []).filter(
        (m) => TYPES.includes(m.type) && Number.isFinite(m.amount) && m.amount > 0,
      );
      const sum = (deposit: boolean) =>
        typed
          .filter((m) => !m.opening && DEPOSITS.includes(m.type) === deposit)
          .reduce((s, m) => s + m.amount, 0);
      const moves: CarryMove[] = [...typed];
      const ownLeft = round2((day.deposit ?? 0) - sum(true));
      if (ownLeft > 0) moves.push({ type: 'own', amount: ownLeft });
      const otherLeft = round2((day.withdrawal ?? 0) - sum(false));
      if (otherLeft > 0) moves.push({ type: 'other', amount: otherLeft });
      return moves.map((m) => ({ ...m, month: monthOf(date) }));
    });
}

interface Capital {
  sources: CarrySource[];
  total: number;
}

function movedCapital(
  account: CarryAccount,
  moves: ReturnType<typeof accountMoves>,
  month: string,
): Capital {
  const before = moves.filter((m) => m.month < month);
  const delta = (m: CarryMove) =>
    m.opening ? 0 : m.type === 'cashout' ? -m.amount : DEPOSITS.includes(m.type) ? m.amount : 0;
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

function withReinvested(base: Capital, reinvested: Map<string, number>): Capital {
  let added = 0;
  const sources = base.sources.map((s) => {
    const amount = Math.max(0, round2(s.amount + (reinvested.get(s.id) ?? 0)));
    added += amount - s.amount;
    return { ...s, amount };
  });
  return { sources, total: Math.max(0, round2(base.total + added)) };
}

/** What each investor is owed in a month, by source id, and what the trader keeps. */
function splitMonth(capital: Capital, pnl: number): { owed: Map<string, number>; keeps: number } {
  const owed = new Map<string, number>();
  for (const s of capital.sources) {
    const share = capital.total > 0 ? s.amount / capital.total : 0;
    const value =
      s.mode === 'fixed' ? (s.amount * s.pct) / 100 : (Math.max(0, pnl) * share * s.pct) / 100;
    owed.set(s.id, round2(value));
  }
  const total = round2([...owed.values()].reduce((a, b) => a + b, 0));
  return { owed, keeps: round2(pnl - total) };
}

const paidIn = (moves: ReturnType<typeof accountMoves>, month: string, id: string) =>
  round2(
    moves
      .filter((m) => m.month === month && m.type === 'payout' && m.sourceId === id)
      .reduce((s, m) => s + m.amount, 0),
  );

/** The month's split on the capital each investor had, reinvested returns included. */
function monthSplit(
  account: CarryAccount,
  moves: ReturnType<typeof accountMoves>,
  pnls: Map<string, number>,
  month: string,
) {
  const reinvested = new Map<string, number>();
  const froms = (account.sources ?? []).map(reinvestFrom).filter((f): f is string => !!f);
  const first = firstMonth(account);
  if (froms.length && first) {
    const start = [first, froms.sort()[0]].sort()[1];
    for (const m of monthsFrom(start, addMonths(month, -1))) {
      const capital = withReinvested(movedCapital(account, moves, m), reinvested);
      const split = splitMonth(capital, pnls.get(m) ?? 0);
      for (const s of capital.sources) {
        const from = reinvestFrom(s);
        if (!from || m < from) continue;
        const add = Math.max(
          -s.amount,
          round2((split.owed.get(s.id) ?? 0) - paidIn(moves, m, s.id)),
        );
        reinvested.set(s.id, round2((reinvested.get(s.id) ?? 0) + add));
      }
    }
  }
  return splitMonth(
    withReinvested(movedCapital(account, moves, month), reinvested),
    pnls.get(month) ?? 0,
  );
}

/**
 * The part of the cushion that counts toward `month`'s goal: what earlier months left the trader
 * beyond the investors' returns and money taken out (never below zero), minus what was taken out
 * this month, minus what the investors are owed this month. 0 when the owner started the month
 * from zero or has the cushion off.
 */
export function cushionToGoal(account: CarryAccount, month: string): number {
  const from = carryFrom(account);
  const first = firstMonth(account);
  if (!from || !first || month < from) return 0;
  const moves = accountMoves(account);
  const pnls = monthPnls(account);
  const step = (m: string, offered: number) => {
    const carried = account.cushionUse?.[m] === false ? 0 : offered;
    const split = monthSplit(account, moves, pnls, m);
    const owedTotal = round2([...split.owed.values()].reduce((a, b) => a + b, 0));
    const out = round2(
      moves
        .filter((mv) => mv.month === m && (mv.type === 'profit' || mv.type === 'other'))
        .reduce((s, mv) => s + mv.amount, 0),
    );
    const available = Math.max(0, round2(carried - out));
    return {
      toGoal: round2(available - Math.min(available, Math.max(0, owedTotal))),
      closing: Math.max(0, round2(carried + split.keeps - out)),
    };
  };
  let offered = 0;
  for (const m of monthsFrom([first, from].sort()[1], addMonths(month, -1))) {
    offered = step(m, offered).closing;
  }
  return step(month, offered).toGoal;
}
