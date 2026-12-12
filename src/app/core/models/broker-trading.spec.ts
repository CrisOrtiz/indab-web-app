import { describe, expect, it } from 'vitest';
import { isBrokerDown } from './broker-trading';

describe('isBrokerDown', () => {
  it('knows the maintenance and unreachable codes, bare or as stored messages', () => {
    expect(isBrokerDown('SERVER_IS_UNDER_MAINTENANCE')).toBe(true);
    expect(isBrokerDown('CH_SERVER_NOT_REACHABLE')).toBe(true);
    expect(isBrokerDown('CANT_ROUTE_REQUEST: Cannot route request')).toBe(true);
  });

  it('leaves other failures alone', () => {
    expect(isBrokerDown('MARKET_CLOSED')).toBe(false);
    expect(isBrokerDown('CONNECTION')).toBe(false);
    expect(isBrokerDown('Unexpected error.')).toBe(false);
    expect(isBrokerDown(null)).toBe(false);
    expect(isBrokerDown(undefined)).toBe(false);
  });
});
