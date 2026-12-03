/**
 * WaveCenter's own health check (WC-295, part of WC-278): `npm run doctor`
 * and the door's `repo-check`, written for WaveCenter. Until WC-295 both ran
 * from the old copy of Spirality's code (the loop folder); nothing here
 * imports from it or copies it (Dane on WC-269, 2026-11-28).
 *
 * `npm run doctor` (scripts/doctor.mjs) asks two questions:
 *
 *   1. Is every key WaveCenter expects in Doppler? Names only, never values:
 *      the website's and scripts' keys in `dev` and `prd`, and each lane's
 *      tracker sign-in in the lanes' config (scripts/lib/expectedSecrets.mjs).
 *   2. Does the tracker project's GitHub repository agree with `githubRepo`
 *      in spirality.project.json, the repository the loops open pull
 *      requests in? It asks the door's `repo-check`, which reads the
 *      project through the tracker's API under Doppler, so the doctor
 *      itself never holds a token.
 *
 * Exit codes: 0 every check passed, 1 something is missing, different or
 * could not be checked. A check that could not run is a failure, never a pass.
 * `repo-check` writes nothing.
 */
import { doctorReport, expectedFor, formatReport } from '../lib/expectedSecrets.mjs';

export const DOCTOR_COMMANDS = Object.freeze(['repo-check']);
export const DOCTOR_USAGE = "  repo-check                                           read-only: does the tracker project's GitHub repository agree with githubRepo? exit 1 if not";

/**
 * A GitHub repository as `owner/name`, lower case (GitHub ignores case),
 * however it was written: `owner/name`, its web address, or a git remote
 * (`git@github.com:owner/name.git`, `ssh://git@github.com/owner/name`).
 */
export function repoName(value) {
  let s = String(value ?? '').trim();
  s = s.replace(/^git@github\.com:/i, '');
  s = s.replace(/^[a-z+]+:\/\/([^/@]*@)?github\.com\//i, '');
  while (s.endsWith('/')) s = s.slice(0, -1);
  if (/\.git$/i.test(s)) s = s.slice(0, -4);
  while (s.endsWith('/')) s = s.slice(0, -1);
  return s.toLowerCase();
}

/**
 * The tracker's record against the settings. An empty record is reported
 * with where to fill it in, and passes; a different one fails, naming both.
 * Answers `{ ok, line }`.
 */
export function repoVerdict({ configRepo, trackerRepo, slug, editUrl }) {
  const recorded = trackerRepo == null ? '' : String(trackerRepo).trim();
  if (!recorded) {
    return { ok: true, line: `repository: the tracker project "${slug}" has no GitHub repository recorded; the loops use githubRepo ${configRepo}. Fill it in on ${editUrl}.` };
  }
  if (repoName(recorded) === repoName(configRepo)) {
    return { ok: true, line: `repository: the tracker project "${slug}" and githubRepo agree: ${configRepo}.` };
  }
  return {
    ok: false,
    line: `repository: DIFFERENT. The tracker project "${slug}" records ${recorded}, but githubRepo in spirality.project.json is ${configRepo}, which is where the loops open pull requests. Correct whichever is wrong (the field on ${editUrl}).`,
  };
}

/** The project's Edit form on the tracker page Dane opens. */
export function projectEditUrl(pageUrl, slug) {
  return `${String(pageUrl).replace(/\/+$/, '')}/projects/${encodeURIComponent(slug)}/edit`;
}

/**
 * `repo-check`: read the tracker project, compare its repository with the
 * settings'. Read-only. Exit 0 same or empty, 1 different or could not tell.
 */
export async function runRepoCheck({ tracker, door, out, err }) {
  if (!door.project) { err('repo-check: spirality.project.json names no projectSlug, so there is no tracker project to read.'); return 1; }
  const read = await tracker.getProject(door.project);
  const requests = tracker.requestCount?.() ?? 0;
  const tail = () => { if (requests) err(`  tracker: ${requests} request(s) this run`); };
  if (!read.ok) {
    err(`repo-check: could not read the tracker project "${door.project}": ${read.problem}`);
    tail();
    return 1;
  }
  if (!Object.hasOwn(read.body, 'repo')) {
    err(`repo-check: the tracker's answer for project "${door.project}" has no repo field at all, so this check cannot tell. Is the tracker older than SP-80?`);
    tail();
    return 1;
  }
  const { ok, line } = repoVerdict({
    configRepo: door.githubRepo, trackerRepo: read.body.repo, slug: door.project, editUrl: projectEditUrl(door.pageUrl, door.project),
  });
  out(line);
  tail();
  return ok ? 0 : 1;
}

/**
 * The whole doctor. `settings` is spirality.project.json as config.mjs
 * reads it. `namesIn(project, config)` answers `{ names: Set }` or
 * `{ error }`; `repoCheck()` runs the door's `repo-check` (its lines go
 * straight through) and answers `{ code }` or `{ error }`. Answers the exit
 * code.
 */
export async function runDoctor({ settings, configs = ['dev', 'prd'], namesIn, repoCheck, out = console.log, err = console.error }) {
  const project = settings.dopplerProject;
  const expected = expectedFor(settings);
  const present = {};
  const problems = [];
  for (const config of configs) {
    const { names, error } = await namesIn(project, config);
    present[config] = names || null;
    if (error || !names) problems.push(`${config}: ${error || 'Doppler gave no names'}`);
  }
  const report = doctorReport(present, expected, configs);
  out(`Doppler project ${project}, config ${configs.join(', ')} (names only, never values)`);
  out('');
  out(formatReport(report, configs));
  for (const p of problems) { err(''); err(`Could not read config ${p}`); }
  out('');
  out(report.ok
    ? 'doctor: every expected key is in Doppler.'
    : 'doctor: something is MISSING or unreadable. Add keys only through the Doppler dashboard.');

  out('');
  const repo = await repoCheck();
  const repoOk = !repo.error && repo.code === 0;
  if (repo.error) err(`doctor: could not run the repository check (${repo.error}).`);
  else if (!repoOk) out('doctor: the repository check FAILED (above).');
  return report.ok && repoOk ? 0 : 1;
}
