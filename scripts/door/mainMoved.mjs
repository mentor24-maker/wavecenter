/**
 * `main-moved --merged <pr> [--dry-run]` (WC-292): after a pull request
 * merges, every other ticket still being worked on hears whether that merge
 * matters to its own branch.
 *
 * WHY. Two tickets built side by side branch from the same `main`. When the
 * first merges, the second used to find out only when review merged `main`
 * in, or when Dane's merge word was refused for a conflict, and then it went
 * round the whole build and review loop again. So after each merge, each
 * ticket in Building, In review or Rework whose recorded pull request is
 * still open gets one note, and the build skill reads it (`get` prints it on
 * its `main:` line) to catch up with `main` before review.
 *
 * The note's first line is the shape `get` reads (scripts/door/read.mjs):
 *
 *   MAIN MOVED: PR #<merged> -> PR #<this ticket's> — <verdict>
 *
 * and the verdict is one of four:
 *
 *   no-overlap   the merge changed none of this branch's files and the two
 *                merge cleanly: nothing to do now
 *   same-files   the merge changed some of the same files, but they still
 *                merge cleanly: merge `main` in and re-run verify before review
 *   conflict     merging `main` into the branch now conflicts (files named)
 *   cannot-tell  a check could not run; treat it as same-files, never as clean
 *
 * How it decides, with git only reading: what the merge commit changed
 * (`git diff --name-only <commit>^ <commit>`, a squash merge has one parent),
 * what the branch changes since it left `main` (`git diff --name-only
 * origin/main...origin/<branch>`), and whether the two merge (`git
 * merge-tree --write-tree`, which merges in memory: no checkout, nothing
 * written to the working folder). merge-tree exits 1 both for a conflict
 * and for a branch it cannot find; only a conflict prints the merged tree's
 * id first, so that id is what tells them apart.
 *
 * Who is told: only the machine's statuses. Dane's two statuses get no note
 * (his inbox is not a log), and each ticket is read again just before its
 * note is posted, so one that moved into his statuses meanwhile is left
 * alone. A ticket already told about this merge, or whose branch already
 * holds it, is not told twice. Every note is read back (CLAUDE.md rule 6);
 * one ticket's failure is listed and the next ticket is still told.
 *
 * Written for WaveCenter: the tracker only through scripts/door/tracker.mjs,
 * GitHub only through `gh`. Nothing here comes from the old copy of
 * Spirality's code.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { statusOf } from './statuses.mjs';
import { recordedPullRequest } from './waiting.mjs';
import { trailOf } from './read.mjs';
import { stamped } from './write.mjs';

export const MAIN_MOVED_COMMANDS = Object.freeze(['main-moved']);
export const MAIN_MOVED_USAGE = '  main-moved --merged <PR number> [--dry-run]';

export const VERDICTS = Object.freeze({
  NO_OVERLAP: 'no-overlap',
  SAME_FILES: 'same-files',
  CONFLICT: 'conflict',
  CANNOT_TELL: 'cannot-tell',
});

/** The statuses that are told: the machine's, each with a branch that may exist. */
export const TOLD_STATUSES = Object.freeze(['building', 'in review', 'rework']);

/** The note's first line, as written and as read back. */
const HEAD = /^MAIN MOVED:\s*PR\s*#(\d+)\s*->\s*PR\s*#(\d+)\s*—\s*(no-overlap|same-files|conflict|cannot-tell)\b/im;

/** The checkout this file lives in: git reads `main` and the branches here. */
export const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** git itself: `{ status, stdout, stderr }`. Reads only. */
export function runGit(args, cwd = REPO_ROOT) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? (r.error ? String(r.error.message) : '') };
}

const nonBlank = (text) => String(text ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
const TREE_ID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const clip = (s, n = 200) => String(s ?? '').trim().slice(0, n);

/** "owner/name" from a GitHub remote address (https or ssh), '' when it is not one. */
export function repoOfRemote(url) {
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(String(url ?? '').trim());
  return m ? `${m[1]}/${m[2]}` : '';
}

/**
 * The verdict from what git said, with no git of its own, so every rule is
 * tested on its own. `mergedFiles` / `branchFiles` are file lists, or null
 * when they could not be read; `tree` is merge-tree's `{ status, stdout,
 * stderr }`. Answers `{ verdict, files, reason }`.
 */
export function judge({ mergedFiles, branchFiles, tree }) {
  const unknown = (reason) => ({ verdict: VERDICTS.CANNOT_TELL, files: [], reason });
  if (!Array.isArray(mergedFiles)) return unknown('the files the merge changed could not be read');
  if (!Array.isArray(branchFiles)) return unknown("the files this branch changes could not be read");
  if (!tree) return unknown('the in-memory merge did not run');
  const said = nonBlank(tree.stdout);
  if (!TREE_ID.test(said[0] ?? '')) return unknown(`the in-memory merge failed (${clip(tree.stderr) || `exit ${tree.status}`})`);
  if (tree.status === 1) return { verdict: VERDICTS.CONFLICT, files: said.slice(1), reason: '' };
  if (tree.status !== 0) return unknown(`the in-memory merge exited ${tree.status}`);
  const merged = new Set(mergedFiles);
  const shared = branchFiles.filter((f) => merged.has(f));
  return shared.length
    ? { verdict: VERDICTS.SAME_FILES, files: shared, reason: '' }
    : { verdict: VERDICTS.NO_OVERLAP, files: [], reason: '' };
}

/** Ask git about one branch (after a fetch). Three reads; a failed read becomes cannot-tell. */
export function checkBranch({ git, base, branch, mergeCommit }) {
  const files = (args) => { const r = git(args); return r.status === 0 ? nonBlank(r.stdout) : null; };
  return judge({
    mergedFiles: files(['diff', '--name-only', `${mergeCommit}^`, mergeCommit]),
    branchFiles: files(['diff', '--name-only', `origin/${base}...origin/${branch}`]),
    tree: git(['merge-tree', '--write-tree', '--name-only', '--no-messages', `origin/${base}`, `origin/${branch}`]),
  });
}

/** Does the branch already hold the merge commit? true / false, or null when git could not say. */
export function branchHolds({ git, branch, mergeCommit }) {
  const r = git(['merge-base', '--is-ancestor', mergeCommit, `origin/${branch}`]);
  if (r.status === 0) return true;
  if (r.status === 1 && !String(r.stderr ?? '').trim()) return false;
  return null;
}

const quoted = (files) => files.map((f) => `\`${f}\``).join(', ');

/** The note, its first line the one `get` reads. `merged` is `{ number, url }`. */
export function mainMovedNote({ merged, prNumber, base, check }) {
  const first = `MAIN MOVED: PR #${merged.number} -> PR #${prNumber} — ${check.verdict}`;
  const what = `\`${base}\` moved under this ticket: PR #${merged.number} (${merged.url}) just merged.`;
  const meaning = {
    [VERDICTS.NO_OVERLAP]: `It changed none of the files PR #${prNumber} changes, and git merges the two cleanly. Nothing to do now.`,
    [VERDICTS.SAME_FILES]: `It changed ${check.files.length} file(s) PR #${prNumber} changes too: ${quoted(check.files)}. Git still merges them cleanly, but the next pass on this ticket merges \`${base}\` in and re-runs \`npm run verify\` before review.`,
    [VERDICTS.CONFLICT]: `Merging \`${base}\` into PR #${prNumber} now conflicts${check.files.length ? ` in ${quoted(check.files)}` : ''}. The next build pass merges \`${base}\` in and resolves it before review; a review pass sends it straight back to Rework.`,
    [VERDICTS.CANNOT_TELL]: `The check could not run (${check.reason}), so nothing is known either way: treat it as same-files and merge \`${base}\` in before review.`,
  }[check.verdict];
  return stamped([first, '', what, meaning, '', '(Automatic — main-moved step.)'].join('\n'));
}

/** The note about merge #`mergedNumber` on PR #`prNumber` in these comments, or null. */
export function noteAbout(comments, mergedNumber, prNumber) {
  for (const c of comments ?? []) {
    const m = HEAD.exec(String(c?.body ?? ''));
    if (m && Number(m[1]) === Number(mergedNumber) && Number(m[2]) === Number(prNumber)) return { id: String(c.id), verdict: m[3] };
  }
  return null;
}

const told = (t) => TOLD_STATUSES.includes(statusOf(t));
const verdictWords = (c) => `${c.verdict}${c.files.length ? ` (${c.files.join(', ')})` : ''}${c.reason ? ` — ${c.reason}` : ''}`;

/**
 * Tell every in-flight ticket that PR #`mergedNumber` moved main. Never
 * throws: the relay runs this after a merge it has already recorded.
 * Answers `{ lines, problems, told }`: one tab-separated line per ticket
 * looked at (`<id> <status> <PR> <what> <name>`), and each failure in plain
 * words.
 */
export async function tellMainMoved({ mergedNumber, tracker, door, gh, git, dryRun = false }) {
  const lines = [];
  const problems = [];
  let count = 0;
  const nobody = (why) => { problems.push(`${why} — no ticket was told`); return { lines, problems, told: count }; };
  const repo = String(door.githubRepo ?? '');
  if (!repo) return nobody('spirality.project.json names no githubRepo');
  if (!door.project) return nobody('spirality.project.json names no projectSlug');

  // The tickets first: with none in flight, nobody needs GitHub or git.
  const list = await tracker.listTickets(door.project, { open: true });
  if (!list.ok || !Array.isArray(list.body?.tickets)) return nobody(`the queue could not be read (${list.problem ?? 'no ticket list came back'})`);
  const inFlight = list.body.tickets.filter(told);
  if (!inFlight.length) return { lines, problems, told: count };

  const view = gh(['pr', 'view', String(mergedNumber), '--repo', repo, '--json', 'number,url,state,baseRefName,mergeCommit']);
  let pr = null;
  try { pr = view.ok ? JSON.parse(view.stdout) : null; } catch { pr = null; }
  if (!pr) return nobody(`PR #${mergedNumber} could not be read (${clip(view.stderr) || 'gh gave no JSON'})`);
  if (String(pr.state ?? '').toUpperCase() !== 'MERGED') return nobody(`PR #${mergedNumber} is ${pr.state || 'in no readable state'}, not merged`);
  const mergeCommit = String(pr.mergeCommit?.oid ?? '');
  const base = String(pr.baseRefName ?? '');
  if (!mergeCommit || !base) return nobody(`GitHub did not name PR #${mergedNumber}'s merge commit and target branch`);
  const merged = { number: Number(pr.number) || Number(mergedNumber), url: String(pr.url ?? '') };

  const here = git(['remote', 'get-url', 'origin']);
  const ours = repoOfRemote(here.status === 0 ? here.stdout : '');
  if (ours.toLowerCase() !== repo.toLowerCase()) return nobody(`this checkout is ${ours || 'not a GitHub repository'}, not ${repo}`);
  const fetched = git(['fetch', '--quiet', '--prune', 'origin']);
  if (fetched.status !== 0) return nobody(`git fetch failed (${clip(fetched.stderr) || `exit ${fetched.status}`})`);
  const listed = gh(['pr', 'list', '--repo', repo, '--state', 'open', '--base', base, '--json', 'number,headRefName', '--limit', '200']);
  let open = null;
  try { open = listed.ok ? new Map(JSON.parse(listed.stdout).map((p) => [Number(p.number), String(p.headRefName)])) : null; } catch { open = null; }
  if (!open) return nobody(`the open pull requests could not be listed (${clip(listed.stderr) || 'gh gave no JSON'})`);

  for (const listedTicket of inFlight) {
    let ticket = listedTicket;
    const line = (prRef, what) => lines.push(`${ticket.id}\t${statusOf(ticket) || '?'}\t${prRef}\t${what}\t${ticket.name ?? ''}`);
    try {
      const read = await tracker.getTicket(listedTicket.id);
      if (!read.ok || !Array.isArray(read.body?.comments)) {
        problems.push(`${listedTicket.id}: could not be read (${read.problem ?? 'no comments came back'}) — not told about PR #${merged.number}`);
        line('-', 'NOT told — the ticket could not be read');
        continue;
      }
      ticket = read.body;
      const trail = trailOf(ticket);
      const own = recordedPullRequest(trail);
      if (!own || `${own.owner}/${own.repo}`.toLowerCase() !== repo.toLowerCase()) { line('-', 'no PR of this repository recorded — nothing to tell'); continue; }
      const prRef = `PR #${own.number}`;
      if (own.number === merged.number) continue;
      const branch = open.get(own.number);
      if (!branch) { line(prRef, `not open against ${base} — nothing to tell`); continue; }
      if (noteAbout(trail, merged.number, own.number)) { line(prRef, `already told about PR #${merged.number}`); continue; }
      if (branchHolds({ git, branch, mergeCommit }) === true) { line(prRef, `already contains PR #${merged.number} — nothing to tell`); continue; }
      const check = checkBranch({ git, base, branch, mergeCommit });
      if (dryRun) { line(prRef, `would tell: ${verdictWords(check)}`); continue; }

      // Read again right before the note: it may have moved into Dane's statuses.
      const now = await tracker.getTicket(ticket.id);
      if (!now.ok) {
        problems.push(`${ticket.id}: could not be re-read before the note (${now.problem}) — not told about PR #${merged.number}`);
        line(prRef, 'NOT told — the ticket could not be re-read');
        continue;
      }
      if (!told(now.body)) { line(prRef, `moved to ${statusOf(now.body) || '?'} since the list was read — not told`); continue; }

      const wrote = await tracker.postComment(ticket.id, mainMovedNote({ merged, prNumber: own.number, base, check }));
      if (!wrote.ok) {
        problems.push(`${ticket.id}: the ${check.verdict} note about PR #${merged.number} FAILED to post (${wrote.problem})`);
        line(prRef, 'NOT told — the note failed to post');
        continue;
      }
      const id = String(wrote.body?.id ?? '');
      const back = await tracker.getTicket(ticket.id);
      const stored = back.ok ? (back.body?.comments ?? []).filter((c) => String(c?.id) === id) : [];
      const reads = noteAbout(stored, merged.number, own.number);
      if (!id || !reads || reads.verdict !== check.verdict) {
        problems.push(`${ticket.id}: the ${check.verdict} note about PR #${merged.number} was posted (id ${id || 'none'}) but does not read back${back.ok ? '' : ` (${back.problem})`}`);
        line(prRef, 'NOT told — the note did not read back');
        continue;
      }
      count += 1;
      line(prRef, `told: ${verdictWords(check)}`);
    } catch (e) {
      problems.push(`${listedTicket.id}: ${e?.message ?? e} — not told about PR #${merged.number}`);
      line('-', 'NOT told — the step stopped on this ticket');
    }
  }
  return { lines, problems, told: count };
}

/**
 * The command: the lines on `out`, each failure as `FAILED: ...` on `err`,
 * then one summary line. Exit 0 every in-flight ticket handled, 1 something
 * could not be read or a note did not stick.
 */
export async function runMainMoved({ mergedNumber, dryRun, tracker, door, gh, git, out, err }) {
  const { lines, problems, told: count } = await tellMainMoved({ mergedNumber, tracker, door, gh, git, dryRun });
  for (const l of lines) out(l);
  if (!lines.length && !problems.length) err('No ticket in Building, In review or Rework with an open PR — nobody to tell.');
  for (const p of problems) err(`FAILED: ${p}`);
  err(`main-moved: PR #${mergedNumber}, ${dryRun ? 'DRY RUN, nothing written' : `${count} ticket(s) told`}.`);
  return problems.length ? 1 : 0;
}
