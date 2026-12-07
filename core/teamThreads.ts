/**
 * A team's discussion board (WC-327, Dane, 2026-12-06: "There should be a
 * discussion forum for every team, as well as all the other functionality
 * proposed for projects."). It follows a project's board exactly
 * (core/projectThreads.ts, WC-317): a thread sits under one team, its opening
 * message is its first post, every reply is another post, and the rules for
 * who may write, edit and delete are the same ones, so this file reuses them
 * rather than repeating them. A role must also have "View teams" to use the
 * board (the page checks it; the database repeats it).
 *
 * Deleting a team deletes its threads and their posts. Starting a thread and
 * replying earn the same two granular actions as on a project's board.
 *
 * Core does not know about Supabase: it talks to a `TeamThreadStore`, a thin
 * adapter a client supplies. The plain-words description of the tables is
 * docs/DATA_MODEL.md.
 */
import { CoreError, requireTool } from './tool.ts';
import {
  mayDeletePost,
  mayDeleteThread,
  mayEditPost,
  requirePostBody,
  requireThreadTitle,
  type ProjectPost,
} from './projectThreads.ts';
import type { ProjectActor } from './projects.ts';

export { mayDeletePost, mayDeleteThread, mayEditPost };

/** A team's post is the same shape as a project's. */
export type TeamPost = ProjectPost;

/** One row of `team_threads`, in core's own names. */
export interface TeamThread {
  id: string;
  teamId: string;
  title: string;
  /** The member who started it; null once their account is deleted. */
  createdBy: string | null;
  tool: string;
  createdAt: string;
  updatedAt: string;
}

/** What a new thread writes: the thread and its opening post, in one save. */
export interface NewTeamThreadRow {
  teamId: string;
  title: string;
  body: string;
  tool: string;
}

/** What a reply writes. The writer is the signed-in member. */
export interface NewTeamPostRow {
  threadId: string;
  body: string;
  tool: string;
}

/** What core needs from storage. A write the database refused or quietly skipped is thrown, never taken as done. */
export interface TeamThreadStore {
  /** Whether the team is there for this member to read. */
  teamExists(teamId: string): Promise<boolean>;
  startThread(row: NewTeamThreadRow): Promise<{ thread: TeamThread; post: TeamPost }>;
  getThread(id: string): Promise<TeamThread | null>;
  /** The thread's posts, oldest first. */
  listPosts(threadId: string): Promise<TeamPost[]>;
  getPost(id: string): Promise<TeamPost | null>;
  insertPost(row: NewTeamPostRow): Promise<TeamPost>;
  /** Change a post's words on behalf of `tool`. Returns null if nothing was saved. */
  updatePost(id: string, body: string, tool: string): Promise<TeamPost | null>;
  /** Delete one reply. Returns false if nothing was deleted. */
  deletePost(id: string): Promise<boolean>;
  /** Delete a thread and every post in it. Returns false if nothing was deleted. */
  deleteThread(id: string): Promise<boolean>;
}

/** Start a thread under a team, with its opening post, on behalf of `tool`. Any member who may view teams may. */
export async function startTeamThread(store: TeamThreadStore, teamId: unknown, title: unknown, body: unknown, tool: string): Promise<{ thread: TeamThread; post: TeamPost }> {
  const row: NewTeamThreadRow = {
    tool: requireTool(tool),
    title: requireThreadTitle(title),
    body: requirePostBody(body, 'The opening message'),
    teamId: typeof teamId === 'string' ? teamId : '',
  };
  if (!row.teamId || !(await store.teamExists(row.teamId))) {
    throw new CoreError('That team was not found. It may have been deleted; go back to the Teams and choose another.');
  }
  return store.startThread(row);
}

async function findThread(store: TeamThreadStore, threadId: unknown): Promise<TeamThread> {
  const thread = typeof threadId === 'string' && threadId ? await store.getThread(threadId) : null;
  if (!thread) throw new CoreError('That thread was not found. It may have been deleted; reload the board.');
  return thread;
}

async function findPost(store: TeamThreadStore, postId: unknown): Promise<TeamPost> {
  const post = typeof postId === 'string' && postId ? await store.getPost(postId) : null;
  if (!post) throw new CoreError('That post was not found. It may have been deleted; reload the thread.');
  return post;
}

/** Reply to a thread on behalf of `tool`, in the member's own name. */
export async function replyToTeamThread(store: TeamThreadStore, threadId: unknown, body: unknown, tool: string): Promise<TeamPost> {
  const named = requireTool(tool);
  const words = requirePostBody(body, 'A reply');
  const thread = await findThread(store, threadId);
  return store.insertPost({ threadId: thread.id, body: words, tool: named });
}

/** Change a post's words on behalf of `tool`. Only its writer may. */
export async function editTeamPost(store: TeamThreadStore, postId: unknown, body: unknown, actor: ProjectActor, tool: string): Promise<TeamPost> {
  const named = requireTool(tool);
  const words = requirePostBody(body);
  const post = await findPost(store, postId);
  if (!mayEditPost(post, actor)) throw new CoreError('Only the member who wrote a post can change it.');
  const saved = await store.updatePost(post.id, words, named);
  if (!saved) throw new CoreError('The post was not saved: it may have been deleted, or you may not be allowed to change it.');
  return saved;
}

/** Delete one reply on behalf of `tool`. Its writer or an admin may; the opening post goes only with its thread. */
export async function deleteTeamPost(store: TeamThreadStore, postId: unknown, actor: ProjectActor, tool: string): Promise<void> {
  requireTool(tool);
  const post = await findPost(store, postId);
  if (post.opening) throw new CoreError('The opening message goes only with its thread: delete the thread instead, or edit the message.');
  if (!mayDeletePost(post, actor)) throw new CoreError('Only the member who wrote a reply, or an admin, can delete it.');
  if (!(await store.deletePost(post.id))) {
    throw new CoreError('The reply was not deleted: it may already be gone, or you may not be allowed to delete it.');
  }
}

/** Delete a thread and every post in it, on behalf of `tool`. An admin, or its starter while every post is theirs. */
export async function deleteTeamThread(store: TeamThreadStore, threadId: unknown, actor: ProjectActor, tool: string): Promise<TeamThread> {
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
