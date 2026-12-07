import { strFromU8, unzipSync } from 'fflate';
import { buildXlsx, columnName, dateSerial, sheetName, sheetRef } from './xlsx';

describe('xlsx writer', () => {
  it('names columns like Excel', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  });

  it('counts dates as Excel serial days', () => {
    expect(dateSerial('1900-03-01')).toBe(61);
    expect(dateSerial('2026-12-07')).toBe(46363);
  });

  it('makes sheet names valid and unique', () => {
    const taken = new Set<string>();
    expect(sheetName('FTMO 10K: [fase 1]*', taken)).toBe('FTMO 10K   fase 1');
    expect(sheetName('ftmo 10k   fase 1', taken)).toBe('ftmo 10k   fase 1 (2)');
    expect(sheetName('x'.repeat(40), taken)).toHaveLength(31);
    expect(sheetName("'", taken)).toBe('Sheet');
    expect(sheetRef("Ana's", 'B3')).toBe("'Ana''s'!B3");
  });

  it('writes text, numbers, dates and formulas with their values into a zip', () => {
    const bytes = buildXlsx([
      {
        name: 'Hoja <1>',
        widths: [10, 12],
        freezeRows: 1,
        rows: [
          [{ value: 'Saldo & resultado', style: 'header' }, 'Nota'],
          [
            { value: 100, style: 'money' },
            { value: 46363, style: 'date' },
          ],
          [
            { value: 150, formula: 'A2+50', style: 'money' },
            { value: 'Sí', formula: 'IF(A3>0,"Sí","No")' },
          ],
        ],
      },
    ]);
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        'xl/workbook.xml',
        'xl/styles.xml',
        'xl/worksheets/sheet1.xml',
      ]),
    );
    const workbook = strFromU8(files['xl/workbook.xml']);
    expect(workbook).toContain('name="Hoja &lt;1&gt;"');
    expect(workbook).toContain('fullCalcOnLoad="1"');
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('<t xml:space="preserve">Saldo &amp; resultado</t>');
    expect(sheet).toContain('<c r="A3" s="2"><f>A2+50</f><v>150</v></c>');
    expect(sheet).toContain(
      '<c r="B3" t="str"><f>IF(A3&gt;0,&quot;Sí&quot;,&quot;No&quot;)</f><v>Sí</v></c>',
    );
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<col min="2" max="2" width="12" customWidth="1"/>');
  });
});
