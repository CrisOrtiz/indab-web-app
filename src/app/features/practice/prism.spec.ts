import { Candle } from '../../core/models/practice';
import { PRISM_DEFAULTS, prism, prismOptions, prismRegime, prismState } from './prism';

/** A candle closing at `close` that opened `body` before it and reached `wick` past both ends. */
const bar = (time: number, close: number, body = 0, wick = 1, volume = 100): Candle => ({
  time,
  open: close - body,
  high: Math.max(close, close - body) + wick,
  low: Math.min(close, close - body) - wick,
  close,
  volume,
});

/** Up 1 a bar for `up` bars, then down 3 a bar for `down` bars, with full candles. */
function upThenDown(up: number, down: number): Candle[] {
  const candles: Candle[] = [];
  let close = 100;
  for (let i = 0; i < up; i++) candles.push(bar(i + 1, (close += 1), 0.8, 0.1));
  for (let i = 0; i < down; i++) candles.push(bar(up + i + 1, (close -= 3), -2.5, 0.1, 400));
  return candles;
}

describe('prism', () => {
  it('keeps the regimes by rank', () => {
    expect([0, 0.3, 0.7, 0.9].map(prismRegime)).toEqual(['calm', 'normal', 'active', 'violent']);
  });

  it('trails under an uptrend, only upwards, and flips to a downtrend when a close crosses it', () => {
    const candles = upThenDown(40, 15);
    const { bars, flips } = prism(candles, { atrLength: 5, rankWindow: 20, momentumLength: 2 });
    const up = bars.filter((b) => b.time <= 40);
    expect(up.every((b) => b.direction === 1)).toBe(true);
    for (let k = 1; k < up.length; k++) expect(up[k].trail).toBeGreaterThanOrEqual(up[k - 1].trail);
    expect(up.every((b, k) => b.trail < candles[candles.length - bars.length + k].close)).toBe(
      true,
    );
    expect(flips).toHaveLength(1);
    const [flip] = flips;
    expect(flip.kind).toBe('sell');
    // Falling over the last 2 bars, on four times the volume, with full red candles: all three checks.
    expect(flip.checks).toEqual({ momentum: true, volume: true, candle: true });
    expect(flip.grade).toBe(3);
    expect(flip.signal).toBe(true);
    const after = bars.find((b) => b.time === flip.time)!;
    expect(after.direction).toBe(-1);
    expect(after.trail).toBeGreaterThan(flip.price);
  });

  it('bends the distance with the volatility rank and the refraction', () => {
    const candles = upThenDown(40, 0);
    const flat = prism(candles, { atrLength: 5, refraction: 0 });
    expect(flat.bars.every((b) => b.mult === 3)).toBe(true);
    const bent = prism(candles, { atrLength: 5, refraction: 0.5 });
    bent.bars.forEach((b) => expect(b.mult).toBeCloseTo(3 * (1 + 0.5 * (2 * b.rank - 1)), 9));
    expect(bent.bars.every((b) => b.rank >= 0 && b.rank <= 1)).toBe(true);
  });

  it('grades flips: below the checks required it is no signal and opens no trade', () => {
    // A quiet fall: same volume, thin candles, so only momentum passes.
    const candles: Candle[] = [];
    let close = 100;
    for (let i = 0; i < 40; i++) candles.push(bar(i + 1, (close += 1), 0.8, 0.1));
    for (let i = 0; i < 15; i++) candles.push(bar(41 + i, (close -= 3), 0, 2));
    const graded = prism(candles, { atrLength: 5, momentumLength: 2 });
    expect(graded.flips[0].grade).toBe(1);
    expect(graded.flips[0].signal).toBe(false);
    expect(graded.trades).toEqual([]);
    const ungraded = prism(candles, { atrLength: 5, momentumLength: 2, grading: false });
    expect(ungraded.flips[0].signal).toBe(true);
    expect(ungraded.trades).toHaveLength(1);
    expect(
      prism(candles, { atrLength: 5, momentumLength: 2, checksRequired: 1 }).flips[0].signal,
    ).toBe(true);
  });

  it('puts the stop at ATR x mult or a percentage, and the targets at their risk/reward', () => {
    const candles = upThenDown(40, 15);
    const [byAtr] = prism(candles, { atrLength: 5, slAtrLength: 5, slAtrMult: 2 }).trades;
    const risk = byAtr.sl - byAtr.entry;
    expect(risk).toBeGreaterThan(0);
    expect(byAtr.tp[0]).toBeCloseTo(byAtr.entry - risk, 9);
    expect(byAtr.tp[1]).toBeCloseTo(byAtr.entry - 2 * risk, 9);
    expect(byAtr.tp[2]).toBeCloseTo(byAtr.entry - 3 * risk, 9);
    const [byPercent] = prism(candles, { atrLength: 5, slAtr: false, slPercent: 2 }).trades;
    expect(byPercent.sl).toBeCloseTo(byPercent.entry * 1.02, 9);
  });

  it('follows the trade: targets reached, then the stop or the third target ends it', () => {
    const candles = upThenDown(40, 15);
    const [trade] = prism(candles, { atrLength: 5, slAtr: false, slPercent: 1 }).trades;
    // Down 3 a bar from about 112: a 1% risk is about 1.1, so all targets go within two bars.
    expect(trade.hits).toBe(3);
    expect(trade.outcome).toBe('tp');
    expect(trade.end).not.toBeNull();
    // A bounce through the stop right after the entry ends it with no target.
    const bounce = upThenDown(40, 15);
    const entry = prism(bounce, { atrLength: 5 }).trades[0];
    const k = bounce.findIndex((c) => c.time === entry.flip.time) + 1;
    bounce[k] = bar(bounce[k].time, entry.sl + 1, 0, 0.5);
    const stopped = prism(bounce, { atrLength: 5 }).trades[0];
    expect(stopped.outcome).toBe('sl');
    expect(stopped.hits).toBe(0);
    expect(stopped.end).toBe(bounce[k].time);
  });

  it('says where things stand at the last bar', () => {
    const candles = upThenDown(40, 15);
    const result = prism(candles, { atrLength: 5, momentumLength: 2 });
    const state = prismState(candles, result, 2)!;
    const flipIndex = candles.findIndex((c) => c.time === result.flips[0].time);
    expect(state.direction).toBe(-1);
    expect(state.age).toBe(candles.length - 1 - flipIndex);
    expect(state.grade).toBe(3);
    expect(state.needed).toBe(2);
    expect(state.lastSignal).toEqual({ kind: 'sell', barsAgo: state.age });
    expect(state.trail).toBe(result.bars.at(-1)!.trail);
    expect(state.regime).toBe(prismRegime(state.rank));
    expect(prismState([], prism([]), 2)).toBeNull();
  });

  it('reads its options from a setup, with the defaults for what is missing', () => {
    expect(prismOptions({ inputs: {} })).toEqual(PRISM_DEFAULTS);
    expect(
      prismOptions({ inputs: { atrLength: 20, grading: false, slAtr: false, tp3: 5 } }),
    ).toEqual({
      ...PRISM_DEFAULTS,
      atrLength: 20,
      grading: false,
      slAtr: false,
      targets: [1, 2, 5],
    });
  });
});
