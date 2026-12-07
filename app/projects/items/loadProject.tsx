/**
 * What a project's own page and its edit page both need: the signed-in member,
 * the header, every project (for the parent's name and the Parent dropdown),
 * the one asked for, its tags with every tag it could carry (WC-249), and
 * how many discussion threads it has (WC-317), its tasks (WC-332) and its
 * proposals (WC-333). Read through the member's own session, so row-level
 * security decides what comes back. Every way it can fail comes back as a
 * plain-words reason for the page to show, never an empty screen (rule 7).
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { entriesByName, mayChangeProject, type ProjectActor, type Project } from "../../../core/projects.ts";
import { headerPoints, type HeaderPoints } from "../../lib/engagementStore";
import { listTags, listProjects, listProjectTags } from "../../lib/projectStore";
import { listProjectProposals } from "../../lib/proposalStore";
import type { TaskPriority, TaskStatus } from "../../../core/tasks.ts";
import { countThreads } from "../../lib/projectThreadStore";
import { headerName } from "../../lib/memberProfileStore";
import { headerIsAdmin } from "../../lib/memberRoleStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../../lib/supabase";
import SiteHeader from "../../SiteHeader";
import { projectNamer } from "../projectNames";

/** A project id is a UUID; anything else cannot be a project, so it is not asked for. */
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Header {
  name?: string | null;
  isAdmin?: boolean;
  points?: HeaderPoints;
}

/** A tag as the project pages show it. */
export type TagChoice = { id: string; name: string };

/**
 * The project's tags (WC-249): the ones it carries and every tag there is, both
 * A to Z; or why they could not be read, so the page never shows "No tags
 * yet" when it simply could not tell (rule 7).
 */
export type ProjectTagsLoad = { ok: true; carried: TagChoice[]; all: TagChoice[] } | { ok: false; problem: string };

/** How many discussion threads the project has (WC-317), or why that could not be read (rule 7). */
export type ThreadCountLoad = { ok: true; count: number } | { ok: false; problem: string };

/** The project's proposals (WC-333), newest first, or why they could not be read (rule 7). */
export type ProjectProposalsLoad = { ok: true; list: { id: string; title: string }[] } | { ok: false; problem: string };
/** The tasks set to this project (WC-332), or why they could not be read (rule 7). */
export type ProjectTasksLoad =
  | { ok: true; tasks: { id: string; title: string; status: TaskStatus; priority: TaskPriority; createdAt: string }[] }
  | { ok: false; problem: string };

async function loadProjectTasks(supabase: NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>, id: string): Promise<ProjectTasksLoad> {
  const { data, error } = await supabase
    .from("tasks")
    .select("id, title, status, priority, created_at")
    .eq("project_id", id)
    .order("created_at", { ascending: false });
  if (error) return { ok: false, problem: `This project's tasks could not be loaded: ${error.message}. Nothing has been lost; try reloading the page.` };
  return { ok: true, tasks: (data ?? []).map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, createdAt: t.created_at })) };
}

export type ProjectLoad =
  | { ok: false; header: Header; problem: string; notFound?: true }
  | {
      ok: true;
      header: Header;
      project: Project;
      projects: Project[];
      tags: ProjectTagsLoad;
      threads: ThreadCountLoad;
      proposals: ProjectProposalsLoad;
      tasks: ProjectTasksLoad;
      mayChange: boolean;
      actor: ProjectActor;
      namer: (id: string | null) => string;
    };

export async function loadProject(id: string): Promise<ProjectLoad> {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  if (supabase && !user && !checkFailed) redirect("/sign-in");
  if (!supabase || !user) {
    return {
      ok: false,
      header: {},
      problem: !supabase ? "This copy of WaveCenter has no database settings, so there is no project to show." : SIGN_IN_CHECK_FAILED,
    };
  }

  const isProjectId = PROJECT_ID.test(id);
  const [name, isAdmin, points, namer, read, tagRead, threads, tasks, proposals] = await Promise.all([
    headerName(supabase, user),
    headerIsAdmin(supabase, user.id),
    headerPoints(supabase, user.id),
    projectNamer(supabase, user.id),
    listProjects(supabase).then(
      (projects) => ({ projects }),
      (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }),
    ),
    isProjectId
      ? Promise.all([listTags(supabase), listProjectTags(supabase, { projectId: id })]).then(
          ([all, pairs]): ProjectTagsLoad => {
            const choices = entriesByName(all, all.map((t) => t.id)).map((t) => ({ id: t.id, name: t.name }));
            return { ok: true, all: choices, carried: entriesByName(choices, pairs.map((p) => p.tagId)) };
          },
          (err: unknown): ProjectTagsLoad => ({
            ok: false,
            problem: `This project's tags could not be loaded: ${err instanceof Error ? err.message : String(err)}. Nothing has been lost; try reloading the page.`,
          }),
        )
      : Promise.resolve<ProjectTagsLoad>({ ok: true, all: [], carried: [] }),
    isProjectId
      ? countThreads(supabase, id).then(
          (count): ThreadCountLoad => ({ ok: true, count }),
          (err: unknown): ThreadCountLoad => ({
            ok: false,
            problem: `This project's threads could not be counted: ${err instanceof Error ? err.message : String(err)}.`,
          }),
        )
      : Promise.resolve<ThreadCountLoad>({ ok: true, count: 0 }),
    isProjectId ? loadProjectTasks(supabase, id) : Promise.resolve<ProjectTasksLoad>({ ok: true, tasks: [] }),
    isProjectId
      ? listProjectProposals(supabase, id).then(
          (list): ProjectProposalsLoad => ({ ok: true, list: list.map((p) => ({ id: p.id, title: p.title })) }),
          (err: unknown): ProjectProposalsLoad => ({
            ok: false,
            problem: `This project's proposals could not be loaded: ${err instanceof Error ? err.message : String(err)}. Nothing has been lost; try reloading the page.`,
          }),
        )
      : Promise.resolve<ProjectProposalsLoad>({ ok: true, list: [] }),
  ]);
  const header = { name, isAdmin, points };
  if ("error" in read) return { ok: false, header, problem: `This project could not be loaded: ${read.error}. Nothing has been lost; try reloading the page.` };
  const project = isProjectId ? read.projects.find((t) => t.id === id) : undefined;
  if (!project) return { ok: false, header, notFound: true, problem: "This project was not found. It may have been deleted, or the link may be wrong." };
  const actor = { memberId: user.id, isAdmin: Boolean(isAdmin) };
  return { ok: true, header, project, projects: read.projects, tags: tagRead, threads, tasks, proposals, mayChange: mayChangeProject(project, actor), actor, namer };
}

/** The page around a project: the header, a way back to the Projects, and the content. */
export function ProjectShell({ header, children }: { header: Header; children: ReactNode }) {
  return (
    <>
      <SiteHeader name={header.name} isAdmin={header.isAdmin} points={header.points} />
      <main>
        <p className="note">
          <Link href="/projects">← Back to the Projects</Link>
        </p>
        {children}
      </main>
    </>
  );
}
