/**
 * A `TeamThreadStore` (core/teamThreads.ts) that keeps threads and posts in
 * memory, acting as one member, for core's tests. It behaves like the real
 * tables (see core/memoryProjectThreadStore.ts, which it follows): it sets the
 * writer and the times itself, marks a thread's first post as its opening
 * one, repeats row-level security (an edit or delete the member may not make
 * saves nothing and comes back as null or false), and deleting a thread
 * deletes its posts. `deleteTeam` does what deleting a team does: its
 * threads and their posts go too. Given an engagement store, it scores the
 * same two actions a project board does (`started_a_project_thread`,
 * `replied_in_a_project_thread`).
 */
import type { NewTeamPostRow, NewTeamThreadRow, TeamPost, TeamThread, TeamThreadStore } from './teamThreads.ts';
import { recordEngagement, type EngagementStore } from './game.ts';

let next = 1;
let tick = 0;

function now(): string {
  tick += 1;
  return new Date(Date.UTC(2026, 11, 6, 12, 0, 0, tick)).toISOString();
}

export interface TeamThreadData {
  teamIds: Set<string>;
  threads: TeamThread[];
  posts: TeamPost[];
}

export function teamThreadData(teamIds: string[] = ['team-1']): TeamThreadData {
  return { teamIds: new Set(teamIds), threads: [], posts: [] };
}

/** What deleting a team does to its board: the threads and their posts go with it. */
export function deleteTeam(data: TeamThreadData, teamId: string): void {
  data.teamIds.delete(teamId);
  const gone = new Set(data.threads.filter((t) => t.teamId === teamId).map((t) => t.id));
  data.threads = data.threads.filter((t) => !gone.has(t.id));
  data.posts = data.posts.filter((p) => !gone.has(p.threadId));
}

export class MemoryTeamThreadStore implements TeamThreadStore {
  readonly data: TeamThreadData;
  private readonly memberId: string | null;
  private readonly isAdmin: boolean;
  private readonly engagements: EngagementStore | null;
  /** When set, the next save fails the way a refused database call does. */
  failNext = false;

  constructor(data: TeamThreadData = teamThreadData(), memberId: string | null = 'member-1', isAdmin = false, engagements: EngagementStore | null = null) {
    this.data = data;
    this.memberId = memberId;
    this.isAdmin = isAdmin;
    this.engagements = engagements;
  }

  private async score(kind: 'started_a_project_thread' | 'replied_in_a_project_thread', tool: string) {
    if (this.engagements && this.memberId) await recordEngagement(this.engagements, { memberId: this.memberId, kind, tool });
  }

  private maybeFail(what: string) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error(`The database refused to ${what}.`);
    }
  }

  async teamExists(teamId: string) {
    return this.data.teamIds.has(teamId);
  }

  async startThread(row: NewTeamThreadRow) {
    this.maybeFail('start the thread');
    const at = now();
    const thread: TeamThread = { id: `team-thread-${next++}`, teamId: row.teamId, title: row.title, createdBy: this.memberId, tool: row.tool, createdAt: at, updatedAt: at };
    const post: TeamPost = { id: `team-post-${next++}`, threadId: thread.id, body: row.body, createdBy: this.memberId, tool: row.tool, opening: true, createdAt: at, updatedAt: at };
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

  async insertPost(row: NewTeamPostRow) {
    this.maybeFail('save the reply');
    if (!this.data.threads.some((t) => t.id === row.threadId)) throw new Error('The database refused to save the reply: the thread is gone.');
    const at = now();
    const post: TeamPost = {
      id: `team-post-${next++}`,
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
