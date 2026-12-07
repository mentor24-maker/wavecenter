import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  deletePost,
  deleteThread,
  editPost,
  mayDeletePost,
  mayDeleteThread,
  mayEditPost,
  POST_BODY_MAX,
  replyCountWords,
  replyToThread,
  reportThreads,
  reportWords,
  startThread,
  summarizeThreads,
  THREAD_TITLE_MAX,
  threadCountWords,
} from './projectThreads.ts';
import { MemoryEngagementStore } from './memoryEngagementStore.ts';
import { projectThreadData, MemoryProjectThreadStore } from './memoryProjectThreadStore.ts';

const DANE = { memberId: 'dane', isAdmin: false };
const OTHER = { memberId: 'other', isAdmin: false };
const ADMIN = { memberId: 'admin', isAdmin: true };

function projects() {
  const data = projectThreadData(['project-1', 'project-2']);
  return {
    data,
    dane: new MemoryProjectThreadStore(data, 'dane'),
    other: new MemoryProjectThreadStore(data, 'other'),
    admin: new MemoryProjectThreadStore(data, 'admin', true),
  };
}

test('startThread saves the thread and its opening post together, trimmed, in the member’s name, naming the tool', async () => {
  const { data, dane } = projects();
  const { thread, post } = await startThread(dane, 'project-1', '  How should votes count? ', '  **Bold** start ', 'wavecenter');
  assert.deepEqual([thread.projectId, thread.title, thread.createdBy, thread.tool], ['project-1', 'How should votes count?', 'dane', 'wavecenter']);
  assert.deepEqual([post.threadId, post.body, post.createdBy, post.opening], [thread.id, '**Bold** start', 'dane', true]);
  assert.equal(data.threads.length, 1);
  assert.equal(data.posts.length, 1);
});

test('startThread refuses a blank or over-long title, a blank or over-long message, a missing tool and an unknown project', async () => {
  const { data, dane } = projects();
  await assert.rejects(startThread(dane, 'project-1', '  ', 'words', 'wavecenter'), /A thread needs a title/);
  await assert.rejects(startThread(dane, 'project-1', 'x'.repeat(THREAD_TITLE_MAX + 1), 'words', 'wavecenter'), /at most 120 characters; this one has 121/);
  await assert.rejects(startThread(dane, 'project-1', 'Title', '   ', 'wavecenter'), /The opening message needs some words/);
  await assert.rejects(startThread(dane, 'project-1', 'Title', 'x'.repeat(POST_BODY_MAX + 1), 'wavecenter'), /can be at most 10,000/);
  await assert.rejects(startThread(dane, 'project-1', 'Title', 'words', ''), /must name the tool/);
  await assert.rejects(startThread(dane, 'gone', 'Title', 'words', 'wavecenter'), /project was not found/);
  await assert.rejects(startThread(dane, undefined, 'Title', 'words', 'wavecenter'), /project was not found/);
  assert.equal(data.threads.length, 0);
  const longest = await startThread(dane, 'project-1', 'x'.repeat(THREAD_TITLE_MAX), 'x'.repeat(POST_BODY_MAX), 'wavecenter');
  assert.equal(longest.thread.title.length, THREAD_TITLE_MAX);
});

test('a failed save throws, so the screen can say so and keep what was typed', async () => {
  const { data, dane } = projects();
  dane.failNext = true;
  await assert.rejects(startThread(dane, 'project-1', 'Title', 'words', 'wavecenter'), /database refused/);
  assert.equal(data.threads.length, 0);
  const { thread } = await startThread(dane, 'project-1', 'Title', 'words', 'wavecenter');
  dane.failNext = true;
  await assert.rejects(replyToThread(dane, thread.id, 'a reply', 'wavecenter'), /database refused/);
  assert.equal(data.posts.length, 1);
});

test('any member replies to any thread, in their own name; replies are read oldest first', async () => {
  const { dane, other } = projects();
  const { thread } = await startThread(dane, 'project-1', 'Title', 'opening', 'wavecenter');
  const r1 = await replyToThread(other, thread.id, ' first reply ', 'wavecenter');
  const r2 = await replyToThread(dane, thread.id, 'second reply', 'wavecenter');
  assert.deepEqual([r1.body, r1.createdBy, r1.opening], ['first reply', 'other', false]);
  assert.deepEqual((await dane.listPosts(thread.id)).map((p) => p.body), ['opening', 'first reply', 'second reply']);
  await assert.rejects(replyToThread(other, thread.id, '  ', 'wavecenter'), /A reply needs some words/);
  await assert.rejects(replyToThread(other, 'no-such-thread', 'words', 'wavecenter'), /thread was not found/);
  await assert.rejects(replyToThread(other, thread.id, 'words', ' '), /must name the tool/);
});

test('a member edits only their own posts, the opening one included; an admin cannot edit someone else’s', async () => {
  const { dane, other, admin } = projects();
  const { thread, post } = await startThread(dane, 'project-1', 'Title', 'opening', 'wavecenter');
  const reply = await replyToThread(other, thread.id, 'reply', 'wavecenter');
  const edited = await editPost(dane, post.id, ' opening, edited ', DANE, 'wavecenter');
  assert.equal(edited.body, 'opening, edited');
  assert.equal((await editPost(other, reply.id, 'reply, edited', OTHER, 'wavecenter')).body, 'reply, edited');
  await assert.rejects(editPost(dane, reply.id, 'not mine', DANE, 'wavecenter'), /Only the member who wrote a post can change it/);
  await assert.rejects(editPost(admin, reply.id, 'not mine', ADMIN, 'wavecenter'), /Only the member who wrote a post/);
  await assert.rejects(editPost(dane, post.id, '  ', DANE, 'wavecenter'), /needs some words/);
  await assert.rejects(editPost(dane, 'gone', 'words', DANE, 'wavecenter'), /post was not found/);
});

test('an edit the database quietly skipped is a refusal, never taken as saved', async () => {
  const { data, dane } = projects();
  const { post } = await startThread(dane, 'project-1', 'Title', 'opening', 'wavecenter');
  // A store acting as someone else, while core believes it is Dane: the database's own rule refuses.
  const wrongSession = new MemoryProjectThreadStore(data, 'other');
  await assert.rejects(editPost(wrongSession, post.id, 'words', DANE, 'wavecenter'), /was not saved/);
  assert.equal(data.posts[0].body, 'opening');
});

test('a reply is deleted by its writer or an admin, and by nobody else', async () => {
  const { data, dane, other, admin } = projects();
  const { thread } = await startThread(dane, 'project-1', 'Title', 'opening', 'wavecenter');
  const r1 = await replyToThread(other, thread.id, 'one', 'wavecenter');
  const r2 = await replyToThread(other, thread.id, 'two', 'wavecenter');
  await assert.rejects(deletePost(dane, r1.id, DANE, 'wavecenter'), /Only the member who wrote a reply, or an admin/);
  await deletePost(other, r1.id, OTHER, 'wavecenter');
  await deletePost(admin, r2.id, ADMIN, 'wavecenter');
  assert.deepEqual(data.posts.map((p) => p.body), ['opening']);
  await assert.rejects(deletePost(admin, r2.id, ADMIN, 'wavecenter'), /post was not found/);
});

test('the opening post is never deleted on its own: deleting it is deleting the thread', async () => {
  const { dane, admin } = projects();
  const { post } = await startThread(dane, 'project-1', 'Title', 'opening', 'wavecenter');
  await assert.rejects(deletePost(dane, post.id, DANE, 'wavecenter'), /goes only with its thread/);
  await assert.rejects(deletePost(admin, post.id, ADMIN, 'wavecenter'), /goes only with its thread/);
  assert.equal(mayDeletePost(post, ADMIN), false);
});

test('a thread is deleted, with its posts, by its starter while nobody else has replied, and by an admin any time', async () => {
  const { data, dane, other, admin } = projects();
  const lonely = await startThread(dane, 'project-1', 'Lonely', 'opening', 'wavecenter');
  await replyToThread(dane, lonely.thread.id, 'my own follow-up', 'wavecenter');
  await assert.rejects(deleteThread(other, lonely.thread.id, OTHER, 'wavecenter'), /Only the member who started a thread, or an admin/);
  await deleteThread(dane, lonely.thread.id, DANE, 'wavecenter');
  assert.equal(data.threads.length, 0);
  assert.equal(data.posts.length, 0);

  const busy = await startThread(dane, 'project-1', 'Busy', 'opening', 'wavecenter');
  await replyToThread(other, busy.thread.id, 'a reply', 'wavecenter');
  await assert.rejects(deleteThread(dane, busy.thread.id, DANE, 'wavecenter'), /Other members have replied, so only an admin/);
  await deleteThread(admin, busy.thread.id, ADMIN, 'wavecenter');
  assert.equal(data.threads.length, 0);
  assert.equal(data.posts.length, 0);
  await assert.rejects(deleteThread(admin, busy.thread.id, ADMIN, 'wavecenter'), /thread was not found/);
});

test('the may-rules: edit is the writer’s alone; a former member’s post is nobody’s to edit', () => {
  assert.equal(mayEditPost({ createdBy: 'dane' }, DANE), true);
  assert.equal(mayEditPost({ createdBy: 'dane' }, ADMIN), false);
  assert.equal(mayEditPost({ createdBy: null }, DANE), false);
  assert.equal(mayDeletePost({ createdBy: null, opening: false }, ADMIN), true);
  assert.equal(mayDeletePost({ createdBy: null, opening: false }, DANE), false);
  assert.equal(mayDeleteThread({ createdBy: 'dane' }, [{ createdBy: 'dane' }], DANE), true);
  assert.equal(mayDeleteThread({ createdBy: 'dane' }, [{ createdBy: 'dane' }, { createdBy: null }], DANE), false);
  assert.equal(mayDeleteThread({ createdBy: null }, [], ADMIN), true);
});

test('the board lists threads newest activity first, with reply counts', async () => {
  const { data, dane, other } = projects();
  const a = await startThread(dane, 'project-1', 'A', 'opening', 'wavecenter');
  const b = await startThread(other, 'project-1', 'B', 'opening', 'wavecenter');
  await replyToThread(other, a.thread.id, 'reply to A', 'wavecenter');
  const listed = summarizeThreads(data.threads, data.posts);
  assert.deepEqual(listed.map((t) => [t.title, t.replies]), [['A', 1], ['B', 0]]);
  assert.ok(listed[0].lastActivityAt > a.thread.createdAt);
  assert.equal(listed[1].lastActivityAt, b.thread.createdAt);
  assert.deepEqual(summarizeThreads([], []), []);
});

test('count words read naturally', () => {
  assert.equal(threadCountWords(1), '1 thread');
  assert.equal(threadCountWords(3), '3 threads');
  assert.equal(replyCountWords(0), 'No replies yet');
  assert.equal(replyCountWords(1), '1 reply');
  assert.equal(replyCountWords(2), '2 replies');
});

// The game layer: starting a thread and replying earn points (WC-318,
// supabase/migrations/20261201190000_score_forum_threads_and_replies.sql).

function scoredProject() {
  const ledger = new MemoryEngagementStore();
  const data = projectThreadData(['project-1']);
  return {
    ledger,
    data,
    dane: new MemoryProjectThreadStore(data, 'dane', false, ledger),
    other: new MemoryProjectThreadStore(data, 'other', false, ledger),
    admin: new MemoryProjectThreadStore(data, 'admin', true, ledger),
    // The service key: nobody signed in.
    service: new MemoryProjectThreadStore(data, null, false, ledger),
  };
}

const scored = (ledger: MemoryEngagementStore, kind: string) => ledger.rows.filter((e) => e.kind === kind).map((e) => [e.memberId, e.points, e.tool, e.taskId]);

test('starting a thread records one engagement for its starter, naming the tool, and its opening post none; a refused or failed one, or a service-key one, records none', async () => {
  const { ledger, data, dane, service } = scoredProject();
  const worth = (await ledger.rules()).find((r) => r.kind === 'started_a_project_thread')!.points;
  assert.equal(worth, 1);

  await startThread(dane, 'project-1', 'How should votes count?', 'The opening message.', 'project-tool');
  assert.deepEqual(scored(ledger, 'started_a_project_thread'), [['dane', worth, 'project-tool', null]]);
  // The opening post is part of starting the thread: one point, not two.
  assert.deepEqual(scored(ledger, 'replied_in_a_project_thread'), []);
  assert.equal(ledger.rows.length, 1);

  // Refused by core: nothing saved, nothing recorded.
  await assert.rejects(startThread(dane, 'project-1', '  ', 'words', 'wavecenter'), /needs a title/);
  await assert.rejects(startThread(dane, 'gone', 'Title', 'words', 'wavecenter'), /project was not found/);
  // Refused by the database.
  dane.failNext = true;
  await assert.rejects(startThread(dane, 'project-1', 'Title', 'words', 'wavecenter'), /database refused/);
  assert.equal(ledger.rows.length, 1);

  // If the engagement cannot be written, the thread is not saved either.
  ledger.failInsert = true;
  await assert.rejects(startThread(dane, 'project-1', 'Unscored', 'words', 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.deepEqual(data.threads.map((t) => t.title), ['How should votes count?']);
  assert.equal(data.posts.length, 1);

  // A service-key write (nobody signed in) saves the thread and scores nothing.
  await startThread(service, 'project-1', 'Imported', 'words', 'import-tool');
  assert.equal(data.threads.length, 2);
  assert.equal(ledger.rows.length, 1);
});

test('each reply records one engagement for its writer, naming the tool; a refused or failed one, an edit, a delete, or a service-key one, records none', async () => {
  const { ledger, data, dane, other, admin, service } = scoredProject();
  const worth = (await ledger.rules()).find((r) => r.kind === 'replied_in_a_project_thread')!.points;
  assert.equal(worth, 1);
  const { thread } = await startThread(dane, 'project-1', 'Title', 'opening', 'wavecenter');

  const r1 = await replyToThread(other, thread.id, 'first reply', 'reply-tool');
  await replyToThread(dane, thread.id, 'my own follow-up', 'wavecenter');
  assert.deepEqual(scored(ledger, 'replied_in_a_project_thread'), [['other', worth, 'reply-tool', null], ['dane', worth, 'wavecenter', null]]);

  // Refused by core or by the database: nothing recorded.
  await assert.rejects(replyToThread(other, thread.id, '  ', 'wavecenter'), /needs some words/);
  await assert.rejects(replyToThread(other, 'no-such-thread', 'words', 'wavecenter'), /thread was not found/);
  other.failNext = true;
  await assert.rejects(replyToThread(other, thread.id, 'words', 'wavecenter'), /database refused/);
  // If the engagement cannot be written, the reply is not saved either.
  ledger.failInsert = true;
  await assert.rejects(replyToThread(other, thread.id, 'unscored', 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.equal(data.posts.length, 3);

  // Editing and deleting earn nothing yet.
  await editPost(other, r1.id, 'first reply, edited', OTHER, 'wavecenter');
  await deletePost(admin, r1.id, ADMIN, 'wavecenter');

  // A service-key reply (nobody signed in) is saved and scores nothing.
  await replyToThread(service, thread.id, 'imported reply', 'import-tool');
  assert.equal(data.posts.length, 3);
  assert.equal(scored(ledger, 'replied_in_a_project_thread').length, 2);
  assert.deepEqual(ledger.rows.map((e) => e.kind), ['started_a_project_thread', 'replied_in_a_project_thread', 'replied_in_a_project_thread']);
});

test('the migration scores a new thread for its signed-in starter, and only a post that is not the opening one as a reply', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261204180000_rename_forum_to_projects.sql', import.meta.url), 'utf8');
  assert.match(sql, /if new\.created_by is not null and new\.created_by = auth\.uid\(\) then\s+perform public\.record_engagement\(new\.created_by, 'started_a_project_thread', new\.tool, null\);/);
  assert.match(sql, /if not new\.opening and new\.created_by is not null and new\.created_by = auth\.uid\(\) then\s+perform public\.record_engagement\(new\.created_by, 'replied_in_a_project_thread', new\.tool, null\);/);
  // The triggers and the nobody-calls-it-directly grants come from the original migration; the rename keeps both (alter ... rename), so they are proved there under the old names, and the rename must not drop or loosen them.
  const original = readFileSync(new URL('../supabase/migrations/20261201190000_score_forum_threads_and_replies.sql', import.meta.url), 'utf8');
  assert.match(original, /create trigger forum_threads_score\s+after insert on public\.forum_threads/);
  assert.match(original, /create trigger forum_posts_score\s+after insert on public\.forum_posts/);
  for (const fn of ['forum_threads_score', 'forum_posts_score']) {
    assert.match(original, new RegExp(`revoke execute on function public\\.${fn}\\(\\) from public, anon, authenticated;`), `${fn}: nobody calls it directly`);
  }
  assert.doesNotMatch(sql, /drop (trigger|function)|grant execute/i);
});

test('a report counts threads, replies without opening posts, and each member once', () => {
  const post = (createdBy: string | null, opening = false) => ({ createdBy, opening });
  assert.deepEqual(reportThreads([], []), { threads: 0, replies: 0, posters: 0 });
  // A thread nobody has replied to.
  assert.deepEqual(reportThreads(['t1'], [post('dane', true)]), { threads: 1, replies: 0, posters: 1 });
  // One member posting many times is one poster.
  assert.deepEqual(reportThreads(['t1', 't2'], [post('dane', true), post('dane'), post('dane'), post('dane', true)]), { threads: 2, replies: 2, posters: 1 });
  // A post with no author counts as a post, not as a poster.
  assert.deepEqual(reportThreads(['t1'], [post(null, true), post(null), post('other')]), { threads: 1, replies: 2, posters: 1 });
});

test('a report is worded with singulars and plurals', () => {
  assert.equal(reportWords({ threads: 1, replies: 1, posters: 1 }), '1 thread, 1 reply, 1 member posting');
  assert.equal(reportWords({ threads: 3, replies: 7, posters: 4 }), '3 threads, 7 replies, 4 members posting');
  assert.equal(reportWords({ threads: 2, replies: 0, posters: 0 }), '2 threads, 0 replies, 0 members posting');
});
