import { describe, expect, it } from 'vitest';
import { ALLOWED_ORIGINS, CALLABLE, SECURE_CALLABLE, TRADING_CALLABLE } from './options.js';

describe('callable options', () => {
  it('only lets the INDAB site call the functions from a browser when deployed', () => {
    // The unit tests run outside the emulator, like a deployed function.
    for (const options of [CALLABLE, SECURE_CALLABLE, TRADING_CALLABLE]) {
      expect(options.cors).toEqual(ALLOWED_ORIGINS);
    }
    expect(ALLOWED_ORIGINS).toEqual([
      'https://indab-academy.web.app',
      'https://indab-academy.firebaseapp.com',
    ]);
  });

  it('enforces App Check and caps instances for the functions that do real work', () => {
    expect(SECURE_CALLABLE.enforceAppCheck).toBe(true);
    expect(TRADING_CALLABLE.enforceAppCheck).toBe(true);
    for (const options of [CALLABLE, SECURE_CALLABLE, TRADING_CALLABLE]) {
      expect(options.maxInstances).toBeLessThanOrEqual(3);
    }
  });
});
