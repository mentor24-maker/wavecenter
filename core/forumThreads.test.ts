import test from 'node:test';
import assert from 'node:assert/strict';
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
  startThread,
  summarizeThreads,
  THREAD_TITLE_MAX,
  threadCountWords,
} from './forumThreads.ts';
import { forumThreadData, MemoryForumThreadStore } from './memoryForumThreadStore.ts';

const DANE = { memberId: 'dane', isAdmin: false };
const OTHER = { memberId: 'other', isAdmin: false };
const ADMIN = { memberId: 'admin', isAdmin: true };

function forum() {
  const data = forumThreadData(['topic-1', 'topic-2']);
  return {
    data,
    dane: new MemoryForumThreadStore(data, 'dane'),
    other: new MemoryForumThreadStore(data, 'other'),
    admin: new MemoryForumThreadStore(data, 'admin', true),
  };
}

test('startThread saves the thread and its opening post together, trimmed, in the member’s name, naming the tool', async () => {
  const { data, dane } = forum();
  const { thread, post } = await startThread(dane, 'topic-1', '  How should votes count? ', '  **Bold** start ', 'wavecenter');
  assert.deepEqual([thread.topicId, thread.title, thread.createdBy, thread.tool], ['topic-1', 'How should votes count?', 'dane', 'wavecenter']);
  assert.deepEqual([post.threadId, post.body, post.createdBy, post.opening], [thread.id, '**Bold** start', 'dane', true]);
  assert.equal(data.threads.length, 1);
  assert.equal(data.posts.length, 1);
});

test('startThread refuses a blank or over-long title, a blank or over-long message, a missing tool and an unknown topic', async () => {
  const { data, dane } = forum();
  await assert.rejects(startThread(dane, 'topic-1', '  ', 'words', 'wavecenter'), /A thread needs a title/);
  await assert.rejects(startThread(dane, 'topic-1', 'x'.repeat(THREAD_TITLE_MAX + 1), 'words', 'wavecenter'), /at most 120 characters; this one has 121/);
  await assert.rejects(startThread(dane, 'topic-1', 'Title', '   ', 'wavecenter'), /The opening message needs some words/);
  await assert.rejects(startThread(dane, 'topic-1', 'Title', 'x'.repeat(POST_BODY_MAX + 1), 'wavecenter'), /can be at most 10,000/);
  await assert.rejects(startThread(dane, 'topic-1', 'Title', 'words', ''), /must name the tool/);
  await assert.rejects(startThread(dane, 'gone', 'Title', 'words', 'wavecenter'), /topic was not found/);
  await assert.rejects(startThread(dane, undefined, 'Title', 'words', 'wavecenter'), /topic was not found/);
  assert.equal(data.threads.length, 0);
  const longest = await startThread(dane, 'topic-1', 'x'.repeat(THREAD_TITLE_MAX), 'x'.repeat(POST_BODY_MAX), 'wavecenter');
  assert.equal(longest.thread.title.length, THREAD_TITLE_MAX);
});

test('a failed save throws, so the screen can say so and keep what was typed', async () => {
  const { data, dane } = forum();
  dane.failNext = true;
  await assert.rejects(startThread(dane, 'topic-1', 'Title', 'words', 'wavecenter'), /database refused/);
  assert.equal(data.threads.length, 0);
  const { thread } = await startThread(dane, 'topic-1', 'Title', 'words', 'wavecenter');
  dane.failNext = true;
  await assert.rejects(replyToThread(dane, thread.id, 'a reply', 'wavecenter'), /database refused/);
  assert.equal(data.posts.length, 1);
});

test('any member replies to any thread, in their own name; replies are read oldest first', async () => {
  const { dane, other } = forum();
  const { thread } = await startThread(dane, 'topic-1', 'Title', 'opening', 'wavecenter');
  const r1 = await replyToThread(other, thread.id, ' first reply ', 'wavecenter');
  const r2 = await replyToThread(dane, thread.id, 'second reply', 'wavecenter');
  assert.deepEqual([r1.body, r1.createdBy, r1.opening], ['first reply', 'other', false]);
  assert.deepEqual((await dane.listPosts(thread.id)).map((p) => p.body), ['opening', 'first reply', 'second reply']);
  await assert.rejects(replyToThread(other, thread.id, '  ', 'wavecenter'), /A reply needs some words/);
  await assert.rejects(replyToThread(other, 'no-such-thread', 'words', 'wavecenter'), /thread was not found/);
  await assert.rejects(replyToThread(other, thread.id, 'words', ' '), /must name the tool/);
});

test('a member edits only their own posts, the opening one included; an admin cannot edit someone else’s', async () => {
  const { dane, other, admin } = forum();
  const { thread, post } = await startThread(dane, 'topic-1', 'Title', 'opening', 'wavecenter');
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
  const { data, dane } = forum();
  const { post } = await startThread(dane, 'topic-1', 'Title', 'opening', 'wavecenter');
  // A store acting as someone else, while core believes it is Dane: the database's own rule refuses.
  const wrongSession = new MemoryForumThreadStore(data, 'other');
  await assert.rejects(editPost(wrongSession, post.id, 'words', DANE, 'wavecenter'), /was not saved/);
  assert.equal(data.posts[0].body, 'opening');
});

test('a reply is deleted by its writer or an admin, and by nobody else', async () => {
  const { data, dane, other, admin } = forum();
  const { thread } = await startThread(dane, 'topic-1', 'Title', 'opening', 'wavecenter');
  const r1 = await replyToThread(other, thread.id, 'one', 'wavecenter');
  const r2 = await replyToThread(other, thread.id, 'two', 'wavecenter');
  await assert.rejects(deletePost(dane, r1.id, DANE, 'wavecenter'), /Only the member who wrote a reply, or an admin/);
  await deletePost(other, r1.id, OTHER, 'wavecenter');
  await deletePost(admin, r2.id, ADMIN, 'wavecenter');
  assert.deepEqual(data.posts.map((p) => p.body), ['opening']);
  await assert.rejects(deletePost(admin, r2.id, ADMIN, 'wavecenter'), /post was not found/);
});

test('the opening post is never deleted on its own: deleting it is deleting the thread', async () => {
  const { dane, admin } = forum();
  const { post } = await startThread(dane, 'topic-1', 'Title', 'opening', 'wavecenter');
  await assert.rejects(deletePost(dane, post.id, DANE, 'wavecenter'), /goes only with its thread/);
  await assert.rejects(deletePost(admin, post.id, ADMIN, 'wavecenter'), /goes only with its thread/);
  assert.equal(mayDeletePost(post, ADMIN), false);
});

test('a thread is deleted, with its posts, by its starter while nobody else has replied, and by an admin any time', async () => {
  const { data, dane, other, admin } = forum();
  const lonely = await startThread(dane, 'topic-1', 'Lonely', 'opening', 'wavecenter');
  await replyToThread(dane, lonely.thread.id, 'my own follow-up', 'wavecenter');
  await assert.rejects(deleteThread(other, lonely.thread.id, OTHER, 'wavecenter'), /Only the member who started a thread, or an admin/);
  await deleteThread(dane, lonely.thread.id, DANE, 'wavecenter');
  assert.equal(data.threads.length, 0);
  assert.equal(data.posts.length, 0);

  const busy = await startThread(dane, 'topic-1', 'Busy', 'opening', 'wavecenter');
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
  const { data, dane, other } = forum();
  const a = await startThread(dane, 'topic-1', 'A', 'opening', 'wavecenter');
  const b = await startThread(other, 'topic-1', 'B', 'opening', 'wavecenter');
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
