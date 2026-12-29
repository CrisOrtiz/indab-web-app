import { describe, expect, it } from 'vitest';
import { streamAllowed } from './access.js';

describe('streamAllowed', () => {
  it('lets only the superadmin in (Cris, 2026-12-28)', () => {
    expect(streamAllowed({ role: 'superadmin' })).toBe(true);
    for (const role of ['admin', 'trainer', 'student', undefined]) {
      expect(streamAllowed({ role })).toBe(false);
    }
    expect(streamAllowed(null)).toBe(false);
  });
});
