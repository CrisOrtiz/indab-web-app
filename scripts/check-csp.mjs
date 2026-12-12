// Checks that every inline <script> of the built site is allowed by its hash in the
// Content-Security-Policy(-Report-Only) script-src of firebase.json. Run after `ng build`:
//
//   npm run check:csp
//
// If src/index.html's inline scripts change, their hashes change too: this prints the new
// ones to put in firebase.json, so the policy never blocks the site's own code.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist/indab-web-app/browser';

/** Every .html file under `dir`. */
function htmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

/** The sha256 source expression of each inline script that runs (JSON data blocks don't). */
export function inlineScriptHashes(html) {
  const hashes = [];
  for (const match of html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    const type = /\btype="([^"]*)"/.exec(match[1])?.[1] ?? '';
    if (type && !/javascript|module/.test(type)) continue;
    hashes.push(`'sha256-${createHash('sha256').update(match[2]).digest('base64')}'`);
  }
  return hashes;
}

/** The sources of `directive` in each CSP header of firebase.json (enforced and report-only). */
function scriptSources() {
  const config = JSON.parse(readFileSync('firebase.json', 'utf8'));
  const headers = config.hosting.headers.flatMap((h) => h.headers);
  return headers
    .filter((h) => h.key.startsWith('Content-Security-Policy'))
    .map((h) => {
      const directive = h.value
        .split(';')
        .map((d) => d.trim().split(/\s+/))
        .find(([name]) => name === 'script-src');
      return { key: h.key, sources: directive ? directive.slice(1) : null };
    })
    .filter((p) => p.sources);
}

const policies = scriptSources();
if (!policies.length) {
  console.error('firebase.json has no script-src in its Content-Security-Policy headers.');
  process.exit(1);
}

let missing = 0;
const needed = new Set();
for (const file of htmlFiles(DIST)) {
  for (const hash of inlineScriptHashes(readFileSync(file, 'utf8'))) {
    needed.add(hash);
    for (const { key, sources } of policies) {
      if (!sources.includes(hash)) {
        missing++;
        console.error(`${file}: inline script ${hash} is not in the ${key} script-src.`);
      }
    }
  }
}

if (missing) {
  console.error(`\nThe site's inline scripts need: ${[...needed].join(' ')}`);
  process.exit(1);
}
console.log(`CSP ok: ${needed.size} inline script hashes are allowed in firebase.json.`);
