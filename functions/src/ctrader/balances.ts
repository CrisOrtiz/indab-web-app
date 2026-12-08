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
}

/** Something that changed the balance: a closing deal or a cash movement. */
export interface BalanceEvent {
  time: number;
  balance: number;
  /** How much this event moved the balance (balance before = balance - change). */
  change: number;
  deposit: number;
  withdrawal: number;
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
