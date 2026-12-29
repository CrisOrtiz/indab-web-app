import { describe, expect, it } from 'vitest';
import {
  closeVolume,
  copyLabel,
  copyStops,
  copySymbolName,
  copyVolume,
  entryBlock,
  fitVolume,
  labelMaster,
  type SizeInput,
} from './sizing.js';
import type { CopyAccountConfig, SymbolSpec } from './types.js';

// Gold on Pepperstone: 1 lot = 100 oz = volume 10000, 0.01 lot steps.
const gold: SymbolSpec = {
  name: 'XAUUSD',
  symbolId: 41,
  digits: 2,
  lotSize: 10_000,
  minVolume: 100,
  maxVolume: 10_000_000,
  stepVolume: 100,
};

const input = (over: Partial<SizeInput>): SizeInput => ({
  rule: { kind: 'balance' },
  maxLots: 50,
  masterVolume: 10_000,
  masterBalance: 10_000,
  copyBalance: 5_000,
  copySymbol: gold,
  entry: 2600,
  stopLoss: 2590,
  unitValue: 1,
  ...over,
});

const account = (over: Partial<CopyAccountConfig> = {}): CopyAccountConfig => ({
  accountId: 2,
  label: 'Demo 2',
  isLive: false,
  active: true,
  rule: { kind: 'balance' },
  maxLots: 5,
  maxPositions: 3,
  dailyLossPercent: 4,
  rulesCheckedAt: 1,
  rulesCheckedBy: 'cris',
  symbols: {},
  ...over,
});

describe('copier sizing', () => {
  it('rounds down to the step, caps at the max lots and drops what is below the minimum', () => {
    expect(fitVolume(1_234, gold, 50)).toBe(1_200);
    expect(fitVolume(900_000, gold, 5)).toBe(50_000);
    expect(fitVolume(99, gold, 50)).toBe(0);
  });

  it('sizes by balance by default (same risk in %)', () => {
    // Master 1.00 lot on 10,000 USD; a 5,000 USD copy opens 0.50.
    expect(copyVolume(input({}))).toEqual({ volume: 5_000 });
    expect(copyVolume(input({ masterBalance: 0 }))).toEqual({ skip: 'belowMinimum' });
  });

  it('sizes by multiplier and by fixed lots', () => {
    expect(copyVolume(input({ rule: { kind: 'multiplier', factor: 0.3 } }))).toEqual({
      volume: 3_000,
    });
    expect(copyVolume(input({ rule: { kind: 'fixed', lots: 0.1 } }))).toEqual({ volume: 1_000 });
  });

  it('sizes by risk at the SL and needs an SL for it', () => {
    // 0.5% of 5,000 = 25 USD over a 10 USD stop: 2.5 oz = 0.025 lots, rounded down to 0.02.
    expect(copyVolume(input({ rule: { kind: 'risk', percent: 0.5 } }))).toEqual({ volume: 200 });
    expect(copyVolume(input({ rule: { kind: 'risk', percent: 0.5 }, stopLoss: null }))).toEqual({
      skip: 'needsStopLoss',
    });
  });

  it('skips a copy smaller than the broker minimum', () => {
    expect(copyVolume(input({ copyBalance: 50 }))).toEqual({ skip: 'belowMinimum' });
  });

  it('copies SL/TP by distance from the copy fill, or the exact price', () => {
    const master = { entry: 2600, stopLoss: 2590, takeProfit: 2630 };
    expect(copyStops('distance', master, 2600.4, 2)).toEqual({
      stopLoss: 2590.4,
      takeProfit: 2630.4,
    });
    expect(copyStops('price', master, 2600.4, 2)).toEqual({ stopLoss: 2590, takeProfit: 2630 });
    expect(copyStops('distance', { ...master, takeProfit: null }, 2601, 2).takeProfit).toBeNull();
  });

  it('closes the same share of each copy, all of it when the rest would be too small', () => {
    expect(closeVolume(4_000, 10_000, 5_000, gold)).toBe(2_000);
    expect(closeVolume(10_000, 10_000, 5_000, gold)).toBe(5_000);
    expect(closeVolume(9_900, 10_000, 5_000, { ...gold, minVolume: 1_000 })).toBe(5_000);
  });

  it('labels copies with the master position and reads them back', () => {
    expect(copyLabel(123)).toBe('INDAB:123');
    expect(labelMaster('INDAB:123')).toBe(123);
    expect(labelMaster('INDAB')).toBeNull();
    expect(labelMaster(undefined)).toBeNull();
  });

  it('maps symbols per account', () => {
    expect(copySymbolName(account({ symbols: { XAUUSD: 'GOLD' } }), 'XAUUSD')).toBe('GOLD');
    expect(copySymbolName(account(), 'XAUUSD')).toBe('XAUUSD');
  });

  it('blocks entries on inactive, unchecked, full or losing accounts', () => {
    const ok = { openPositions: 0, balance: 5_000, equity: 5_000, dayStartBalance: 5_000 };
    expect(entryBlock(account(), ok)).toBeNull();
    expect(entryBlock(account({ active: false }), ok)).toBe('inactive');
    expect(entryBlock(account({ rulesCheckedAt: null }), ok)).toBe('rulesNotChecked');
    expect(entryBlock(account(), { ...ok, openPositions: 3 })).toBe('maxPositions');
    expect(entryBlock(account(), { ...ok, equity: 4_800 })).toBe('dailyLoss');
    expect(entryBlock(account({ dailyLossPercent: 0 }), { ...ok, equity: 100 })).toBeNull();
  });
});
