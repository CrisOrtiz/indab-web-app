import { describe, expect, it } from 'vitest';
import { streamAllowed } from './access.js';

const flags = (mode?: string, testers: string[] = []) => ({
  flags: mode ? { liveCandles: mode } : {},
  testers: { liveCandles: testers },
});

describe('streamAllowed', () => {
  it('is open to everyone with Operar while the flag has no mode (Cris, 2026-12-29)', () => {
    expect(streamAllowed('u', { role: 'student' }, { trading: true }, null)).toBe(true);
    expect(streamAllowed('u', { role: 'admin' }, null, flags())).toBe(true);
  });

  it('needs Operar, except for the superadmin', () => {
    expect(streamAllowed('u', { role: 'student' }, { trading: false }, flags('on'))).toBe(false);
    expect(streamAllowed('u', { role: 'trainer' }, null, flags('on'))).toBe(false);
    expect(streamAllowed('u', null, { trading: true }, flags('on'))).toBe(false);
    expect(streamAllowed('u', { role: 'superadmin' }, null, flags('superadmin'))).toBe(true);
  });

  it('follows the mode and the testers when Cris narrows it', () => {
    const student = { role: 'student' };
    const trading = { trading: true };
    expect(streamAllowed('u', student, trading, flags('staff'))).toBe(false);
    expect(streamAllowed('u', { role: 'trainer' }, trading, flags('staff'))).toBe(true);
    expect(streamAllowed('u', { role: 'trainer' }, trading, flags('admins'))).toBe(false);
    expect(streamAllowed('u', { role: 'admin' }, null, flags('admins'))).toBe(true);
    expect(streamAllowed('u', { role: 'admin' }, null, flags('superadmin'))).toBe(false);
    expect(streamAllowed('u', student, trading, flags('superadmin', ['u']))).toBe(true);
    expect(streamAllowed('u', student, null, flags('superadmin', ['u']))).toBe(false);
  });
});
