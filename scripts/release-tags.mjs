// Creates the git tags and GitHub releases of the app's versions that are still missing. Runs on
// every push to main (.github/workflows/releases.yml), and by hand from the Actions tab:
//   - the current version (APP_VERSION) gets `vX.Y.Z` on the pushed commit, marked as latest, with
//     its CHANGELOG.md line as release notes;
//   - every closed milestone in src/app/core/version/version.ts gets `vX.Y.0` on the merge commit
//     of its last merged PR, with its English summary and its PR list as release notes.
// GitHub refuses GITHUB_TOKEN a new tag on an older commit when the workflow files differ
// (it needs the `workflow` scope, which GITHUB_TOKEN can never have). Such a milestone is only
// warned about and skipped; it is released on a later run once its tag exists (pushed by hand with
// a personal login, the log prints the commands). The current version never hits this: its commit
// is main's head, and a later milestone's last commit already has its patch tag.
// Needs the GitHub CLI with GH_TOKEN (contents: write) and GITHUB_REPOSITORY.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const repo = process.env.GITHUB_REPOSITORY;
const gh = (...args) =>
  execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const api = (path, ...args) => JSON.parse(gh('api', `repos/${repo}/${path}`, ...args) || 'null');

const versionTs = readFileSync('src/app/core/version/version.ts', 'utf8');
const current = versionTs.match(/APP_VERSION = '([^']+)'/)[1];
const releases = [
  ...versionTs.matchAll(/version: '([^']+)', date: '[^']+', prs: \[(\d+), (\d+|null)\]/g),
].map(([, version, from, to]) => ({ version, from: +from, to: to === 'null' ? null : +to }));
const en = readFileSync('src/app/core/i18n/messages/en.ts', 'utf8');
const summary = (version) =>
  en.match(new RegExp(`'${version.replace('.', '\\.')}':\\s*\\n?\\s*['"](.+?)['"],`))?.[1] ?? '';
const changelog = readFileSync('CHANGELOG.md', 'utf8');
const patchNote = (version) =>
  changelog.match(new RegExp(`^- v${version.replaceAll('.', '\\.')} \\((.+?)\\): (.+)$`, 'm'));

const existing = new Set(
  gh(
    'release',
    'list',
    '--repo',
    repo,
    '--limit',
    '500',
    '--json',
    'tagName',
    '--jq',
    '.[].tagName',
  ).split('\n'),
);
const tags = new Set(
  execFileSync('git', ['ls-remote', '--tags', 'origin'], { encoding: 'utf8' })
    .split('\n')
    .map((line) => line.split('refs/tags/')[1]?.replace('^{}', ''))
    .filter(Boolean),
);

const pull = (n) => {
  try {
    return api(`pulls/${n}`);
  } catch {
    return null; // an issue number, not a PR
  }
};

/** Creates the release; false when GitHub refused it. */
const publish = (tag, target, notes, latest) => {
  if (existing.has(tag)) {
    console.log(`${tag}: already released`);
    return true;
  }
  // A tag that already exists (e.g. pushed by hand) is released as it is.
  const where = tags.has(tag) ? ['--verify-tag'] : ['--target', target];
  try {
    gh(
      'release',
      'create',
      tag,
      '--repo',
      repo,
      ...where,
      '--title',
      tag,
      '--notes',
      notes,
      `--latest=${latest}`,
    );
  } catch (e) {
    const reason = String(e.stderr || e.message)
      .trim()
      .split('\n')
      .at(-1);
    console.log(`::warning title=${tag} not released::${reason}`);
    return false;
  }
  console.log(`${tag}: released on ${tags.has(tag) ? 'its existing tag' : target.slice(0, 7)}`);
  return true;
};

const open = releases[0];
const line = patchNote(current);
const head =
  process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const currentOk = publish(
  `v${current}`,
  head,
  `${line ? `${line[2]} (${line[1]})` : summary(open.version)}\n\nv${open.version}: ${summary(open.version)}\n\nSee CHANGELOG.md.`,
  true,
);

const skipped = [];
for (const r of releases) {
  if (r.to === null) continue;
  const tag = `v${r.version}.0`;
  if (existing.has(tag)) {
    console.log(`${tag}: already released`);
    continue;
  }
  const merged = [];
  for (let n = r.from; n <= r.to; n++) {
    const pr = pull(n);
    if (pr?.merged_at) merged.push(pr);
  }
  const last = merged.at(-1);
  const notes = `${summary(r.version)}\n\n${merged.map((pr) => `- #${pr.number} ${pr.title}`).join('\n')}`;
  if (!publish(tag, last.merge_commit_sha, notes, false))
    skipped.push(`${tag} ${last.merge_commit_sha}`);
}

if (skipped.length) {
  console.log(
    `\nNot released (GitHub needs the tag first). From a clone with your own GitHub login:\n` +
      skipped.map((s) => `  git tag ${s}`).join('\n') +
      `\n  git push origin --tags\nthen run this workflow again.`,
  );
}
if (!currentOk) process.exit(1);
