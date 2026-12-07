import { describe, expect, it } from 'vitest';
import { decrypt, encrypt } from './crypto.js';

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
});
