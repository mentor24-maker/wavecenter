/**
 * The tasks being worked on right now (WC-307): the list in Home's
 * "Currently working tasks" box, and the website manager's module of the same
 * name that shows it on a page. Both read it through one shared function
 * (app/lib/taskReads.ts readCurrentlyWorking), so they can never disagree:
 * every task with status `doing`, in the task list's own order (`position`,
 * then oldest first).
 *
 * Who sees it on a website page follows the Leaderboard module's rule
 * (WC-237), as the Recently completed tasks module does (WC-265): website
 * pages are open to anyone, so a visitor who is not signed in sees no task
 * titles, only a note to sign in; a sign-in check that failed says so
 * instead of asking them to sign in.
 */
import { leaderboardTopAccess, type LeaderboardVisitor } from './leaderboard.ts';

/** One task being worked on, as the list shows it. */
export interface WorkingTask {
  id: string;
  title: string;
}

/** A database row as a WorkingTask; anything unreadable becomes null and is left out. */
export function workingTaskFromRow(row: unknown): WorkingTask | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id === '') return null;
  return { id: r.id, title: typeof r.title === 'string' ? r.title : '' };
}

/**
 * What the Currently working tasks module on a website page has to draw,
 * read on the server when the page is drawn:
 * - `signed-out`: the visitor is not signed in, so it shows only a note to
 *   sign in, no task titles;
 * - `rows`: every task being worked on, maybe none;
 * - `failed`: they could not be read, in plain words.
 */
export type CurrentlyWorking =
  | { kind: 'signed-out' }
  | { kind: 'rows'; rows: WorkingTask[] }
  | { kind: 'failed'; problem: string };

/**
 * Whether the module may read the tasks for this visitor, and if not, why,
 * decided before any read. The same rule as the Leaderboard and Recently
 * completed tasks modules (leaderboardTopAccess), so they never treat a
 * visitor differently: no database settings, then a failed sign-in check
 * (never told to sign in), then signed out (nothing read), then `read`.
 */
export function currentlyWorkingAccess(
  visitor: LeaderboardVisitor,
  hasDatabase: boolean,
): 'check-failed' | 'signed-out' | 'no-database' | 'read' {
  return leaderboardTopAccess(visitor, hasDatabase);
}
