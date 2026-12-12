// Probes the LIVE site from outside, like an attacker would, and checks that the protections
// answer as expected (HTTPS, security headers, no source maps, App Check, CORS, Auth settings).
// It only reads public answers and never creates accounts or data.
//
//   npm run check:security            -> new checks only warn (before a deploy)
//   npm run check:security -- --strict -> every check must pass (after a deploy)
//
// In GitHub Actions it prints ::error / ::warning annotations and a summary table.
import { appendFileSync, readFileSync } from 'node:fs';

const SITE = 'https://indab-academy.web.app';
const PROJECT = 'indab-academy';
const REGION = 'southamerica-west1';
// The public web API key (it identifies the project and is restricted to the site's addresses),
// read from the production environment so it lives in one place.
const API_KEY = /apiKey: '([^']+)'/.exec(
  readFileSync(new URL('../src/environments/environment.ts', import.meta.url), 'utf8'),
)[1];
const FIRESTORE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const IDENTITY = 'https://identitytoolkit.googleapis.com';
const FUNCTIONS = `https://${REGION}-${PROJECT}.cloudfunctions.net`;
const strict = process.argv.includes('--strict');
const fromSite = { Referer: `${SITE}/`, Origin: SITE };

/** Each check: name, whether it only warns outside --strict (`soft`), and a test. */
const checks = [];
const check = (name, test, { soft = false, warnOnly = false } = {}) =>
  checks.push({ name, test, soft, warnOnly });

const header = (res, name) => res.headers.get(name) ?? '';

let home;
async function homePage() {
  home ??= await fetch(SITE, { redirect: 'manual' });
  return home;
}

check('HTTP redirects to HTTPS', async () => {
  const res = await fetch(SITE.replace('https:', 'http:'), { redirect: 'manual' });
  const location = header(res, 'location');
  if (![301, 302, 307, 308].includes(res.status) || !location.startsWith('https://')) {
    throw new Error(`got ${res.status} ${location}`);
  }
});

check('HSTS header (browsers always use HTTPS)', async () => {
  const value = header(await homePage(), 'strict-transport-security');
  if (!/max-age=\d{7,}/.test(value)) throw new Error(`got "${value}"`);
});

for (const [name, expected] of [
  ['x-content-type-options', /nosniff/],
  ['referrer-policy', /strict-origin/],
  ['permissions-policy', /camera=\(\)/],
  ['content-security-policy', /frame-ancestors[^;]*;.*object-src 'none'.*base-uri 'self'/],
]) {
  check(`${name} header`, async () => {
    const value = header(await homePage(), name);
    if (!expected.test(value)) throw new Error(`got "${value}"`);
  });
}

check(
  'CSP blocks form posts to other sites and plain-HTTP loads',
  async () => {
    const value = header(await homePage(), 'content-security-policy');
    if (!value.includes("form-action 'self'") || !value.includes('upgrade-insecure-requests')) {
      throw new Error(`got "${value}"`);
    }
  },
  { soft: true },
);

check(
  'Cross-Origin-Opener-Policy header',
  async () => {
    const value = header(await homePage(), 'cross-origin-opener-policy');
    if (value !== 'same-origin-allow-popups') throw new Error(`got "${value}"`);
  },
  { soft: true },
);

check(
  'CSP report-only with script-src (measuring before enforcing)',
  async () => {
    const value = header(await homePage(), 'content-security-policy-report-only');
    if (!value.includes("script-src 'self'")) throw new Error(`got "${value}"`);
  },
  { soft: true },
);

check('No source maps published', async () => {
  const html = await (await fetch(SITE)).text();
  const main = /src="(main-[^"]+\.js)"/.exec(html)?.[1];
  if (!main) throw new Error('main script not found in the page');
  const res = await fetch(`${SITE}/${main}.map`);
  const type = header(res, 'content-type');
  // The SPA fallback answers unknown paths with the app's HTML; only a real map is a problem.
  if (res.ok && !type.includes('text/html')) throw new Error(`${main}.map is served`);
});

check('Firestore refuses calls without App Check (even reads the rules allow)', async () => {
  const res = await fetch(`${FIRESTORE}:runQuery?key=${API_KEY}`, {
    method: 'POST',
    headers: { ...fromSite, 'content-type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'reviews' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'featured' },
            op: 'EQUAL',
            value: { booleanValue: true },
          },
        },
        orderBy: [{ field: { fieldPath: 'featuredAt' }, direction: 'DESCENDING' }],
        limit: 3,
      },
    }),
  });
  if (res.status !== 403) throw new Error(`got ${res.status}`);
});

check('Firestore refuses listing users', async () => {
  const res = await fetch(`${FIRESTORE}/users?pageSize=1&key=${API_KEY}`, { headers: fromSite });
  if (res.status !== 403) throw new Error(`got ${res.status}`);
});

check('API key refuses calls from other sites', async () => {
  const res = await fetch(`${IDENTITY}/v1/accounts:createAuthUri?key=${API_KEY}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Referer: 'https://evil.example/' },
    body: JSON.stringify({ identifier: 'nobody@example.com', continueUri: SITE }),
  });
  if (res.status !== 403) throw new Error(`got ${res.status}`);
});

check('Auth hides which emails have accounts (email enumeration protection)', async () => {
  const res = await fetch(`${IDENTITY}/v1/accounts:createAuthUri?key=${API_KEY}`, {
    method: 'POST',
    headers: { ...fromSite, 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: 'nobody.security-check@example.com', continueUri: SITE }),
  });
  const body = await res.json();
  if ('registered' in body || 'allProviders' in body) throw new Error('it tells');
});

check(
  'Auth password policy asks for 8+ characters',
  async () => {
    const res = await fetch(`${IDENTITY}/v2/passwordPolicy?key=${API_KEY}`, { headers: fromSite });
    const body = await res.json();
    const min = body.customStrengthOptions?.minPasswordLength ?? 6;
    if (min < 8)
      throw new Error(`minimum is ${min} (Firebase console > Authentication > Settings)`);
  },
  { warnOnly: true },
);

check('Cloud Functions refuse calls without sign-in and App Check', async () => {
  const res = await fetch(`${FUNCTIONS}/chartAsk`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: SITE },
    body: JSON.stringify({ data: {} }),
  });
  if (res.status !== 401) throw new Error(`got ${res.status}`);
});

check(
  'Cloud Functions only answer the INDAB site (CORS)',
  async () => {
    const preflight = (origin) =>
      fetch(`${FUNCTIONS}/chartAsk`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization',
        },
      });
    const evil = header(await preflight('https://evil.example'), 'access-control-allow-origin');
    if (evil === '*' || evil === 'https://evil.example') throw new Error(`evil site allowed`);
    const ours = header(await preflight(SITE), 'access-control-allow-origin');
    if (ours !== SITE) throw new Error(`the site itself got "${ours}"`);
  },
  { soft: true },
);

const results = [];
for (const c of checks) {
  try {
    await c.test();
    results.push({ ...c, ok: true, note: '' });
  } catch (error) {
    results.push({ ...c, ok: false, note: error instanceof Error ? error.message : String(error) });
  }
}

const github = !!process.env.GITHUB_ACTIONS;
let failed = 0;
for (const r of results) {
  const blocking = !r.ok && !r.warnOnly && (strict || !r.soft);
  if (blocking) failed++;
  const mark = r.ok ? 'PASS' : blocking ? 'FAIL' : 'WARN';
  console.log(`${mark}  ${r.name}${r.note ? ` (${r.note})` : ''}`);
  if (github && !r.ok) {
    console.log(`::${blocking ? 'error' : 'warning'} title=${r.name}::${r.note}`);
  }
}
if (github && process.env.GITHUB_STEP_SUMMARY) {
  const rows = results.map(
    (r) =>
      `| ${r.ok ? '✅' : r.warnOnly || (!strict && r.soft) ? '⚠️' : '❌'} | ${r.name} | ${r.note} |`,
  );
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      `### Live security check (${SITE})`,
      '',
      '| | Check | Note |',
      '|---|---|---|',
      ...rows,
      '',
    ].join('\n'),
  );
}
if (github) {
  const list = results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}`).join(' | ');
  console.log(`::notice title=Security check::${list}`);
}
process.exit(failed ? 1 : 0);
