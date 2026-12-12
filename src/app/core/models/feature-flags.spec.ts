import { describe, expect, it } from 'vitest';
import { FeatureViewer, featureShown, readFlags, readTesters } from './feature-flags';

describe('feature flags', () => {
  it('reads only known keys and modes', () => {
    expect(readFlags(undefined)).toEqual({});
    expect(readFlags({ flags: 'x' })).toEqual({});
    expect(
      readFlags({
        flags: {
          trade: 'admins',
          practice: 'staff',
          chartAi: 'superadmin',
          ranking: 'nope',
          other: 'on',
        },
      }),
    ).toEqual({ trade: 'admins', practice: 'staff', chartAi: 'superadmin' });
  });

  it('reads testers as unique uids of known keys', () => {
    expect(readTesters(undefined)).toEqual({});
    expect(readTesters({ testers: 'x' })).toEqual({});
    expect(
      readTesters({
        testers: { trade: ['a', 'b', 'a', 3], other: ['c'], ranking: [], funding: 'd' },
      }),
    ).toEqual({ trade: ['a', 'b'] });
  });

  const viewer = (who: 'student' | 'trainer' | 'admin' | 'superadmin', tester = false) =>
    ({
      staff: who !== 'student',
      admin: who === 'admin' || who === 'superadmin',
      superadmin: who === 'superadmin',
      tester,
    }) satisfies FeatureViewer;

  it('shows a feature by mode', () => {
    expect(featureShown(undefined, viewer('student'))).toBe(true);
    expect(featureShown('on', viewer('student'))).toBe(true);
    expect(featureShown('staff', viewer('student'))).toBe(false);
    expect(featureShown('staff', viewer('trainer'))).toBe(true);
    expect(featureShown('admins', viewer('trainer'))).toBe(false);
    expect(featureShown('admins', viewer('admin'))).toBe(true);
  });

  it('keeps superadmin-only features from the other admins', () => {
    expect(featureShown('superadmin', viewer('admin'))).toBe(false);
    expect(featureShown('superadmin', viewer('trainer'))).toBe(false);
    expect(featureShown('superadmin', viewer('superadmin'))).toBe(true);
  });

  it('always shows a feature to its testers', () => {
    expect(featureShown('superadmin', viewer('student', true))).toBe(true);
    expect(featureShown('admins', viewer('trainer', true))).toBe(true);
    expect(featureShown('staff', viewer('student', true))).toBe(true);
  });
});
