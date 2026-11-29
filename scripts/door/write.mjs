/**
 * The plain writes on WaveCenter's own door (WC-281): `comment`, `describe`
 * and `tag`. Each is one write and then a read-back of the ticket; none
 * moves a ticket between statuses. They come after the reads (WC-279) and
 * the queue (WC-280) in moving WaveCenter off the old copy of Spirality's
 * code (WC-278's plan).
 *
 * Written for WaveCenter, talking to the tracker only through its API
 * (scripts/door/tracker.mjs). The options, the lines printed and the exit
 * codes are the ones today's `npm run clickup -- <command>` uses, so the
 * later switch of the skills is a change of one word:
 *
 *   comment  --task WC-<n> --body-file <f|->
 *       `Comment <n> added to task WC-<n> (<c> characters, verified by reading it back).`
 *   describe --task WC-<n> --body-file <f|->     REPLACES the description
 *       `Task WC-<n>: description replaced (<c> characters, read back).`
 *   tag      --task WC-<n> --add <name> | --remove <name>
 *       `Task WC-<n>: tags now [a, b].`
 *
 * Exit codes: 0 written and read back; 1 the tracker refused the write, or
 * the read-back does not show it (CLAUDE.md rule 6: a save that fails must
 * say so); 2 usage, including an empty body or a GitHub link that names a
 * branch (nothing is asked of the tracker).
 *
 * Every comment ends with the `[machine]` line, as every loop comment does,
 * so the readers that ask "did Dane speak last?" (read.mjs, queue.mjs) never
 * take a loop's note for his word.
 */
import { isMachineNote } from './read.mjs';

export const WRITE_COMMANDS = Object.freeze(['comment', 'describe', 'tag']);

export const WRITE_USAGE = `  comment --task WC-<n> --body-file <f|->
  describe --task WC-<n> --body-file <f|->      REPLACE the description (the left column)
  tag --task WC-<n> --add <name> | --remove <name>`;

/** The line a loop's comment ends with: a machine's note, never Dane's word. */
export const MACHINE_LINE = "[machine] posted by a loop through WaveCenter's own door — not Dane's word";

/** The comment as posted: the caller's text, then the machine line (once). */
export function stamped(text) {
  const s = String(text ?? '').replace(/\s+$/, '');
  return isMachineNote(s) ? s : `${s}\n\n${MACHINE_LINE}`;
}

/**
 * GitHub file links, outside fenced code blocks, that name a branch rather
 * than `main` or a commit (7 to 40 hex characters). The merge deletes the
 * branch, so such a link breaks the moment Dane merges; today's door refuses
 * them for that reason, and so does this one.
 */
export function branchLinks(text) {
  const found = [];
  let fenced = false;
  for (const line of String(text ?? '').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    for (const m of line.matchAll(/https:\/\/github\.com\/[^\s/]+\/[^\s/]+\/(?:blob|tree)\/([^\s/)\]>"'`<]+)[^\s)\]>"'`<]*/g)) {
      const ref = m[1];
      if (ref === 'main' || /^[0-9a-f]{7,40}$/i.test(ref)) continue;
      found.push(m[0]);
    }
  }
  return found;
}

/**
 * Check a body before anything is sent: `{ problem }` (exit 2) or `{}`.
 * `nothing` is the closing words, "Nothing was posted." or "Nothing was written.".
 */
export function checkBody(cmd, body, nothing) {
  if (!String(body ?? '').trim()) {
    return { problem: cmd === 'describe' ? 'Refusing to replace the description with an empty body.' : `Refusing to post an empty comment. ${nothing}` };
  }
  const links = branchLinks(body);
  if (links.length) {
    return { problem: `The body links ${links.length === 1 ? 'a GitHub file' : 'GitHub files'} by branch, which breaks once the branch is merged and deleted: ${links.join(', ')}. Link the commit (or main) instead. ${nothing}` };
  }
  return {};
}

const same = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
const sameTag = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/**
 * Run one write for ticket `id`. Usage mistakes (exit 2) are caught before
 * this runs, in commands.mjs; `body` has already passed checkBody.
 */
export async function runWriteCommand(cmd, { id, body, add, remove, tracker, out, err }) {
  if (cmd === 'comment') return postComment({ id, body, tracker, out, err });
  if (cmd === 'describe') return replaceDescription({ id, body, tracker, out, err });
  return changeTag({ id, add, remove, tracker, out, err });
}

async function postComment({ id, body, tracker, out, err }) {
  const text = stamped(body);
  const posted = await tracker.postComment(id, text);
  if (!posted.ok) { err(`NOT posted: the comment on ${id}: ${posted.problem}`); return 1; }
  const commentId = posted.body?.id;
  if (commentId == null) { err(`The comment on ${id} was sent, but the tracker answered without its id, so it is not known to have saved.`); return 1; }
  const read = await tracker.getTicket(id);
  if (!read.ok) { err(`Comment ${commentId} was posted on ${id} but could not be read back, so it is not known to have saved: ${read.problem}`); return 1; }
  const stored = (read.body?.comments ?? []).find((c) => String(c?.id) === String(commentId));
  if (!stored) { err(`Comment did NOT land intact: comment ${commentId} is not on ${id} when it is read back.`); return 1; }
  if (!same(stored.body, text)) {
    err(`Comment did NOT land intact: comment ${commentId} on ${id} reads back as ${String(stored.body ?? '').trim().length} characters, not the ${text.trim().length} sent.`);
    return 1;
  }
  out(`Comment ${commentId} added to task ${id} (${String(stored.body).length} characters, verified by reading it back).`);
  return 0;
}

async function replaceDescription({ id, body, tracker, out, err }) {
  const wrote = await tracker.changeTicket(id, { description: body });
  if (!wrote.ok) { err(`NOT saved: ${id}'s description: ${wrote.problem}`); return 1; }
  const read = await tracker.getTicket(id);
  if (!read.ok) { err(`${id}'s description was written but could not be read back, so it is not known to have saved: ${read.problem}`); return 1; }
  const now = String(read.body?.description ?? '');
  if (!now.trim()) { err('The description came back EMPTY after the write.'); return 1; }
  if (!same(now, body)) {
    err(`NOT saved: ${id}'s description reads back as ${now.trim().length} characters, not the ${String(body).trim().length} written.`);
    return 1;
  }
  out(`Task ${id}: description replaced (${now.length} characters, read back).`);
  return 0;
}

/**
 * Add or drop one tag. The tracker keeps tags as one list, so the new list
 * is written guarded on the version just read (`ifVersion`): a tag someone
 * else wrote in between is never overwritten. Any write in between (a
 * comment, a status move) changes that version, so a refused write is read
 * again and tried once more before it is reported.
 */
async function changeTag({ id, add, remove, tracker, out, err }) {
  const name = add ?? remove;
  let wrote;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const read = await tracker.getTicket(id);
    if (!read.ok) { err(`could not read ${id}: ${read.problem}`); return 1; }
    const tags = Array.isArray(read.body?.tags) ? read.body.tags : [];
    const next = add != null
      ? (tags.some((t) => sameTag(t, name)) ? tags : [...tags, name])
      : tags.filter((t) => !sameTag(t, name));
    wrote = await tracker.changeTicket(id, { tags: next, ifVersion: read.body?.version });
    if (wrote.status !== 409) break;
  }
  if (!wrote.ok) {
    const why = wrote.status === 409 ? 'the ticket changed under this write twice running, so nothing was written' : wrote.problem;
    err(`NOT saved: ${add != null ? 'adding' : 'removing'} tag "${name}" on ${id}: ${why}`);
    return 1;
  }
  const back = await tracker.getTicket(id);
  if (!back.ok) { err(`${id}'s tags were written but could not be read back, so it is not known to have saved: ${back.problem}`); return 1; }
  const tags = Array.isArray(back.body?.tags) ? back.body.tags : [];
  const has = tags.some((t) => sameTag(t, name));
  if (add != null && !has) { err(`Tag "${add}" did NOT stick.`); return 1; }
  if (remove != null && has) { err(`Tag "${remove}" is still on the task.`); return 1; }
  out(`Task ${id}: tags now [${tags.join(', ')}].`);
  return 0;
}
