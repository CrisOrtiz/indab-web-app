// Bumps the app version in package.json, package-lock.json, src/app/core/version/version.ts and
// CHANGELOG.md, so the footer, the "What's new" page and the changelog stay in step.
//
//   npm run version:bump -- patch --pr 127 --note "Fix the order panel on iPad"
//   npm run version:bump -- minor --pr 130 --name "Mobile apps"
//
// patch: 1.5.0 -> 1.5.1, adds a line to the current milestone in CHANGELOG.md.
// minor: 1.5.3 -> 1.6.0, closes the current milestone at PR (n - 1), opens a new one at PR n.
//        Then add the milestone's summary to `changelog.items` in messages/{es,en,pt}.ts (a unit
//        test fails until all three have it).
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { pr: { type: 'string' }, note: { type: 'string' }, name: { type: 'string' } },
});
const kind = positionals[0];
const pr = Number(values.pr);
if (!['patch', 'minor'].includes(kind) || !Number.isInteger(pr) || pr <= 0) {
  console.error(
    'Usage: npm run version:bump -- <patch|minor> --pr <number> [--note "..."] [--name "..."]',
  );
  process.exit(1);
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const [major, minor, patch] = pkg.version.split('.').map(Number);
const next = kind === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
const today = new Date().toISOString().slice(0, 10);

const edit = (path, change) => {
  const before = readFileSync(path, 'utf8');
  const after = change(before);
  if (after === before) throw new Error(`Nothing changed in ${path}; is it in the expected shape?`);
  writeFileSync(path, after);
};
const setJsonVersion = (text, depth) =>
  // Only the top-level "version" (and packages[""] in the lock file), keeping the formatting.
  text.replace(new RegExp(`(\\n {${depth}}"version": ")[^"]+(")`), `$1${next}$2`);

edit('package.json', (t) => setJsonVersion(t, 2));
edit('package-lock.json', (t) => setJsonVersion(setJsonVersion(t, 2), 6));

edit('src/app/core/version/version.ts', (t) => {
  let out = t.replace(/APP_VERSION = '[^']+'/, `APP_VERSION = '${next}'`);
  if (kind === 'minor') {
    const key = `${major}.${minor + 1}`;
    out = out
      .replace(/prs: \[(\d+), null\]/, `prs: [$1, ${pr - 1}]`)
      .replace(
        'RELEASES: readonly Release[] = [\n',
        `RELEASES: readonly Release[] = [\n  { version: '${key}', date: '${today}', prs: [${pr}, null] },\n`,
      );
  }
  return out;
});

const MARK = '<!-- version:bump inserts patch lines below -->';
edit('CHANGELOG.md', (t) => {
  if (kind === 'patch') {
    const note = values.note ? `: ${values.note}` : '';
    return t.replace(`${MARK}\n`, `${MARK}\n- v${next} (#${pr}, ${today})${note}\n`);
  }
  const key = `${major}.${minor + 1}`;
  const closed = t
    .replace(MARK + '\n', '')
    .replace(/(## v\d+\.\d+ · .+, #\d+)–\)/, `$1–#${pr - 1})`);
  const heading = `## v${key} · ${values.name ?? 'New milestone'} (${today}, #${pr}–)`;
  const section = `${heading}\n\nTODO: one-line summary (same as changelog.items['${key}'] in messages/en.ts).\n\n${MARK}\n- v${next} (#${pr}, ${today})\n\n`;
  return closed.replace(/\n## v/, `\n${section}## v`);
});

console.log(`Version ${pkg.version} -> ${next}`);
if (kind === 'minor') {
  console.log(
    `Now add changelog.items['${major}.${minor + 1}'] to messages/es.ts, en.ts and pt.ts,`,
  );
  console.log('and the summary line in CHANGELOG.md.');
}
