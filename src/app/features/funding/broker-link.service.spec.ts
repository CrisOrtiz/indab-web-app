import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { CLOUD_FUNCTIONS, FIRESTORE } from '../../core/firebase/firebase.providers';
import {
  BrokerLinkService,
  brokerErrorKind,
  storedBrokerError,
  syncFailure,
} from './broker-link.service';

const fb = vi.hoisted(() => ({ data: null as object | null }));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, path: string) => ({ path })),
  getDoc: vi.fn(async () => ({ exists: () => fb.data !== null, data: () => fb.data })),
}));

describe('BrokerLinkService', () => {
  const call = vi.fn();

  beforeEach(() => {
    call.mockReset();
    fb.data = null;
    TestBed.configureTestingModule({
      providers: [
        { provide: FIRESTORE, useValue: {} },
        { provide: CLOUD_FUNCTIONS, useValue: { call } },
      ],
    });
  });

  const service = () => TestBed.inject(BrokerLinkService);

  it('reads the linked cTrader accounts, or null when never linked', async () => {
    expect(await service().linked('ana')).toBeNull();
    const accounts = [{ ctidTraderAccountId: 1, isLive: false, traderLogin: 5, brokerName: 'P' }];
    fb.data = { accounts };
    expect(await service().linked('ana')).toEqual(accounts);
  });

  it('calls the broker functions with what they need', async () => {
    call.mockResolvedValueOnce({ url: 'https://id.ctrader.com/x' });
    expect(await service().start('https://indab-academy.web.app/academy/funding/broker')).toBe(
      'https://id.ctrader.com/x',
    );
    expect(call).toHaveBeenLastCalledWith('brokerStart', {
      redirectUri: 'https://indab-academy.web.app/academy/funding/broker',
    });

    call.mockResolvedValueOnce({ accounts: [] });
    await service().complete('code', 'state');
    expect(call).toHaveBeenLastCalledWith('brokerComplete', { code: 'code', state: 'state' });

    call.mockResolvedValueOnce({ broker: { ctidTraderAccountId: 1 } });
    expect(await service().attach('a1', 1, 'America/La_Paz')).toEqual({ ctidTraderAccountId: 1 });
    expect(call).toHaveBeenLastCalledWith('brokerAttach', {
      accountId: 'a1',
      ctidTraderAccountId: 1,
      zone: 'America/La_Paz',
    });

    call.mockResolvedValueOnce({ broker: { ctidTraderAccountId: 1 } });
    await service().sync('a1');
    expect(call).toHaveBeenLastCalledWith('brokerSync', { accountId: 'a1' });

    call.mockResolvedValue({ ok: true });
    await service().detach('a1');
    expect(call).toHaveBeenLastCalledWith('brokerDetach', { accountId: 'a1' });
    await service().unlink();
    expect(call).toHaveBeenLastCalledWith('brokerUnlink');
  });

  it('turns function errors into what the user is told', () => {
    expect(brokerErrorKind({ code: 'functions/resource-exhausted' })).toBe('tooSoon');
    expect(brokerErrorKind({ code: 'functions/failed-precondition' })).toBe('expired');
    expect(brokerErrorKind({ code: 'functions/unavailable' })).toBe('unavailable');
    expect(brokerErrorKind(new Error('x'))).toBe('failed');
  });

  it('reads stored sync errors, old raw ones too, as plain kinds', () => {
    expect(storedBrokerError('unreachable')).toBe('unreachable');
    expect(storedBrokerError('CANT_ROUTE_REQUEST: Cannot route request')).toBe('unreachable');
    expect(storedBrokerError('TIMEOUT: cTrader did not answer in time.')).toBe('unreachable');
    expect(storedBrokerError('CH_ACCESS_TOKEN_INVALID: expired')).toBe('access');
    expect(storedBrokerError('Unexpected error.')).toBe('failed');
    expect(syncFailure({ code: 'functions/unavailable', message: 'unreachable' })).toBe(
      'unreachable',
    );
    expect(syncFailure({ code: 'functions/unavailable', message: 'boom' })).toBeNull();
    expect(syncFailure({ code: 'functions/resource-exhausted', message: 'access' })).toBeNull();
  });
});
