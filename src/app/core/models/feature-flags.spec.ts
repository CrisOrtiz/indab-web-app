import { describe, expect, it } from 'vitest';
import { featureShown, readFlags } from './feature-flags';

describe('feature flags', () => {
  it('reads only known keys and modes', () => {
    expect(readFlags(undefined)).toEqual({});
    expect(readFlags({ flags: 'x' })).toEqual({});
    expect(
      readFlags({ flags: { trade: 'admins', practice: 'staff', ranking: 'nope', other: 'on' } }),
    ).toEqual({ trade: 'admins', practice: 'staff' });
  });

  it('shows a feature by mode, and always to admins', () => {
    expect(featureShown(undefined, false, false)).toBe(true);
    expect(featureShown('on', false, false)).toBe(true);
    expect(featureShown('staff', false, false)).toBe(false);
    expect(featureShown('staff', true, false)).toBe(true);
    expect(featureShown('admins', true, false)).toBe(false);
    expect(featureShown('admins', true, true)).toBe(true);
  });
});
