import {
  BALANCE_DEPOSIT,
  BALANCE_WITHDRAW,
  type Deal,
  type DepositWithdraw,
  type Num,
  money,
} from './protocol.js';

/** What a day of a funded account looks like (same shape as the app's FundingDay). */
export interface SyncedDay {
  balance: number;
  deposit?: number;
  withdrawal?: number;
  /** The day's closed trades, when it had any. */
  trades?: DayTrades;
  /** Each deposit and withdrawal cTrader recorded that day, oldest first. */
  flows?: CashFlow[];
}

/** One deposit or withdrawal as cTrader recorded it. */
export interface CashFlow {
  kind: 'deposit' | 'withdrawal';
  /** USD, positive. */
  amount: number;
  /** When cTrader recorded it, in milliseconds. */
  time: number;
  /** The deposit that opened the account: its size, not money added that day. */
  opening?: true;
  /** The note the broker wrote on it in cTrader, when it wrote one. */
  note?: string;
}

/** Longest broker note kept on a cash flow. */
export const MAX_NOTE = 120;

/** The broker's note as one short line of plain text, or undefined when it wrote none. */
export function cleanNote(note: unknown): string | undefined {
  if (typeof note !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const line = note
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!line) return undefined;
  return line.length > MAX_NOTE ? line.slice(0, MAX_NOTE - 1).trimEnd() + '…' : line;
}

/** A day with more cash flows than this keeps only its totals (the app shows those instead). */
export const MAX_DAY_FLOWS = 10;

/** Something that changed the balance: a closing deal or a cash movement. */
export interface BalanceEvent {
  time: number;
  balance: number;
  /** How much this event moved the balance (balance before = balance - change). */
  change: number;
  deposit: number;
  withdrawal: number;
  /** The broker's note on a cash movement. */
  note?: string;
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** The calendar day (YYYY-MM-DD) clocks in `zone` show at `time` (ms). */
export function dateIn(zone: string, time: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(time);
}

export function toEvents(deals: Deal[], cashFlows: DepositWithdraw[]): BalanceEvent[] {
  const events: BalanceEvent[] = [];
  for (const deal of deals) {
    const close = deal.closePositionDetail;
    if (!close) continue; // opening deals don't move the balance
    const digits = close.moneyDigits ?? deal.moneyDigits;
    const part = (n?: Num) => (n == null ? 0 : money(n, digits));
    events.push({
      time: Number(deal.executionTimestamp),
      balance: money(close.balance, digits),
      change:
        part(close.grossProfit) +
        part(close.swap) +
        part(close.commission) +
        part(close.pnlConversionFee),
      deposit: 0,
      withdrawal: 0,
    });
  }
  for (const flow of cashFlows) {
    const type = Number(flow.operationType);
    const amount = Math.abs(money(flow.delta, flow.moneyDigits));
    const note = cleanNote(flow.externalNote);
    events.push({
      time: Number(flow.changeBalanceTimestamp),
      balance: money(flow.balance, flow.moneyDigits),
      // cTrader doesn't document the sign of delta; the operation type says the direction.
      change:
        type === BALANCE_DEPOSIT
          ? amount
          : type === BALANCE_WITHDRAW
            ? -amount
            : money(flow.delta, flow.moneyDigits),
      deposit: type === BALANCE_DEPOSIT ? amount : 0,
      withdrawal: type === BALANCE_WITHDRAW ? amount : 0,
      ...(note ? { note } : {}),
    });
  }
  return events.sort((a, b) => a.time - b.time);
}

/**
 * The closing balance of every day with activity: the balance after that day's last closing
 * deal or cash movement, plus the day's deposits and withdrawals. Today also gets the current
 * balance, so the card shows the latest figure even before any trade closes.
 */
export function dailyCloses(
  events: BalanceEvent[],
  zone: string,
  today?: { date: string; balance: number },
): Record<string, SyncedDay> {
  const days: Record<string, SyncedDay> = {};
  for (const event of events) {
    const date = dateIn(zone, event.time);
    const day = (days[date] ??= { balance: 0 });
    day.balance = cents(event.balance);
    if (event.deposit) day.deposit = cents((day.deposit ?? 0) + event.deposit);
    if (event.withdrawal) day.withdrawal = cents((day.withdrawal ?? 0) + event.withdrawal);
    if (event.deposit || event.withdrawal) {
      (day.flows ??= []).push({
        kind: event.deposit ? 'deposit' : 'withdrawal',
        amount: cents(event.deposit || event.withdrawal),
        time: event.time,
        ...(event.note ? { note: event.note } : {}),
      });
    }
  }
  for (const day of Object.values(days)) {
    if (day.flows && day.flows.length > MAX_DAY_FLOWS) delete day.flows;
  }
  if (today) {
    days[today.date] = { ...days[today.date], balance: cents(today.balance) };
  }
  return days;
}

/** Where a funded account created from cTrader starts: its size and first day. */
export interface Opening {
  /** The balance before the first day (the account size). */
  size: number;
  startDate: string;
  /** The deposit that opened the account, which counts as its size and not as a deposit. */
  openingDeposit: number;
}

/**
 * The size and start of an account created from cTrader: the balance just before its first
 * event on or after `startDate`. An account opened in that range starts at 0, so its opening
 * deposit becomes the size and the account starts that day. Without events, the current balance.
 */
export function opening(
  events: BalanceEvent[],
  zone: string,
  startDate: string,
  current: number,
): Opening {
  const first = events.find((e) => dateIn(zone, e.time) >= startDate);
  if (!first) return { size: cents(current), startDate, openingDeposit: 0 };
  const before = cents(first.balance - first.change);
  if (before < 0.01 && first.deposit > 0) {
    return {
      size: cents(first.deposit),
      startDate: dateIn(zone, first.time),
      openingDeposit: cents(first.deposit),
    };
  }
  return { size: before > 0 ? before : cents(current), startDate, openingDeposit: 0 };
}

/**
 * Takes the deposit that opened the account out of its first day's deposits: it is the account's
 * size, not money added that day. Its flow stays, marked `opening`, so the owner can still say
 * whose capital it was.
 */
export function dropOpening(day: SyncedDay, openingDeposit: number): void {
  if (!openingDeposit || !day.deposit) return;
  const rest = cents(day.deposit - openingDeposit);
  if (rest > 0) day.deposit = rest;
  else delete day.deposit;
  const flow = day.flows?.find(
    (f) => f.kind === 'deposit' && !f.opening && f.amount === cents(openingDeposit),
  );
  if (flow) flow.opening = true;
}

/**
 * A re-read that starts partway through a day only sees that day's later cash flows: the earlier
 * ones stay from what was stored, and the day's totals count them again.
 */
export function keepEarlierFlows(
  day: SyncedDay,
  stored: SyncedDay | undefined,
  from: number,
): void {
  const earlier = (stored?.flows ?? []).filter((f) => f.time < from);
  if (!earlier.length) return;
  const sum = (kind: CashFlow['kind']) =>
    earlier.filter((f) => f.kind === kind && !f.opening).reduce((s, f) => s + f.amount, 0);
  const deposit = cents((day.deposit ?? 0) + sum('deposit'));
  const withdrawal = cents((day.withdrawal ?? 0) + sum('withdrawal'));
  if (deposit > 0) day.deposit = deposit;
  if (withdrawal > 0) day.withdrawal = withdrawal;
  const flows = [...earlier, ...(day.flows ?? [])];
  if (flows.length > MAX_DAY_FLOWS) delete day.flows;
  else day.flows = flows;
}

/** A move the user said a day's money was for (same shape as the app's FundingMove). */
export interface TypedMove {
  type?: string;
  amount?: number;
  sourceId?: string;
  /** Says whose the opening deposit was (part of the size, never a deposit of the day). */
  opening?: boolean;
}

const DEPOSIT_TYPES = new Set(['own', 'contribution', 'broker']);

/**
 * The typed moves that still fit cTrader's money for the day, in their order: once cTrader is the
 * source, a move for money cTrader never saw (e.g. typed on top of the opening deposit) would count
 * twice, so it goes. Moves on the opening deposit fit its flow; what the totals hold beyond the
 * moves stays an own deposit or another withdrawal in the app.
 */
export function fitMoves<M extends TypedMove>(
  moves: M[] | undefined,
  day: Pick<SyncedDay, 'deposit' | 'withdrawal' | 'flows'>,
): M[] {
  let opening = cents((day.flows ?? []).filter((f) => f.opening).reduce((s, f) => s + f.amount, 0));
  let deposit = cents(day.deposit ?? 0);
  let withdrawal = cents(day.withdrawal ?? 0);
  const kept: M[] = [];
  for (const move of moves ?? []) {
    const amount = Number(move.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const isDeposit = DEPOSIT_TYPES.has(move.type ?? '');
    if (move.opening) {
      if (!isDeposit || amount > opening + 0.001) continue;
      opening = cents(opening - amount);
    } else if (isDeposit && amount <= deposit + 0.001) {
      deposit = cents(deposit - amount);
    } else if (isDeposit) {
      // Typed by hand for the money the account opened with (before flows were kept): it
      // categorizes the opening deposit instead of adding to the day's deposits.
      if (amount > opening + 0.001) continue;
      opening = cents(opening - amount);
      kept.push({ ...move, opening: true });
      continue;
    } else {
      if (amount > withdrawal + 0.001) continue;
      withdrawal = cents(withdrawal - amount);
    }
    kept.push(move);
  }
  return kept;
}

/** One closed trade in a day summary. `side` is the position's (a sell deal closes a buy). */
export interface TradeLine {
  symbol: string;
  side: 'buy' | 'sell';
  /** Result after swap and commission. */
  net: number;
  /** When it closed, in milliseconds. */
  time: number;
}

/** A symbol's closed trades in a day summary. */
export interface SymbolLine {
  symbol: string;
  trades: number;
  net: number;
}

/**
 * What a day's closed trades came to (`FundingDay.trades` in the app). Each closing deal counts
 * as a trade, so a position closed in two parts counts twice.
 */
export interface DayTrades {
  count: number;
  wins: number;
  losses: number;
  /** gross + swap + costs: what the trades moved the balance. */
  net: number;
  gross: number;
  swap: number;
  /** Commission and conversion fees (0 or less). */
  costs: number;
  best: TradeLine | null;
  worst: TradeLine | null;
  /** Up to `MAX_DAY_SYMBOLS`, most traded first. */
  symbols: SymbolLine[];
  /** Symbols left out of `symbols`. */
  moreSymbols: number;
  /** First and last close of the day, in milliseconds. */
  first: number;
  last: number;
}

export const MAX_DAY_SYMBOLS = 5;

/** The closed trades of every day with any, grouped by the calendar day in `zone`. */
export function dayTrades(
  deals: Deal[],
  zone: string,
  names: Record<number, string> = {},
): Record<string, DayTrades> {
  const byDay = new Map<string, TradeLine[]>();
  const parts = new Map<TradeLine, { gross: number; swap: number; costs: number }>();
  for (const deal of deals) {
    const close = deal.closePositionDetail;
    if (!close) continue;
    const digits = close.moneyDigits ?? deal.moneyDigits;
    const part = (n?: Num) => (n == null ? 0 : money(n, digits));
    const gross = part(close.grossProfit);
    const swap = part(close.swap);
    const costs = part(close.commission) + part(close.pnlConversionFee);
    const id = deal.symbolId == null ? null : Number(deal.symbolId);
    const dealSide = deal.tradeSide;
    const line: TradeLine = {
      symbol: id == null ? '?' : (names[id] ?? `#${id}`),
      side: dealSide === 2 || dealSide === '2' || dealSide === 'SELL' ? 'buy' : 'sell',
      net: cents(gross + swap + costs),
      time: Number(deal.executionTimestamp),
    };
    parts.set(line, { gross, swap, costs });
    const date = dateIn(zone, line.time);
    const list = byDay.get(date) ?? [];
    list.push(line);
    byDay.set(date, list);
  }
  const result: Record<string, DayTrades> = {};
  for (const [date, lines] of byDay) {
    lines.sort((a, b) => a.time - b.time);
    const sum = (pick: (p: { gross: number; swap: number; costs: number }) => number) =>
      cents(lines.reduce((s, l) => s + pick(parts.get(l)!), 0));
    const bySymbol = new Map<string, SymbolLine>();
    for (const l of lines) {
      const s = bySymbol.get(l.symbol) ?? { symbol: l.symbol, trades: 0, net: 0 };
      s.trades++;
      s.net = cents(s.net + l.net);
      bySymbol.set(l.symbol, s);
    }
    const symbols = [...bySymbol.values()].sort(
      (a, b) => b.trades - a.trades || Math.abs(b.net) - Math.abs(a.net),
    );
    const ranked = [...lines].sort((a, b) => b.net - a.net);
    const best = ranked[0].net > 0 ? ranked[0] : null;
    const worst = ranked[ranked.length - 1].net < 0 ? ranked[ranked.length - 1] : null;
    result[date] = {
      count: lines.length,
      wins: lines.filter((l) => l.net > 0).length,
      losses: lines.filter((l) => l.net < 0).length,
      net: cents(lines.reduce((s, l) => s + l.net, 0)),
      gross: sum((p) => p.gross),
      swap: sum((p) => p.swap),
      costs: sum((p) => p.costs),
      best: best ? { ...best } : null,
      worst: worst ? { ...worst } : null,
      symbols: symbols.slice(0, MAX_DAY_SYMBOLS),
      moreSymbols: Math.max(0, symbols.length - MAX_DAY_SYMBOLS),
      first: lines[0].time,
      last: lines[lines.length - 1].time,
    };
  }
  return result;
}
