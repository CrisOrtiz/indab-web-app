import { OPERATION_COLORS, operationColors } from './operation-colors';

describe('operationColors', () => {
  it('gives no color to a single operation', () => {
    expect(operationColors([{ key: 'p1', since: 1 }]).size).toBe(0);
    // Parts of one operation count once.
    expect(
      operationColors([
        { key: 'group:a', since: 1 },
        { key: 'group:a', since: 1 },
      ]).size,
    ).toBe(0);
  });

  it('gives each of a few operations its own color, the same on every call', () => {
    const ops = [
      { key: 'p1', since: 10 },
      { key: 'group:abc', since: 20 },
      { key: 'o7', since: 30 },
    ];
    const colors = operationColors(ops);
    expect(colors.size).toBe(3);
    expect(new Set(colors.values()).size).toBe(3);
    for (const c of colors.values()) expect(OPERATION_COLORS).toContain(c);
    // A reload (nothing remembered) gives the same colors, whatever order they come in.
    expect(operationColors([...ops].reverse())).toEqual(colors);
  });

  it('keeps an operation\u2019s color when others open or close', () => {
    const first = operationColors([
      { key: 'p1', since: 10 },
      { key: 'p2', since: 20 },
    ]);
    const more = operationColors(
      [
        { key: 'p1', since: 10 },
        { key: 'p2', since: 20 },
        { key: 'p3', since: 30 },
      ],
      first,
    );
    expect(more.get('p1')).toBe(first.get('p1'));
    expect(more.get('p2')).toBe(first.get('p2'));
    const fewer = operationColors(
      [
        { key: 'p2', since: 20 },
        { key: 'p3', since: 30 },
      ],
      more,
    );
    expect(fewer.get('p2')).toBe(more.get('p2'));
    expect(fewer.get('p3')).toBe(more.get('p3'));
  });

  it('repeats colors only past five operations', () => {
    const ops = Array.from({ length: 7 }, (_, i) => ({ key: `p${i}`, since: i }));
    const colors = operationColors(ops);
    expect(new Set([...colors.values()].slice(0, 5)).size).toBe(5);
    expect(colors.size).toBe(7);
  });
});
