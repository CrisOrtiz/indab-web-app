/**
 * Colors that tell simultaneous operations apart on the chart (Cris, 2026-12-21): a small corner
 * on each label of an operation (its entry, every TP and its SL) in the operation's color. None of
 * them is near the TP green, the SL red or the entry blue, so they read on every label.
 */
export const OPERATION_COLORS = ['#AFA9EC', '#EF9F27', '#ED93B1', '#FAC775', '#D3D1C7'] as const;

/** An operation on the chart: its stable key and when it started, to settle ties. */
export interface OperationKey {
  key: string;
  since: number;
}

/** A small, stable hash of a key, so an operation's color survives a reload. */
function hash(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (h * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * The color of each operation, by key: none while fewer than two are open, as one operation needs
 * no telling apart. An operation keeps the color it had (`previous`); a new one takes its key's
 * own color, or the next one free when another operation has it, oldest operations first. Past
 * five operations, colors repeat.
 */
export function operationColors(
  operations: readonly OperationKey[],
  previous: ReadonlyMap<string, string> = new Map(),
): Map<string, string> {
  const unique = new Map<string, OperationKey>();
  for (const op of operations) {
    const seen = unique.get(op.key);
    if (!seen || op.since < seen.since) unique.set(op.key, op);
  }
  const result = new Map<string, string>();
  if (unique.size < 2) return result;
  const ordered = [...unique.values()].sort(
    (a, b) => a.since - b.since || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  const taken = new Set<string>();
  // Operations already colored keep their color first, so a new one never takes it.
  for (const op of ordered) {
    const color = previous.get(op.key);
    if (color && !taken.has(color)) {
      result.set(op.key, color);
      taken.add(color);
    }
  }
  for (const op of ordered) {
    if (result.has(op.key)) continue;
    const start = hash(op.key) % OPERATION_COLORS.length;
    let color: string = OPERATION_COLORS[start];
    for (let i = 0; i < OPERATION_COLORS.length; i++) {
      const candidate = OPERATION_COLORS[(start + i) % OPERATION_COLORS.length];
      if (!taken.has(candidate)) {
        color = candidate;
        break;
      }
    }
    result.set(op.key, color);
    taken.add(color);
  }
  return result;
}
