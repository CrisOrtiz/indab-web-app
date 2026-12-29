import type { MasterEvent, MasterPosition, Side } from './types.js';

/**
 * Turns the master's raw ProtoOAExecutionEvent (JSON from the Open API, enums as numbers or
 * names) into what the copier acts on. Pending orders are not copied as orders: their position is
 * copied once they fill (plan default), so ORDER_ACCEPTED / CANCELLED events are ignored.
 */

type Num = number | string;
export interface RawExecution {
  executionType?: Num;
  position?: {
    positionId?: Num;
    tradeData?: { symbolId?: Num; volume?: Num; tradeSide?: Num; openTimestamp?: Num };
    price?: Num;
    stopLoss?: Num;
    takeProfit?: Num;
    positionStatus?: Num;
  };
  order?: { closingOrder?: boolean };
  deal?: {
    executionPrice?: Num;
    executionTimestamp?: Num;
    filledVolume?: Num;
    closePositionDetail?: { closedVolume?: Num };
  };
}

const FILLED = new Set(['3', 'ORDER_FILLED', '11', 'ORDER_PARTIAL_FILL']);
const REPLACED = new Set(['4', 'ORDER_REPLACED']);

const num = (value: Num | undefined) => (value == null ? NaN : Number(value));
const level = (value: Num | undefined) => {
  const n = num(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const sideOf = (value: Num | undefined): Side =>
  String(value) === '2' || String(value) === 'SELL' ? 'sell' : 'buy';

/**
 * `known` holds the master positions the copier already follows (by id), so a fill is told apart
 * as a new entry or a close, and an SL/TP change is only reported when a level moved.
 * `symbolName` gives the master's name for a symbol id (null if unknown).
 */
export function masterEvent(
  raw: RawExecution,
  known: ReadonlyMap<number, MasterPosition>,
  symbolName: (symbolId: number) => string | null,
  now: number,
): MasterEvent | null {
  const type = String(raw.executionType ?? '');
  const position = raw.position;
  const positionId = num(position?.positionId);
  if (!position || !Number.isSafeInteger(positionId)) return null;
  const before = known.get(positionId);

  if (FILLED.has(type)) {
    const closed = num(raw.deal?.closePositionDetail?.closedVolume);
    if (raw.order?.closingOrder || Number.isFinite(closed)) {
      if (!before) return null;
      const volume = Number.isFinite(closed) ? closed : num(raw.deal?.filledVolume);
      if (!(volume > 0)) return null;
      return { kind: 'closed', positionId, closedVolume: volume, volumeBefore: before.volume };
    }
    if (before) return null; // A second fill of an entry already followed (partial fills).
    const symbolId = num(position.tradeData?.symbolId);
    const symbol = Number.isSafeInteger(symbolId) ? symbolName(symbolId) : null;
    const volume = num(position.tradeData?.volume);
    const entryPrice = level(raw.deal?.executionPrice) ?? level(position.price);
    if (!symbol || !(volume > 0) || entryPrice == null) return null;
    const openedAt = num(raw.deal?.executionTimestamp ?? position.tradeData?.openTimestamp);
    return {
      kind: 'opened',
      position: {
        positionId,
        symbol,
        side: sideOf(position.tradeData?.tradeSide),
        volume,
        entryPrice,
        stopLoss: level(position.stopLoss),
        takeProfit: level(position.takeProfit),
        openedAt: Number.isFinite(openedAt) ? openedAt : now,
      },
    };
  }

  if (REPLACED.has(type) && before) {
    const stopLoss = level(position.stopLoss);
    const takeProfit = level(position.takeProfit);
    if (stopLoss === before.stopLoss && takeProfit === before.takeProfit) return null;
    return { kind: 'amended', positionId, stopLoss, takeProfit };
  }
  return null;
}
