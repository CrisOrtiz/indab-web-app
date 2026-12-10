// Creates the git tags and GitHub releases of the app's milestones that are still missing
// (run by .github/workflows/releases.yml, by hand from the Actions tab):
//   - every closed milestone in src/app/core/version/version.ts gets `vX.Y.0` on the merge commit
//     of its last merged PR, with its English summary and its PR list as release notes;
//   - the current version (APP_VERSION) gets a tag and release on the commit the workflow runs on.
// Needs the GitHub CLI with GH_TOKEN (contents: write) and GITHUB_REPOSITORY.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const repo = process.env.GITHUB_REPOSITORY;
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();
const api = (path, ...args) => JSON.parse(gh('api', `repos/${repo}/${path}`, ...args) || 'null');

const versionTs = readFileSync('src/app/core/version/version.ts', 'utf8');
const current = versionTs.match(/APP_VERSION = '([^']+)'/)[1];
const releases = [
  ...versionTs.matchAll(/version: '([^']+)', date: '[^']+', prs: \[(\d+), (\d+|null)\]/g),
].map(([, version, from, to]) => ({ version, from: +from, to: to === 'null' ? null : +to }));
const en = readFileSync('src/app/core/i18n/messages/en.ts', 'utf8');
const summary = (version) =>
  en.match(new RegExp(`'${version.replace('.', '\\.')}':\\s*\\n?\\s*['"](.+?)['"],`))?.[1] ?? '';

const existing = new Set(
  gh(
    'release',
    'list',
    '--repo',
    repo,
    '--limit',
    '200',
    '--json',
    'tagName',
    '--jq',
    '.[].tagName',
  ).split('\n'),
);

const pull = (n) => {
  try {
    return api(`pulls/${n}`);
  } catch {
    return null; // an issue number, not a PR
  }
};

const publish = (tag, target, notes, latest) => {
  if (existing.has(tag)) return console.log(`${tag}: already released`);
  gh(
    'release',
    'create',
    tag,
    '--repo',
    repo,
    '--target',
    target,
    '--title',
    tag,
    '--notes',
    notes,
    `--latest=${latest}`,
  );
  console.log(`${tag}: released on ${target.slice(0, 7)}`);
};

for (const r of releases) {
  if (r.to === null) continue;
  const merged = [];
  for (let n = r.from; n <= r.to; n++) {
    const pr = pull(n);
    if (pr?.merged_at) merged.push(pr);
  }
  const last = merged.at(-1);
  const notes = `${summary(r.version)}\n\n${merged.map((pr) => `- #${pr.number} ${pr.title}`).join('\n')}`;
  publish(`v${r.version}.0`, last.merge_commit_sha, notes, false);
}

const open = releases[0];
publish(
  `v${current}`,
  process.env.GITHUB_SHA ?? gh('rev-parse', 'HEAD'),
  `${summary(open.version)}\n\nSee CHANGELOG.md.`,
  true,
);
