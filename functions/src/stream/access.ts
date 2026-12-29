/**
 * Who may use the stream server. RULE (Cris, 2026-12-28): real-time candles (and the INDAB Bot on
 * the same server) are for the superadmin ONLY. No feature flag or tester list opens them: the
 * role `superadmin` (set only in the Firestore console) is checked here, on the server.
 */
export function streamAllowed(user: { role?: unknown } | null | undefined): boolean {
  return user?.role === 'superadmin';
}
