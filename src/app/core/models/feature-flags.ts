import type { Timestamp } from 'firebase/firestore';

/**
 * Features the superadmin can show to everyone or keep for the team while they are being built
 * (`/superadmin/features`, Cris 2026-12-11). Each one is a part of the signed-in app; adding a key
 * here (and its texts in `featureFlags.items` of the three message files) puts it on that page.
 * The rules accept any key, so no rules change is needed.
 */
export const FEATURE_KEYS = [
  'material',
  'practice',
  'exams',
  'ranking',
  'funding',
  'trade',
  'chartAi',
  'reviews',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/**
 * Who sees a feature: everyone who could open it (`on`, the default), trainers and admins
 * (`staff`) or only admins (`admins`, for something still in development).
 */
export const FEATURE_MODES = ['on', 'staff', 'admins'] as const;
export type FeatureMode = (typeof FEATURE_MODES)[number];

export type FeatureFlagMap = Partial<Record<FeatureKey, FeatureMode>>;

/** Stored at `config/features`; a feature missing from `flags` is `on`. The superadmin writes it. */
export interface FeatureFlagsDoc {
  flags: FeatureFlagMap;
  updatedAt: Timestamp;
  updatedBy: string;
}

/** Keeps only known keys and modes, so a bad value never hides a feature by accident. */
export function readFlags(data: unknown): FeatureFlagMap {
  const flags = (data as { flags?: unknown } | null | undefined)?.flags;
  if (!flags || typeof flags !== 'object') {
    return {};
  }
  const result: FeatureFlagMap = {};
  for (const key of FEATURE_KEYS) {
    const mode = (flags as Record<string, unknown>)[key];
    if ((FEATURE_MODES as readonly unknown[]).includes(mode)) {
      result[key] = mode as FeatureMode;
    }
  }
  return result;
}

/**
 * Whether a feature in `mode` shows for a user. Admins (the superadmin too) always see every
 * feature, whatever its mode (Cris, 2026-12-04); `staff` adds trainers.
 */
export function featureShown(
  mode: FeatureMode | undefined,
  staff: boolean,
  admin: boolean,
): boolean {
  if (admin || !mode || mode === 'on') {
    return true;
  }
  return mode === 'staff' && staff;
}
