import {
  BALANCE_DEPOSIT,
  BALANCE_WITHDRAW,
  type Deal,
  type DepositWithdraw,
  money,
} from './protocol.js';

/** What a day of a funded account looks like (same shape as the app's FundingDay). */
export interface SyncedDay {
  balance: number;
  deposit?: number;
  withdrawal?: number;
}

/** Something that changed the balance: a closing deal or a cash movement. */
interface BalanceEvent {
  time: number;
  balance: number;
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
    events.push({
      time: Number(deal.executionTimestamp),
      balance: money(close.balance, close.moneyDigits ?? deal.moneyDigits),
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
