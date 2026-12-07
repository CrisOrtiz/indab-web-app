import { initializeAppCheck } from 'firebase/app-check';
import type { FirebaseApp } from 'firebase/app';
import { startAppCheck } from './app-check';

vi.mock('firebase/app-check', () => ({
  initializeAppCheck: vi.fn(),
  ReCaptchaEnterpriseProvider: class {
    readonly kind = 'enterprise';
    constructor(readonly siteKey: string) {}
  },
}));

describe('startAppCheck', () => {
  it('uses Fraud Defense (reCAPTCHA Enterprise) with auto refresh', () => {
    const app = {} as FirebaseApp;
    startAppCheck(app, 'site-key');
    expect(initializeAppCheck).toHaveBeenCalledWith(app, {
      provider: expect.objectContaining({ kind: 'enterprise', siteKey: 'site-key' }),
      isTokenAutoRefreshEnabled: true,
    });
  });
});
