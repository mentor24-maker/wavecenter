import Link from "next/link";
import { redirect } from "next/navigation";
import { headerPoints } from "../lib/engagementStore";
import { headerName } from "../lib/memberProfileStore";
import { headerIsAdmin } from "../lib/memberRoleStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../lib/supabase";
import { MessageProvider } from "../MessageStrip";
import SiteHeader from "../SiteHeader";
import { mayChangeTag, mayChangeProject } from "../../core/projects.ts";
import { listTags, listProjects } from "../lib/projectStore";
import ProjectLists from "./ProjectLists";
import { projectNamer } from "./projectNames";
import type { ViewTag } from "./tagView";
import type { ViewProject } from "./projectView";
import TitleRow from "../TitleRow";

/**
 * The Projects: where members collaboratively curate projects, tags and threads
 * to discuss and exchange ideas, with the aim of producing proposals for the
 * Proposals page (Dane, 2026-11-04). Its first section (WC-178) is Projects
 * on the left and Tags on the right, each a fold-out Add box over a table
 * (ProjectLists). Each project opens on its own page (projects/[id]) and can be
 * changed or deleted by its adder or an admin (WC-183); so does each tag,
 * with its related tags (tags/[id], WC-186). Each project has its own discussion board (WC-317); the proposal structure comes in a later sub-task.
 * A list that could not be read says so, never a blank area (engineering
 * rule 7). It treats visitors as `/proposals` does: signed out
 * goes to sign in; no database settings or a failed sign-in check is said on
 * the page.
 */
export default async function Projects() {
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };

  if (supabase && !user && !checkFailed) redirect("/sign-in");
  if (!supabase || !user) {
    return (
      <>
        <SiteHeader />
        <main>
          <TitleRow title="Projects" />
          <p className="error" role="alert">
            {!supabase ? "This copy of WaveCenter has no database settings, so there is nothing to show." : SIGN_IN_CHECK_FAILED}
          </p>
        </main>
      </>
    );
  }

  const me = user.id;
  const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
  const [namer, isAdmin] = await Promise.all([projectNamer(supabase, me), headerIsAdmin(supabase, me)]);
  const actor = { memberId: me, isAdmin };

  const [projects, tags, name, points] = await Promise.all([
    listProjects(supabase).then((rows): ViewProject[] | string => {
      const names = new Map(rows.map((t) => [t.id, t.name]));
      return rows.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        description: t.description,
        parentId: t.parentId,
        parentName: (t.parentId && names.get(t.parentId)) || "",
        by: namer(t.createdBy),
        createdAt: t.createdAt,
        mayChange: mayChangeProject(t, actor),
      }));
    }, message),
    listTags(supabase).then((rows): ViewTag[] | string => {
      const names = new Map(rows.map((t) => [t.id, t.name]));
      const words = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
      return rows.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        description: t.description,
        related: t.relatedIds
          .flatMap((id) => (names.has(id) ? [{ id, name: names.get(id)! }] : []))
          .sort((a, b) => words(a.name, b.name)),
        by: namer(t.createdBy),
        createdAt: t.createdAt,
        mayChange: mayChangeTag(t, actor),
      }));
    }, message),
    headerName(supabase, user),
    headerPoints(supabase, user.id),
  ]);

  return (
    <>
      <SiteHeader name={name} isAdmin={isAdmin} points={points} />
      <MessageProvider>
      <main>
        <TitleRow title="Projects" />
        <p>
          Projects is where members collaboratively curate projects, tags and threads to discuss and exchange ideas. The
          aim of all the discussion is to produce proposals, which then appear on the{" "}
          <Link href="/proposals">Proposals</Link> page.
        </p>
        <p className="note">
          Projects are what members discuss; tags sort the discussions. Any member can add either one; the member who added a project or tag, or an admin, can change or delete it. Open a project, then its Discussion pod, to start a thread or join one.
        </p>
        <ProjectLists projects={projects} tags={tags} />
      </main>
      </MessageProvider>
    </>
  );
}
