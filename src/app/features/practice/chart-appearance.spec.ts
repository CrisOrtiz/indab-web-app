import { APPEARANCE_PRESETS, isDark, readAppearance } from './chart-appearance';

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

  it('tells dark backgrounds from light ones', () => {
    expect(isDark('#131722')).toBe(true);
    expect(isDark('#ffffff')).toBe(false);
  });

  it('starts with the site look and keeps every preset valid', () => {
    expect(APPEARANCE_PRESETS[0].look).toEqual({});
    for (const p of APPEARANCE_PRESETS) expect(readAppearance(p.look)).toEqual(p.look);
  });
});
