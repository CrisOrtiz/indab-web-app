import { describe, expect, it } from 'vitest';
import { HttpsError } from 'firebase-functions/v2/https';
import { checkHealth } from './health.js';
import { CALLABLE, REGION, SECURE_CALLABLE } from './options.js';

const auth = { uid: 'u1', token: {} as never, rawToken: 'raw' };

describe('checkHealth', () => {
  it('refuses callers who are not signed in', () => {
    expect(() => checkHealth({ auth: undefined, app: undefined })).toThrow(HttpsError);
  });

  it('reports the caller, the region and whether App Check verified the call', () => {
    const now = new Date('2026-12-07T12:00:00Z');
    expect(checkHealth({ auth, app: undefined }, now)).toEqual({
      ok: true,
      uid: 'u1',
      appCheck: false,
      region: REGION,
      time: '2026-12-07T12:00:00.000Z',
    });
    const app = { appId: 'web', token: {} as never, alreadyConsumed: false };
    expect(checkHealth({ auth, app }, now).appCheck).toBe(true);
  });
});

describe('options', () => {
  it('runs next to Firestore with an instance cap', () => {
    expect(REGION).toBe('southamerica-west1');
    expect(CALLABLE.maxInstances).toBeLessThanOrEqual(3);
  });

  it('enforces App Check on functions that do real work', () => {
    expect(SECURE_CALLABLE.enforceAppCheck).toBe(true);
    expect(SECURE_CALLABLE.region).toBe(REGION);
  });
});
