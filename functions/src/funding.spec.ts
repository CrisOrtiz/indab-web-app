import { describe, expect, it } from 'vitest';
import { mentorChoices } from './funding.js';

describe('mentorChoices', () => {
  const staff = [
    { uid: 'me', displayName: 'Yo', role: 'admin' },
    { uid: 'a1', displayName: 'Zoe Admin', role: 'admin', email: 'z@x.test' },
    { uid: 't1', displayName: 'Luis', role: 'trainer' },
    { uid: 't2', displayName: 'Ana', role: 'trainer' },
    { uid: 't3', displayName: 'Bruno', role: 'trainer' },
    { uid: 's1', displayName: 'Student', role: 'student' },
  ];

  it('lists mentors and admins, own mentors first, never the caller or students', () => {
    const list = mentorChoices('me', staff, new Set(['t3']));
    expect(list.map((m) => m.uid)).toEqual(['t3', 't2', 't1', 'a1']);
    expect(list[0]).toEqual({ uid: 't3', name: 'Bruno', role: 'trainer', mine: true });
    expect(list.at(-1)).toEqual({ uid: 'a1', name: 'Zoe Admin', role: 'admin', mine: false });
    expect(JSON.stringify(list)).not.toContain('@');
  });

  it('names someone without a display name by role', () => {
    expect(mentorChoices('x', [{ uid: 't', role: 'trainer' }], new Set())[0].name).toBe('Mentor');
  });
});
