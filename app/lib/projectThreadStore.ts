/**
 * The app's `ProjectThreadStore` (core/projectThreads.ts): how core reaches the
 * `project_threads` and `project_posts` tables (WC-317) from a page or server
 * action. It acts through the signed-in member's own session, so row-level
 * security decides what it may read, add, change and delete.
 *
 * It only translates between core's names and the tables' columns, and turns
 * a failed database call into a thrown error. A change or delete that
 * row-level security quietly skipped comes back as zero rows, and core
 * treats that as a refusal, never as done (engineering rule 6).
 */
import { CoreError } from "../../core/tool.ts";
import { reportThreads, summarizeThreads, type ProjectPost, type ProjectReport, type ProjectThread, type ProjectThreadStore, type ThreadSummary } from "../../core/projectThreads.ts";
import type { supabaseForRequest } from "./supabase";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

const THREAD_COLUMNS = "id, topic_id, title, created_by, tool, created_at, updated_at";
const POST_COLUMNS = "id, thread_id, body, created_by, tool, opening, created_at, updated_at";

function threadFromRow(row: any): ProjectThread {
  return {
    id: row.id,
    projectId: row.topic_id,
    title: row.title,
    createdBy: row.created_by ?? null,
    tool: row.tool,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function postFromRow(row: any): ProjectPost {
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
  // A count reads no rows, so its refusal can come back with no words at all.
  throw new Error(`The database refused to ${what}: ${error.message?.trim() || "it gave no reason"}`);
}

/** How many threads a project has. A failed read throws, so the pod never says "none" when it could not tell. */
export async function countThreads(supabase: Client, projectId: string): Promise<number> {
  const { count, error } = await supabase.from("project_threads").select("id", { count: "exact", head: true }).eq("topic_id", projectId);
  if (error) failed("count the project's threads", error);
  return count ?? 0;
}

/** A project's threads, newest activity first, with reply counts. A failed read throws. */
export async function listThreadSummaries(supabase: Client, projectId: string): Promise<ThreadSummary[]> {
  const { data, error } = await supabase.from("project_threads").select(`${THREAD_COLUMNS}, project_posts(created_at)`).eq("topic_id", projectId);
  if (error) failed("read the project's threads", error);
  const rows = data ?? [];
  const posts = rows.flatMap((row: any) => (row.project_posts ?? []).map((p: any) => ({ threadId: row.id as string, createdAt: p.created_at as string })));
  return summarizeThreads(rows.map(threadFromRow), posts);
}

/** The numbers for a project's Reporting pod. A failed read throws, so the pod never shows zeros it could not check. */
export async function readProjectReport(supabase: Client, projectId: string): Promise<ProjectReport> {
  const { data, error } = await supabase.from("project_threads").select("id, project_posts(created_by, opening)").eq("topic_id", projectId);
  if (error) failed("read the project's threads", error);
  const rows = data ?? [];
  const posts = rows.flatMap((row: any) => (row.project_posts ?? []).map((p: any) => ({ createdBy: (p.created_by ?? null) as string | null, opening: Boolean(p.opening) })));
  return reportThreads(rows, posts);
}

export function supabaseProjectThreadStore(supabase: Client): ProjectThreadStore {
  const store: ProjectThreadStore = {
    async projectExists(projectId) {
      const { data, error } = await supabase.from("projects").select("id").eq("id", projectId).maybeSingle();
      if (error) failed("read the project", error);
      return Boolean(data);
    },
    async startThread(row) {
      const { data: id, error } = await supabase.rpc("project_thread_start", { p_topic: row.projectId, p_title: row.title, p_body: row.body, p_tool: row.tool });
      if (error?.code === "23503") throw new CoreError("That project was not found. It may have been deleted; go back to the Projects and choose another.");
      if (error) failed("start the thread", error);
      const thread = id ? await store.getThread(id as string) : null;
      const post = thread ? (await store.listPosts(thread.id))[0] : undefined;
      if (!thread || !post) throw new CoreError("The thread was saved, but it could not be read back. Reload the board to see it.");
      return { thread, post };
    },
    async getThread(id) {
      const { data, error } = await supabase.from("project_threads").select(THREAD_COLUMNS).eq("id", id).maybeSingle();
      if (error) failed("read the thread", error);
      return data ? threadFromRow(data) : null;
    },
    async listPosts(threadId) {
      const { data, error } = await supabase.from("project_posts").select(POST_COLUMNS).eq("thread_id", threadId).order("created_at").order("id");
      if (error) failed("read the thread's posts", error);
      return (data ?? []).map(postFromRow);
    },
    async getPost(id) {
      const { data, error } = await supabase.from("project_posts").select(POST_COLUMNS).eq("id", id).maybeSingle();
      if (error) failed("read the post", error);
      return data ? postFromRow(data) : null;
    },
    async insertPost(row) {
      const { data, error } = await supabase.from("project_posts").insert({ thread_id: row.threadId, body: row.body, tool: row.tool }).select(POST_COLUMNS).single();
      if (error?.code === "23503") throw new CoreError("That thread was not found. It may have been deleted; reload the board.");
      if (error) failed("save the reply", error);
      return postFromRow(data);
    },
    async updatePost(id, body, tool) {
      const { data, error } = await supabase.from("project_posts").update({ body, tool }).eq("id", id).select(POST_COLUMNS);
      if (error) failed("save the post", error);
      return data?.length ? postFromRow(data[0]) : null;
    },
    async deletePost(id) {
      const { data, error } = await supabase.from("project_posts").delete().eq("id", id).select("id");
      if (error) failed("delete the reply", error);
      return Boolean(data?.length);
    },
    async deleteThread(id) {
      const { data, error } = await supabase.from("project_threads").delete().eq("id", id).select("id");
      if (error) failed("delete the thread", error);
      return Boolean(data?.length);
    },
  };
  return store;
}
