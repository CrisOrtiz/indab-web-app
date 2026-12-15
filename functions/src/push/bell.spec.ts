import { describe, expect, it } from 'vitest';
import { bellPush } from './bell.js';

describe('bellPush', () => {
  it('turns a mentor note into a push that opens the practice', () => {
    const push = bellPush('note_n1', {
      type: 'note',
      kind: 'practice',
      refId: 's1',
      contextId: null,
      title: '',
      actorName: 'Luis',
    });
    expect(push?.topic).toBe('note');
    expect(push?.message('es')).toEqual({
      title: 'Luis dejó una nota en tu práctica',
      body: 'Toca para abrirlo en INDAB.',
      url: '/academy/practice/sessions/s1',
      tag: 'bell-note_n1',
    });
  });

  it('opens a handed-in form at the submission, in the device language', () => {
    const push = bellPush('examSubmitted_a1', {
      type: 'examSubmitted',
      kind: 'exam',
      refId: 'a1',
      contextId: 'f1',
      title: 'Riesgo',
      actorName: 'Ana',
    });
    expect(push?.topic).toBe('examSubmitted');
    expect(push?.message('en').title).toBe('Ana handed in the form “Riesgo”');
    expect(push?.message('en').url).toBe('/admin/forms/f1?submission=a1');
  });

  it('leaves out what the server already pushed, and anything unknown or odd', () => {
    expect(bellPush('priceAlert_a', { type: 'priceAlert', refId: 'a' })).toBeNull();
    expect(bellPush('fundingTarget_x', { type: 'fundingTarget', refId: 'x' })).toBeNull();
    expect(bellPush('x', { type: 'other', refId: 'a' })).toBeNull();
    expect(bellPush('x', { type: 'results', refId: '../evil' })).toBeNull();
  });
});
