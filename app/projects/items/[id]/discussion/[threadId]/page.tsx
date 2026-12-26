import Link from "next/link";
import { mayDeletePost, mayDeleteThread, mayEditPost, type ProjectPost, type ProjectThread } from "../../../../../../core/projectThreads.ts";
import { supabaseProjectThreadStore } from "../../../../../lib/projectThreadStore";
import { supabaseForRequest } from "../../../../../lib/supabase";
import { fullDate } from "../../../../../tasks/listView";
import { loadProject, ProjectShell } from "../../../loadProject";
import { deleteProjectPost, deleteProjectThread, editProjectPost, replyToThread } from "../../../../actions";
import ThreadPosts, { type ShownPost } from "./ThreadPosts";
import TitleRow from "../../../../../TitleRow";

/** A thread id is a UUID; anything else cannot be a thread, so it is not asked for. */
const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ThreadRead = { ok: true; thread: ProjectThread; posts: ProjectPost[] } | { ok: false; problem: string; notFound?: true };

/**
 * One thread on a project's discussion board (WC-317): its posts oldest first,
 * each with who wrote it and when, and a reply box at the bottom. A member
 * sees Edit and Delete on their own posts, an admin sees Delete on every
 * reply; deleting the opening message is deleting the thread, offered to its
 * starter while nobody else has replied, and to admins. core/projectThreads.ts
 * decides who may, and the database refuses the rest anyway. Anything
 * missing says so rather than leaving a blank (rule 7).
 */
export default async function ThreadPage({ params }: { params: Promise<{ id: string; threadId: string }> }) {
  const { id, threadId } = await params;
  const load = await loadProject(id);
  if (!load.ok) {
    return (
      <ProjectShell header={load.header}>
        <TitleRow title={load.notFound ? "No Such Project" : "Thread"} trail={[{ label: "Projects", href: "/projects" }]} />
        <p className="error" role="alert">{load.problem}</p>
      </ProjectShell>
    );
  }
  const { project, namer, actor } = load;
  const board = `/projects/items/${project.id}/discussion`;
  const read = await readThread(threadId, project.id);
  if (!read.ok) {
    return (
      <ProjectShell header={load.header}>
        <TitleRow title={read.notFound ? "No Such Thread" : "Thread"} trail={[{ label: "Projects", href: "/projects" }, { label: project.name, href: `/projects/items/${project.id}` }, { label: "Discussion", href: board }]} />
        <p className="error" role="alert">{read.problem}</p>
      </ProjectShell>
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
    <ProjectShell header={load.header}>
      <TitleRow title={thread.title} trail={[{ label: "Projects", href: "/projects" }, { label: project.name, href: `/projects/items/${project.id}` }, { label: "Discussion", href: board }]} />
      <p className="note">
        Started by {namer(thread.createdBy)} on <time dateTime={thread.createdAt}>{fullDate(thread.createdAt)}</time> in{" "}
        <Link href={`/projects/items/${project.id}`}>{project.name}</Link>
      </p>
      <ThreadPosts
        actions={{
          reply: replyToThread.bind(null, thread.id),
          edit: editProjectPost,
          deletePost: deleteProjectPost,
          deleteThread: deleteProjectThread.bind(null, thread.id),
        }}
        threadTitle={thread.title}
        board={board}
        posts={posted}
        mayDeleteThread={mayDeleteThread(thread, posts, actor)}
        isAdmin={actor.isAdmin}
      />
    </ProjectShell>
  );
}

async function readThread(threadId: string, projectId: string): Promise<ThreadRead> {
  const missing = { ok: false as const, notFound: true as const, problem: "This thread was not found. It may have been deleted, or the link may be wrong." };
  if (!THREAD_ID.test(threadId)) return missing;
  const supabase = await supabaseForRequest();
  if (!supabase) return { ok: false, problem: "This copy of WaveCenter has no database settings, so there is no thread to show." };
  try {
    const store = supabaseProjectThreadStore(supabase);
    const thread = await store.getThread(threadId);
    // A thread under another project is not this project's: never show it under the wrong name.
    if (!thread || thread.projectId !== projectId) return missing;
    return { ok: true, thread, posts: await store.listPosts(thread.id) };
  } catch (err) {
    return { ok: false, problem: `This thread could not be loaded: ${err instanceof Error ? err.message : String(err)}. Nothing has been lost; try reloading the page.` };
  }
}
