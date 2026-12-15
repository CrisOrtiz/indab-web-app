import { describe, expect, it } from 'vitest';
import type { Bar } from './prompt.js';
import {
  PROMPT_SOURCES_MAX,
  describeDrawing,
  parseAnswer,
  parseDigest,
  parseDrawings,
  sameDrawing,
  sourcesBlock,
} from './strategy.js';

const T0 = 1_765_000_000 - (1_765_000_000 % 60);
const bars: Bar[] = Array.from({ length: 10 }, (_, i) => [T0 + i * 60, 100, 102, 98, 101, 0]);
const ctx = {
  bars,
  barSeconds: 60,
  drawings: [
    {
      id: 1,
      kind: 'fib',
      points: [
        { time: T0, price: 98 },
        { time: T0 + 300, price: 102 },
      ],
    },
  ],
  refs: ['1', 'I1'],
};

describe('parseDrawings', () => {
  it('keeps drawings with points and refuses anything off', () => {
    expect(parseDrawings(undefined)).toEqual([]);
    expect(
      parseDrawings([{ id: 3, kind: 'long', points: [{ time: T0, price: 1 }], stop: 0.5 }]),
    ).toEqual([{ id: 3, kind: 'long', points: [{ time: T0, price: 1 }], stop: 0.5 }]);
    expect(() => parseDrawings([{ id: 'x', kind: 'fib', points: [] }])).toThrow(/Bad drawing/);
    expect(() => parseDrawings([{ id: 1, kind: 'fib', points: [{ time: 'a' }] }])).toThrow();
    expect(() => parseDrawings(Array(41).fill({}))).toThrow(/Bad drawings/);
  });

  it('takes a head and shoulders pattern (7 points) but no drawing with more', () => {
    const pts = (n: number) => Array.from({ length: n }, (_, i) => ({ time: T0 + i, price: i }));
    const [hs] = parseDrawings([{ id: 1, kind: 'headshoulders', points: pts(7) }]);
    expect(hs.points).toHaveLength(7);
    expect(() => parseDrawings([{ id: 1, kind: 'headshoulders', points: pts(8) }])).toThrow(
      /Bad drawing/,
    );
  });
});

describe('describeDrawing', () => {
  it('names the drawing, its points and a Fibonacci’s levels', () => {
    const line = describeDrawing(
      ctx.drawings[0],
      (n) => n.toFixed(2),
      (t) => `t${t}`,
    );
    expect(line).toContain('#1 Fibonacci retracement');
    expect(line).toContain(`P1 ${T0} = t${T0} @ 98.00`);
    expect(line).toContain('0.5 = 100.00');
  });
});

describe('sourcesBlock', () => {
  it('lists each source with its rules and cuts long texts', () => {
    const text = sourcesBlock([
      {
        ref: 'I1',
        title: 'Riesgo',
        kind: 'pdf',
        official: true,
        summary: 'S',
        rules: [{ text: 'Riesgo 1%', page: null }],
        text: 'x'.repeat(PROMPT_SOURCES_MAX + 10),
      },
    ]).join('\n');
    expect(text).toContain('[I1] "Riesgo" (INDAB official)');
    expect(text).toContain('1. Riesgo 1%');
    expect(text).toContain('x …');
    expect(sourcesBlock([])).toEqual([]);
  });
});

describe('parseAnswer', () => {
  it('keeps a reply that is not JSON as text', () => {
    expect(parseAnswer(' hola ', ctx)).toEqual({
      text: 'hola',
      review: [],
      checklist: [],
      verdict: null,
      draw: [],
    });
  });

  it('reads JSON in fences, snaps times and drops unknown drawings and bad fixes', () => {
    const raw =
      '```json\n' +
      JSON.stringify({
        text: 'ok',
        review: [
          {
            id: 1,
            status: 'bad',
            note: 'n',
            fix: [
              { time: T0 + 10, price: 98 },
              { time: T0 + 350, price: 103 },
            ],
          },
          { id: 2, status: 'ok', note: 'unknown' },
        ],
        checklist: [{ status: 'nope', rule: 'r', cites: ['I1', 'X'] }],
        verdict: 'v',
      }) +
      '\n```';
    const answer = parseAnswer(raw, ctx);
    expect(answer.review).toEqual([
      {
        id: 1,
        status: 'bad',
        note: 'n',
        fix: [
          { time: T0, price: 98 },
          { time: T0 + 360, price: 103 },
        ],
      },
    ]);
    expect(answer.checklist).toEqual([{ status: 'unknown', rule: 'r', cites: ['I1'] }]);
    expect(answer.verdict).toBe('v');
    const wrongFix = parseAnswer(
      JSON.stringify({
        text: 't',
        review: [{ id: 1, status: 'bad', note: 'n', fix: [{ time: T0, price: 98 }] }],
      }),
      ctx,
    );
    expect(wrongFix.review[0].fix).toBeNull();
  });

  it('keeps sound suggestions only: kinds, prices near the bars, positions the right way', () => {
    const answer = parseAnswer(
      JSON.stringify({
        text: 't',
        draw: [
          {
            kind: 'rect',
            label: 'FVG',
            points: [
              { time: T0, price: 99 },
              { time: T0 + 120, price: 100 },
            ],
          },
          {
            kind: 'long',
            label: 'Entrada',
            points: [
              { time: T0 + 540, price: 100 },
              { time: T0 + 1200, price: 103 },
            ],
            stop: 99,
          },
          {
            kind: 'long',
            label: 'Mal',
            points: [
              { time: T0, price: 100 },
              { time: T0 + 60, price: 99 },
            ],
            stop: 98,
          },
          { kind: 'hray', label: 'Lejos', points: [{ time: T0, price: 500 }] },
          { kind: 'circle', label: 'x', points: [{ time: T0, price: 100 }] },
          { kind: 'hray', label: 'Futuro', points: [{ time: T0 + 999_999, price: 100 }] },
        ],
      }),
      ctx,
    );
    expect(answer.draw.map((d) => d.label)).toEqual(['FVG', 'Entrada']);
    expect(answer.draw[1]).toEqual({
      kind: 'long',
      label: 'Entrada',
      points: [
        { time: T0 + 540, price: 100 },
        { time: T0 + 1200, price: 103 },
      ],
      stop: 99,
    });
    expect(answer.verdict).toBeNull();
  });
});

describe('parseAnswer alerts', () => {
  it('keeps a suggested price alert once per price (Cris, 2026-12-15)', () => {
    const answer = parseAnswer(
      JSON.stringify({
        text: 't',
        draw: [
          { kind: 'alert', label: 'Retesteo', points: [{ time: T0, price: 100 }] },
          { kind: 'alert', label: 'Otra vez', points: [{ time: T0 + 60, price: 100 }] },
          { kind: 'hray', label: 'Nivel', points: [{ time: T0, price: 100 }] },
        ],
      }),
      ctx,
    );
    expect(answer.draw.map((d) => [d.kind, d.label])).toEqual([
      ['alert', 'Retesteo'],
      ['hray', 'Nivel'],
    ]);
  });
});

describe('parseAnswer chart patterns', () => {
  // A head and shoulders top: shoulders at bars 2 and 10, head at 6, neckline lows at 4 and 8.
  const highs = [100, 102, 105, 103, 101, 104, 110, 104, 101, 103, 105, 102, 99, 98];
  const hsBars: Bar[] = highs.map((h, i) => [T0 + i * 60, h - 1, h, h - 2, h - 1, 0]);
  const hsCtx = { bars: hsBars, barSeconds: 60, drawings: [], refs: [] };
  const at = (i: number, price: number) => ({ time: T0 + i * 60, price });

  it('puts a pattern’s points on the wicks they meant and keeps it as the chart’s tool', () => {
    const answer = parseAnswer(
      JSON.stringify({
        text: 't',
        draw: [
          {
            kind: 'headshoulders',
            label: 'HCH',
            // One bar off and a little off in price, as models are.
            points: [at(0, 98), at(3, 104), at(4, 99.5), at(5, 109), at(8, 99.2), at(9, 104.5), at(12, 97)],
          },
        ],
      }),
      hsCtx,
    );
    expect(answer.draw).toHaveLength(1);
    expect(answer.draw[0].kind).toBe('headshoulders');
    expect(answer.draw[0].points).toEqual([
      at(0, 98),
      at(2, 105),
      at(4, 99),
      at(6, 110),
      at(8, 99),
      at(10, 105),
      at(13, 96),
    ]);
  });

  it('drops a head and shoulders whose head is not beyond its shoulders, or points out of order', () => {
    const answer = parseAnswer(
      JSON.stringify({
        text: 't',
        draw: [
          {
            kind: 'headshoulders',
            label: 'Mal',
            points: [at(0, 98), at(6, 110), at(4, 99), at(2, 105), at(8, 99), at(10, 105), at(12, 97)],
          },
          {
            kind: 'trianglepattern',
            label: 'Desorden',
            points: [at(6, 110), at(4, 99), at(2, 105), at(8, 99)],
          },
          {
            kind: 'trianglepattern',
            label: 'Triángulo',
            points: [at(2, 105), at(4, 99), at(6, 110), at(8, 99)],
          },
        ],
      }),
      hsCtx,
    );
    expect(answer.draw.map((d) => d.label)).toEqual(['Triángulo']);
  });

  it('keeps a channel as two points and the offset of its parallel line', () => {
    const answer = parseAnswer(
      JSON.stringify({
        text: 't',
        draw: [
          { kind: 'channel', label: 'Canal', points: [at(4, 99), at(8, 99), at(6, 110)] },
          { kind: 'channel', label: 'Plano', points: [at(4, 99), at(4, 101), at(6, 110)] },
        ],
      }),
      hsCtx,
    );
    expect(answer.draw).toEqual([
      {
        kind: 'channel',
        label: 'Canal',
        points: [at(4, 99), at(8, 99)],
        stop: null,
        offset: 11,
      },
    ]);
  });
});

describe('parseDigest', () => {
  it('reads the summary and rules with their pages', () => {
    expect(
      parseDigest(
        JSON.stringify({
          summary: 'S',
          rules: [
            { text: 'A', page: 3 },
            { text: '', page: 1 },
            { text: 'B', page: 'x' },
          ],
        }),
      ),
    ).toEqual({
      summary: 'S',
      rules: [
        { text: 'A', page: 3 },
        { text: 'B', page: null },
      ],
    });
    expect(parseDigest('nope')).toBeNull();
  });
});

describe('repeated drawings (Cris, 2026-12-15)', () => {
  it('drops suggestions the chart already has, and repeats within one answer', () => {
    const raw = JSON.stringify({
      text: 'ok',
      draw: [
        // The student's fib, one bar off and a few cents away: the same drawing.
        {
          kind: 'fib',
          label: 'Fibo',
          points: [
            { time: T0 + 60, price: 98.2 },
            { time: T0 + 300, price: 101.9 },
          ],
          stop: null,
        },
        // A level at the student's horizontal line.
        { kind: 'hray', label: 'Nivel', points: [{ time: T0 + 120, price: 100.3 }], stop: null },
        // A zone, then the same zone with its corners swapped.
        {
          kind: 'rect',
          label: 'Zona',
          points: [
            { time: T0 + 60, price: 101 },
            { time: T0 + 240, price: 99 },
          ],
          stop: null,
        },
        {
          kind: 'rect',
          label: 'Zona 2',
          points: [
            { time: T0 + 240, price: 99 },
            { time: T0 + 60, price: 101 },
          ],
          stop: null,
        },
        // A new level far from the line.
        { kind: 'hray', label: 'Otro', points: [{ time: T0 + 120, price: 102 }], stop: null },
      ],
    });
    const answer = parseAnswer(raw, {
      ...ctx,
      drawings: [...ctx.drawings, { id: 2, kind: 'hline', points: [{ time: 0, price: 100 }] }],
    });
    expect(answer.draw.map((d) => d.label)).toEqual(['Zona', 'Otro']);
  });

  it('tells apart tools and far points', () => {
    const near = { time: 120, price: 1 };
    const fib = {
      kind: 'fib',
      points: [
        { time: T0, price: 98 },
        { time: T0 + 300, price: 102 },
      ],
    };
    expect(sameDrawing('fib', fib.points, fib, near)).toBe(true);
    expect(sameDrawing('trend', fib.points, fib, near)).toBe(false);
    expect(
      sameDrawing(
        'fib',
        [
          { time: T0, price: 98 },
          { time: T0 + 600, price: 102 },
        ],
        fib,
        near,
      ),
    ).toBe(false);
  });
});

describe('drawing labels (Cris, 2026-12-15)', () => {
  it('reads the label as one clean line and names it for the AI', () => {
    const [d] = parseDrawings([
      {
        id: 3,
        kind: 'rect',
        points: [
          { time: T0, price: 98 },
          { time: T0 + 60, price: 99 },
        ],
        label: '  OB "4h"\n  alcista ',
      },
    ]);
    expect(d.label).toBe('OB 4h alcista');
    expect(describeDrawing(d, (n) => n.toFixed(2), String)).toContain(
      '#3 rectangle (a zone the user marked, e.g. an order block, FVG or supply/demand zone) ' +
        'labelled "OB 4h alcista" by the student',
    );
    const [plain] = parseDrawings([
      { id: 4, kind: 'hline', points: [{ time: 0, price: 1 }], label: ' ' },
    ]);
    expect(plain.label).toBeUndefined();
  });
});
