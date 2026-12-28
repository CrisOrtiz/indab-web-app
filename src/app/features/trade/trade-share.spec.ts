import { vi } from 'vitest';
import {
  ShareCard,
  ShareTexts,
  drawShareCard,
  shareDuration,
  shareFees,
  shareFileName,
  sharePips,
  shareWindow,
  signedMoney,
  windowBars,
} from './trade-share';

const closed = {
  id: 1,
  positionId: 2,
  symbolId: 41,
  side: 'buy' as const,
  volume: 100,
  entry: 3594.35,
  exit: 3606.27,
  openedAt: Date.UTC(2026, 11, 22, 18, 16),
  closedAt: Date.UTC(2026, 11, 22, 21, 40),
  pnl: 8.84,
};

describe('trade share picture', () => {
  it('counts pips won or lost by the symbol pip size, for both sides', () => {
    expect(sharePips(closed, { pipPosition: 1 })).toBe(119.2);
    expect(sharePips({ ...closed, side: 'sell' }, { pipPosition: 1 })).toBe(-119.2);
    expect(sharePips({ side: 'buy', entry: 1.1, exit: 1.1015 }, { pipPosition: 4 })).toBe(15);
    expect(sharePips(closed, null)).toBeNull();
  });

  it('writes the duration as cTrader does', () => {
    expect(shareDuration(30_000)).toBe('< 1 m');
    expect(shareDuration(45 * 60_000)).toBe('45 m');
    expect(shareDuration((3 * 60 + 24) * 60_000)).toBe('3 h 24 m');
    expect(shareDuration(2 * 3_600_000)).toBe('2 h');
    expect(shareDuration((2 * 24 + 5) * 3_600_000)).toBe('2 d 5 h');
  });

  it('adds commission and swap only when cTrader sent them', () => {
    expect(shareFees(closed)).toBeNull();
    expect(shareFees({ ...closed, commission: -3.01, swap: -0.07 })).toBeCloseTo(-3.08);
    expect(shareFees({ ...closed, commission: -1 })).toBe(-1);
  });

  it('picks a bar size that fits the trade in about 32 bars, with room around it', () => {
    const w = shareWindow(closed);
    // 3 h 24 m, one and a half times, is 306 minutes: 15-minute bars.
    expect(w.period).toBe('M15');
    expect(w.from).toBeLessThan(closed.openedAt);
    expect(w.to).toBeGreaterThan(closed.closedAt);
    expect(w.count).toBeLessThanOrEqual(80);
    const lasting = (ms: number) =>
      shareWindow({ openedAt: closed.closedAt - ms, closedAt: closed.closedAt }).period;
    expect(lasting(10 * 60_000)).toBe('M1');
    expect(lasting(20 * 86_400_000)).toBe('D1');
    // Opening unknown: bars before the exit.
    const blind = shareWindow({ openedAt: null, closedAt: closed.closedAt });
    expect(blind.period).toBe('M15');
    expect(blind.to).toBeGreaterThan(closed.closedAt);
  });

  it('keeps the bars inside the window (bar times in seconds)', () => {
    const bars = [100, 200, 300].map((s) => ({ time: s, open: 1, high: 2, low: 0, close: 1 }));
    expect(windowBars(bars, 150_000, 300_000).map((b) => b.time)).toEqual([200, 300]);
  });

  it('names the file by symbol and closing time', () => {
    expect(shareFileName('XAUUSD', closed.closedAt)).toBe('indab-XAUUSD-20261222-2140.png');
    expect(shareFileName('US 500/x', closed.closedAt)).toBe('indab-US500x-20261222-2140.png');
  });

  it('signs money like the history table', () => {
    expect(signedMoney(8.84)).toBe('+8.84');
    expect(signedMoney(-3.08)).toBe('−3.08');
    expect(signedMoney(0)).toBe('0.00');
    expect(signedMoney(1250)).toBe('+1,250.00');
  });

  it('draws the trade without the account number or balance', () => {
    const written: string[] = [];
    const ctx = new Proxy(
      {
        fillText: (value: string) => written.push(value),
        measureText: (value: string) => ({ width: value.length * 20 }),
      } as Record<string, unknown>,
      {
        get: (target, key: string) => (key in target ? target[key] : vi.fn()),
        set: () => true,
      },
    ) as unknown as CanvasRenderingContext2D;
    const card: ShareCard = {
      symbol: 'XAUUSD',
      description: 'Gold vs US Dollar',
      side: 'buy',
      net: 8.84,
      currency: 'USD',
      pips: 119.2,
      durationMs: (3 * 60 + 24) * 60_000,
      fees: -3.08,
      lots: 0.01,
      entry: 3594.35,
      exit: 3606.27,
      digits: 2,
      openedAt: closed.openedAt,
      closedAt: closed.closedAt,
      bars: [
        { time: closed.openedAt / 1000, open: 3590, high: 3596, low: 3589, close: 3595 },
        { time: closed.closedAt / 1000, open: 3600, high: 3607, low: 3599, close: 3606 },
      ],
      barLabel: 'M15',
    };
    const texts: ShareTexts = {
      net: 'Resultado neto',
      pips: 'Pips',
      duration: 'Duración',
      fees: 'Comisión y swap',
      lots: 'Lotes',
      entry: 'Entrada',
      exit: 'Salida',
      closedAt: 'Cierre',
      side: 'Compra',
      footer: 'Compartido desde indab · INDAB Academy',
      date: '22 dic 2026',
      openedTime: '18:16',
      closedTime: '21:40',
    };
    drawShareCard(ctx, card, texts, null);
    expect(written).toEqual(
      expect.arrayContaining([
        'XAUUSD',
        '+8.84',
        '+119.2',
        '3 h 24 m',
        '−3.08 USD',
        '0.01',
        '3594.35',
        '3606.27',
        'Entrada 3594.35',
        'Salida 3606.27',
        '▲ Compra',
        'M15',
        '22 dic 2026',
      ]),
    );
    expect(written.join(' ')).not.toMatch(/5550001|balance|saldo/i);

    // Without cTrader's charges, the closing time takes their place.
    written.length = 0;
    drawShareCard(ctx, { ...card, fees: null }, texts, null);
    expect(written).toContain('21:40');
    expect(written).not.toContain('Comisión y swap');
  });
});
