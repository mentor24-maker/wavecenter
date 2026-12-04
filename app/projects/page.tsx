import Link from "next/link";
import { redirect } from "next/navigation";
import { headerPoints } from "../lib/engagementStore";
import { headerName } from "../lib/memberProfileStore";
import { headerIsAdmin } from "../lib/memberRoleStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../lib/supabase";
import SiteHeader from "../SiteHeader";
import { mayChangeTag, mayChangeTopic } from "../../core/projects.ts";
import { listTags, listTopics } from "../lib/projectStore";
import ProjectLists from "./ProjectLists";
import { projectNamer } from "./projectNames";
import type { ViewTag } from "./tagView";
import type { ViewTopic } from "./topicView";

/**
 * The Projects: where members collaboratively curate topics, tags and threads
 * to discuss and exchange ideas, with the aim of producing proposals for the
 * Proposals page (Dane, 2026-11-04). Its first section (WC-178) is Topics
 * on the left and Tags on the right, each a fold-out Add box over a table
 * (ProjectLists). Each topic opens on its own page (topics/[id]) and can be
 * changed or deleted by its adder or an admin (WC-183); so does each tag,
 * with its related tags (tags/[id], WC-186). Each topic has its own discussion board (WC-317); the proposal structure comes in a later sub-task.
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
          <h1>Projects</h1>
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

  const [topics, tags, name, points] = await Promise.all([
    listTopics(supabase).then((rows): ViewTopic[] | string => {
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
        mayChange: mayChangeTopic(t, actor),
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
      <main>
        <h1>Projects</h1>
        <p>
          The Projects is where members collaboratively curate topics, tags and threads to discuss and exchange ideas. The
          aim of all the discussion is to produce proposals, which then appear on the{" "}
          <Link href="/proposals">Proposals</Link> page.
        </p>
        <p className="note">
          Topics are what members discuss; tags sort the discussions. Any member can add either one; the member who added a topic or tag, or an admin, can change or delete it. Open a topic, then its Discussion pod, to start a thread or join one.
        </p>
        <ProjectLists topics={topics} tags={tags} />
      </main>
    </>
  );
}
