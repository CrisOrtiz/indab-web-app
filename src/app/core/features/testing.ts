import { signal } from '@angular/core';
import { FeatureKey, FeatureMode, featureShown } from '../models/feature-flags';
import { FeatureFlags } from './feature-flags.service';

/**
 * A `FeatureFlags` for component specs: no Firestore, every feature on unless `flags` says
 * otherwise (`staff` is hidden from students, `admins` from trainers too; admins see everything). Change `flags` to update the page.
 */
export function quietFeatureFlags(
  initial: Partial<Record<FeatureKey, FeatureMode>> = {},
  role: 'student' | 'trainer' | 'admin' = 'student',
) {
  const flags = signal(initial);
  const service = {
    flags,
    whenReady: async () => undefined,
    shown: (key: FeatureKey) => featureShown(flags()[key], role !== 'student', role === 'admin'),
    setMode: async (key: FeatureKey, mode: FeatureMode) =>
      flags.update((current) => ({ ...current, [key]: mode })),
  };
  return {
    flags,
    service,
    providers: [{ provide: FeatureFlags, useValue: service }],
  };
}
