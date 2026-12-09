import { cleanSymbol, searchSymbols, symbolLook } from './symbol-catalog';
import { waitText } from './market-dot';

describe('symbol catalog', () => {
  it('groups symbols and picks their icons', () => {
    expect(symbolLook('XAUUSD')).toEqual({
      group: 'metals',
      icons: ['/symbols/own/gold.svg', '/symbols/flags/us.svg'],
    });
    expect(symbolLook('EURUSD.r').icons).toEqual([
      '/symbols/flags/eu.svg',
      '/symbols/flags/us.svg',
    ]);
    expect(symbolLook('USDJPY').group).toBe('forex');
    expect(symbolLook('NAS100').group).toBe('indices');
    expect(symbolLook('US500').group).toBe('indices');
    expect(symbolLook('BTCUSD').icons[0]).toBe('/symbols/crypto/btc.svg');
    expect(symbolLook('XTIUSD').group).toBe('energy');
    expect(symbolLook('AAPL.US').group).toBe('other');
    expect(cleanSymbol('xauusd_m')).toBe('XAUUSD');
  });

  it('finds symbols by name or description, exact names first', () => {
    const list = [
      { name: 'EURGBP', description: 'Euro vs Pound' },
      { name: 'EURUSD', description: 'Euro vs US Dollar' },
      { name: 'XAUUSD', description: 'Gold vs US Dollar' },
    ];
    expect(searchSymbols(list, 'eurusd').map((s) => s.name)).toEqual(['EURUSD']);
    expect(searchSymbols(list, 'eur').map((s) => s.name)).toEqual(['EURGBP', 'EURUSD']);
    expect(searchSymbols(list, 'gold').map((s) => s.name)).toEqual(['XAUUSD']);
    expect(searchSymbols(list, 'dollar euro').map((s) => s.name)).toEqual(['EURUSD']);
    expect(searchSymbols(list, '')).toHaveLength(3);
  });

  it('splits a wait into days, hours and minutes', () => {
    expect(waitText(90 * 60_000, 0)).toEqual({ d: 0, h: 1, m: 30 });
    expect(waitText(26 * 3_600_000, 0)).toEqual({ d: 1, h: 2, m: 0 });
    expect(waitText(1, 0)).toEqual({ d: 0, h: 0, m: 1 });
  });
});
