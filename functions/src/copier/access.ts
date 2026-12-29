/**
 * Who may run an INDAB Bot (Cris, 2026-12-29): the superadmin, the people picked as testers of
 * the `bot` feature flag at /superadmin/features, or everyone the flag's mode lets in. Unlike other
 * flags, a missing `bot` mode means "superadmin only", so the bot never opens to all by accident.
 * The Firestore rules check the same (`botAllowed()` in firestore.rules); the server checks it again
 * before running a bot.
 */
export const BOT_DEFAULT_MODE = 'superadmin';

export function botAllowed(
  uid: string,
  user: { role?: unknown } | null | undefined,
  features:
    { flags?: Record<string, unknown>; testers?: Record<string, unknown> } | null | undefined,
): boolean {
  const role = user?.role;
  if (role === 'superadmin') return true;
  const testers = features?.testers?.['bot'];
  if (Array.isArray(testers) && testers.includes(uid)) return true;
  const mode = features?.flags?.['bot'] ?? BOT_DEFAULT_MODE;
  switch (mode) {
    case 'on':
      return !!user;
    case 'staff':
      return role === 'trainer' || role === 'admin';
    case 'admins':
      return role === 'admin';
    default:
      return false;
  }
}
