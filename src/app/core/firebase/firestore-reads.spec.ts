import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, vi } from 'vitest';
import { ErrorReporter } from '../errors/error-reporter';
import { FIRESTORE } from './firebase.providers';
import { FirestoreReads, READ_TIMEOUT_MS, ReadTimeoutError, withTimeout } from './firestore-reads';

const network = vi.hoisted(() => ({
  calls: [] as string[],
  /** Holds the reconnection until a test lets it go on. */
  gate: Promise.resolve() as Promise<void>,
}));

vi.mock('firebase/firestore', () => ({
  disableNetwork: vi.fn(async () => {
    network.calls.push('off');
    await network.gate;
  }),
  enableNetwork: vi.fn(async () => void network.calls.push('on')),
}));

/** A read that never answers, like the stuck one between Operar and Fondeos. */
const never = () => new Promise<never>(() => undefined);

describe('FirestoreReads', () => {
  const report = vi.fn();
  let reads: FirestoreReads;

  beforeEach(() => {
    vi.useFakeTimers();
    network.calls = [];
    network.gate = Promise.resolve();
    report.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: ErrorReporter, useValue: { report } },
      ],
    });
    reads = TestBed.inject(FirestoreReads);
  });

  afterEach(() => vi.useRealTimers());

  it('passes a read that answers straight through, with no reconnection', async () => {
    await expect(reads.read(async () => 42)).resolves.toBe(42);
    expect(network.calls).toEqual([]);
    expect(report).not.toHaveBeenCalled();
  });

  it('passes a read that fails straight through, with no reconnection', async () => {
    await expect(reads.read(() => Promise.reject(new Error('permission-denied')))).rejects.toThrow(
      'permission-denied',
    );
    expect(network.calls).toEqual([]);
  });

  it('reconnects Firestore and asks again when a read gets no answer in time', async () => {
    const work = vi.fn<() => Promise<string>>().mockImplementationOnce(never);
    work.mockResolvedValue('accounts');
    const result = reads.read(work);
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
    await expect(result).resolves.toBe('accounts');
    expect(network.calls).toEqual(['off', 'on']);
    expect(work).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledOnce();
  });

  it('fails with ReadTimeoutError when the second try gets no answer either', async () => {
    const work = vi.fn(never);
    const result = reads.read(work);
    const failed = expect(result).rejects.toBeInstanceOf(ReadTimeoutError);
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS * 2);
    await failed;
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('shares one reconnection between reads stuck at the same time', async () => {
    const a = vi.fn<() => Promise<number>>().mockImplementationOnce(never).mockResolvedValue(1);
    const b = vi.fn<() => Promise<number>>().mockImplementationOnce(never).mockResolvedValue(2);
    let open!: () => void;
    network.gate = new Promise((resolve) => (open = resolve));
    const both = Promise.all([reads.read(a), reads.read(b)]);
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS);
    open();
    await expect(both).resolves.toEqual([1, 2]);
    expect(network.calls).toEqual(['off', 'on']);
  });
});

describe('withTimeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('gives the answer when it comes in time', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 100)).resolves.toBe('ok');
  });

  it('rejects once the time is up', async () => {
    const result = expect(withTimeout(never(), 100)).rejects.toBeInstanceOf(ReadTimeoutError);
    await vi.advanceTimersByTimeAsync(100);
    await result;
  });
});
