import type { CopyAccountConfig, LotRule, SkipReason, StopsMode, SymbolSpec } from './types.js';

/**
 * The INDAB Bot's arithmetic, kept pure so every rule is unit tested: how big a copy is, where its
 * SL/TP go and how much of it a partial close takes.
 */

export type Sized = { volume: number } | { skip: SkipReason };

/** Rounds down to the broker's volume step and caps at its maximum (0 if below its minimum). */
export function fitVolume(volume: number, spec: SymbolSpec, maxLots: number): number {
  const cap = Math.min(spec.maxVolume, Math.floor(maxLots * spec.lotSize));
  const capped = Math.min(volume, cap);
  const step = spec.stepVolume > 0 ? spec.stepVolume : 1;
  const stepped = Math.floor(capped / step + 1e-9) * step;
  return stepped >= spec.minVolume ? stepped : 0;
}

export interface SizeInput {
  rule: LotRule;
  maxLots: number;
  /** The master's volume (cTrader units, same exposure on every broker). */
  masterVolume: number;
  masterBalance: number;
  copyBalance: number;
  copySymbol: SymbolSpec;
  /** Entry and SL in price, for the `risk` rule. */
  entry: number;
  stopLoss: number | null;
  /**
   * Account-currency value of a 1.0 price move for volume 100 (one unit) of the symbol, for the
   * `risk` rule (gold in USD: 1). The server works it out from the symbol's conversion.
   */
  unitValue: number;
}

/** The copy's volume under its lot rule, or why none can be opened. */
export function copyVolume(input: SizeInput): Sized {
  const { rule, copySymbol: spec } = input;
  let raw: number;
  switch (rule.kind) {
    case 'balance':
      if (!(input.masterBalance > 0) || !(input.copyBalance > 0)) return { skip: 'belowMinimum' };
      raw = (input.masterVolume * input.copyBalance) / input.masterBalance;
      break;
    case 'multiplier':
      raw = input.masterVolume * rule.factor;
      break;
    case 'fixed':
      raw = rule.lots * spec.lotSize;
      break;
    case 'risk': {
      if (input.stopLoss == null) return { skip: 'needsStopLoss' };
      const distance = Math.abs(input.entry - input.stopLoss);
      if (!(distance > 0) || !(input.unitValue > 0) || !(input.copyBalance > 0)) {
        return { skip: 'needsStopLoss' };
      }
      const loss = (input.copyBalance * rule.percent) / 100;
      // Volume 100 loses distance × unitValue; scale to the money allowed.
      raw = (loss / (distance * input.unitValue)) * 100;
      break;
    }
  }
  const volume = fitVolume(raw, spec, input.maxLots);
  return volume > 0 ? { volume } : { skip: 'belowMinimum' };
}

const round = (price: number, digits: number) => {
  const factor = 10 ** digits;
  return Math.round(price * factor) / factor;
};

/**
 * Where a copy's SL/TP go. `distance` (default) keeps the master's distance from the entry,
 * measured from the copy's own fill (prices differ a few points between brokers); `price` uses
 * the master's exact levels. Rounded to the copy symbol's digits (cTrader refuses more).
 */
export function copyStops(
  mode: StopsMode,
  master: { entry: number; stopLoss: number | null; takeProfit: number | null },
  copyEntry: number,
  digits: number,
): { stopLoss: number | null; takeProfit: number | null } {
  const level = (value: number | null) => {
    if (value == null) return null;
    return round(mode === 'price' ? value : copyEntry + (value - master.entry), digits);
  };
  return { stopLoss: level(master.stopLoss), takeProfit: level(master.takeProfit) };
}

/**
 * How much of a copy a master's partial close takes: the same share (closing 40% of the master
 * closes 40% of each copy), rounded to the step. A close that leaves less than the broker's
 * minimum, or a full close, takes everything.
 */
export function closeVolume(
  closedVolume: number,
  volumeBefore: number,
  copyVolumeOpen: number,
  spec: Pick<SymbolSpec, 'minVolume' | 'stepVolume'>,
): number {
  if (!(volumeBefore > 0) || closedVolume >= volumeBefore) return copyVolumeOpen;
  const step = spec.stepVolume > 0 ? spec.stepVolume : 1;
  const share = Math.floor((copyVolumeOpen * closedVolume) / volumeBefore / step + 1e-9) * step;
  if (copyVolumeOpen - share < spec.minVolume) return copyVolumeOpen;
  return share;
}

/** cTrader label of a copy: finds it again after a restart (`ProtoOAReconcileReq`). */
export const copyLabel = (masterPositionId: number) => `INDAB:${masterPositionId}`;

/** The master position a copy's label points to, or null for any other position. */
export function labelMaster(label: string | null | undefined): number | null {
  const match = /^INDAB:(\d+)$/.exec(label ?? '');
  return match ? Number(match[1]) : null;
}

/** The copy broker's name for a master symbol (the account's map, else the same name). */
export const copySymbolName = (account: Pick<CopyAccountConfig, 'symbols'>, master: string) =>
  account.symbols[master] || master;

/**
 * Whether an account may open a new copy right now, before sizing: active, firm rules checked,
 * under its open positions limit and its daily loss brake.
 */
export function entryBlock(
  account: CopyAccountConfig,
  state: { openPositions: number; balance: number; equity: number; dayStartBalance: number },
): SkipReason | null {
  if (!account.active) return 'inactive';
  if (account.rulesCheckedAt == null) return 'rulesNotChecked';
  if (state.openPositions >= account.maxPositions) return 'maxPositions';
  if (account.dailyLossPercent > 0 && state.dayStartBalance > 0) {
    const lost = ((state.dayStartBalance - state.equity) / state.dayStartBalance) * 100;
    if (lost >= account.dailyLossPercent) return 'dailyLoss';
  }
  return null;
}
