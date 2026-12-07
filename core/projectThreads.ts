/**
 * A project's discussion board (WC-317, Dane, 2026-12-01: "When the user
 * clicks on a Project, and then clicks the Discussion panel, they are taken to
 * the discussion board for that project. We'll start with a basic projects with
 * essential features, and expand from there."). The only path for starting
 * a thread, replying, and changing or removing a post.
 *
 * A thread sits under one project and has a title. Its opening message is its
 * first post; every reply is another post, oldest first. A post is written in
 * WaveCenter's small rich-text format (core/richText.ts, the same as task
 * comments): plain words, never HTML, so nothing typed into one can run in
 * the browser.
 *
 * Who may do what:
 *   - every member reads every thread and post, and may start a thread or
 *     reply, in their own name;
 *   - a member edits only their own posts;
 *   - a member deletes their own replies, and an admin deletes any reply;
 *   - the opening post is not deleted on its own: deleting it is deleting
 *     the thread. The thread's starter may do that while nobody else has
 *     replied; an admin may do it any time. Its replies go with it.
 * Deleting a project deletes its threads and their posts.
 *
 * Nothing here is scored yet: points for starting a thread and replying are
 * their own ticket. Core does not know about Supabase: it talks to a
 * `ProjectThreadStore`, a thin adapter a client supplies. The database's
 * row-level security repeats every rule, so a client that went around core
 * still cannot break them. The plain-words description of the tables is
 * docs/DATA_MODEL.md.
 */
import { CoreError, requireTool } from './tool.ts';
import type { ProjectActor } from './projects.ts';

/** The longest thread title, in characters. The table checks the same. */
export const THREAD_TITLE_MAX = 120;

/** The longest post, in characters: the same as a task comment. The table checks the same. */
export const POST_BODY_MAX = 10_000;

/** One row of `project_threads`, in core's own names. */
export interface ProjectThread {
  id: string;
  projectId: string;
  title: string;
  /** The member who started it; null once their account is deleted. */
  createdBy: string | null;
  tool: string;
  createdAt: string;
  updatedAt: string;
}

/** One row of `project_posts`, in core's own names. */
export interface ProjectPost {
  id: string;
  threadId: string;
  /** Rich text in the core/richText.ts format: plain words, never HTML. */
  body: string;
  /** The member who wrote it; null once their account is deleted. */
  createdBy: string | null;
  tool: string;
  /** True for the thread's opening message, its first post. */
  opening: boolean;
  createdAt: string;
  updatedAt: string;
}

/** What a new thread writes: the thread and its opening post, in one save. */
export interface NewThreadRow {
  projectId: string;
  title: string;
  body: string;
  tool: string;
}

/** What a reply writes. The writer is the signed-in member. */
export interface NewPostRow {
  threadId: string;
  body: string;
  tool: string;
}

/**
 * What core needs from storage. Every value it writes was decided here; a
 * write the database refused or quietly skipped is thrown, never taken as
 * done.
 */
export interface ProjectThreadStore {
  /** Whether the project is there for this member to read. */
  projectExists(projectId: string): Promise<boolean>;
  /** Save the thread and its opening post together, or neither. */
  startThread(row: NewThreadRow): Promise<{ thread: ProjectThread; post: ProjectPost }>;
  getThread(id: string): Promise<ProjectThread | null>;
  /** The thread's posts, oldest first. */
  listPosts(threadId: string): Promise<ProjectPost[]>;
  getPost(id: string): Promise<ProjectPost | null>;
  insertPost(row: NewPostRow): Promise<ProjectPost>;
  /** Change a post's words on behalf of `tool`. Returns null if nothing was saved. */
  updatePost(id: string, body: string, tool: string): Promise<ProjectPost | null>;
  /** Delete one reply. Returns false if nothing was deleted. */
  deletePost(id: string): Promise<boolean>;
  /** Delete a thread and every post in it. Returns false if nothing was deleted. */
  deleteThread(id: string): Promise<boolean>;
}

/** The title trimmed, or a plain-words refusal. */
export function requireThreadTitle(title: unknown): string {
  if (typeof title !== 'string' || title.trim() === '') throw new CoreError('A thread needs a title, and it cannot be blank.');
  const trimmed = title.trim();
  const length = [...trimmed].length;
  if (length > THREAD_TITLE_MAX) {
    throw new CoreError(`A thread's title can be at most ${THREAD_TITLE_MAX} characters; this one has ${length}. Nothing was saved.`);
  }
  return trimmed;
}

/** The post's words trimmed, or a plain-words refusal. */
export function requirePostBody(body: unknown, what = 'A post'): string {
  if (typeof body !== 'string' || body.trim() === '') throw new CoreError(`${what} needs some words, and it cannot be blank.`);
  const trimmed = body.trim();
  if (trimmed.length > POST_BODY_MAX) {
    throw new CoreError(
      `That is ${trimmed.length.toLocaleString('en-US')} characters, and a post can be at most ${POST_BODY_MAX.toLocaleString('en-US')}. Nothing was saved.`,
    );
  }
  return trimmed;
}

/** May this member edit this post? Only its writer. */
export function mayEditPost(post: Pick<ProjectPost, 'createdBy'>, actor: ProjectActor): boolean {
  return post.createdBy !== null && post.createdBy === actor.memberId;
}

/** May this member delete this reply? Its writer or an admin. The opening post goes only with its thread. */
export function mayDeletePost(post: Pick<ProjectPost, 'createdBy' | 'opening'>, actor: ProjectActor): boolean {
  if (post.opening) return false;
  return actor.isAdmin || mayEditPost(post, actor);
}

/**
 * May this member delete this thread, with every post in it? An admin always;
 * its starter while every post in it is theirs, so a thread never takes
 * someone else's reply with it.
 */
export function mayDeleteThread(
  thread: Pick<ProjectThread, 'createdBy'>,
  posts: readonly Pick<ProjectPost, 'createdBy'>[],
  actor: ProjectActor,
): boolean {
  if (actor.isAdmin) return true;
  if (thread.createdBy === null || thread.createdBy !== actor.memberId) return false;
  return posts.every((p) => p.createdBy === actor.memberId);
}

/** Start a thread under a project, with its opening post, on behalf of `tool`. Any member may. */
export async function startThread(store: ProjectThreadStore, projectId: unknown, title: unknown, body: unknown, tool: string): Promise<{ thread: ProjectThread; post: ProjectPost }> {
  const row: NewThreadRow = {
    tool: requireTool(tool),
    title: requireThreadTitle(title),
    body: requirePostBody(body, 'The opening message'),
    projectId: typeof projectId === 'string' ? projectId : '',
  };
  if (!row.projectId || !(await store.projectExists(row.projectId))) {
    throw new CoreError('That project was not found. It may have been deleted; go back to the Projects and choose another.');
  }
  return store.startThread(row);
}

async function findThread(store: ProjectThreadStore, threadId: unknown): Promise<ProjectThread> {
  const thread = typeof threadId === 'string' && threadId ? await store.getThread(threadId) : null;
  if (!thread) throw new CoreError('That thread was not found. It may have been deleted; reload the board.');
  return thread;
}

async function findPost(store: ProjectThreadStore, postId: unknown): Promise<ProjectPost> {
  const post = typeof postId === 'string' && postId ? await store.getPost(postId) : null;
  if (!post) throw new CoreError('That post was not found. It may have been deleted; reload the thread.');
  return post;
}

/** Reply to a thread on behalf of `tool`, in the member's own name. Any member may. */
export async function replyToThread(store: ProjectThreadStore, threadId: unknown, body: unknown, tool: string): Promise<ProjectPost> {
  const named = requireTool(tool);
  const words = requirePostBody(body, 'A reply');
  const thread = await findThread(store, threadId);
  return store.insertPost({ threadId: thread.id, body: words, tool: named });
}

/** Change a post's words on behalf of `tool`. Only its writer may. */
export async function editPost(store: ProjectThreadStore, postId: unknown, body: unknown, actor: ProjectActor, tool: string): Promise<ProjectPost> {
  const named = requireTool(tool);
  const words = requirePostBody(body);
  const post = await findPost(store, postId);
  if (!mayEditPost(post, actor)) throw new CoreError('Only the member who wrote a post can change it.');
  const saved = await store.updatePost(post.id, words, named);
  if (!saved) throw new CoreError('The post was not saved: it may have been deleted, or you may not be allowed to change it.');
  return saved;
}

/** Delete one reply on behalf of `tool`. Its writer or an admin may; the opening post goes only with its thread. */
export async function deletePost(store: ProjectThreadStore, postId: unknown, actor: ProjectActor, tool: string): Promise<void> {
  requireTool(tool);
  const post = await findPost(store, postId);
  if (post.opening) throw new CoreError('The opening message goes only with its thread: delete the thread instead, or edit the message.');
  if (!mayDeletePost(post, actor)) throw new CoreError('Only the member who wrote a reply, or an admin, can delete it.');
  if (!(await store.deletePost(post.id))) {
    throw new CoreError('The reply was not deleted: it may already be gone, or you may not be allowed to delete it.');
  }
}

/** Delete a thread and every post in it, on behalf of `tool`. An admin, or its starter while every post is theirs. */
export async function deleteThread(store: ProjectThreadStore, threadId: unknown, actor: ProjectActor, tool: string): Promise<ProjectThread> {
  requireTool(tool);
  const thread = await findThread(store, threadId);
  if (!mayDeleteThread(thread, await store.listPosts(thread.id), actor)) {
    throw new CoreError(
      thread.createdBy === actor.memberId
        ? 'Other members have replied, so only an admin can delete this thread now. You can still edit your opening message.'
        : 'Only the member who started a thread, or an admin, can delete it.',
    );
  }
  if (!(await store.deleteThread(thread.id))) {
    throw new CoreError('The thread was not deleted: it may already be gone, or you may not be allowed to delete it.');
  }
  return thread;
}

/** A thread as the board lists it. A team's board (core/teamThreads.ts) lists its threads the same way. */
export type ThreadSummary<T extends Pick<ProjectThread, 'id' | 'createdAt'> = ProjectThread> = T & {
  /** Posts after the opening one. */
  replies: number;
  /** When its newest post was written, or when it was started if it has none. */
  lastActivityAt: string;
};

/**
 * The board's list: each thread with its reply count and last activity,
 * newest activity first. `posts` needs only each post's thread and time.
 */
export function summarizeThreads<T extends Pick<ProjectThread, 'id' | 'createdAt'>>(
  threads: readonly T[],
  posts: readonly Pick<ProjectPost, 'threadId' | 'createdAt'>[],
): ThreadSummary<T>[] {
  const byThread = new Map<string, { count: number; last: string }>();
  for (const p of posts) {
    const now = byThread.get(p.threadId) ?? { count: 0, last: '' };
    byThread.set(p.threadId, { count: now.count + 1, last: p.createdAt > now.last ? p.createdAt : now.last });
  }
  return threads
    .map((t) => {
      const seen = byThread.get(t.id);
      return {
        ...t,
        replies: Math.max(0, (seen?.count ?? 0) - 1),
        lastActivityAt: seen && seen.last > t.createdAt ? seen.last : t.createdAt,
      };
    })
    .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || b.createdAt.localeCompare(a.createdAt));
}

/** "1 thread", "3 threads". */
export function threadCountWords(count: number): string {
  return `${count} ${count === 1 ? 'thread' : 'threads'}`;
}

/** "1 reply", "No replies yet". */
export function replyCountWords(count: number): string {
  if (count === 0) return 'No replies yet';
  return `${count} ${count === 1 ? 'reply' : 'replies'}`;
}

/** What a project's Reporting pod counts about its discussion (WC-334). */
export interface ProjectReport {
  threads: number;
  /** Posts other than a thread's opening post. */
  replies: number;
  /** Different members who wrote a post, opening posts included. */
  posters: number;
}

/**
 * The numbers for one project's discussion, from its threads and their posts.
 * A post whose author's account is gone still counts as a post, but not as a
 * poster.
 */
export function reportThreads(threads: readonly unknown[], posts: readonly Pick<ProjectPost, 'createdBy' | 'opening'>[]): ProjectReport {
  return {
    threads: threads.length,
    replies: posts.filter((p) => !p.opening).length,
    posters: new Set(posts.flatMap((p) => (p.createdBy === null ? [] : [p.createdBy]))).size,
  };
}

/** "3 threads, 7 replies, 4 members posting". */
export function reportWords({ threads, replies, posters }: ProjectReport): string {
  return `${threadCountWords(threads)}, ${replies} ${replies === 1 ? 'reply' : 'replies'}, ${posters} ${posters === 1 ? 'member' : 'members'} posting`;
}
