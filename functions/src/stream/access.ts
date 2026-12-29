/**
 * Who may use the stream server's real-time prices and seconds candles in Operar. Cris opened it
 * on 2026-12-29 behind the `liveCandles` feature flag (/superadmin/features), on for everyone with
 * Operar by default (a missing mode is `on`, like most flags). The flag only hides screens, so the
 * server checks the same thing here: the superadmin always; otherwise Operar must be on for the
 * person (admins, or `enrollments/{uid}.trading`) and the flag's mode or tester list lets them in.
 */
export const LIVE_FEATURE = 'liveCandles';

export function streamAllowed(
  uid: string,
  user: { role?: unknown } | null | undefined,
  enrollment: { trading?: unknown } | null | undefined,
  features:
    { flags?: Record<string, unknown>; testers?: Record<string, unknown> } | null | undefined,
): boolean {
  const role = user?.role;
  if (role === 'superadmin') return true;
  const admin = role === 'admin';
  if (!user || (!admin && enrollment?.trading !== true)) return false;
  const testers = features?.testers?.[LIVE_FEATURE];
  if (Array.isArray(testers) && testers.includes(uid)) return true;
  switch (features?.flags?.[LIVE_FEATURE] ?? 'on') {
    case 'on':
      return true;
    case 'staff':
      return admin || role === 'trainer';
    case 'admins':
      return admin;
    default:
      return false;
  }
}

/**
 * Fondeos in real time (Cris, 2026-12-29), behind the `liveFunding` feature flag, which starts for
 * the superadmin only (a missing mode means `superadmin`, like the INDAB Bot). Otherwise the person
 * must have Fondeos (admins, or `enrollments/{uid}.funding`) and the flag's mode or tester list
 * must let them in.
 */
export const FUNDING_FEATURE = 'liveFunding';

export function fundingStreamAllowed(
  uid: string,
  user: { role?: unknown } | null | undefined,
  enrollment: { funding?: unknown } | null | undefined,
  features:
    { flags?: Record<string, unknown>; testers?: Record<string, unknown> } | null | undefined,
): boolean {
  const role = user?.role;
  if (role === 'superadmin') return true;
  const admin = role === 'admin';
  if (!user || (!admin && enrollment?.funding !== true)) return false;
  const testers = features?.testers?.[FUNDING_FEATURE];
  if (Array.isArray(testers) && testers.includes(uid)) return true;
  switch (features?.flags?.[FUNDING_FEATURE] ?? 'superadmin') {
    case 'on':
      return true;
    case 'staff':
      return admin || role === 'trainer';
    case 'admins':
      return admin;
    default:
      return false;
  }
}
