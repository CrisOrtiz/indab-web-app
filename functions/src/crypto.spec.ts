import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, open } from './crypto.js';

describe('token encryption', () => {
  it('round-trips and never stores the plain token', () => {
    const sealed = encrypt('secret-token', 'server-secret');
    expect(sealed).not.toContain('secret-token');
    expect(decrypt(sealed, 'server-secret')).toBe('secret-token');
    expect(encrypt('secret-token', 'server-secret')).not.toBe(sealed); // fresh IV each time
  });

  it('refuses another key or a tampered value', () => {
    const sealed = encrypt('secret-token', 'server-secret');
    expect(() => decrypt(sealed, 'other-secret')).toThrow();
    const raw = Buffer.from(sealed, 'base64');
    raw[raw.length - 1] ^= 1;
    expect(() => decrypt(raw.toString('base64'), 'server-secret')).toThrow();
  });

  it('opens with the current key, or an older one marked stale', () => {
    const keys = { current: 'new-key', previous: ['old-key'] };
    expect(open(encrypt('t', 'new-key'), keys)).toEqual({ plain: 't', stale: false });
    expect(open(encrypt('t', 'old-key'), keys)).toEqual({ plain: 't', stale: true });
    expect(() => open(encrypt('t', 'unknown'), keys)).toThrow();
    expect(() => open(encrypt('t', 'old-key'), { current: 'new-key' })).toThrow();
  });
});
