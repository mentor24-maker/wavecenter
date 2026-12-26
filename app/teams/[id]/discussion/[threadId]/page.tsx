import Link from "next/link";
import { mayDeletePost, mayDeleteThread, mayEditPost, type TeamPost, type TeamThread } from "../../../../../core/teamThreads.ts";
import { supabaseTeamThreadStore } from "../../../../lib/teamThreadStore";
import { supabaseForRequest } from "../../../../lib/supabase";
import ThreadPosts, { type ShownPost } from "../../../../projects/items/[id]/discussion/[threadId]/ThreadPosts";
import { fullDate } from "../../../../tasks/listView";
import { loadTeam, TeamProblem, TeamShell } from "../../../loadTeam";
import { deleteTeamPostAction, deleteTeamThreadAction, editTeamPostAction, replyToTeamThreadAction } from "../../../threadActions";
import TitleRow from "../../../../TitleRow";

/** A thread id is a UUID; anything else cannot be a thread, so it is not asked for. */
const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ThreadRead = { ok: true; thread: TeamThread; posts: TeamPost[] } | { ok: false; problem: string; notFound?: true };

/**
 * One thread on a team's discussion board (WC-327): its posts oldest first,
 * each with who wrote it and when, and a reply box at the bottom. The same
 * page as a project thread, with the same rules (core/teamThreads.ts decides
 * who may edit and delete; the database refuses the rest anyway). Anything
 * missing says so rather than leaving a blank (rule 7).
 */
export default async function TeamThreadPage({ params }: { params: Promise<{ id: string; threadId: string }> }) {
  const { id, threadId } = await params;
  const load = await loadTeam(id, "Thread");
  if (!load.ok) return <TeamProblem load={load} />;
  const { team, namer, actor } = load;
  const board = `/teams/${team.id}/discussion`;
  const read = await readThread(threadId, team.id);
  if (!read.ok) {
    return (
      <TeamShell header={load.header}>
        <TitleRow title={read.notFound ? "No Such Thread" : "Thread"} trail={[{ label: "Teams", href: "/teams" }, { label: team.name, href: `/teams/${team.id}` }, { label: "Discussion", href: board }]} />
        <p className="error" role="alert">{read.problem}</p>
      </TeamShell>
    );
  }
  const { thread, posts } = read;
  const posted: ShownPost[] = posts.map((p) => ({
    id: p.id,
    body: p.body,
    opening: p.opening,
    author: namer(p.createdBy),
    createdAt: p.createdAt,
    when: fullDate(p.createdAt),
    // The database sets both times to the same moment on insert, so any difference is an edit.
    edited: new Date(p.updatedAt).getTime() !== new Date(p.createdAt).getTime() ? fullDate(p.updatedAt) : null,
    mayEdit: mayEditPost(p, actor),
    mayDelete: mayDeletePost(p, actor),
  }));

  return (
    <TeamShell header={load.header}>
      <TitleRow title={thread.title} trail={[{ label: "Teams", href: "/teams" }, { label: team.name, href: `/teams/${team.id}` }, { label: "Discussion", href: board }]} />
      <p className="note">
        Started by {namer(thread.createdBy)} on <time dateTime={thread.createdAt}>{fullDate(thread.createdAt)}</time> in{" "}
        <Link href={`/teams/${team.id}`}>{team.name}</Link>
      </p>
      <ThreadPosts
        actions={{
          reply: replyToTeamThreadAction.bind(null, thread.id),
          edit: editTeamPostAction,
          deletePost: deleteTeamPostAction,
          deleteThread: deleteTeamThreadAction.bind(null, thread.id),
        }}
        threadTitle={thread.title}
        board={board}
        posts={posted}
        mayDeleteThread={mayDeleteThread(thread, posts, actor)}
        isAdmin={actor.isAdmin}
      />
    </TeamShell>
  );
}

async function readThread(threadId: string, teamId: string): Promise<ThreadRead> {
  const missing = { ok: false as const, notFound: true as const, problem: "This thread was not found. It may have been deleted, or the link may be wrong." };
  if (!THREAD_ID.test(threadId)) return missing;
  const supabase = await supabaseForRequest();
  if (!supabase) return { ok: false, problem: "This copy of WaveCenter has no database settings, so there is no thread to show." };
  try {
    const store = supabaseTeamThreadStore(supabase);
    const thread = await store.getThread(threadId);
    // A thread under another team is not this team's: never show it under the wrong name.
    if (!thread || thread.teamId !== teamId) return missing;
    return { ok: true, thread, posts: await store.listPosts(thread.id) };
  } catch (err) {
    return { ok: false, problem: `This thread could not be loaded: ${err instanceof Error ? err.message : String(err)}. Nothing has been lost; try reloading the page.` };
  }
}
