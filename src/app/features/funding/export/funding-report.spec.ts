import { es } from '../../../core/i18n/messages/es';
import { MOVE_TYPES } from '../../../core/models/funding';
import { fundingAccount } from '../testing';
import {
  REPORT_SECTIONS,
  ReportLabels,
  ReportOptions,
  accountPeriod,
  fundingReport,
  investorKey,
  investorNames,
  monthsBetween,
} from './funding-report';

const t = es.funding;
const labels: ReportLabels = {
  ...t.export.pdf,
  columns: t.export.excel.columns,
  kinds: t.kinds,
  statuses: t.statuses,
  modes: t.form.sourceModes,
  yes: t.export.excel.yes,
  no: t.export.excel.no,
  total: t.export.excel.total,
  traderKeeps: t.export.excel.traderKeeps,
  moveTypes: t.moves.types,
};
const options = (extra: Partial<ReportOptions> = {}): ReportOptions => ({
  title: 'Reporte para Luis',
  preparedFor: 'Luis Gómez',
  from: '2026-11',
  to: '2026-12',
  sections: new Set(REPORT_SECTIONS),
  moveTypes: new Set(MOVE_TYPES),
  notes: true,
  hideFirm: false,
  ...extra,
});
/** The PDF's text (jsPDF does not compress it unless asked). */
const text = async (opts: ReportOptions, accounts = [fundingAccount()]) => {
  const doc = await fundingReport({
    accounts,
    options: opts,
    labels,
    traderName: 'Ana Pérez',
    today: '2026-12-07',
    locale: 'es-419',
  });
  return doc.output();
};

describe('funding report', () => {
  it('lists the months of a period', () => {
    expect(monthsBetween('2026-11', '2027-02')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(monthsBetween('2026-12', '2026-11')).toEqual([]);
  });

  it("works out an account's period, from its first month on", () => {
    const p = accountPeriod(fundingAccount(), '2026-09', '2026-12');
    expect(p.months.map((m) => m.month)).toEqual(['2026-11', '2026-12']);
    expect(p.start).toBe(10000);
    expect(p.end).toBe(10400);
    // +500 in November, +400 in December (the 500 withdrawal is not a loss).
    expect(p.pnl).toBe(900);
    expect(p.days).toHaveLength(4);
    const december = accountPeriod(fundingAccount(), '2026-12', '2026-12');
    expect(december.start).toBe(10500);
    expect(december.days.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });

  it('builds a PDF with the chosen sections', async () => {
    const all = await text(options());
    expect(all.startsWith('%PDF-')).toBe(true);
    for (const s of ['Reporte para Luis', 'Preparado para Luis Gómez', 'Trader: Ana Pérez']) {
      expect(all).toContain(s);
    }
    expect(all).toContain('Resultados por mes');
    expect(all).toContain('Detalle diario');
    expect(all).toContain('Sin plan');
    expect(all).toContain('FTMO');

    const lean = await text(
      options({ sections: new Set(['summary']), notes: false, hideFirm: true }),
    );
    expect(lean).toContain('Cuentas');
    expect(lean).not.toContain('Resultados por mes');
    expect(lean).not.toContain('Sin plan');
    expect(lean).not.toContain('FTMO)');
  });

  it("shows investors' returns only for accounts that have them", async () => {
    const plain = await text(options());
    expect(plain).not.toContain('Le queda al trader');
    const withInvestors = await text(options(), [
      fundingAccount({
        sources: [{ id: 's1', name: 'Luis', amount: 4000, mode: 'fixed', pct: 3 }],
      }),
    ]);
    expect(withInvestors).toContain('Inversores y retornos');
    expect(withInvestors).toContain('Le queda al trader');
  });

  it('matches investors by name across accounts', () => {
    expect(investorKey('  María  José ')).toBe('maria jose');
    expect(
      investorNames([
        fundingAccount({ sources: [{ id: 's1', name: 'Luis', amount: 1, mode: 'fixed', pct: 1 }] }),
        fundingAccount({
          sources: [
            { id: 's2', name: 'luis ', amount: 1, mode: 'fixed', pct: 1 },
            { id: 's3', name: 'Ana', amount: 1, mode: 'profit', pct: 1 },
          ],
        }),
        fundingAccount(),
      ]),
    ).toEqual(['Ana', 'Luis']);
  });

  it('shows one investor only their own returns, never how the account did', async () => {
    const account = fundingAccount({
      sources: [
        { id: 's1', name: 'Luis', amount: 4000, mode: 'fixed', pct: 3 },
        { id: 's2', name: 'María', amount: 3000, mode: 'profit', pct: 50 },
      ],
    });
    account.days['2026-12-03'] = {
      balance: 10400,
      withdrawal: 500,
      moves: [{ type: 'payout', amount: 75, sourceId: 's2' }],
    };
    const pdf = await text(
      options({
        investor: 'maria',
        preparedFor: 'María',
        title: 'Reporte',
        sections: new Set(['months', 'moves']),
      }),
      [account, fundingAccount({ id: 'a2', name: 'Otra cuenta' })],
    );
    expect(pdf).toContain('Rendimiento generado');
    expect(pdf).toContain('Su rendimiento');
    expect(pdf).toContain('$3,000.00');
    // November +500: 30% share x 50% = $75.00, paid on Dec 3; December +400 on 10,500: $60.00.
    expect(pdf).toContain('$75.00');
    expect(pdf).toContain('$60.00');
    expect(pdf).toContain('Pagado');
    expect(pdf).toContain('Pendiente');
    // The account made +9.00% over the period: that stays private.
    for (const hidden of [
      'Luis',
      'Le queda al trader',
      'Otra cuenta',
      '$10,400.00',
      'Sin plan',
      'Rendimiento de la cuenta',
      '+9.00%',
    ]) {
      expect(pdf).not.toContain(hidden);
    }
  });

  it('lists the money moves of the chosen types, and an investor sees only theirs', async () => {
    const account = fundingAccount({
      sources: [
        { id: 's1', name: 'Luis', amount: 4000, mode: 'fixed', pct: 3 },
        { id: 's2', name: 'María', amount: 3000, mode: 'profit', pct: 50 },
      ],
    });
    account.days['2026-12-03'] = {
      balance: 10400,
      withdrawal: 500,
      moves: [
        { type: 'payout', amount: 75, sourceId: 's2' },
        { type: 'payout', amount: 120, sourceId: 's1' },
        { type: 'profit', amount: 305 },
      ],
    };
    const all = await text(options(), [account]);
    expect(all).toContain('Movimientos de dinero');
    expect(all).toContain('Retiro de mi ganancia');
    const onlyPayouts = await text(options({ moveTypes: new Set(['payout']) }), [account]);
    expect(onlyPayouts).toContain('Pago de rendimiento');
    expect(onlyPayouts).not.toContain('Retiro de mi ganancia');
    const maria = await text(options({ investor: 'María', preparedFor: 'María', title: 'R' }), [
      account,
    ]);
    expect(maria).toContain('Pendiente de pago');
    expect(maria).toContain('-$75.00');
    for (const hidden of ['Luis', 'Retiro de mi ganancia', '$120.00']) {
      expect(maria).not.toContain(hidden);
    }
  });
});
