import {
  APPEARANCE_PRESETS,
  TRADE_MARKS_DEFAULT,
  defaultAlertColor,
  isDark,
  passesTradeFilter,
  readAppearance,
  tradeMarks,
} from './chart-appearance';

describe('chart appearance', () => {
  it('keeps only well-formed colours and the grid switch', () => {
    expect(
      readAppearance({
        candleUp: '#ABCDEF',
        candleDown: 'red',
        background: '#000',
        grid: false,
        x: 1,
      }),
    ).toEqual({ candleUp: '#abcdef', grid: false });
    expect(readAppearance(null)).toEqual({});
  });

  it("keeps the bar countdown's switch", () => {
    expect(readAppearance({ countdown: false })).toEqual({ countdown: false });
    expect(readAppearance({ countdown: 'no' })).toEqual({});
  });

  it("keeps the TP and SL bands' switch", () => {
    expect(readAppearance({ zones: false })).toEqual({ zones: false });
    expect(readAppearance({ zones: 0 })).toEqual({});
  });

  it('keeps what the labels show of a P/L', () => {
    expect(readAppearance({ levelLabel: 'percentFirst', entryLabel: 'percent' })).toEqual({
      levelLabel: 'percentFirst',
      entryLabel: 'percent',
    });
    expect(readAppearance({ levelLabel: 'big', entryLabel: 3 })).toEqual({});
  });

  it("keeps how Operar marks closed trades, defaults for what's missing", () => {
    expect(
      readAppearance({
        tradeArrows: false,
        tradeBoxes: true,
        tradePath: 'no',
        tradeFilter: 'wins',
      }),
    ).toEqual({ tradeArrows: false, tradeBoxes: true, tradeFilter: 'wins' });
    expect(readAppearance({ tradeFilter: 'best' })).toEqual({});
    expect(tradeMarks({})).toEqual(TRADE_MARKS_DEFAULT);
    expect(tradeMarks({ tradeAmounts: false, tradeFilter: 'losses' })).toEqual({
      arrows: true,
      amounts: false,
      path: true,
      boxes: false,
      filter: 'losses',
    });
  });

  it('filters closed trades by result', () => {
    expect(passesTradeFilter(-5, 'all')).toBe(true);
    expect(passesTradeFilter(5, 'wins')).toBe(true);
    expect(passesTradeFilter(0, 'wins')).toBe(false);
    expect(passesTradeFilter(-5, 'wins')).toBe(false);
    expect(passesTradeFilter(-5, 'losses')).toBe(true);
    expect(passesTradeFilter(undefined, 'losses')).toBe(false);
  });

  it('keeps where the crosshair goes', () => {
    expect(readAppearance({ crosshair: 'ohlc' })).toEqual({ crosshair: 'ohlc' });
    expect(readAppearance({ crosshair: 'close' })).toEqual({ crosshair: 'close' });
    expect(readAppearance({ crosshair: 'magnet' })).toEqual({});
  });

  it("keeps the candles' border colours", () => {
    expect(readAppearance({ borderUp: '#00E676', borderDown: '#fff' })).toEqual({
      borderUp: '#00e676',
    });
  });

  it('tells dark backgrounds from light ones', () => {
    expect(isDark('#131722')).toBe(true);
    expect(isDark('#ffffff')).toBe(false);
  });

  it('starts with the site look and keeps every preset valid', () => {
    expect(APPEARANCE_PRESETS[0].look).toEqual({});
    for (const p of APPEARANCE_PRESETS) expect(readAppearance(p.look)).toEqual(p.look);
  });

  it('keeps the alert colour and makes alerts white unless the background is light', () => {
    expect(readAppearance({ alert: '#FF0000' })).toEqual({ alert: '#ff0000' });
    expect(readAppearance({ alert: 'white' })).toEqual({});
    expect(defaultAlertColor('#131722')).toBe('#ffffff');
    expect(defaultAlertColor('#000000')).toBe('#ffffff');
    expect(defaultAlertColor('#ffffff')).toBe('#000000');
    expect(defaultAlertColor('#d9d9d9')).toBe('#000000');
    expect(defaultAlertColor('')).toBe('#ffffff');
  });

  it('gives every preset alerts that show on its background', () => {
    const look = (id: string) => APPEARANCE_PRESETS.find((p) => p.id === id)!.look;
    expect(look('default').alert).toBeUndefined();
    expect(look('mono').alert).toBe('#000000');
    expect(look('night').alert).toBe('#ffffff');
    expect(look('meta').alert).toBe('#ffffff');
  });
});
