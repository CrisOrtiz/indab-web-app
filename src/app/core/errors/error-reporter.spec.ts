import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { FIREBASE_AUTH, FIRESTORE_LOADER } from '../firebase/firebase.providers';
import { APP_VERSION } from '../version/version';
import {
  ErrorReporter,
  MAX_REPORTS,
  blockedTarget,
  describeCspViolation,
  describeError,
  serverCode,
} from './error-reporter';

const data = vi.hoisted(() => ({
  writeAppError: vi.fn(async (_db: unknown, _entry: unknown): Promise<void> => undefined),
}));
// The write goes through the Firestore SDK (`error-log-data.ts`): capture what it adds.
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((db: unknown, path: string) => ({ db, path })),
  serverTimestamp: vi.fn(() => 'SERVER_TIMESTAMP'),
  addDoc: vi.fn(async (ref: { db: unknown; path: string }, entry: { at: unknown }) => {
    expect(ref.path).toBe('appErrors');
    expect(entry.at).toBe('SERVER_TIMESTAMP');
    const { at: _at, ...rest } = entry;
    return data.writeAppError(ref.db, rest);
  }),
}));

describe('ErrorReporter', () => {
  const firestore = { name: 'db' };
  let currentUser: { uid: string } | null;
  let instance: unknown;

  beforeEach(() => {
    data.writeAppError.mockClear();
    data.writeAppError.mockResolvedValue(undefined);
    currentUser = { uid: 'ana' };
    instance = firestore;
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: FIREBASE_AUTH,
          useValue: {
            get currentUser() {
              return currentUser;
            },
          },
        },
        {
          provide: FIRESTORE_LOADER,
          useValue: { instance: () => instance, load: vi.fn(async () => firestore) },
        },
      ],
    });
  });

  const reporter = () => TestBed.inject(ErrorReporter);
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  it('logs a signed-in person’s error with its page, version and browser', async () => {
    reporter().report(new TypeError('x is undefined'));
    await vi.waitFor(() => expect(data.writeAppError).toHaveBeenCalled());
    expect(data.writeAppError).toHaveBeenCalledWith(
      firestore,
      expect.objectContaining({
        uid: 'ana',
        source: 'app',
        message: 'TypeError: x is undefined',
        url: location.pathname,
        version: APP_VERSION,
        agent: navigator.userAgent,
      }),
    );
    const entry = data.writeAppError.mock.calls[0][1] as { detail: string; fn?: string };
    expect(entry.detail).toContain('TypeError');
    expect(entry.fn).toBeUndefined();
  });

  it('skips visitors and pages without Firestore', async () => {
    currentUser = null;
    reporter().report(new Error('a'));
    currentUser = { uid: 'ana' };
    instance = null;
    reporter().report(new Error('b'));
    await settle();
    expect(data.writeAppError).not.toHaveBeenCalled();
  });

  it('logs failed sign-ins, also from visitors, with their method and code', async () => {
    currentUser = null;
    instance = null;
    reporter().reportSignIn('email', { code: 'auth/internal-error', message: 'boom' });
    await vi.waitFor(() => expect(data.writeAppError).toHaveBeenCalled());
    expect(data.writeAppError).toHaveBeenCalledWith(
      firestore,
      expect.objectContaining({
        uid: '',
        source: 'signin',
        fn: 'email',
        code: 'auth/internal-error',
        message: 'boom',
      }),
    );
  });

  it('sends the same error once and stops after the cap', async () => {
    const r = reporter();
    r.report(new Error('same'));
    r.report(new Error('same'));
    for (let i = 0; i < MAX_REPORTS + 5; i++) r.report(new Error(`e${i}`));
    await settle();
    expect(data.writeAppError).toHaveBeenCalledTimes(MAX_REPORTS);
  });

  it('cuts long texts to what the rules accept', async () => {
    reporter().report('x'.repeat(900));
    await vi.waitFor(() => expect(data.writeAppError).toHaveBeenCalled());
    const entry = data.writeAppError.mock.calls[0][1] as { message: string };
    expect(entry.message.length).toBe(500);
  });

  it('logs failed server calls only when the server failed', async () => {
    const r = reporter();
    r.reportCall('trade', { code: 'functions/invalid-argument', message: 'bad' });
    r.reportCall('chartAsk', { code: 'functions/internal', message: 'INTERNAL' });
    await vi.waitFor(() => expect(data.writeAppError).toHaveBeenCalledTimes(1));
    expect(data.writeAppError).toHaveBeenCalledWith(
      firestore,
      expect.objectContaining({ source: 'server', fn: 'chartAsk', code: 'internal' }),
    );
  });

  it('never throws when the write fails', async () => {
    data.writeAppError.mockRejectedValue(new Error('denied'));
    expect(() => reporter().report(new Error('x'))).not.toThrow();
    await settle();
  });

  it('logs Content-Security-Policy violations as csp, without query strings', async () => {
    reporter().watchCsp();
    const event = new Event('securitypolicyviolation') as SecurityPolicyViolationEvent;
    Object.assign(event, {
      effectiveDirective: 'script-src-elem',
      blockedURI: 'https://evil.example/x.js?token=secret#a',
      disposition: 'report',
      sourceFile: 'https://indab-academy.web.app/main.js',
      lineNumber: 3,
      sample: '',
    });
    document.dispatchEvent(event);
    await vi.waitFor(() => expect(data.writeAppError).toHaveBeenCalled());
    const entry = data.writeAppError.mock.calls[0][1] as { source: string; message: string };
    expect(entry.source).toBe('csp');
    expect(entry.message).toBe('CSP report-only: script-src-elem https://evil.example/x.js');
  });
});

describe('describeError and serverCode', () => {
  it('reads errors, strings, events and objects', () => {
    expect(describeError(new Error('boom')).message).toBe('boom');
    expect(describeError('plain').message).toBe('plain');
    expect(describeError({ message: 'event' }).message).toBe('event');
    expect(describeError({ error: new RangeError('inner') }).message).toBe('RangeError: inner');
    expect(describeError({ a: 1 }).message).toBe('{"a":1}');
  });

  it('keeps only codes that mean the server failed', () => {
    expect(serverCode({ code: 'functions/internal' })).toBe('internal');
    expect(serverCode({ code: 'functions/unavailable' })).toBe('unavailable');
    expect(serverCode({ code: 'functions/permission-denied' })).toBeNull();
    expect(serverCode(new Error('x'))).toBeNull();
  });

  it('describes blocked addresses and inline code', () => {
    expect(blockedTarget('')).toBe('inline');
    expect(blockedTarget('inline')).toBe('inline');
    expect(blockedTarget('eval')).toBe('eval');
    expect(blockedTarget('data:image/png;base64,AAAA')).toBe('data:');
    expect(blockedTarget('wss://fstream.binance.com/market/ws?x=1')).toBe(
      'wss://fstream.binance.com/market/ws',
    );
    expect(
      describeCspViolation({
        effectiveDirective: 'script-src-elem',
        blockedURI: 'inline',
        disposition: 'enforce',
        sourceFile: '',
        lineNumber: 0,
        sample: 'alert(1)',
      }),
    ).toEqual({ message: 'CSP blocked: script-src-elem inline', detail: 'sample: alert(1)' });
  });
});
