import { defaultLevels } from './drawing-style';
import {
  DrawingTemplates,
  MAX_TEMPLATES,
  TEMPLATE_NAME_MAX,
  applyTemplate,
  canAddTemplate,
  readTemplates,
  removeTemplate,
  renameTemplate,
  saveTemplate,
  setDefaultTemplate,
  startingLooks,
  templateName,
  templatesOf,
} from './drawing-templates';
import type { ShapeDrawing } from './replay-chart';

const fib: ShapeDrawing = {
  id: 3,
  kind: 'fib',
  points: [
    { time: 1, price: 100 },
    { time: 2, price: 110 },
  ],
  color: '#2962ff',
  label: 'Zona',
  locked: true,
};

describe('drawing templates', () => {
  it('tidies names and keeps them within the limit', () => {
    expect(templateName('  Mi   plantilla ')).toBe('Mi plantilla');
    expect(templateName('x'.repeat(60))).toHaveLength(TEMPLATE_NAME_MAX);
    expect(templateName(7)).toBe('');
  });

  it("saves a drawing's look under a name, rewriting one of the same name", () => {
    const red = { ...fib, color: '#f23645', valuesHidden: true };
    let all = saveTemplate({}, red, 'Rojo');
    expect(all['fib']).toEqual([
      { id: expect.any(String), name: 'Rojo', look: { color: '#f23645', valuesHidden: true } },
    ]);
    const id = all['fib'][0].id;
    all = setDefaultTemplate(all, 'fib', id);
    all = saveTemplate(all, { ...fib, color: '#089981' }, ' rojo ');
    expect(all['fib']).toEqual([{ id, name: 'rojo', look: { color: '#089981' }, isDefault: true }]);
    // Never the label, the lock or the points.
    expect(Object.keys(all['fib'][0].look)).toEqual(['color']);
    // An empty name saves nothing.
    expect(saveTemplate(all, fib, '  ')).toEqual(all);
  });

  it("keeps where a line's text goes", () => {
    const line: ShapeDrawing = { ...fib, kind: 'trend', labelSide: 'above' };
    expect(saveTemplate({}, line, 'Arriba')['trend'][0].look).toEqual({ labelSide: 'above' });
  });

  it('keeps at most a fixed number per kind', () => {
    let all: DrawingTemplates = {};
    for (let i = 0; i < MAX_TEMPLATES; i++) all = saveTemplate(all, fib, `T${i}`);
    expect(all['fib']).toHaveLength(MAX_TEMPLATES);
    expect(canAddTemplate(all, 'fib', 'Otra')).toBe(false);
    expect(saveTemplate(all, fib, 'Otra')['fib']).toHaveLength(MAX_TEMPLATES);
    // Rewriting one still works when full.
    expect(canAddTemplate(all, 'fib', 'T3')).toBe(true);
  });

  it('renames, removes and picks one default per kind', () => {
    let all = saveTemplate(saveTemplate({}, fib, 'B'), fib, 'a');
    const [b, a] = all['fib'];
    expect(templatesOf(all, 'fib').map((t) => t.name)).toEqual(['a', 'B']);
    // A name another template has is refused.
    expect(renameTemplate(all, 'fib', b.id, 'A')).toEqual(all);
    all = renameTemplate(all, 'fib', b.id, 'C');
    expect(all['fib'].map((t) => t.name)).toEqual(['C', 'a']);

    all = setDefaultTemplate(all, 'fib', a.id);
    all = setDefaultTemplate(all, 'fib', b.id);
    expect(all['fib'].filter((t) => t.isDefault).map((t) => t.id)).toEqual([b.id]);
    all = setDefaultTemplate(all, 'fib', null);
    expect(all['fib'].some((t) => t.isDefault)).toBe(false);

    all = removeTemplate(all, 'fib', a.id);
    all = removeTemplate(all, 'fib', b.id);
    expect(all).toEqual({});
  });

  it('starts new drawings with the default template, else the last look used', () => {
    const looks = { fib: { color: '#ff9800' }, trend: { width: 3 } };
    let all = saveTemplate({}, { ...fib, color: '#9c27b0' }, 'Morado');
    expect(startingLooks(looks, all)).toEqual(looks);
    all = setDefaultTemplate(all, 'fib', all['fib'][0].id);
    expect(startingLooks(looks, all)).toEqual({ fib: { color: '#9c27b0' }, trend: { width: 3 } });
  });

  it("applies a template over the tool's look, keeping place, label and lock", () => {
    const edited: ShapeDrawing = {
      ...fib,
      color: '#ff9800',
      width: 3,
      levels: [{ ratio: 0.5, color: null, on: true }],
    };
    const template = { id: 'x', name: 'Rojo', look: { color: '#f23645', valuesHidden: true } };
    expect(applyTemplate(edited, template)).toEqual({
      ...fib,
      color: '#f23645',
      valuesHidden: true,
    });
    expect(applyTemplate(edited, { id: 'y', name: 'Tool', look: {} }).levels).toBeUndefined();
    expect(defaultLevels('fib').length).toBeGreaterThan(1);
  });

  it('reads only well formed templates', () => {
    expect(readTemplates(null)).toEqual({});
    expect(readTemplates(['fib'])).toEqual({});
    expect(
      readTemplates({
        trend: [
          { id: 'a', name: 'Gruesa', look: { width: 4, label: 'no' } },
          { id: 'b', name: 'Sin look' },
          { name: 'Sin id', look: {} },
          null,
        ],
        fib: 'red',
      }),
    ).toEqual({
      trend: [
        { id: 'a', name: 'Gruesa', look: { width: 4 } },
        { id: 'b', name: 'Sin look', look: {} },
      ],
    });
  });
});
