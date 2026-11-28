/**
 * The one-time backfill of Dane's own tasks' points (WC-266).
 *
 * Dane, 2026-11-28, on "Apply task scoring algorithm to Dane's scores": "Apply
 * the task scoring algorithm to all of my tasks and set my points
 * accordingly. In a way, this is me, as the founder, saying that I shouldn't
 * set my own values on the original tasks. I'll leave it to AI to set the
 * value of my tasks algorithmically." Asked whether his own owner's score
 * should still count, he answered "A": AI only. So on each of his tasks:
 *
 * - his owner's score is cleared (it is left out of the final score from now
 *   on, unless he types a new one on an open task himself);
 * - the task's points become the final score without it
 *   (core/taskScore.ts `finalScore`): the AI score, averaged with other
 *   members' points votes when there are any;
 * - this holds for done tasks too, whose points are otherwise locked. Only
 *   the backfill's own SQL function, callable with the service key alone,
 *   may do it (supabase/migrations/20261128180000_ai_rating_backfill.sql).
 *
 * A task with no up-to-date AI rating is left as it is, so no task loses its
 * owner's score before it has a current AI score to stand on. The caller
 * passes only up-to-date scores (newest rating matching the task as it
 * stands and today's instructions, `rateTasks`'s `upToDateIds`); a task whose
 * re-rating failed this run, or was not reached, keeps its points and score.
 *
 * The database does the write (`ai_rating_backfill_points`); this module is
 * the same rule in plain code, so the tests prove it and a dry run can say
 * what the write would do.
 */
import type { Task } from './tasks.ts';
import type { Vote } from './votes.ts';
import { finalScore, othersScore } from './taskScore.ts';

/** The tool name the backfill's ratings and point changes carry, so each change can be traced. */
export const AI_RATING_BACKFILL_TOOL = 'ai-rating-backfill';

/** What one of the owner's tasks is worth under Dane's "A": the AI score, averaged with other members' votes. */
export function aiOnlyPoints(ownerId: string, ai: number, votes: readonly Pick<Vote, 'memberId' | 'points'>[]): number {
  return finalScore({ ai, owner: null, others: othersScore(ownerId, votes).score });
}

/** One task's line in the backfill's plan or report. */
export interface BackfillChange {
  taskId: string;
  title: string;
  status: Task['status'];
  /** The task's points before, and after. */
  before: number;
  after: number;
  /** The owner's score the task had, now cleared (null when it had none). */
  ownerPointsBefore: number | null;
}

export interface BackfillPlan {
  /** Tasks whose points or owner's score the backfill changes. */
  changes: BackfillChange[];
  /** Tasks already set by the rule: a second run lands here. */
  alreadySet: number;
  /** Tasks with no up-to-date AI score, left as they are. */
  unrated: number;
  /** The owner's total points over all tasks, open ones included, before and after. */
  totalBefore: number;
  totalAfter: number;
  /** The owner's points over finished tasks only, before and after: the number Game > My Points shows (core/score.ts). */
  finishedBefore: number;
  finishedAfter: number;
}

/**
 * What the backfill does to `ownerId`'s tasks, given each task's newest AI
 * score (by task id) and every vote on it (by task id). Other members' tasks
 * are never in the plan.
 */
export function backfillPlan(
  tasks: readonly Pick<Task, 'id' | 'title' | 'status' | 'ownerId' | 'points' | 'ownerPoints'>[],
  ownerId: string,
  aiScores: ReadonlyMap<string, number>,
  votes: ReadonlyMap<string, readonly Pick<Vote, 'memberId' | 'points'>[]>,
): BackfillPlan {
  const plan: BackfillPlan = { changes: [], alreadySet: 0, unrated: 0, totalBefore: 0, totalAfter: 0, finishedBefore: 0, finishedAfter: 0 };
  for (const t of tasks) {
    if (t.ownerId !== ownerId) continue;
    const ai = aiScores.get(t.id);
    const after = ai === undefined ? t.points : aiOnlyPoints(ownerId, ai, votes.get(t.id) ?? []);
    plan.totalBefore += t.points;
    plan.totalAfter += after;
    if (t.status === 'done') {
      plan.finishedBefore += t.points;
      plan.finishedAfter += after;
    }
    if (ai === undefined) {
      plan.unrated += 1;
      continue;
    }
    if (after === t.points && t.ownerPoints === null) {
      plan.alreadySet += 1;
      continue;
    }
    plan.changes.push({ taskId: t.id, title: t.title, status: t.status, before: t.points, after, ownerPointsBefore: t.ownerPoints });
  }
  return plan;
}

/** The report's closing line, in plain words. `owner` names whose tasks they are ("Dane's", or a member id on a test run). */
export function backfillSummary(
  p: { rated: number; changed: number; owner: string; finishedBefore: number; finishedAfter: number; totalBefore: number; totalAfter: number },
  dryRun = false,
): string {
  const verb = dryRun ? 'would change' : 'changed';
  return (
    `${p.rated} task(s) rated by the AI this run; ${verb} the points of ${p.changed} task(s). ` +
    `${p.owner} finished-task total (what Game > My Points shows) ${p.finishedBefore} -> ${p.finishedAfter} points; ` +
    `all tasks, open ones included, ${p.totalBefore} -> ${p.totalAfter} points.`
  );
}
