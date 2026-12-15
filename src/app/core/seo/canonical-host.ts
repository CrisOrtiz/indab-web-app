/** The live site (same as SITE_URL in seo.service, kept here so main.ts stays light). */
const SITE = 'https://indab-academy.web.app';

/** Firebase's second default domain; it serves the same site. */
export const ALIAS_HOST = 'indab-academy.firebaseapp.com';

/**
 * Where to send a page opened on the firebaseapp.com alias, or null to stay.
 *
 * cTrader sends the user back to `location.origin + callback path`, and its portal only lists the
 * web.app pages, so connecting from the alias failed with "Provided application does not contain
 * provided URI". Moving everyone to web.app also keeps one sign-in and one installed app.
 * Firebase's own pages (`/__/auth/...`) never run this code, so sign-in keeps working.
 */
export function canonicalUrl(
  loc: Pick<Location, 'hostname' | 'pathname' | 'search' | 'hash'>,
): string | null {
  if (loc.hostname !== ALIAS_HOST) return null;
  return `${SITE}${loc.pathname}${loc.search}${loc.hash}`;
}
