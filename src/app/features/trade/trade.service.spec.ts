import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import { TRADE_CONSENT_VERSION, TradeService, tradeErrorCode } from './trade.service';

describe('TradeService', () => {
  const call = vi.fn();

  beforeEach(() => {
    call.mockReset();
    TestBed.configureTestingModule({
      providers: [{ provide: CLOUD_FUNCTIONS, useValue: { call } }],
    });
  });

  const service = () => TestBed.inject(TradeService);

  it('sends the consent version when it starts the link', async () => {
    call.mockResolvedValueOnce({ url: 'https://id.ctrader.com/x' });
    expect(await service().start('https://indab-academy.web.app/academy/trade/broker')).toBe(
      'https://id.ctrader.com/x',
    );
    expect(call).toHaveBeenCalledWith('trade', {
      action: 'start',
      redirectUri: 'https://indab-academy.web.app/academy/trade/broker',
      consentVersion: TRADE_CONSENT_VERSION,
    });
  });

  it('calls the trading functions with the account and what changes', async () => {
    call.mockResolvedValue({
      ok: true,
      result: { status: 'filled' },
      state: { balance: 1 },
      quote: { bid: 1, ask: 2, at: 3 },
    });
    await service().order(7, { symbolId: 41, side: 'buy', kind: 'market', volume: 100 });
    expect(call).toHaveBeenLastCalledWith('trade', {
      action: 'order',
      account: 7,
      order: { symbolId: 41, side: 'buy', kind: 'market', volume: 100 },
    });
    expect(await service().state(7, 41)).toEqual({ balance: 1 });
    expect(call).toHaveBeenLastCalledWith('trade', { action: 'state', account: 7, symbolId: 41 });
    expect(await service().quote(7, 41)).toEqual({ bid: 1, ask: 2, at: 3 });
    expect(call).toHaveBeenLastCalledWith('trade', { action: 'quote', account: 7, symbolId: 41 });
    await service().amend(7, 3, 10, null);
    expect(call).toHaveBeenLastCalledWith('trade', {
      action: 'amend',
      account: 7,
      positionId: 3,
      stopLoss: 10,
      takeProfit: null,
    });
    await service().amendOrder(7, 4, 9, null, 12);
    expect(call).toHaveBeenLastCalledWith('trade', {
      action: 'amendOrder',
      account: 7,
      orderId: 4,
      price: 9,
      stopLoss: null,
      takeProfit: 12,
    });
    // A pending order's new size goes along only when there is one.
    await service().amendOrder(7, 4, 9, null, 12, 300);
    expect(call).toHaveBeenLastCalledWith('trade', {
      action: 'amendOrder',
      account: 7,
      orderId: 4,
      price: 9,
      stopLoss: null,
      takeProfit: 12,
      volume: 300,
    });
    await service().close(7, 3, 100);
    expect(call).toHaveBeenLastCalledWith('trade', {
      action: 'close',
      account: 7,
      positionId: 3,
      volume: 100,
    });
    await service().cancel(7, 4);
    expect(call).toHaveBeenLastCalledWith('trade', { action: 'cancel', account: 7, orderId: 4 });
    await service().unlink();
    expect(call).toHaveBeenLastCalledWith('trade', { action: 'unlink' });
  });

  it('asks cTrader for month bars for "all time"', async () => {
    call.mockResolvedValue({ bars: [], quote: null });
    await service().bars(7, 41, 'ALL');
    expect(call).toHaveBeenLastCalledWith('trade', {
      action: 'bars',
      account: 7,
      symbolId: 41,
      period: 'MN1',
      count: 500,
    });
    await service().quote(7, 41, 'ALL');
    expect(call).toHaveBeenLastCalledWith('trade', {
      action: 'quote',
      account: 7,
      symbolId: 41,
      period: 'MN1',
    });
    await service().bars(7, 41, 'M30');
    expect(call).toHaveBeenLastCalledWith('trade', expect.objectContaining({ period: 'M30' }));
  });

  it('reads the error code cTrader or the server gave', () => {
    expect(
      tradeErrorCode({
        code: 'functions/failed-precondition',
        details: { code: 'NOT_ENOUGH_MONEY' },
      }),
    ).toBe('NOT_ENOUGH_MONEY');
    expect(tradeErrorCode({ code: 'functions/permission-denied' })).toBe('FORBIDDEN');
    expect(tradeErrorCode({ code: 'functions/unavailable' })).toBe('UNAVAILABLE');
    expect(tradeErrorCode(new Error('x'))).toBe('FAILED');
  });
});
