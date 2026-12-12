import { answerRuns, formatAnswer } from './chart-answer';

describe('formatAnswer', () => {
  it('splits bold runs', () => {
    expect(answerRuns('El **oro** subió')).toEqual([
      { text: 'El ', bold: false },
      { text: 'oro', bold: true },
      { text: ' subió', bold: false },
    ]);
  });

  it('turns [1], [I2] and [1, 3] into citations', () => {
    expect(answerRuns('Solo en Nueva York [1]. Riesgo 1% [I2], R:R [1, 3]')).toEqual([
      { text: 'Solo en Nueva York', bold: false },
      { text: '1', bold: false, cite: '1' },
      { text: '. Riesgo 1%', bold: false },
      { text: 'I2', bold: false, cite: 'I2' },
      { text: ', R:R', bold: false },
      { text: '1', bold: false, cite: '1' },
      { text: '3', bold: false, cite: '3' },
    ]);
    expect(answerRuns('Lista [x] y [10]')).toEqual([{ text: 'Lista [x] y [10]', bold: false }]);
  });

  it('makes paragraphs and bullet lists, dropping heading marks and blank lines', () => {
    const blocks = formatAnswer(
      '## Resumen\n\nSubió fuerte.\n- **NFP** alto\n* RSI 72\n1. Fin\nCierre.',
    );
    expect(blocks).toEqual([
      { kind: 'p', runs: [{ text: 'Resumen', bold: false }] },
      { kind: 'p', runs: [{ text: 'Subió fuerte.', bold: false }] },
      {
        kind: 'ul',
        items: [
          [
            { text: 'NFP', bold: true },
            { text: ' alto', bold: false },
          ],
          [{ text: 'RSI 72', bold: false }],
          [{ text: 'Fin', bold: false }],
        ],
      },
      { kind: 'p', runs: [{ text: 'Cierre.', bold: false }] },
    ]);
  });

  it('keeps markup as text', () => {
    expect(formatAnswer('<img src=x onerror=alert(1)>')).toEqual([
      { kind: 'p', runs: [{ text: '<img src=x onerror=alert(1)>', bold: false }] },
    ]);
  });
});
