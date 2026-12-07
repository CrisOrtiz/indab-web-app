import { TestBed } from '@angular/core/testing';
import { deleteApp } from 'firebase/app';
import {
  CLOUD_FUNCTIONS,
  FIREBASE_APP,
  FIREBASE_AUTH,
  FIRESTORE,
  FIRESTORE_LOADER,
  provideFirebase,
  usesAppCheck,
} from './firebase.providers';

const options = { apiKey: 'demo-key', projectId: 'demo-indab-unit', appId: 'demo-app' };

describe('provideFirebase', () => {
  afterEach(() => deleteApp(TestBed.inject(FIREBASE_APP)));

  it('points Auth and Firestore at the local emulators in development', async () => {
    TestBed.configureTestingModule({
      providers: [provideFirebase({ options, useEmulators: true })],
    });
    expect(TestBed.inject(FIREBASE_APP).options.projectId).toBe('demo-indab-unit');
    expect(TestBed.inject(FIREBASE_AUTH).emulatorConfig).toMatchObject({
      host: '127.0.0.1',
      port: 9099,
    });
    await TestBed.inject(FIRESTORE_LOADER).load();
    expect(TestBed.inject(FIRESTORE).toJSON()).toMatchObject({
      settings: expect.objectContaining({ host: '127.0.0.1:8080', ssl: false }),
    });
  });

  it('talks to the real project in production', async () => {
    TestBed.configureTestingModule({
      providers: [provideFirebase({ options, useEmulators: false })],
    });
    expect(TestBed.inject(FIREBASE_AUTH).emulatorConfig).toBeNull();
    await TestBed.inject(FIRESTORE_LOADER).load();
    expect(TestBed.inject(FIRESTORE).toJSON()).toMatchObject({
      settings: expect.objectContaining({ host: 'firestore.googleapis.com' }),
    });
  });

  it('loads Firestore only when asked, once', async () => {
    TestBed.configureTestingModule({
      providers: [provideFirebase({ options, useEmulators: true })],
    });
    const loader = TestBed.inject(FIRESTORE_LOADER);
    expect(loader.instance()).toBeNull();
    expect(() => TestBed.inject(FIRESTORE)).toThrow(/not loaded/);

    const [first, second] = await Promise.all([loader.load(), loader.load()]);
    expect(first).toBe(second);
    expect(loader.instance()).toBe(first);
  });
});

describe('usesAppCheck', () => {
  it('starts App Check only with a site key, against the real project', () => {
    expect(usesAppCheck({ options, useEmulators: false })).toBe(false);
    expect(usesAppCheck({ options, useEmulators: false, appCheckSiteKey: '' })).toBe(false);
    expect(usesAppCheck({ options, useEmulators: true, appCheckSiteKey: 'site-key' })).toBe(false);
    expect(usesAppCheck({ options, useEmulators: false, appCheckSiteKey: 'site-key' })).toBe(true);
  });
});

describe('CLOUD_FUNCTIONS', () => {
  afterEach(() => deleteApp(TestBed.inject(FIREBASE_APP)));

  it('loads Firestore (and so App Check) before the first call, and points at the emulator', async () => {
    TestBed.configureTestingModule({
      providers: [provideFirebase({ options, useEmulators: true })],
    });
    const functions = await import('./functions');
    const call = vi.spyOn(functions, 'callFunction').mockResolvedValue({ ok: true });
    const connect = vi.spyOn(functions, 'connectFunctions');

    const answer = await TestBed.inject(CLOUD_FUNCTIONS).call('health', { a: 1 });
    expect(answer).toEqual({ ok: true });
    expect(TestBed.inject(FIRESTORE_LOADER).instance()).not.toBeNull();
    expect(connect).toHaveBeenCalledWith(TestBed.inject(FIREBASE_APP), true);
    expect(call).toHaveBeenCalledWith(expect.anything(), 'health', { a: 1 });
    expect(connect.mock.results[0].value).toMatchObject({
      region: 'southamerica-west1',
      emulatorOrigin: 'http://127.0.0.1:5001',
    });

    await TestBed.inject(CLOUD_FUNCTIONS).call('health');
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
