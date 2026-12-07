import type { jsPDF } from 'jspdf';
import {
  FundingAccount,
  FundingKind,
  FundingStatus,
  MoveType,
  SourceMode,
} from '../../../core/models/funding';
import { money, percent } from '../funding-format';
import { DayResult, MonthProgress, dayResults, monthOf, monthProgress } from '../funding-metrics';
import { AccountMove, accountMoves, capitalAt, isDeposit, monthSplit } from '../funding-moves';
import type { WorkbookLabels } from './funding-workbook';

// The PDF report of funded accounts (for investors): jsPDF + jspdf-autotable, loaded only
// when the user asks for it. Pure layout over the accounts; the dialog picks what goes in.

export type ReportSection = 'summary' | 'chart' | 'months' | 'investors' | 'moves' | 'days';
export const REPORT_SECTIONS: readonly ReportSection[] = [
  'summary',
  'chart',
  'months',
  'investors',
  'moves',
  'days',
];

export interface ReportOptions {
  title: string;
  preparedFor: string;
  /** 'YYYY-MM', both included. */
  from: string;
  to: string;
  sections: ReadonlySet<ReportSection>;
  /** Which money moves the 'moves' section lists. */
  moveTypes: ReadonlySet<MoveType>;
  notes: boolean;
  hideFirm: boolean;
  /**
   * A report for one investor (their name): only their capital, share and returns and the
   * accounts' results in percent; no balances, no other investors, no daily detail.
   */
  investor?: string;
}

/** Investors are matched by name across accounts, ignoring case, accents and spaces. */
export const investorKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

/** The investor names of these accounts, once each, sorted. */
export function investorNames(accounts: FundingAccount[]): string[] {
  const names = new Map<string, string>();
  for (const a of accounts) {
    for (const s of a.sources ?? []) {
      if (!names.has(investorKey(s.name))) names.set(investorKey(s.name), s.name.trim());
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** The report's texts, in the user's language (`funding.export.pdf` plus the Excel columns). */
export interface ReportLabels {
  preparedFor: (name: string) => string;
  period: (from: string, to: string) => string;
  generated: (date: string) => string;
  trader: (name: string) => string;
  kpis: {
    capital: string;
    start: string;
    end: string;
    result: string;
    resultPct: string;
    invested: string;
    returned: string;
    returnPct: string;
    paid: string;
    pending: string;
  };
  movesTitle: string;
  noMoves: string;
  moveTypes: Record<MoveType, string>;
  investorChartTitle: string;
  investorMonthsTitle: string;
  accountReturn: string;
  accountsTitle: string;
  chartTitle: string;
  monthsTitle: string;
  investorsTitle: string;
  daysTitle: string;
  noDays: string;
  page: (n: number, total: number) => string;
  disclaimer: string;
  columns: WorkbookLabels['columns'];
  kinds: Record<FundingKind, string>;
  statuses: Record<FundingStatus, string>;
  modes: Record<SourceMode, string>;
  yes: string;
  no: string;
  total: string;
  traderKeeps: string;
}

export interface ReportInput {
  accounts: FundingAccount[];
  options: ReportOptions;
  labels: ReportLabels;
  traderName: string;
  /** YYYY-MM-DD in the user's time zone. */
  today: string;
  /** BCP 47 language for month and date names. */
  locale: string;
  /** The INDAB logo as a JPEG data URL, if it loaded. */
  logo?: string;
}

/** One account over the report's period. */
export interface AccountPeriod {
  account: FundingAccount;
  months: MonthProgress[];
  days: DayResult[];
  start: number;
  end: number;
  pnl: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Months from `from` to `to` ('YYYY-MM'), both included. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let [y, m] = from.split('-').map(Number);
  for (let guard = 0; guard < 240; guard++) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    if (month > to) break;
    months.push(month);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return months;
}

/** What an account did in the period; months before it started are left out. */
export function accountPeriod(account: FundingAccount, from: string, to: string): AccountPeriod {
  const results = dayResults(account);
  const first = monthOf([account.startDate, ...results.map((r) => r.date)].sort()[0]);
  const months = monthsBetween(from < first ? first : from, to).map((m) =>
    monthProgress(account, m, results),
  );
  const days = results.filter((r) => monthOf(r.date) >= from && monthOf(r.date) <= to);
  const start = months[0]?.startBalance ?? account.size;
  const end = months.at(-1)?.endBalance ?? start;
  return {
    account,
    months,
    days,
    start,
    end,
    pnl: round2(months.reduce((s, m) => s + m.pnl, 0)),
  };
}

const INK: [number, number, number] = [17, 17, 17];
const MUTED: [number, number, number] = [110, 110, 110];
const UP: [number, number, number] = [22, 128, 61];
const DOWN: [number, number, number] = [200, 30, 30];
const LINE: [number, number, number] = [225, 225, 225];
const MARGIN = 40;

const toneColor = (n: number) => (n > 0 ? UP : n < 0 ? DOWN : INK);

/** Builds the report; returns the PDF document (call `.save(name)` or `.output()`). */
export async function fundingReport(input: ReportInput): Promise<jsPDF> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const { options, labels: l, locale } = input;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const inner = width - MARGIN * 2;
  const monthName = (month: string) =>
    new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${month}-01T12:00:00Z`),
    );
  const dayName = (date: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
      new Date(`${date}T12:00:00Z`),
    );
  const periods = input.accounts.map((a) => accountPeriod(a, options.from, options.to));
  const firmOf = (a: FundingAccount) => (options.hideFirm ? '' : a.firm);
  let y = MARGIN;
  /** Starts a new page when `needed` points do not fit. */
  const room = (needed: number) => {
    if (y + needed > height - 60) {
      doc.addPage();
      y = MARGIN;
    }
  };
  const lastY = () =>
    (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const heading = (text: string, size = 13) => {
    room(size + 30);
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(size)
      .setTextColor(...INK);
    doc.text(text, MARGIN, y + size);
    y += size + 10;
  };
  const tableStyle = {
    theme: 'striped' as const,
    margin: { left: MARGIN, right: MARGIN, bottom: 60 },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 4, textColor: INK },
    headStyles: { fillColor: INK, textColor: [255, 255, 255] as [number, number, number] },
    alternateRowStyles: { fillColor: [246, 246, 246] as [number, number, number] },
  };

  // Cover band.
  doc.setFillColor(...INK).rect(0, 0, width, 110, 'F');
  let titleX = MARGIN;
  if (input.logo) {
    try {
      doc.addImage(input.logo, 'JPEG', MARGIN, 25, 60, 60);
      titleX = MARGIN + 76;
    } catch {
      // Without the logo the title starts at the margin.
    }
  }
  doc.setTextColor(255, 255, 255).setFont('helvetica', 'bold').setFontSize(20);
  doc.text(options.title, titleX, 52, { maxWidth: width - titleX - MARGIN });
  doc.setFont('helvetica', 'normal').setFontSize(10);
  const sub = [
    options.preparedFor ? l.preparedFor(options.preparedFor) : '',
    l.period(monthName(options.from), monthName(options.to)),
  ]
    .filter(Boolean)
    .join('  ·  ');
  doc.text(sub, titleX, 72);
  doc.setTextColor(200, 200, 200).setFontSize(9);
  doc.text(`${l.trader(input.traderName)}  ·  ${l.generated(dayName(input.today))}`, titleX, 88);
  y = 140;

  if (options.investor) {
    investorReport(doc, autoTable, {
      periods,
      key: investorKey(options.investor),
      options,
      labels: l,
      monthName,
      dayName,
      startY: y,
      tableStyle,
      room: (needed) => {
        room(needed);
        return y;
      },
      setY: (value) => (y = value),
      lastY,
      heading: (text, size) => {
        heading(text, size);
        return y;
      },
    });
  } else {
    if (options.sections.has('summary')) {
      const capital = periods.reduce((s, p) => s + p.account.size, 0);
      const start = round2(periods.reduce((s, p) => s + p.start, 0));
      const end = round2(periods.reduce((s, p) => s + p.end, 0));
      const pnl = round2(periods.reduce((s, p) => s + p.pnl, 0));
      const kpis: [string, string, [number, number, number]][] = [
        [l.kpis.capital, money(capital), INK],
        [l.kpis.start, money(start), INK],
        [l.kpis.end, money(end), INK],
        [l.kpis.result, money(pnl, true), toneColor(pnl)],
        [l.kpis.resultPct, percent(start > 0 ? (pnl / start) * 100 : 0), toneColor(pnl)],
      ];
      const boxW = (inner - 4 * 8) / 5;
      kpis.forEach(([label, value, color], i) => {
        const x = MARGIN + i * (boxW + 8);
        doc
          .setDrawColor(...LINE)
          .setFillColor(250, 250, 250)
          .roundedRect(x, y, boxW, 52, 6, 6, 'FD');
        doc
          .setFont('helvetica', 'normal')
          .setFontSize(8)
          .setTextColor(...MUTED);
        doc.text(label, x + 8, y + 17);
        doc
          .setFont('helvetica', 'bold')
          .setFontSize(12)
          .setTextColor(...color);
        doc.text(value, x + 8, y + 38, { maxWidth: boxW - 12 });
      });
      y += 72;
      heading(l.accountsTitle);
      const c = l.columns;
      autoTable(doc, {
        ...tableStyle,
        startY: y,
        head: [
          [
            c.account,
            ...(options.hideFirm ? [] : [c.firm]),
            c.status,
            c.size,
            c.startBalance,
            c.endBalance,
            c.result,
            c.resultPct,
          ],
        ],
        body: periods.map((p) => [
          `${p.account.name}\n${l.kinds[p.account.kind]}`,
          ...(options.hideFirm ? [] : [p.account.firm]),
          l.statuses[p.account.status],
          money(p.account.size),
          money(p.start),
          money(p.end),
          money(p.pnl, true),
          percent(p.start > 0 ? (p.pnl / p.start) * 100 : 0),
        ]),
        columnStyles: Object.fromEntries(
          [3, 4, 5, 6, 7].map((i) => [i - (options.hideFirm ? 1 : 0), { halign: 'right' }]),
        ),
        didParseCell: (data) => {
          const resultCol = options.hideFirm ? 5 : 6;
          if (data.section === 'body' && data.column.index >= resultCol) {
            data.cell.styles.textColor = toneColor(periods[data.row.index].pnl);
          }
        },
      });
      y = lastY() + 24;
    }

    for (const p of periods) {
      const a = p.account;
      room(90);
      doc
        .setDrawColor(...INK)
        .setLineWidth(1.5)
        .line(MARGIN, y, width - MARGIN, y);
      y += 22;
      doc
        .setFont('helvetica', 'bold')
        .setFontSize(15)
        .setTextColor(...INK);
      doc.text(a.name, MARGIN, y);
      doc
        .setFont('helvetica', 'normal')
        .setFontSize(9)
        .setTextColor(...MUTED);
      doc.text(
        [firmOf(a), l.kinds[a.kind], l.statuses[a.status], `${l.columns.size}: ${money(a.size)}`]
          .filter(Boolean)
          .join('  ·  '),
        MARGIN,
        y + 15,
      );
      doc
        .setFont('helvetica', 'bold')
        .setFontSize(12)
        .setTextColor(...toneColor(p.pnl));
      doc.text(
        `${money(p.pnl, true)}  (${percent(p.start > 0 ? (p.pnl / p.start) * 100 : 0)})`,
        width - MARGIN,
        y,
        { align: 'right' },
      );
      y += 32;

      if (options.sections.has('chart')) {
        heading(l.chartTitle, 10);
        if (p.days.length) {
          room(150);
          drawChart(doc, p, MARGIN, y, inner, 130, dayName);
          y += 150;
        } else {
          doc
            .setFont('helvetica', 'normal')
            .setFontSize(9)
            .setTextColor(...MUTED);
          doc.text(l.noDays, MARGIN, y + 6);
          y += 22;
        }
      }

      if (options.sections.has('months') && p.months.length) {
        heading(l.monthsTitle, 10);
        const c = l.columns;
        autoTable(doc, {
          ...tableStyle,
          startY: y,
          head: [
            [
              c.month,
              c.startBalance,
              c.endBalance,
              c.result,
              c.resultPct,
              c.goal,
              c.progress,
              c.reached,
            ],
          ],
          body: [...p.months].map((m) => [
            monthName(m.month),
            money(m.startBalance),
            money(m.endBalance),
            money(m.pnl, true),
            percent(m.pct),
            `${money(m.goal)} (${m.goalPct}%)`,
            `${Math.round(m.ratio * 100)}%`,
            m.reached ? l.yes : l.no,
          ]),
          columnStyles: Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [i, { halign: 'right' }])),
          didParseCell: (data) => {
            if (data.section === 'body' && (data.column.index === 3 || data.column.index === 4)) {
              data.cell.styles.textColor = toneColor(p.months[data.row.index].pnl);
            }
          },
        });
        y = lastY() + 20;
      }

      const sources = a.sources ?? [];
      if (options.sections.has('investors') && sources.length && p.months.length) {
        heading(l.investorsTitle, 10);
        const c = l.columns;
        const body: string[][] = [];
        const bold = new Set<number>();
        for (const m of p.months) {
          const split = monthSplit(a, m.month, m.pnl);
          for (const r of split.rows) {
            body.push([
              monthName(m.month),
              r.source.name,
              money(r.source.amount),
              `${l.modes[r.source.mode]} · ${r.source.pct}%`,
              `${(r.share * 100).toFixed(1)}%`,
              money(r.owed),
              money(split.paid.get(r.source.id) ?? 0),
            ]);
          }
          bold.add(body.length);
          body.push([
            monthName(m.month),
            l.traderKeeps,
            '',
            '',
            '',
            money(split.keeps, true),
            split.ownWithdrawn ? money(split.ownWithdrawn) : '',
          ]);
        }
        autoTable(doc, {
          ...tableStyle,
          startY: y,
          head: [[c.month, c.investor, c.capital, c.mode, c.share, c.owed, c.paid]],
          body,
          columnStyles: {
            2: { halign: 'right' },
            4: { halign: 'right' },
            5: { halign: 'right' },
            6: { halign: 'right' },
          },
          didParseCell: (data) => {
            if (data.section === 'body' && bold.has(data.row.index)) {
              data.cell.styles.fontStyle = 'bold';
            }
          },
        });
        y = lastY() + 20;
      }

      if (options.sections.has('moves')) {
        const moves = accountMoves(a, options.from, options.to).filter((m) =>
          options.moveTypes.has(m.type),
        );
        heading(l.movesTitle, 10);
        y = movesTable(doc, autoTable, moves, {
          y,
          labels: l,
          dayName,
          tableStyle,
          lastY,
        });
      }

      if (options.sections.has('days')) {
        heading(l.daysTitle, 10);
        if (!p.days.length) {
          doc
            .setFont('helvetica', 'normal')
            .setFontSize(9)
            .setTextColor(...MUTED);
          doc.text(l.noDays, MARGIN, y + 6);
          y += 22;
        } else {
          const c = l.columns;
          autoTable(doc, {
            ...tableStyle,
            startY: y,
            head: [
              [
                c.date,
                c.close,
                c.dayResult,
                c.resultPct,
                c.deposit,
                c.withdrawal,
                ...(options.notes ? [c.note] : []),
              ],
            ],
            body: p.days.map((d) => [
              dayName(d.date),
              money(d.balance),
              money(d.pnl, true),
              percent(d.pct),
              d.deposit ? money(d.deposit) : '',
              d.withdrawal ? money(d.withdrawal) : '',
              ...(options.notes ? [d.note] : []),
            ]),
            columnStyles: {
              1: { halign: 'right' },
              2: { halign: 'right' },
              3: { halign: 'right' },
              4: { halign: 'right' },
              5: { halign: 'right' },
              ...(options.notes ? { 6: { cellWidth: 150 } } : {}),
            },
            didParseCell: (data) => {
              if (data.section === 'body' && (data.column.index === 2 || data.column.index === 3)) {
                data.cell.styles.textColor = toneColor(p.days[data.row.index].pnl);
              }
            },
          });
          y = lastY() + 20;
        }
      }
      y += 10;
    }
  }

  // Footer on every page.
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc
      .setDrawColor(...LINE)
      .setLineWidth(0.5)
      .line(MARGIN, height - 44, width - MARGIN, height - 44);
    doc
      .setFont('helvetica', 'normal')
      .setFontSize(7)
      .setTextColor(...MUTED);
    doc.text(l.disclaimer, MARGIN, height - 32, { maxWidth: inner - 80 });
    doc.text(l.page(i, pages), width - MARGIN, height - 32, { align: 'right' });
  }
  return doc;
}

/** The closing balance of each day as a line, with the period's start as a dashed line. */
function drawChart(
  doc: jsPDF,
  p: AccountPeriod,
  x: number,
  y: number,
  w: number,
  h: number,
  dayName: (date: string) => string,
): void {
  const values = [p.start, ...p.days.map((d) => d.balance)];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 1) {
    min -= 1;
    max += 1;
  }
  const pad = (max - min) * 0.1;
  min -= pad;
  max += pad;
  const left = x + 58;
  const plotW = w - 58;
  const yOf = (v: number) => y + h - ((v - min) / (max - min)) * h;
  const xOf = (i: number) => left + (values.length > 1 ? (i / (values.length - 1)) * plotW : plotW);

  doc.setDrawColor(...LINE).setLineWidth(0.5);
  doc
    .setFont('helvetica', 'normal')
    .setFontSize(7)
    .setTextColor(...MUTED);
  for (let k = 0; k <= 4; k++) {
    const v = min + ((max - min) * k) / 4;
    const gy = yOf(v);
    doc.line(left, gy, left + plotW, gy);
    doc.text(money(v), left - 6, gy + 2.5, { align: 'right' });
  }
  // The balance the period started with.
  doc.setDrawColor(...MUTED).setLineDashPattern([3, 3], 0);
  doc.line(left, yOf(p.start), left + plotW, yOf(p.start));
  doc.setLineDashPattern([], 0);

  const color = toneColor(p.end - p.start);
  doc.setDrawColor(...color).setLineWidth(1.5);
  for (let i = 1; i < values.length; i++) {
    doc.line(xOf(i - 1), yOf(values[i - 1]), xOf(i), yOf(values[i]));
  }
  doc.setFillColor(...color).circle(xOf(values.length - 1), yOf(values.at(-1)!), 2.5, 'F');

  doc.setTextColor(...MUTED);
  doc.text(dayName(p.days[0].date), left, y + h + 12);
  doc.text(dayName(p.days.at(-1)!.date), left + plotW, y + h + 12, { align: 'right' });
}

type AutoTable = typeof import('jspdf-autotable').autoTable;

interface InvestorContext {
  periods: AccountPeriod[];
  key: string;
  options: ReportOptions;
  labels: ReportLabels;
  monthName: (month: string) => string;
  dayName: (date: string) => string;
  startY: number;
  tableStyle: object;
  room: (needed: number) => number;
  setY: (y: number) => void;
  lastY: () => number;
  heading: (text: string, size?: number) => number;
}

/** One investor's view: their money and the accounts' results in percent only. */
function investorReport(doc: jsPDF, autoTable: AutoTable, c: InvestorContext): void {
  const { labels: l, options } = c;
  const width = doc.internal.pageSize.getWidth();
  const inner = width - MARGIN * 2;
  let y = c.startY;
  const rows = c.periods.map((p) => {
    const source = (p.account.sources ?? []).find((s) => investorKey(s.name) === c.key);
    const months = source
      ? p.months.map((m) => {
          const split = monthSplit(p.account, m.month, m.pnl);
          return {
            m,
            row: split.rows.find((r) => r.source.id === source.id)!,
            paid: split.paid.get(source.id) ?? 0,
          };
        })
      : [];
    // What they had in when the period started (contributions and cash outs change it later).
    const capital = source
      ? (capitalAt(p.account, p.months[0]?.month ?? options.from).sources.find(
          (s) => s.id === source.id,
        )?.amount ?? source.amount)
      : 0;
    const moves = source
      ? accountMoves(p.account, options.from, options.to).filter(
          (m) => m.sourceId === source.id && options.moveTypes.has(m.type),
        )
      : [];
    return { p, source, months, capital, moves };
  });
  const withMoney = rows.filter((r) => r.source);
  const invested = round2(withMoney.reduce((s, r) => s + r.capital, 0));
  const returned = round2(
    withMoney.reduce((s, r) => s + r.months.reduce((t, x) => t + x.row.owed, 0), 0),
  );
  const paid = round2(withMoney.reduce((s, r) => s + r.months.reduce((t, x) => t + x.paid, 0), 0));
  const pending = round2(returned - paid);

  // Their money first.
  const kpis: [string, string, [number, number, number]][] = [
    [l.kpis.invested, money(invested), INK],
    [l.kpis.returned, money(returned, true), toneColor(returned)],
    [
      l.kpis.returnPct,
      percent(invested > 0 ? (returned / invested) * 100 : 0),
      toneColor(returned),
    ],
    [l.kpis.paid, money(paid), INK],
    [l.kpis.pending, money(pending), INK],
  ];
  const boxW = (inner - 4 * 8) / 5;
  kpis.forEach(([label, value, color], i) => {
    const x = MARGIN + i * (boxW + 8);
    doc
      .setDrawColor(...LINE)
      .setFillColor(250, 250, 250)
      .roundedRect(x, y, boxW, 52, 6, 6, 'FD');
    doc
      .setFont('helvetica', 'normal')
      .setFontSize(8)
      .setTextColor(...MUTED);
    doc.text(label, x + 8, y + 17);
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(12)
      .setTextColor(...color);
    doc.text(value, x + 8, y + 38, { maxWidth: boxW - 12 });
  });
  y += 76;

  for (const { p, source, months, capital, moves } of withMoney) {
    c.setY(y);
    y = c.room(90);
    const a = p.account;
    const pct = p.start > 0 ? (p.pnl / p.start) * 100 : 0;
    doc
      .setDrawColor(...INK)
      .setLineWidth(1.5)
      .line(MARGIN, y, width - MARGIN, y);
    y += 22;
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(15)
      .setTextColor(...INK);
    doc.text(a.name, MARGIN, y);
    doc
      .setFont('helvetica', 'normal')
      .setFontSize(9)
      .setTextColor(...MUTED);
    doc.text(
      [options.hideFirm ? '' : a.firm, l.kinds[a.kind], `${l.columns.capital}: ${money(capital)}`]
        .filter(Boolean)
        .join('  ·  '),
      MARGIN,
      y + 15,
    );
    doc
      .setFont('helvetica', 'bold')
      .setFontSize(12)
      .setTextColor(...toneColor(pct));
    doc.text(`${l.accountReturn}: ${percent(pct)}`, width - MARGIN, y, { align: 'right' });
    y += 32;

    if (options.sections.has('chart') && p.days.length) {
      c.setY(y);
      y = c.heading(l.investorChartTitle, 10);
      c.setY(y);
      y = c.room(150);
      drawPercentChart(doc, p, MARGIN, y, inner, 130, c.dayName);
      y += 150;
    }

    if (options.sections.has('months') && months.length) {
      c.setY(y);
      y = c.heading(l.investorMonthsTitle, 10);
      const col = l.columns;
      autoTable(doc, {
        ...(c.tableStyle as object),
        startY: y,
        head: [
          [col.month, l.accountReturn, col.reached, col.capital, col.share, col.owed, col.paid],
        ],
        body: months.map(({ m, row, paid }) => [
          c.monthName(m.month),
          percent(m.pct),
          m.reached ? l.yes : l.no,
          money(row.source.amount),
          `${(row.share * 100).toFixed(1)}%`,
          money(row.owed),
          money(paid),
        ]),
        foot: [
          [
            '',
            '',
            '',
            '',
            l.total,
            money(months.reduce((s, x) => s + x.row.owed, 0)),
            money(months.reduce((s, x) => s + x.paid, 0)),
          ],
        ],
        footStyles: { fillColor: [240, 240, 240], textColor: INK, fontStyle: 'bold' },
        columnStyles: {
          1: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right' },
          5: { halign: 'right' },
          6: { halign: 'right' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 1) {
            data.cell.styles.textColor = toneColor(months[data.row.index].m.pnl);
          }
          if (data.section === 'foot' && data.column.index >= 4) data.cell.styles.halign = 'right';
        },
      });
      y = c.lastY() + 12;
      doc
        .setFont('helvetica', 'normal')
        .setFontSize(8)
        .setTextColor(...MUTED);
      doc.text(`${col.mode}: ${l.modes[source!.mode]} · ${source!.pct}%`, MARGIN, y + 4);
      y += 24;
    }

    if (options.sections.has('moves')) {
      c.setY(y);
      y = c.heading(l.movesTitle, 10);
      y = movesTable(doc, autoTable, moves, {
        y,
        labels: l,
        dayName: c.dayName,
        tableStyle: c.tableStyle,
        lastY: c.lastY,
        hideInvestor: true,
      });
    }
    y += 10;
  }
  c.setY(y);
}

/** The account's cumulative result in percent of the period's start (no balances shown). */
function drawPercentChart(
  doc: jsPDF,
  p: AccountPeriod,
  x: number,
  y: number,
  w: number,
  h: number,
  dayName: (date: string) => string,
): void {
  let cumulative = 0;
  const values = [0, ...p.days.map((d) => (cumulative += d.pnl))].map((v) =>
    p.start > 0 ? (v / p.start) * 100 : 0,
  );
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 0.5) {
    min -= 0.5;
    max += 0.5;
  }
  const pad = (max - min) * 0.1;
  min -= pad;
  max += pad;
  const left = x + 44;
  const plotW = w - 44;
  const yOf = (v: number) => y + h - ((v - min) / (max - min)) * h;
  const xOf = (i: number) => left + (values.length > 1 ? (i / (values.length - 1)) * plotW : plotW);
  doc.setDrawColor(...LINE).setLineWidth(0.5);
  doc
    .setFont('helvetica', 'normal')
    .setFontSize(7)
    .setTextColor(...MUTED);
  for (let k = 0; k <= 4; k++) {
    const v = min + ((max - min) * k) / 4;
    doc.line(left, yOf(v), left + plotW, yOf(v));
    doc.text(percent(v), left - 6, yOf(v) + 2.5, { align: 'right' });
  }
  doc.setDrawColor(...MUTED).setLineDashPattern([3, 3], 0);
  doc.line(left, yOf(0), left + plotW, yOf(0));
  doc.setLineDashPattern([], 0);
  const color = toneColor(values.at(-1)!);
  doc.setDrawColor(...color).setLineWidth(1.5);
  for (let i = 1; i < values.length; i++) {
    doc.line(xOf(i - 1), yOf(values[i - 1]), xOf(i), yOf(values[i]));
  }
  doc.setFillColor(...color).circle(xOf(values.length - 1), yOf(values.at(-1)!), 2.5, 'F');
  doc.setTextColor(...MUTED);
  doc.text(dayName(p.days[0].date), left, y + h + 12);
  doc.text(dayName(p.days.at(-1)!.date), left + plotW, y + h + 12, { align: 'right' });
}

/** The money moves of an account: date, what for, investor and amount (out as negative). */
function movesTable(
  doc: jsPDF,
  autoTable: AutoTable,
  moves: AccountMove[],
  c: {
    y: number;
    labels: ReportLabels;
    dayName: (date: string) => string;
    tableStyle: object;
    lastY: () => number;
    hideInvestor?: boolean;
  },
): number {
  const l = c.labels;
  if (!moves.length) {
    doc
      .setFont('helvetica', 'normal')
      .setFontSize(9)
      .setTextColor(...MUTED);
    doc.text(l.noMoves, MARGIN, c.y + 6);
    return c.y + 22;
  }
  const col = l.columns;
  const signed = (m: AccountMove) => (isDeposit(m.type) ? m.amount : -m.amount);
  autoTable(doc, {
    ...(c.tableStyle as object),
    startY: c.y,
    head: [[col.date, col.type, ...(c.hideInvestor ? [] : [col.investor]), col.amount]],
    body: moves.map((m) => [
      c.dayName(m.date),
      l.moveTypes[m.type],
      ...(c.hideInvestor ? [] : [m.sourceName ?? '']),
      money(signed(m), true),
    ]),
    columnStyles: { [c.hideInvestor ? 2 : 3]: { halign: 'right' } },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === (c.hideInvestor ? 2 : 3)) {
        data.cell.styles.textColor = toneColor(signed(moves[data.row.index]));
      }
    },
  });
  return c.lastY() + 20;
}
