import { measurePaneSizes, paneStretch, readPaneSizes } from './chart-indicators';

describe('indicator pane heights', () => {
  it('keeps only shares within bounds', () => {
    expect(readPaneSizes({ rsi14: 0.3, macd: 2, atr: 'x', stochastic: 0.01 })).toEqual({
      rsi14: 0.3,
    });
    expect(readPaneSizes(null)).toEqual({});
  });

  it('measures each indicator pane as a share of the chart', () => {
    expect(measurePaneSizes(['rsi14'], [700, 300])).toEqual({ rsi14: 0.3 });
    expect(measurePaneSizes(['rsi14', 'macd'], [600, 200, 200])).toEqual({
      rsi14: 0.2,
      macd: 0.2,
    });
    // A pane squeezed to nothing still keeps a bit of room.
    expect(measurePaneSizes(['rsi14'], [1000, 1])).toEqual({ rsi14: 0.05 });
    expect(measurePaneSizes(['rsi14'], [0, 0])).toEqual({});
  });

  it('turns saved shares into stretch factors, the candles taking the rest', () => {
    expect(paneStretch(['rsi14'], {})).toBeNull();
    const [candles, rsi] = paneStretch(['rsi14'], { rsi14: 0.3 })!;
    expect(candles).toBeCloseTo(0.7);
    expect(rsi).toBeCloseTo(0.3);
    // Panes without a saved height get the default share.
    const mixed = paneStretch(['rsi14', 'macd'], { rsi14: 0.3 })!;
    expect(mixed[2]).toBeCloseTo(0.15);
    // The candles always keep a fifth of the chart.
    const crowded = paneStretch(['rsi14', 'macd'], { rsi14: 0.8, macd: 0.8 })!;
    expect(crowded[0]).toBeCloseTo(0.2);
  });
});
