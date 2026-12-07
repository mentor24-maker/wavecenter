/**
 * The app's `TeamThreadStore` (core/teamThreads.ts): how core reaches the
 * `team_threads` and `team_posts` tables (WC-327) from a page or server
 * action. It acts through the signed-in member's own session, so row-level
 * security decides what it may read, add, change and delete. It follows
 * app/lib/projectThreadStore.ts: it only translates names and turns a failed
 * database call into a thrown error, and a change or delete that row-level
 * security quietly skipped comes back as zero rows, which core treats as a
 * refusal, never as done (engineering rule 6).
 */
import { CoreError } from "../../core/tool.ts";
import { summarizeThreads, type ThreadSummary } from "../../core/projectThreads.ts";
import type { TeamPost, TeamThread, TeamThreadStore } from "../../core/teamThreads.ts";
import type { supabaseForRequest } from "./supabase";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

const THREAD_COLUMNS = "id, team_id, title, created_by, tool, created_at, updated_at";
const POST_COLUMNS = "id, thread_id, body, created_by, tool, opening, created_at, updated_at";

function threadFromRow(row: any): TeamThread {
  return { id: row.id, teamId: row.team_id, title: row.title, createdBy: row.created_by ?? null, tool: row.tool, createdAt: row.created_at, updatedAt: row.updated_at };
}

function postFromRow(row: any): TeamPost {
  return {
    id: row.id,
    threadId: row.thread_id,
    body: row.body,
    createdBy: row.created_by ?? null,
    tool: row.tool,
    opening: Boolean(row.opening),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function failed(what: string, error: { message: string }): never {
  throw new Error(`The database refused to ${what}: ${error.message?.trim() || "it gave no reason"}`);
}

/** How many threads a team has. A failed read throws, so the pod never says "none" when it could not tell. */
export async function countTeamThreads(supabase: Client, teamId: string): Promise<number> {
  const { count, error } = await supabase.from("team_threads").select("id", { count: "exact", head: true }).eq("team_id", teamId);
  if (error) failed("count the team's threads", error);
  return count ?? 0;
}

/** A team's threads, newest activity first, with reply counts. A failed read throws. */
export async function listTeamThreadSummaries(supabase: Client, teamId: string): Promise<ThreadSummary<TeamThread>[]> {
  const { data, error } = await supabase.from("team_threads").select(`${THREAD_COLUMNS}, team_posts(created_at)`).eq("team_id", teamId);
  if (error) failed("read the team's threads", error);
  const rows = data ?? [];
  const posts = rows.flatMap((row: any) => (row.team_posts ?? []).map((p: any) => ({ threadId: row.id as string, createdAt: p.created_at as string })));
  return summarizeThreads(rows.map(threadFromRow), posts);
}

export function supabaseTeamThreadStore(supabase: Client): TeamThreadStore {
  const store: TeamThreadStore = {
    async teamExists(teamId) {
      const { data, error } = await supabase.from("teams").select("id").eq("id", teamId).maybeSingle();
      if (error) failed("read the team", error);
      return Boolean(data);
    },
    async startThread(row) {
      const { data: id, error } = await supabase.rpc("team_thread_start", { p_team: row.teamId, p_title: row.title, p_body: row.body, p_tool: row.tool });
      if (error?.code === "23503") throw new CoreError("That team was not found. It may have been deleted; go back to the Teams and choose another.");
      if (error?.code === "42501") throw new CoreError(error.message || "Your role may not start a team thread.");
      if (error) failed("start the thread", error);
      const thread = id ? await store.getThread(id as string) : null;
      const post = thread ? (await store.listPosts(thread.id))[0] : undefined;
      if (!thread || !post) throw new CoreError("The thread was saved, but it could not be read back. Reload the board to see it.");
      return { thread, post };
    },
    async getThread(id) {
      const { data, error } = await supabase.from("team_threads").select(THREAD_COLUMNS).eq("id", id).maybeSingle();
      if (error) failed("read the thread", error);
      return data ? threadFromRow(data) : null;
    },
    async listPosts(threadId) {
      const { data, error } = await supabase.from("team_posts").select(POST_COLUMNS).eq("thread_id", threadId).order("created_at").order("id");
      if (error) failed("read the thread's posts", error);
      return (data ?? []).map(postFromRow);
    },
    async getPost(id) {
      const { data, error } = await supabase.from("team_posts").select(POST_COLUMNS).eq("id", id).maybeSingle();
      if (error) failed("read the post", error);
      return data ? postFromRow(data) : null;
    },
    async insertPost(row) {
      const { data, error } = await supabase.from("team_posts").insert({ thread_id: row.threadId, body: row.body, tool: row.tool }).select(POST_COLUMNS).single();
      if (error?.code === "23503") throw new CoreError("That thread was not found. It may have been deleted; reload the board.");
      if (error) failed("save the reply", error);
      return postFromRow(data);
    },
    async updatePost(id, body, tool) {
      const { data, error } = await supabase.from("team_posts").update({ body, tool }).eq("id", id).select(POST_COLUMNS);
      if (error) failed("save the post", error);
      return data?.length ? postFromRow(data[0]) : null;
    },
    async deletePost(id) {
      const { data, error } = await supabase.from("team_posts").delete().eq("id", id).select("id");
      if (error) failed("delete the reply", error);
      return Boolean(data?.length);
    },
    async deleteThread(id) {
      const { data, error } = await supabase.from("team_threads").delete().eq("id", id).select("id");
      if (error) failed("delete the thread", error);
      return Boolean(data?.length);
    },
  };
  return store;
}
