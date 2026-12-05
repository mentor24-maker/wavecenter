/**
 * What a tag's own page and its edit page both need (WC-186): the signed-in
 * member, the header, every tag (for the related tags' names and the tick
 * boxes), the one asked for, and the projects that carry it (WC-249). Read through the member's own session, so
 * row-level security decides what comes back. Every way it can fail comes
 * back as a plain-words reason for the page to show, never an empty screen
 * (rule 7). The page around it is the project pages' own (ProjectShell).
 */
import { redirect } from "next/navigation";
import { entriesByName, mayChangeTag, type ProjectTag } from "../../../core/projects.ts";
import { headerPoints } from "../../lib/engagementStore";
import { listTags, listProjects, listProjectTags } from "../../lib/projectStore";
import { headerName } from "../../lib/memberProfileStore";
import { headerIsAdmin } from "../../lib/memberRoleStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../../lib/supabase";
import { projectNamer } from "../projectNames";
import type { Header, TagChoice } from "../items/loadProject";

export { ProjectShell as TagShell } from "../items/loadProject";

/** A tag id is a UUID; anything else cannot be a tag, so it is not asked for. */
const TAG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The projects carrying the tag (WC-249), A to Z; or why they could not be
 * read, so the page never says "No projects" when it simply could not tell.
 */
export type TaggedProjectsLoad = { ok: true; projects: TagChoice[] } | { ok: false; problem: string };

export type TagLoad =
  | { ok: false; header: Header; problem: string }
  | { ok: true; header: Header; tag: ProjectTag; tags: ProjectTag[]; projects: TaggedProjectsLoad; mayChange: boolean; namer: (id: string | null) => string };

export async function loadTag(id: string): Promise<TagLoad> {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  if (supabase && !user && !checkFailed) redirect("/sign-in");
  if (!supabase || !user) {
    return {
      ok: false,
      header: {},
      problem: !supabase ? "This copy of WaveCenter has no database settings, so there is no tag to show." : SIGN_IN_CHECK_FAILED,
    };
  }

  const isTagId = TAG_ID.test(id);
  const [name, isAdmin, points, namer, read, projectRead] = await Promise.all([
    headerName(supabase, user),
    headerIsAdmin(supabase, user.id),
    headerPoints(supabase, user.id),
    projectNamer(supabase, user.id),
    listTags(supabase).then(
      (tags) => ({ tags }),
      (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }),
    ),
    isTagId
      ? Promise.all([listProjects(supabase), listProjectTags(supabase, { tagId: id })]).then(
          ([projects, pairs]): TaggedProjectsLoad => ({
            ok: true,
            projects: entriesByName(projects, pairs.map((p) => p.projectId)).map((t) => ({ id: t.id, name: t.name })),
          }),
          (err: unknown): TaggedProjectsLoad => ({
            ok: false,
            problem: `The projects carrying this tag could not be loaded: ${err instanceof Error ? err.message : String(err)}. Nothing has been lost; try reloading the page.`,
          }),
        )
      : Promise.resolve<TaggedProjectsLoad>({ ok: true, projects: [] }),
  ]);
  const header = { name, isAdmin, points };
  if ("error" in read) return { ok: false, header, problem: `This tag could not be loaded: ${read.error}. Nothing has been lost; try reloading the page.` };
  const tag = isTagId ? read.tags.find((t) => t.id === id) : undefined;
  if (!tag) return { ok: false, header, problem: "This tag was not found. It may have been deleted, or the link may be wrong." };
  return { ok: true, header, tag, tags: read.tags, projects: projectRead, mayChange: mayChangeTag(tag, { memberId: user.id, isAdmin }), namer };
}

/** The tags `tag` is related to, A to Z, as id and name. */
export function relatedOf(tag: ProjectTag, tags: readonly ProjectTag[]): { id: string; name: string }[] {
  return tags
    .filter((t) => tag.relatedIds.includes(t.id))
    .map((t) => ({ id: t.id, name: t.name }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
}
