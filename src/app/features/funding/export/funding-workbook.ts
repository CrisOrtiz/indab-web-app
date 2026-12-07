import {
  FundingAccount,
  FundingKind,
  FundingStatus,
  MoveType,
  SourceMode,
} from '../../../core/models/funding';
import { DayResult, MonthProgress, dayResults, monthHistory, monthOf } from '../funding-metrics';
import { accountMoves, capitalAt, monthSplit } from '../funding-moves';
import { Cell, Row, Sheet, buildXlsx, dateSerial, sheetName, sheetRef } from './xlsx';

/** The workbook's texts, in the user's language (`funding.export.excel`). */
export interface WorkbookLabels {
  title: string;
  exportedOn: (date: string) => string;
  trader: string;
  sheets: { summary: string; months: string; investors: string; moves: string };
  moveTypes: Record<MoveType, string>;
  kinds: Record<FundingKind, string>;
  statuses: Record<FundingStatus, string>;
  modes: Record<SourceMode, string>;
  yes: string;
  no: string;
  total: string;
  traderKeeps: string;
  account: {
    firm: string;
    size: string;
    goal: string;
  };
  columns: {
    account: string;
    firm: string;
    kind: string;
    status: string;
    start: string;
    size: string;
    balance: string;
    result: string;
    resultPct: string;
    goalPct: string;
    lastDay: string;
    date: string;
    close: string;
    deposit: string;
    withdrawal: string;
    dayResult: string;
    cumulative: string;
    note: string;
    month: string;
    startBalance: string;
    endBalance: string;
    deposits: string;
    withdrawals: string;
    goal: string;
    progress: string;
    reached: string;
    investor: string;
    capital: string;
    mode: string;
    agreedPct: string;
    share: string;
    monthResult: string;
    owed: string;
    type: string;
    amount: string;
    paid: string;
    pending: string;
  };
}

export interface WorkbookInput {
  accounts: FundingAccount[];
  /** YYYY-MM-DD in the user's time zone. */
  today: string;
  traderName: string;
  labels: WorkbookLabels;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const h = (value: string): Cell => ({ value, style: 'header' });
const money = (value: number, formula?: string): Cell => ({ value, formula, style: 'money' });
const pct = (value: number, formula?: string): Cell => ({ value, formula, style: 'percent' });

/** Where an account's days sit in its sheet, to point formulas at them. */
interface AccountLayout {
  account: FundingAccount;
  sheet: string;
  results: DayResult[];
  /** Row of each day's date. */
  rowOf: Map<string, number>;
  months: MonthProgress[];
}

const SIZE_CELL = '$B$3';
const FIRST_DAY_ROW = 7;

function accountSheet(layout: AccountLayout, labels: WorkbookLabels): Sheet {
  const { account, results } = layout;
  const c = labels.columns;
  const rows: Row[] = [
    [{ value: account.name, style: 'title' }],
    [{ value: labels.account.firm, style: 'bold' }, account.firm],
    [{ value: labels.account.size, style: 'bold' }, money(account.size)],
    [{ value: labels.account.goal, style: 'bold' }, pct(account.monthlyGoalPct / 100)],
    [],
    [
      h(c.date),
      h(c.close),
      h(c.deposit),
      h(c.withdrawal),
      h(c.dayResult),
      h(c.resultPct),
      h(c.cumulative),
      h(c.note),
    ],
  ];
  results.forEach((r, i) => {
    const row = FIRST_DAY_ROW + i;
    const previous = i === 0 ? SIZE_CELL : `B${row - 1}`;
    rows.push([
      { value: dateSerial(r.date), style: 'date' },
      money(r.balance),
      money(r.deposit),
      money(r.withdrawal),
      money(r.pnl, `B${row}-${previous}-C${row}+D${row}`),
      pct(r.pct / 100, `IF(${previous}+C${row}>0,E${row}/(${previous}+C${row}),0)`),
      money(round2(r.balance - account.size), `B${row}-${SIZE_CELL}`),
      r.note || null,
    ]);
  });
  return { name: layout.sheet, rows, widths: [13, 16, 13, 13, 16, 14, 14, 48], freezeRows: 6 };
}

function summarySheet(layouts: AccountLayout[], input: WorkbookInput, name: string): Sheet {
  const { labels } = input;
  const c = labels.columns;
  const rows: Row[] = [
    [{ value: labels.title, style: 'title' }],
    [labels.exportedOn(input.today)],
    [{ value: labels.trader, style: 'bold' }, input.traderName],
    [
      h(c.account),
      h(c.firm),
      h(c.kind),
      h(c.status),
      h(c.start),
      h(c.size),
      h(c.balance),
      h(c.result),
      h(c.resultPct),
      h(c.goalPct),
      h(c.lastDay),
    ],
  ];
  const first = rows.length + 1;
  for (const { account, results, sheet } of layouts) {
    const row = rows.length + 1;
    const last = results.at(-1);
    const balance = last?.balance ?? account.size;
    rows.push([
      account.name,
      account.firm,
      labels.kinds[account.kind],
      labels.statuses[account.status],
      { value: dateSerial(account.startDate), style: 'date' },
      money(account.size),
      money(balance, last ? sheetRef(sheet, `B${FIRST_DAY_ROW + results.length - 1}`) : `F${row}`),
      money(round2(balance - account.size), `G${row}-F${row}`),
      pct(
        account.size > 0 ? (balance - account.size) / account.size : 0,
        `IF(F${row}>0,H${row}/F${row},0)`,
      ),
      pct(account.monthlyGoalPct / 100),
      last ? { value: dateSerial(last.date), style: 'date' } : null,
    ]);
  }
  const lastRow = rows.length;
  const total = rows.length + 1;
  const sum = (col: string) => `SUM(${col}${first}:${col}${lastRow})`;
  const sizes = layouts.reduce((s, l) => s + l.account.size, 0);
  const balances = layouts.reduce((s, l) => s + (l.results.at(-1)?.balance ?? l.account.size), 0);
  rows.push([
    { value: labels.total, style: 'bold' },
    null,
    null,
    null,
    null,
    { value: sizes, formula: sum('F'), style: 'moneyBold' },
    { value: round2(balances), formula: sum('G'), style: 'moneyBold' },
    { value: round2(balances - sizes), formula: sum('H'), style: 'moneyBold' },
    {
      value: sizes > 0 ? (balances - sizes) / sizes : 0,
      formula: `IF(F${total}>0,H${total}/F${total},0)`,
      style: 'percentBold',
    },
  ]);
  return { name, rows, widths: [26, 20, 16, 14, 12, 14, 14, 14, 13, 13, 12], freezeRows: 4 };
}

/** Months sheet; also returns the row of each account's month for the investors sheet. */
function monthsSheet(
  layouts: AccountLayout[],
  labels: WorkbookLabels,
  name: string,
): { sheet: Sheet; rowOf: Map<string, number> } {
  const c = labels.columns;
  const rows: Row[] = [
    [
      h(c.account),
      h(c.month),
      h(c.startBalance),
      h(c.endBalance),
      h(c.deposits),
      h(c.withdrawals),
      h(c.result),
      h(c.resultPct),
      h(c.goalPct),
      h(c.goal),
      h(c.progress),
      h(c.reached),
    ],
  ];
  const rowOf = new Map<string, number>();
  for (const layout of layouts) {
    const { account, results, sheet } = layout;
    for (const m of [...layout.months].reverse()) {
      const row = rows.length + 1;
      rowOf.set(`${account.id}|${m.month}`, row);
      const inMonth = results.filter((r) => monthOf(r.date) === m.month);
      const before = results.filter((r) => monthOf(r.date) < m.month);
      const startRef = before.length
        ? sheetRef(sheet, `B${layout.rowOf.get(before.at(-1)!.date)}`)
        : sheetRef(sheet, SIZE_CELL);
      const firstRow = inMonth.length ? layout.rowOf.get(inMonth[0].date)! : 0;
      const lastRow = inMonth.length ? layout.rowOf.get(inMonth.at(-1)!.date)! : 0;
      const range = (col: string) =>
        inMonth.length ? `SUM(${sheetRef(sheet, `${col}${firstRow}:${col}${lastRow}`)})` : '0';
      const deposits = inMonth.reduce((s, r) => s + r.deposit, 0);
      const withdrawals = inMonth.reduce((s, r) => s + r.withdrawal, 0);
      rows.push([
        account.name,
        m.month,
        money(m.startBalance, startRef),
        money(m.endBalance, inMonth.length ? sheetRef(sheet, `B${lastRow}`) : `C${row}`),
        money(deposits, range('C')),
        money(withdrawals, range('D')),
        money(m.pnl, `D${row}-C${row}-E${row}+F${row}`),
        pct(m.pct / 100, `IF(C${row}>0,G${row}/C${row},0)`),
        pct(m.goalPct / 100),
        money(m.goal, `C${row}*I${row}`),
        pct(m.goal > 0 ? Math.max(0, m.pnl / m.goal) : 0, `IF(J${row}>0,MAX(0,G${row}/J${row}),0)`),
        {
          value: m.reached ? labels.yes : labels.no,
          formula: `IF(AND(J${row}>0,G${row}>=J${row}),"${labels.yes}","${labels.no}")`,
        },
      ]);
    }
  }
  return {
    sheet: { name, rows, widths: [26, 10, 15, 15, 13, 13, 14, 13, 10, 13, 11, 16], freezeRows: 1 },
    rowOf,
  };
}

/** Every money move of the accounts, one per row, for the investors sheet to add up. */
function movesSheet(layouts: AccountLayout[], labels: WorkbookLabels, name: string): Sheet {
  const c = labels.columns;
  const rows: Row[] = [
    [h(c.account), h(c.date), h(c.month), h(c.type), h(c.investor), h(c.amount)],
  ];
  for (const { account } of layouts) {
    for (const m of accountMoves(account)) {
      rows.push([
        account.name,
        { value: dateSerial(m.date), style: 'date' },
        monthOf(m.date),
        labels.moveTypes[m.type],
        m.sourceName ?? null,
        money(m.amount),
      ]);
    }
  }
  return { name, rows, widths: [26, 12, 10, 40, 24, 14], freezeRows: 1 };
}

function investorsSheet(
  layouts: AccountLayout[],
  labels: WorkbookLabels,
  name: string,
  monthsName: string,
  monthRow: Map<string, number>,
  movesName: string,
): Sheet {
  const col = (letter: string) => sheetRef(movesName, `$${letter}:$${letter}`);
  const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
  /** Adds up the moves sheet's amounts of this account, month, type (and investor). */
  const sumMoves = (row: number, type: string, investor: boolean) =>
    `SUMIFS(${col('F')},${col('A')},A${row},${col('C')},B${row},${col('D')},${quote(type)}` +
    (investor ? `,${col('E')},C${row})` : ')');
  const c = labels.columns;
  const rows: Row[] = [
    [
      h(c.account),
      h(c.month),
      h(c.investor),
      h(c.capital),
      h(c.mode),
      h(c.agreedPct),
      h(c.share),
      h(c.monthResult),
      h(c.owed),
      h(c.paid),
      h(c.pending),
    ],
  ];
  for (const layout of layouts) {
    const { account, sheet } = layout;
    const sources = account.sources ?? [];
    if (!sources.length) continue;
    for (const m of [...layout.months].reverse()) {
      const split = monthSplit(account, m.month, m.pnl);
      const base = capitalAt(account, m.month).total;
      const resultRef = sheetRef(monthsName, `G${monthRow.get(`${account.id}|${m.month}`)}`);
      const first = rows.length + 1;
      for (const s of split.rows) {
        const row = rows.length + 1;
        rows.push([
          account.name,
          m.month,
          s.source.name,
          money(s.source.amount),
          labels.modes[s.source.mode],
          pct(s.source.pct / 100),
          // Capital over the account's capital when the month started (the size at first).
          pct(
            s.share,
            base === account.size
              ? `IF(${sheetRef(sheet, SIZE_CELL)}>0,D${row}/${sheetRef(sheet, SIZE_CELL)},0)`
              : base > 0
                ? `D${row}/${base}`
                : '0',
          ),
          money(m.pnl, resultRef),
          money(
            s.owed,
            s.source.mode === 'fixed' ? `D${row}*F${row}` : `MAX(0,H${row})*G${row}*F${row}`,
          ),
          money(split.paid.get(s.source.id) ?? 0, sumMoves(row, labels.moveTypes.payout, true)),
          money(round2(s.owed - (split.paid.get(s.source.id) ?? 0)), `I${row}-J${row}`),
        ]);
      }
      const last = rows.length;
      const row = last + 1;
      rows.push([
        account.name,
        m.month,
        { value: labels.traderKeeps, style: 'bold' },
        null,
        null,
        null,
        null,
        money(m.pnl, resultRef),
        {
          value: split.keeps,
          formula: `H${row}-SUM(I${first}:I${last})`,
          style: 'moneyBold',
        },
        money(split.ownWithdrawn, sumMoves(row, labels.moveTypes.profit, false)),
        null,
      ]);
    }
  }
  return { name, rows, widths: [26, 10, 24, 13, 22, 12, 13, 15, 15, 13, 13], freezeRows: 1 };
}

/** The funded accounts as an .xlsx workbook, every number a formula over the daily closes. */
export function fundingWorkbook(input: WorkbookInput): Uint8Array {
  const { labels } = input;
  const taken = new Set<string>();
  const summaryName = sheetName(labels.sheets.summary, taken);
  const monthsName = sheetName(labels.sheets.months, taken);
  const hasInvestors = input.accounts.some((a) => a.sources?.length);
  const investorsName = hasInvestors ? sheetName(labels.sheets.investors, taken) : '';
  const hasMoves =
    hasInvestors ||
    input.accounts.some((a) => Object.values(a.days ?? {}).some((d) => d.deposit || d.withdrawal));
  const movesName = hasMoves ? sheetName(labels.sheets.moves, taken) : '';
  const layouts: AccountLayout[] = input.accounts.map((account) => {
    const results = dayResults(account);
    return {
      account,
      sheet: sheetName(account.name, taken),
      results,
      rowOf: new Map(results.map((r, i) => [r.date, FIRST_DAY_ROW + i])),
      months: monthHistory(account, input.today),
    };
  });
  const months = monthsSheet(layouts, labels, monthsName);
  const sheets: Sheet[] = [summarySheet(layouts, input, summaryName), months.sheet];
  if (hasInvestors) {
    sheets.push(
      investorsSheet(layouts, labels, investorsName, monthsName, months.rowOf, movesName),
    );
  }
  if (hasMoves) sheets.push(movesSheet(layouts, labels, movesName));
  sheets.push(...layouts.map((l) => accountSheet(l, labels)));
  return buildXlsx(sheets);
}
