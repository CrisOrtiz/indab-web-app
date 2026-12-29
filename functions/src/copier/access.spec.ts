import { describe, expect, it } from 'vitest';
import { botAllowed } from './access.js';

describe('botAllowed', () => {
  it('opens to the superadmin and the picked testers while the flag is unset', () => {
    expect(botAllowed('cris', { role: 'superadmin' }, null)).toBe(true);
    expect(botAllowed('miki', { role: 'student' }, null)).toBe(false);
    expect(botAllowed('miki', { role: 'admin' }, { flags: {} })).toBe(false);
    expect(botAllowed('miki', { role: 'student' }, { testers: { bot: ['miki', 'sebas'] } })).toBe(
      true,
    );
  });

  it('follows the flag mode once the superadmin opens it', () => {
    const f = (mode: string) => ({ flags: { bot: mode } });
    expect(botAllowed('a', { role: 'student' }, f('on'))).toBe(true);
    expect(botAllowed('a', null, f('on'))).toBe(false);
    expect(botAllowed('a', { role: 'trainer' }, f('staff'))).toBe(true);
    expect(botAllowed('a', { role: 'student' }, f('staff'))).toBe(false);
    expect(botAllowed('a', { role: 'admin' }, f('admins'))).toBe(true);
    expect(botAllowed('a', { role: 'admin' }, f('superadmin'))).toBe(false);
  });
});
