/**
 * A `ProjectThreadStore` (core/projectThreads.ts) that keeps threads and posts in
 * memory, acting as one member. Core's tests use it so the rules can be
 * checked without a database. Like the real tables, it sets the writer and
 * the times itself, marks a thread's first post as its opening one, and
 * repeats row-level security: an edit of someone else's post, or a delete
 * the member may not make, saves nothing (and comes back as null or false,
 * the way a quietly skipped write does). Deleting a thread deletes its posts.
 * Two stores given the same `data` are two members looking at one Projects.
 *
 * Given an engagement store, it scores starting a thread and replying the
 * way the tables' game-layer triggers do
 * (supabase/migrations/20261201190000_score_forum_threads_and_replies.sql):
 * each thread started records one "started_a_project_thread" engagement for
 * its starter, and each reply (never the opening post) one
 * "replied_in_a_project_thread" for its writer, each naming the tool. A store
 * acting with nobody signed in (`memberId` null, a service-key write) saves
 * unscored. If the engagement cannot be written, nothing is saved either.
 */
import type { ProjectPost, ProjectThread, ProjectThreadStore, NewPostRow, NewThreadRow } from './projectThreads.ts';
import { recordEngagement, type EngagementStore } from './game.ts';

let next = 1;
let tick = 0;

/** A fresh, always-later time, so "oldest first" and "newest activity" are never ties. */
function now(): string {
  tick += 1;
  return new Date(Date.UTC(2026, 11, 1, 12, 0, 0, tick)).toISOString();
}

export interface ProjectThreadData {
  projectIds: Set<string>;
  threads: ProjectThread[];
  posts: ProjectPost[];
}

export function projectThreadData(projectIds: string[] = ['project-1']): ProjectThreadData {
  return { projectIds: new Set(projectIds), threads: [], posts: [] };
}

export class MemoryProjectThreadStore implements ProjectThreadStore {
  readonly data: ProjectThreadData;
  private readonly memberId: string | null;
  private readonly isAdmin: boolean;
  private readonly engagements: EngagementStore | null;
  /** When set, the next save fails the way a refused database call does. */
  failNext = false;

  constructor(data: ProjectThreadData = projectThreadData(), memberId: string | null = 'member-1', isAdmin = false, engagements: EngagementStore | null = null) {
    this.data = data;
    this.memberId = memberId;
    this.isAdmin = isAdmin;
    this.engagements = engagements;
  }

  /** Score as the trigger does, before anything is kept: if this fails, nothing is saved, as in one transaction. */
  private async score(kind: 'started_a_project_thread' | 'replied_in_a_project_thread', tool: string) {
    if (this.engagements && this.memberId) await recordEngagement(this.engagements, { memberId: this.memberId, kind, tool });
  }

  private maybeFail(what: string) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error(`The database refused to ${what}.`);
    }
  }

  async projectExists(projectId: string) {
    return this.data.projectIds.has(projectId);
  }

  async startThread(row: NewThreadRow) {
    this.maybeFail('start the thread');
    const at = now();
    const thread: ProjectThread = {
      id: `thread-${next++}`,
      projectId: row.projectId,
      title: row.title,
      createdBy: this.memberId,
      tool: row.tool,
      createdAt: at,
      updatedAt: at,
    };
    const post: ProjectPost = {
      id: `post-${next++}`,
      threadId: thread.id,
      body: row.body,
      createdBy: this.memberId,
      tool: row.tool,
      opening: true,
      createdAt: at,
      updatedAt: at,
    };
    await this.score('started_a_project_thread', row.tool);
    this.data.threads.push(thread);
    this.data.posts.push(post);
    return { thread: { ...thread }, post: { ...post } };
  }

  async getThread(id: string) {
    const t = this.data.threads.find((x) => x.id === id);
    return t ? { ...t } : null;
  }

  async listPosts(threadId: string) {
    return this.data.posts.filter((p) => p.threadId === threadId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((p) => ({ ...p }));
  }

  async getPost(id: string) {
    const p = this.data.posts.find((x) => x.id === id);
    return p ? { ...p } : null;
  }

  async insertPost(row: NewPostRow) {
    this.maybeFail('save the reply');
    if (!this.data.threads.some((t) => t.id === row.threadId)) throw new Error('The database refused to save the reply: the thread is gone.');
    const at = now();
    const post: ProjectPost = {
      id: `post-${next++}`,
      threadId: row.threadId,
      body: row.body,
      createdBy: this.memberId,
      tool: row.tool,
      opening: !this.data.posts.some((p) => p.threadId === row.threadId),
      createdAt: at,
      updatedAt: at,
    };
    if (!post.opening) await this.score('replied_in_a_project_thread', row.tool);
    this.data.posts.push(post);
    return { ...post };
  }

  async updatePost(id: string, body: string, tool: string) {
    this.maybeFail('save the post');
    const p = this.data.posts.find((x) => x.id === id);
    if (!p || p.createdBy !== this.memberId) return null;
    Object.assign(p, { body, tool, updatedAt: now() });
    return { ...p };
  }

  async deletePost(id: string) {
    this.maybeFail('delete the reply');
    const p = this.data.posts.find((x) => x.id === id);
    if (!p || p.opening || !(this.isAdmin || p.createdBy === this.memberId)) return false;
    this.data.posts.splice(this.data.posts.indexOf(p), 1);
    return true;
  }

  async deleteThread(id: string) {
    this.maybeFail('delete the thread');
    const t = this.data.threads.find((x) => x.id === id);
    if (!t) return false;
    const others = this.data.posts.some((p) => p.threadId === id && p.createdBy !== this.memberId);
    if (!this.isAdmin && (t.createdBy !== this.memberId || others)) return false;
    this.data.threads.splice(this.data.threads.indexOf(t), 1);
    for (let i = this.data.posts.length - 1; i >= 0; i--) if (this.data.posts[i].threadId === id) this.data.posts.splice(i, 1);
    return true;
  }
}
