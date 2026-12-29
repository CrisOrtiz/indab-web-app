import { signal } from '@angular/core';
import {
  FeatureKey,
  FeatureMode,
  FeatureTesterMap,
  featureShown,
  modeOf,
} from '../models/feature-flags';
import type { FeaturePerson } from './feature-flags-data';
import { FeatureFlags } from './feature-flags.service';

/**
 * A `FeatureFlags` for component specs: no Firestore, every feature on unless `flags` says
 * otherwise (`staff` is hidden from students, `admins` from trainers too, `superadmin` from admins too; testers see it). Change `flags` to update the page.
 */
export function quietFeatureFlags(
  initial: Partial<Record<FeatureKey, FeatureMode>> = {},
  role: 'student' | 'trainer' | 'admin' | 'superadmin' = 'student',
  initialTesters: FeatureTesterMap = {},
  people: FeaturePerson[] = [],
  uid = 'me',
) {
  const flags = signal(initial);
  const testers = signal(initialTesters);
  const service = {
    flags,
    testers,
    whenReady: async () => undefined,
    shown: (key: FeatureKey) =>
      featureShown(modeOf(flags(), key), {
        staff: role !== 'student',
        admin: role === 'admin' || role === 'superadmin',
        superadmin: role === 'superadmin',
        tester: testers()[key]?.includes(uid) ?? false,
      }),
    setMode: async (key: FeatureKey, mode: FeatureMode) =>
      flags.update((current) => ({ ...current, [key]: mode })),
    setTesters: async (key: FeatureKey, uids: string[]) =>
      testers.update((current) => ({ ...current, [key]: uids })),
    people: async () => people,
  };
  return {
    flags,
    testers,
    service,
    providers: [{ provide: FeatureFlags, useValue: service }],
  };
}
