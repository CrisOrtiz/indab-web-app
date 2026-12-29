import type { Timestamp } from 'firebase/firestore';

/**
 * Features the superadmin can show to everyone or keep for the team while they are being built
 * (`/superadmin/features`, Cris 2026-12-11). Each one is a part of the signed-in app; adding a key
 * here (and its texts in `featureFlags.items` of the three message files) puts it on that page.
 * Also add it to `testerLists` in `firestore.rules`, which checks each feature's testers by key
 * (the rules test writes testers for every key here, so it fails until you do).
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
  'bot',
  'liveCandles',
  'liveFunding',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/**
 * Who sees a feature: everyone who could open it (`on`, the default), trainers and admins
 * (`staff`), only admins (`admins`, for something still in development) or only the superadmin
 * (`superadmin`, Cris 2026-12-12: not even the other admins).
 */
export const FEATURE_MODES = ['on', 'staff', 'admins', 'superadmin'] as const;
export type FeatureMode = (typeof FEATURE_MODES)[number];

export type FeatureFlagMap = Partial<Record<FeatureKey, FeatureMode>>;

/**
 * The mode of a feature with none stored: `on`, except the INDAB Bot (Cris, 2026-12-29), which
 * starts for the superadmin only so it never opens to all by accident. The rules and the bot's
 * server use the same default (firestore.rules `botAllowed`, functions/src/copier/access.ts).
 */
export const FEATURE_DEFAULTS: Partial<Record<FeatureKey, FeatureMode>> = {
  bot: 'superadmin',
  // Fondeos in real time (Cris, 2026-12-29) starts for the superadmin only, like the bot; the
  // stream server uses the same default (functions/src/stream/access.ts).
  liveFunding: 'superadmin',
};

/** The feature's stored mode, or its default. */
export const modeOf = (flags: FeatureFlagMap, key: FeatureKey): FeatureMode =>
  flags[key] ?? FEATURE_DEFAULTS[key] ?? 'on';

/**
 * People picked by the superadmin to try a feature whatever its mode (Cris 2026-12-12, for
 * testing): uids per feature key.
 */
export type FeatureTesterMap = Partial<Record<FeatureKey, string[]>>;

/** At most this many testers per feature (the rules refuse more). */
export const MAX_TESTERS = 30;

/**
 * Stored at `config/features`; a feature missing from `flags` is `on`. The superadmin writes it.
 * `testers` is optional (older documents have none).
 */
export interface FeatureFlagsDoc {
  flags: FeatureFlagMap;
  testers?: FeatureTesterMap;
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

/** Keeps only known keys and string uids (no repeats, at most `MAX_TESTERS` each). */
export function readTesters(data: unknown): FeatureTesterMap {
  const testers = (data as { testers?: unknown } | null | undefined)?.testers;
  if (!testers || typeof testers !== 'object') {
    return {};
  }
  const result: FeatureTesterMap = {};
  for (const key of FEATURE_KEYS) {
    const list = (testers as Record<string, unknown>)[key];
    if (Array.isArray(list)) {
      const uids = [...new Set(list.filter((uid): uid is string => typeof uid === 'string'))];
      if (uids.length) {
        result[key] = uids.slice(0, MAX_TESTERS);
      }
    }
  }
  return result;
}

/** Who is looking: their role and whether the superadmin picked them to test the feature. */
export interface FeatureViewer {
  staff: boolean;
  admin: boolean;
  superadmin: boolean;
  tester: boolean;
}

/**
 * Whether a feature in `mode` shows for a viewer. The superadmin and the feature's testers always
 * see it. Admins see every mode but `superadmin` (Cris, 2026-12-04 and 2026-12-12); `staff` adds
 * trainers.
 */
export function featureShown(mode: FeatureMode | undefined, viewer: FeatureViewer): boolean {
  if (viewer.superadmin || viewer.tester || !mode || mode === 'on') {
    return true;
  }
  switch (mode) {
    case 'staff':
      return viewer.staff || viewer.admin;
    case 'admins':
      return viewer.admin;
    default:
      return false;
  }
}
