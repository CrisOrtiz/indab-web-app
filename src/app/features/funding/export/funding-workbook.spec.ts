import { strFromU8, unzipSync } from 'fflate';
import { es } from '../../../core/i18n/messages/es';
import { fundingAccount } from '../testing';
import { WorkbookLabels, fundingWorkbook } from './funding-workbook';

const labels: WorkbookLabels = {
  ...es.funding.export.excel,
  kinds: es.funding.kinds,
  statuses: es.funding.statuses,
  modes: es.funding.form.sourceModes,
  moveTypes: es.funding.moves.types,
};

const sheets = (bytes: Uint8Array) => {
  const files = unzipSync(bytes);
  const names = [...strFromU8(files['xl/workbook.xml']).matchAll(/<sheet name="([^"]+)"/g)].map(
    (m) => m[1],
  );
  return { names, xml: (i: number) => strFromU8(files[`xl/worksheets/sheet${i + 1}.xml`]) };
};

describe('fundingWorkbook', () => {
  it('has a summary, the months and one sheet per account, all with formulas', () => {
    const { names, xml } = sheets(
      fundingWorkbook({
        accounts: [fundingAccount()],
        today: '2026-12-07',
        traderName: 'Ana Pérez',
        labels,
      }),
    );
    expect(names).toEqual(['Resumen', 'Meses', 'Movimientos', 'FTMO 10K']);
    const summary = xml(0);
    expect(summary).toContain('Ana Pérez');
    // Current balance points at the account's last day (row 7 + 4 days - 1).
    expect(summary).toContain("<f>'FTMO 10K'!B10</f><v>10400</v>");
    expect(summary).toContain('<f>SUM(F5:F5)</f>');
    const months = xml(1);
    expect(months).toContain('2026-11');
    expect(months).toContain('<f>D2-C2-E2+F2</f><v>500</v>');
    // December: start = last November close, the withdrawal summed from the daily sheet.
    expect(months).toContain("<f>'FTMO 10K'!B7</f><v>10500</v>");
    expect(months).toContain("<f>SUM('FTMO 10K'!D8:D10)</f><v>500</v>");
    expect(xml(2)).toContain('Otro retiro');
    const daily = xml(3);
    expect(daily).toContain('<f>B7-$B$3-C7+D7</f><v>500</v>');
    expect(daily).toContain('<f>B10-B9-C10+D10</f><v>300</v>');
    expect(daily).toContain('Sin plan');
  });

  it('adds the investors with what each month owes them', () => {
    const { names, xml } = sheets(
      fundingWorkbook({
        accounts: [
          fundingAccount({
            sources: [
              { id: 's1', name: 'Luis', amount: 4000, mode: 'fixed', pct: 3 },
              { id: 's2', name: 'María', amount: 3000, mode: 'profit', pct: 50 },
            ],
          }),
        ],
        today: '2026-12-07',
        traderName: 'Ana',
        labels,
      }),
    );
    expect(names).toEqual(['Resumen', 'Meses', 'Inversores', 'Movimientos', 'FTMO 10K']);
    const investors = xml(2);
    expect(investors).toContain('<f>D2*F2</f><v>120</v>');
    expect(investors).toContain('<f>MAX(0,H3)*G3*F3</f><v>75</v>');
    expect(investors).toContain('Le queda al trader');
    expect(investors).toContain('<f>H4-SUM(I2:I3)</f><v>305</v>');
  });

  it('adds up what was paid to each investor and what the trader took out', () => {
    const account = fundingAccount({
      sources: [{ id: 's1', name: 'Luis', amount: 4000, mode: 'fixed', pct: 3 }],
    });
    account.days['2026-12-03'] = {
      balance: 10400,
      withdrawal: 500,
      moves: [
        { type: 'payout', amount: 120, sourceId: 's1' },
        { type: 'profit', amount: 380 },
      ],
    };
    const { xml } = sheets(
      fundingWorkbook({ accounts: [account], today: '2026-12-07', traderName: 'Ana', labels }),
    );
    const investors = xml(2);
    // December (rows 4-5): Luis paid 120, nothing pending; the trader took out 380.
    expect(investors).toMatch(/<f>SUMIFS\('Movimientos'!\$F:\$F,[^<]*E:\$E,C4\)<\/f><v>120<\/v>/);
    expect(investors).toContain('<f>I4-J4</f><v>0</v>');
    expect(investors).toMatch(/<f>SUMIFS\([^<]*Retiro de mi ganancia[^<]*\)<\/f><v>380<\/v>/);
    const moves = xml(3);
    expect(moves).toContain('Pago de rendimiento a un inversor');
    expect(moves).toContain('Luis');
  });
});
