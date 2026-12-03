/**
 * The reads the task pages share: attached files with links to them, and
 * Discussion comments. Both act through the signed-in member's own session,
 * so row-level security decides what comes back. Pass a task id to read only
 * that task's; leave it out to read every one the member may see.
 *
 * Also each task's scoring breakdown for a list of tasks (WC-300), the
 * most recently completed tasks (WC-265) and the tasks being worked on
 * (WC-307): the one read behind each of Home's "Recently completed tasks" and
 * "Currently working tasks" boxes and the website manager's module of the
 * same name, so the two can never disagree.
 */
import type { TaskComment } from "../../core/comments.ts";
import {
  currentlyWorkingAccess, workingTaskFromRow, type CurrentlyWorking, type WorkingTask,
} from "../../core/currentlyWorking.ts";
import { isImage } from "../../core/files.ts";
import {
  completedTaskFromRow, RECENTLY_COMPLETED, recentlyCompletedAccess, type CompletedTask, type RecentlyCompleted,
} from "../../core/recentlyCompleted.ts";
import type { LeaderboardVisitor } from "../../core/leaderboard.ts";
import type { Task } from "../../core/tasks.ts";
import { scoreBreakdowns, type ScoreBreakdown, type TaskAiRatingRow } from "../tasks/scoreView.ts";
import type { ListFile } from "../tasks/TaskList";
import { SIGN_IN_CHECK_FAILED, type supabaseForRequest } from "./supabase";
import { commentFromRow } from "./taskCommentStore";
import { TASK_FILES_BUCKET } from "./taskFileStore";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

/** How long a link to view or download an attached file works: one hour. */
const FILE_LINK_SECONDS = 60 * 60;

/**
 * Attached files, with a short-lived signed link to each: the bucket is
 * private, so a link is the only way in, and it stops working after an hour.
 * Pictures get a link that opens them; other files a link that downloads.
 * A Discussion comment's files come too (row-level security returns only
 * those of comments the member can see); the list puts them in the thread.
 */
export async function loadFiles(supabase: Client, taskId?: string): Promise<{ files: ListFile[]; error: string | null }> {
  let query = supabase.from("task_files").select("id, task_id, comment_id, path, name, content_type");
  if (taskId) query = query.eq("task_id", taskId);
  const { data: rows, error } = await query.order("created_at");
  if (error) return { files: [], error: error.message };
  if (!rows?.length) return { files: [], error: null };
  const bucket = supabase.storage.from(TASK_FILES_BUCKET);
  const images = rows.filter((r) => isImage(r.content_type));
  const others = rows.filter((r) => !isImage(r.content_type));
  const [shown, downloads] = await Promise.all([
    images.length ? bucket.createSignedUrls(images.map((r) => r.path), FILE_LINK_SECONDS) : { data: [], error: null },
    others.length ? bucket.createSignedUrls(others.map((r) => r.path), FILE_LINK_SECONDS, { download: true }) : { data: [], error: null },
  ]);
  const linkError = shown.error ?? downloads.error;
  if (linkError) return { files: [], error: linkError.message };
  const links = new Map([...(shown.data ?? []), ...(downloads.data ?? [])].map((l) => [l.path, l.signedUrl]));
  return {
    files: rows.map((r) => ({
      id: r.id,
      taskId: r.task_id,
      commentId: r.comment_id,
      name: r.name,
      image: isImage(r.content_type),
      url: links.get(r.path) ?? null,
    })),
    error: null,
  };
}

/** Discussion comments, oldest first: every member's, since every member may read every comment (WC-172). */
export async function loadComments(supabase: Client, taskId?: string): Promise<{ comments: TaskComment[]; error: string | null }> {
  let query = supabase.from("task_comments").select();
  if (taskId) query = query.eq("task_id", taskId);
  const { data, error } = await query.order("created_at");
  if (error) return { comments: [], error: error.message };
  return { comments: (data ?? []).map(commentFromRow), error: null };
}

/**
 * The most recently completed tasks the member may see, newest first: status
 * `done`, ordered by `completed_at` (a task never stamped goes last), at most
 * RECENTLY_COMPLETED. Through the member's own session, so row-level security
 * decides what comes back. A failed read throws the database's own words; it
 * never becomes an empty list.
 */
export async function readRecentlyCompleted(supabase: Client): Promise<CompletedTask[]> {
  const { data, error } = await supabase.from("tasks").select("id, title, completed_at").eq("status", "done")
    .order("completed_at", { ascending: false, nullsFirst: false }).limit(RECENTLY_COMPLETED);
  if (error) throw new Error(error.message);
  return (data ?? []).map(completedTaskFromRow).filter((t): t is CompletedTask => t !== null);
}

/**
 * What a website page's Recently completed tasks module draws (WC-265), read
 * on the server with the visitor's own session (never the service key, rule
 * 3). A visitor who is not signed in gets `signed-out`, and nothing is read:
 * the module shows them no task titles. A sign-in check that errored is
 * `failed` with SIGN_IN_CHECK_FAILED, never "Sign in" to someone who may be
 * signed in (core recentlyCompletedAccess). A failed read is `failed` in plain
 * words, never an empty list (rule 7); the database's own words stay in the
 * server's log.
 */
export async function readRecentlyCompletedModule(supabase: Client | null, visitor: LeaderboardVisitor): Promise<RecentlyCompleted> {
  const access = recentlyCompletedAccess(visitor, Boolean(supabase));
  if (access === "no-database") return { kind: "failed", problem: "This copy of WaveCenter has no database settings, so there are no tasks to show." };
  if (access === "check-failed") return { kind: "failed", problem: SIGN_IN_CHECK_FAILED };
  if (access === "signed-out" || !supabase) return { kind: "signed-out" };
  try {
    return { kind: "rows", rows: await readRecentlyCompleted(supabase) };
  } catch (err) {
    console.error("The recently completed tasks module could not read the tasks:", err);
    return { kind: "failed", problem: "The recently completed tasks could not be loaded just now. Try reloading in a minute." };
  }
}

/**
 * Every task being worked on that the member may see: status `doing`, in the
 * task list's own order (`position`, then oldest first). Through the member's
 * own session, so row-level security decides what comes back. A failed read
 * throws the database's own words; it never becomes an empty list.
 */
export async function readCurrentlyWorking(supabase: Client): Promise<WorkingTask[]> {
  const { data, error } = await supabase.from("tasks").select("id, title").eq("status", "doing")
    .order("position").order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []).map(workingTaskFromRow).filter((t): t is WorkingTask => t !== null);
}

/**
 * What a website page's Currently working tasks module draws (WC-307), read
 * on the server with the visitor's own session (never the service key, rule
 * 3), by the same rule as the Recently completed tasks module: a visitor who
 * is not signed in gets `signed-out` and nothing is read; a sign-in check
 * that errored is `failed` with SIGN_IN_CHECK_FAILED; a failed read is
 * `failed` in plain words, never an empty list (rule 7), with the database's
 * own words in the server's log.
 */
export async function readCurrentlyWorkingModule(supabase: Client | null, visitor: LeaderboardVisitor): Promise<CurrentlyWorking> {
  const access = currentlyWorkingAccess(visitor, Boolean(supabase));
  if (access === "no-database") return { kind: "failed", problem: "This copy of WaveCenter has no database settings, so there are no tasks to show." };
  if (access === "check-failed") return { kind: "failed", problem: SIGN_IN_CHECK_FAILED };
  if (access === "signed-out" || !supabase) return { kind: "signed-out" };
  try {
    return { kind: "rows", rows: await readCurrentlyWorking(supabase) };
  } catch (err) {
    console.error("The currently working tasks module could not read the tasks:", err);
    return { kind: "failed", problem: "The tasks being worked on could not be loaded just now. Try reloading in a minute." };
  }
}

/** How many task ids go in one `in(...)` read, so a long list never makes an over-long request. */
const IDS_PER_READ = 100;

/**
 * "How this task is scored" for many tasks at once (My Points' finished
 * tasks, WC-300): every rating pass and every vote for them, one read per
 * table per hundred tasks, turned into each task's breakdown by
 * `scoreBreakdowns` (core's numbers, the task page's own). A failed read
 * gives the error and no breakdowns, so a page says so instead of showing zeros.
 */
export async function readScoreBreakdowns(
  supabase: Client,
  tasks: readonly Task[],
): Promise<{ breakdowns: Map<string, ScoreBreakdown>; error: string | null }> {
  const ids = tasks.map((t) => t.id);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_READ) chunks.push(ids.slice(i, i + IDS_PER_READ));
  const reads = await Promise.all(
    chunks.map((chunk) => Promise.all([
      supabase.from("ai_task_ratings")
        .select("task_id, seq, scope, difficulty, relevance, demand, ai_score, instruction_version, created_at, ai_task_model_ratings(model, scope, difficulty, relevance, demand, scope_reason, difficulty_reason, relevance_reason, demand_reason)")
        .in("task_id", chunk),
      supabase.from("task_votes").select("task_id, member_id, points").in("task_id", chunk),
    ])),
  );
  const ratings: TaskAiRatingRow[] = [];
  const votes: { task_id: string; member_id: string; points: number | null }[] = [];
  for (const [r, v] of reads) {
    const error = r.error?.message ?? v.error?.message;
    if (error) return { breakdowns: new Map(), error };
    ratings.push(...((r.data ?? []) as unknown as TaskAiRatingRow[]));
    votes.push(...(v.data ?? []));
  }
  return { breakdowns: scoreBreakdowns(tasks, ratings, votes), error: null };
}
