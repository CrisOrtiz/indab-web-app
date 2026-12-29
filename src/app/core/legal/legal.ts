import type { Timestamp } from 'firebase/firestore';

/**
 * Version of INDAB's legal texts (risk notice, terms of use and privacy note, shown at `/legal`,
 * texts in `features/legal/legal-texts.ts`). Cris, 2026-12-15: every user accepts them on
 * entering, and again whenever they change, so set a new date here with any change to the texts
 * (a second change on the same day adds `.2`, `.3`...). Keep it short: the rules allow 20
 * characters. 2026-12-15.2: the intellectual property clause (Cris). 2026-12-29: INDAB Bot consent,
 * real-time server, alerts and push, error log, Bolivian law (Cris).
 */
export const LEGAL_VERSION = '2026-12-29';

/**
 * Stored as `users/{uid}.legal`: the version the user accepted and when (server time). Only the
 * user writes it, from the account setup page (see `firestore.rules`).
 */
export interface LegalAcceptance {
  version: string;
  acceptedAt: Timestamp;
}

/** Whether the user accepted the current texts. */
export function acceptedCurrentLegal(
  acceptance: { version?: unknown } | null | undefined,
): boolean {
  return acceptance?.version === LEGAL_VERSION;
}
