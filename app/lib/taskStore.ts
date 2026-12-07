/**
 * The app's `TaskStore` (core/tasks.ts): how core reaches the `tasks` table
 * from a page or server action. It acts through the signed-in member's own
 * session, so row-level security decides which rows it can see and change.
 * Every member may read every task, but `get` asks only for the member's own,
 * because core's `get` means "one of the caller's own tasks"; `find` reads
 * anyone's, so core can tell another member's task from no task at all.
 *
 * It only translates between core's names and the table's columns, and turns
 * a failed database call into a thrown error. Every value it writes was
 * decided and checked in core.
 */
import { CoreError } from "../../core/tool.ts";
import type { NewTaskRow, Task, TaskRowChanges, TaskStore } from "../../core/tasks.ts";
import type { supabaseForRequest } from "./supabase";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

const COLUMNS: Record<keyof NewTaskRow, string> = {
  title: "title",
  notes: "notes",
  status: "status",
  parentTaskId: "parent_task_id",
  projectId: "project_id",
  points: "points",
  position: "position",
  priority: "priority",
  agentSelected: "agent_selected",
  agentTicketUrl: "agent_ticket_url",
  tool: "tool",
};

function toRow(fields: Partial<NewTaskRow>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) row[COLUMNS[key as keyof NewTaskRow]] = value;
  return row;
}

export function fromRow(row: any): Task {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    ownerId: row.owner_id,
    status: row.status,
    parentTaskId: row.parent_task_id,
    projectId: row.project_id ?? null,
    points: row.points,
    ownerPoints: row.owner_points ?? null,
    position: row.position,
    priority: row.priority,
    agentSelected: row.agent_selected,
    agentTicketUrl: row.agent_ticket_url ?? null,
    tool: row.tool,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

/**
 * A delete leaves no row to carry the tool's name, so it travels as a request
 * header; the database's game-layer trigger reads it when it scores the delete.
 */
export const TOOL_HEADER = "x-wavecenter-tool";

function failed(what: string, error: { message: string; code?: string }): never {
  // The project picked was deleted before the save reached the database.
  if (error.code === "23503" && /project_id/.test(error.message)) {
    throw new CoreError("That project no longer exists, so nothing was saved. Reload the page and choose again.");
  }
  throw new Error(`The database refused to ${what}: ${error.message}`);
}

/**
 * Every finished (`done`) task the member owns, most recently finished first.
 * It filters on the owner itself rather than leaning on row-level security,
 * so it stays "their own" even if members are later allowed to see each
 * other's tasks. A failed read throws, so a page can never mistake it for
 * "none finished".
 */
export async function readFinishedTasks(supabase: Client, ownerId: string): Promise<Task[]> {
  const { data, error } = await supabase
    .from("tasks")
    .select()
    .eq("owner_id", ownerId)
    .eq("status", "done")
    .order("completed_at", { ascending: false, nullsFirst: false });
  if (error) failed("read your finished tasks", error);
  return (data ?? []).map(fromRow);
}

export function supabaseTaskStore(supabase: Client, memberId: string): TaskStore {
  return {
    async insert(row) {
      const { data, error } = await supabase.from("tasks").insert(toRow(row)).select().single();
      if (error) failed("add the task", error);
      return fromRow(data);
    },
    async get(id) {
      const { data, error } = await supabase.from("tasks").select().eq("id", id).eq("owner_id", memberId).maybeSingle();
      if (error) failed("read the task", error);
      return data ? fromRow(data) : null;
    },
    async find(id) {
      const { data, error } = await supabase.from("tasks").select().eq("id", id).maybeSingle();
      if (error) failed("read the task", error);
      return data ? fromRow(data) : null;
    },
    async update(id, changes: TaskRowChanges, guard = {}) {
      let query = supabase.from("tasks").update(toRow(changes)).eq("id", id);
      if (guard.points !== undefined) query = query.eq("points", guard.points);
      if (guard.status !== undefined) query = query.eq("status", guard.status);
      if (guard.agentTicketUrl === null) query = query.is("agent_ticket_url", null);
      else if (guard.agentTicketUrl !== undefined) query = query.eq("agent_ticket_url", guard.agentTicketUrl);
      const { data, error } = await query.select();
      if (error) failed("save the change", error);
      return data?.[0] ? fromRow(data[0]) : null;
    },
    async approve(id, tool) {
      const { data, error } = await supabase.rpc("approve_task", { task: id, tool });
      if (error) failed("approve the task", error);
      return Array.isArray(data) && data[0] ? fromRow(data[0]) : null;
    },
    async remove(id, tool) {
      const { data, error } = await supabase.from("tasks").delete().eq("id", id).select("id").setHeader(TOOL_HEADER, tool);
      if (error) failed("delete the task", error);
      return (data?.length ?? 0) > 0;
    },
  };
}
