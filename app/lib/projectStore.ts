/**
 * The app's `ProjectStore` (core/projects.ts): how core reaches the
 * `forum_topics` and `forum_tags` tables from a page or server action. It
 * acts through the signed-in member's own session, so row-level security
 * decides what it may read and add.
 *
 * It only translates between core's names and the tables' columns, and turns
 * a failed database call into a thrown error. Every value it writes was
 * decided and checked in core. A project also reads and writes its details
 * (WC-183), and so does a tag, with its related tags (WC-186), and a project
 * carries tags through `forum_topic_tags` (WC-249); a change or
 * delete that row-level security quietly skipped
 * comes back as zero rows, and that is thrown too, never taken as done
 * (engineering rule 6).
 */
import { CoreError } from "../../core/tool.ts";
import {
  findProjectEntryByName,
  type ProjectEntry,
  type ProjectKind,
  type ProjectStore,
  type ProjectTag,
  type Project,
  type TagStore,
  type ProjectListStore,
  type ProjectTagPair,
  type ProjectTagStore,
} from "../../core/projects.ts";
import type { supabaseForRequest } from "./supabase";

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;

const TABLE: Record<ProjectKind, string> = { project: "forum_topics", tag: "forum_tags" };
const PLURAL: Record<ProjectKind, string> = { project: "projects", tag: "tags" };

function fromRow(kind: ProjectKind, row: any): ProjectEntry {
  return { id: row.id, kind, name: row.name, createdBy: row.created_by, tool: row.tool, createdAt: row.created_at };
}

function failed(what: string, error: { message: string }): never {
  throw new Error(`The database refused to ${what}: ${error.message}`);
}

/** Every project or every tag, A to Z. A failed read throws, so a page never mistakes it for "none". */
export async function listProjectEntries(supabase: Client, kind: ProjectKind): Promise<ProjectEntry[]> {
  const { data, error } = await supabase.from(TABLE[kind]).select("id, name, created_by, tool, created_at").order("name");
  if (error) failed(`read the ${PLURAL[kind]}`, error);
  return (data ?? []).map((row) => fromRow(kind, row));
}

export function supabaseProjectStore(supabase: Client): ProjectStore {
  return {
    async insert(kind, row) {
      const { data, error } = await supabase.from(TABLE[kind]).insert({ name: row.name, tool: row.tool }).select().single();
      // 23505: the unique name rule. Another member added the same name a moment ago.
      if (error?.code === "23505") throw new CoreError(`There is already a ${kind} called "${row.name}".`);
      if (error) failed(`add the ${kind}`, error);
      return fromRow(kind, data);
    },
    async findByName(kind, name) {
      // Read the list and compare in code. Not ilike: PostgREST turns every
      // "*" in an ilike pattern into a wildcard, so "Q*" matched "Quorum".
      // The unique index still refuses a duplicate that slips in between.
      return findProjectEntryByName(await listProjectEntries(supabase, kind), name);
    },
  };
}

const PROJECT_COLUMNS = "id, name, slug, description, details, parent_id, created_by, tool, created_at, updated_at";

function projectFromRow(row: any): Project {
  return {
    ...fromRow("project", row),
    kind: "project",
    slug: row.slug,
    description: row.description ?? "",
    details: row.details ?? "",
    parentId: row.parent_id ?? null,
    updatedAt: row.updated_at,
  };
}

/** Every project with its details, A to Z. A failed read throws. */
export async function listProjects(supabase: Client): Promise<Project[]> {
  const { data, error } = await supabase.from("forum_topics").select(PROJECT_COLUMNS).order("name");
  if (error) failed("read the projects", error);
  return (data ?? []).map(projectFromRow);
}

export function supabaseProjectListStore(supabase: Client): ProjectListStore {
  return {
    listProjects: () => listProjects(supabase),
    async updateProject(id, row) {
      const { data, error } = await supabase
        .from("forum_topics")
        .update({ name: row.name, slug: row.slug, description: row.description, details: row.details, parent_id: row.parentId })
        .eq("id", id)
        .select(PROJECT_COLUMNS);
      if (error?.code === "23505") {
        throw new CoreError(/slug/.test(error.message) ? `The slug "${row.slug}" is already used by another project.` : `There is already a project called "${row.name}".`);
      }
      if (error?.code === "23514" && /sub-projects|own_parent/.test(error.message)) {
        throw new CoreError("A project cannot sit under itself or under one of its own sub-projects.");
      }
      if (error) failed("save the project", error);
      if (!data?.length) throw new CoreError("The project was not saved: it may have been deleted, or you may not be allowed to change it.");
      return projectFromRow(data[0]);
    },
    async setProjectParent(id, parentId) {
      const { data, error } = await supabase.from("forum_topics").update({ parent_id: parentId }).eq("id", id).select(PROJECT_COLUMNS);
      if (error?.code === "23514" && /sub-projects|own_parent/.test(error.message)) {
        throw new CoreError("A project cannot sit under itself or under one of its own sub-projects.");
      }
      if (error?.code === "23503") throw new CoreError("The chosen parent project was not found. It may have been deleted; choose another.");
      if (error) failed("save the parent project", error);
      if (!data?.length) throw new CoreError("The parent project was not saved: the project may have been deleted, or you may not be allowed to change it.");
      return projectFromRow(data[0]);
    },
    async deleteProject(id) {
      const { data, error } = await supabase.from("forum_topics").delete().eq("id", id).select("id");
      if (error) failed("delete the project", error);
      if (!data?.length) throw new CoreError("The project was not deleted: it may already be gone, or you may not be allowed to delete it.");
    },
  };
}

const TAG_COLUMNS = "id, name, slug, description, details, created_by, tool, created_at, updated_at";

/**
 * Every tag with its details and related tags, A to Z. Each relation is one
 * row, read both ways. A failed read of either table throws, so a page never
 * shows "no related tags" when it simply could not tell.
 */
export async function listTags(supabase: Client): Promise<ProjectTag[]> {
  const [tags, relations] = await Promise.all([
    supabase.from("forum_tags").select(TAG_COLUMNS).order("name"),
    supabase.from("forum_tag_relations").select("tag_id, related_tag_id"),
  ]);
  if (tags.error) failed("read the tags", tags.error);
  if (relations.error) failed("read the related tags", relations.error);
  const related = new Map<string, string[]>();
  const relate = (from: string, to: string) => related.set(from, [...(related.get(from) ?? []), to]);
  for (const r of relations.data ?? []) {
    relate(r.tag_id, r.related_tag_id);
    relate(r.related_tag_id, r.tag_id);
  }
  return (tags.data ?? []).map((row: any) => ({
    ...fromRow("tag", row),
    kind: "tag",
    slug: row.slug,
    description: row.description ?? "",
    details: row.details ?? "",
    relatedIds: related.get(row.id) ?? [],
    updatedAt: row.updated_at,
  }));
}

export function supabaseTagStore(supabase: Client): TagStore {
  return {
    listTags: () => listTags(supabase),
    async updateTag(id, row) {
      // One call, so the tag and its related tags are saved together or not at all.
      const { error } = await supabase.rpc("forum_tag_save", {
        p_id: id,
        p_name: row.name,
        p_slug: row.slug,
        p_description: row.description,
        p_details: row.details,
        p_related: row.relatedIds,
      });
      if (error?.code === "23505") {
        throw new CoreError(/slug/.test(error.message) ? `The slug "${row.slug}" is already used by another tag.` : `There is already a tag called "${row.name}".`);
      }
      if (error?.code === "23503") throw new CoreError("One of the chosen related tags was not found. It may have been deleted; reload and choose again.");
      if (error?.code === "23514" && /forum_tag_relations_once/.test(error.message)) throw new CoreError("A tag cannot be related to itself.");
      if (error?.code === "P0002") throw new CoreError(error.message);
      if (error) failed("save the tag", error);
      const saved = (await listTags(supabase)).find((t) => t.id === id);
      if (!saved) throw new CoreError("The tag was saved, but it could not be read back: it may have been deleted a moment ago.");
      return saved;
    },
    async deleteTag(id) {
      const { data, error } = await supabase.from("forum_tags").delete().eq("id", id).select("id");
      if (error) failed("delete the tag", error);
      if (!data?.length) throw new CoreError("The tag was not deleted: it may already be gone, or you may not be allowed to delete it.");
    },
  };
}

/**
 * The project-and-tag pairs (WC-249): every pair, or only one project's, or only
 * one tag's. A failed read throws, so a page never shows "no tags" when it
 * simply could not tell (rule 7).
 */
export async function listProjectTags(supabase: Client, only: { projectId?: string; tagId?: string } = {}): Promise<ProjectTagPair[]> {
  let query = supabase.from("forum_topic_tags").select("topic_id, tag_id");
  if (only.projectId) query = query.eq("topic_id", only.projectId);
  if (only.tagId) query = query.eq("tag_id", only.tagId);
  const { data, error } = await query;
  if (error) failed("read the project's tags", error);
  return (data ?? []).map((r: any) => ({ projectId: r.topic_id, tagId: r.tag_id }));
}

export function supabaseProjectTagStore(supabase: Client): ProjectTagStore {
  return {
    listProjects: () => listProjects(supabase),
    listTags: () => listTags(supabase),
    async projectTagIds(projectId) {
      return (await listProjectTags(supabase, { projectId })).map((p) => p.tagId);
    },
    async attachProjectTag(projectId, tagId) {
      const { data, error } = await supabase.from("forum_topic_tags").insert({ topic_id: projectId, tag_id: tagId }).select("topic_id");
      // 23505: the same pair, attached a moment ago in another window. It is on the project, as asked.
      if (error?.code === "23505") return;
      if (error?.code === "23503") throw new CoreError("The project or the tag was not found. It may have been deleted; reload and try again.");
      // 42501: row-level security refused the insert.
      if (error?.code === "42501") throw new CoreError("The tag was not attached: only the member who added the project, or an admin, can change its tags.");
      if (error) failed("attach the tag", error);
      if (!data?.length) throw new CoreError("The tag was not attached: the database saved nothing. Reload and try again.");
    },
    async detachProjectTag(projectId, tagId) {
      const { data, error } = await supabase.from("forum_topic_tags").delete().eq("topic_id", projectId).eq("tag_id", tagId).select("topic_id");
      if (error) failed("remove the tag", error);
      if (!data?.length) throw new CoreError("The tag was not removed: it may already be gone, or you may not be allowed to change this project's tags.");
    },
  };
}
