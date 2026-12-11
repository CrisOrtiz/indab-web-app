import { answerRuns, formatAnswer } from './chart-answer';

describe('formatAnswer', () => {
  it('splits bold runs', () => {
    expect(answerRuns('El **oro** subió')).toEqual([
      { text: 'El ', bold: false },
      { text: 'oro', bold: true },
      { text: ' subió', bold: false },
    ]);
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
