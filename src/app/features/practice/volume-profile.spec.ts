import type { Candle } from '../../core/models/practice';
import {
  PROFILE_DEFAULTS,
  barsBetween,
  cleanProfile,
  finerSeconds,
  profileCandles,
  profileOf,
  volumeProfile,
} from './volume-profile';

const bar = (time: number, low: number, high: number, up: boolean, volume?: number): Candle => ({
  time,
  open: up ? low : high,
  high,
  low,
  close: up ? high : low,
  volume,
});

describe('volume-profile', () => {
  it("reads saved settings safely, within TradingView's limits", () => {
    expect(profileOf(undefined)).toEqual(PROFILE_DEFAULTS);
    expect(profileOf('x')).toEqual(PROFILE_DEFAULTS);
    expect(
      profileOf({
        rows: 1000,
        valueArea: 3,
        width: 55.4,
        side: 'right',
        up: '#00FF00',
        down: 'red',
        poc: false,
        extend: 'yes',
      }),
    ).toEqual({
      ...PROFILE_DEFAULTS,
      rows: 200,
      valueArea: 10,
      width: 55,
      side: 'right',
      up: '#00ff00',
      poc: false,
    });
    expect(profileOf({ rows: null, side: 'top' })).toEqual(PROFILE_DEFAULTS);
  });

  it('keeps only the settings that differ from the defaults', () => {
    expect(cleanProfile(undefined)).toBeNull();
    expect(cleanProfile({ rows: 24, up: '#2962FF' })).toBeNull();
    expect(cleanProfile({ rows: 48, vaLines: true, down: 'nope' })).toEqual({
      rows: 48,
      vaLines: true,
    });
  });

  it('grows the value area to the share asked for', () => {
    const bars = [bar(1, 0, 10, true, 100), bar(2, 0, 2, false, 50)];
    // 70% of 150 is 105: rows 0 (70), 1 (90) and 2 (110).
    const seventy = volumeProfile(bars, 5)!;
    expect([seventy.valueLow, seventy.valueHigh]).toEqual([0, 2]);
    // 50% is 75: rows 0 (70) and 1 (90).
    const half = volumeProfile(bars, 5, 50)!;
    expect([half.valueLow, half.valueHigh]).toEqual([0, 1]);
    expect(half.rows.map((r) => r.value)).toEqual([true, true, false, false, false]);
    // All of it takes every row.
    const all = volumeProfile(bars, 5, 100)!;
    expect([all.valueLow, all.valueHigh]).toEqual([0, 4]);
  });

  it('places the volume where the lower bars traded, not over the whole chart bar', () => {
    // One hour bar from 0 to 10, all of whose volume traded between 8 and 10.
    const hour = [bar(0, 0, 10, true, 100), bar(3600, 9, 11, true, 5)];
    const minutes = [bar(0, 0, 2, true, 0), bar(60, 8, 10, true, 60), bar(120, 8, 10, false, 40)];
    const fine = profileCandles(hour, 0, 0, minutes, 3600);
    expect(fine).toEqual(minutes);
    const profile = volumeProfile(fine, 5)!;
    expect(profile.poc).toBe(4);
    expect(profile.rows.slice(0, 4).every((r) => r.up + r.down === 0)).toBe(true);
    // Without lower bars, or none with volume inside it, the chart's own bar counts.
    expect(profileCandles(hour, 0, 0, null, 3600)).toEqual([hour[0]]);
    expect(profileCandles(hour, 0, 0, [bar(0, 0, 2, true, 0)], 3600)).toEqual([hour[0]]);
  });

  it("keeps the forming bar's own volume, which is newer than the lower bars", () => {
    const hour = [bar(0, 0, 10, true, 100), bar(3600, 9, 11, true, 5)];
    const minutes = [bar(60, 8, 10, true, 60), bar(3660, 9, 10, true, 1)];
    expect(profileCandles(hour, 0, 1, minutes, 3600)).toEqual([minutes[0], hour[1]]);
  });

  it('reads the lower bars in the shortest timeframe that fits the range', () => {
    const periods = [60, 300, 900, 3600];
    // Eight hours: 480 minutes fit in 500.
    expect(finerSeconds(8 * 3600, 3600, periods)).toBe(60);
    // Two days: 576 five-minute bars do not, 192 fifteen-minute bars do.
    expect(finerSeconds(48 * 3600, 3600, periods)).toBe(900);
    // Nothing shorter than the chart's bars, or nothing that fits.
    expect(finerSeconds(3600, 60, periods)).toBeNull();
    expect(finerSeconds(365 * 86_400, 3600, periods)).toBeNull();
  });

  it('finds the bars of a range by time', () => {
    const bars = [0, 60, 120, 180, 240].map((t) => bar(t, 1, 2, true, 1));
    expect(barsBetween(bars, 60, 180).map((b) => b.time)).toEqual([60, 120]);
    expect(barsBetween(bars, 61, 1000).map((b) => b.time)).toEqual([120, 180, 240]);
    expect(barsBetween(bars, 300, 400)).toEqual([]);
    expect(barsBetween([], 0, 10)).toEqual([]);
  });
});
