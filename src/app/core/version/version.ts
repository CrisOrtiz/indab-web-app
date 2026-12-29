/**
 * The app's version, shown in the footer and on the "What's new" page (/changelog).
 *
 * Milestones (Cris, 2026-12-10): v0.x were the build-up phases before anyone used the site;
 * v1.0 is the first generation of real students (evaluations by the clock, PR #63, 2026-11-03).
 * A new milestone bumps the minor version (1.6.0); every other merged PR bumps the patch (1.5.1).
 * Change it only with `npm run version:bump` (see `scripts/bump-version.mjs`), which keeps
 * `package.json`, this file and `CHANGELOG.md` in step. Each milestone's summary is translated
 * in `messages/*.ts` under `changelog.items`, keyed by its minor version.
 */
export const APP_VERSION = '1.6.12';

export interface Release {
  /** Minor version, the key of its summary in `changelog.items`. */
  readonly version: string;
  /** Date of the milestone's first merged PR (YYYY-MM-DD). */
  readonly date: string;
  /** First and last pull request of the milestone; `null` while it is still open. */
  readonly prs: readonly [number, number | null];
}

/** Milestones, newest first. The first one is the current minor version. */
export const RELEASES: readonly Release[] = [
  { version: '1.6', date: '2026-12-29', prs: [261, null] },
  { version: '1.5', date: '2026-12-09', prs: [109, 260] },
  { version: '1.4', date: '2026-12-07', prs: [90, 108] },
  { version: '1.3', date: '2026-12-05', prs: [85, 89] },
  { version: '1.2', date: '2026-11-11', prs: [74, 84] },
  { version: '1.1', date: '2026-11-06', prs: [66, 73] },
  { version: '1.0', date: '2026-11-03', prs: [63, 65] },
  { version: '0.5', date: '2026-10-30', prs: [52, 62] },
  { version: '0.4', date: '2026-10-26', prs: [35, 51] },
  { version: '0.3', date: '2026-10-24', prs: [18, 34] },
  { version: '0.2', date: '2026-10-23', prs: [8, 17] },
  { version: '0.1', date: '2026-10-22', prs: [1, 7] },
];
