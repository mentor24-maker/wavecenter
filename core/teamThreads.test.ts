import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteTeamPost,
  deleteTeamThread,
  editTeamPost,
  replyToTeamThread,
  startTeamThread,
} from './teamThreads.ts';
import { summarizeThreads } from './projectThreads.ts';
import { MemoryEngagementStore } from './memoryEngagementStore.ts';
import { deleteTeam, MemoryTeamThreadStore, teamThreadData } from './memoryTeamThreadStore.ts';

const DANE = { memberId: 'dane', isAdmin: false };
const OTHER = { memberId: 'other', isAdmin: false };
const ADMIN = { memberId: 'admin', isAdmin: true };

function teams() {
  const data = teamThreadData(['team-1', 'team-2']);
  return {
    data,
    dane: new MemoryTeamThreadStore(data, 'dane'),
    other: new MemoryTeamThreadStore(data, 'other'),
    admin: new MemoryTeamThreadStore(data, 'admin', true),
  };
}

test('starting a team thread saves it with its opening post, in the member’s name, under that team', async () => {
  const { data, dane } = teams();
  const { thread, post } = await startTeamThread(dane, 'team-1', '  Design review ', '  First words ', 'wavecenter');
  assert.deepEqual([thread.teamId, thread.title, thread.createdBy], ['team-1', 'Design review', 'dane']);
  assert.deepEqual([post.threadId, post.body, post.opening], [thread.id, 'First words', true]);
  assert.equal(data.threads.length, 1);
});

test('starting a team thread refuses a blank title or message, no tool and an unknown team', async () => {
  const { data, dane } = teams();
  await assert.rejects(startTeamThread(dane, 'team-1', ' ', 'words', 'wavecenter'), /needs a title/);
  await assert.rejects(startTeamThread(dane, 'team-1', 'T', ' ', 'wavecenter'), /opening message needs some words/);
  await assert.rejects(startTeamThread(dane, 'team-1', 'T', 'words', ''), /must name the tool/);
  await assert.rejects(startTeamThread(dane, 'gone', 'T', 'words', 'wavecenter'), /team was not found/);
  await assert.rejects(startTeamThread(dane, undefined, 'T', 'words', 'wavecenter'), /team was not found/);
  assert.equal(data.threads.length, 0);
});

test('a failed save throws and saves nothing', async () => {
  const { data, dane } = teams();
  dane.failNext = true;
  await assert.rejects(startTeamThread(dane, 'team-1', 'T', 'words', 'wavecenter'), /database refused/);
  assert.equal(data.threads.length + data.posts.length, 0);
});

test('anyone replies in their own name; a reply to a missing thread is refused', async () => {
  const { dane, other } = teams();
  const { thread } = await startTeamThread(dane, 'team-1', 'T', 'words', 'wavecenter');
  const reply = await replyToTeamThread(other, thread.id, ' me too ', 'wavecenter');
  assert.deepEqual([reply.createdBy, reply.body, reply.opening], ['other', 'me too', false]);
  await assert.rejects(replyToTeamThread(other, 'nope', 'x', 'wavecenter'), /thread was not found/);
  await assert.rejects(replyToTeamThread(other, thread.id, ' ', 'wavecenter'), /needs some words/);
});

test('a member edits only their own post', async () => {
  const { dane, other } = teams();
  const { thread, post } = await startTeamThread(dane, 'team-1', 'T', 'words', 'wavecenter');
  assert.equal((await editTeamPost(dane, post.id, 'better', DANE, 'wavecenter')).body, 'better');
  await assert.rejects(editTeamPost(other, post.id, 'hijack', OTHER, 'wavecenter'), /Only the member who wrote/);
  assert.equal((await dane.listPosts(thread.id))[0].body, 'better');
});

test('a reply is deleted by its writer or an admin; the opening post never on its own', async () => {
  const { dane, other, admin, data } = teams();
  const { thread, post } = await startTeamThread(dane, 'team-1', 'T', 'words', 'wavecenter');
  const r1 = await replyToTeamThread(other, thread.id, 'one', 'wavecenter');
  const r2 = await replyToTeamThread(other, thread.id, 'two', 'wavecenter');
  await assert.rejects(deleteTeamPost(dane, r1.id, DANE, 'wavecenter'), /writer|admin/);
  await deleteTeamPost(other, r1.id, OTHER, 'wavecenter');
  await deleteTeamPost(admin, r2.id, ADMIN, 'wavecenter');
  await assert.rejects(deleteTeamPost(admin, post.id, ADMIN, 'wavecenter'), /goes only with its thread/);
  assert.equal(data.posts.length, 1);
});

test('the starter deletes a thread only while nobody else has replied; an admin any time', async () => {
  const { dane, other, admin, data } = teams();
  const a = await startTeamThread(dane, 'team-1', 'A', 'words', 'wavecenter');
  await deleteTeamThread(dane, a.thread.id, DANE, 'wavecenter');
  assert.equal(data.threads.length + data.posts.length, 0);

  const b = await startTeamThread(dane, 'team-1', 'B', 'words', 'wavecenter');
  await replyToTeamThread(other, b.thread.id, 'hi', 'wavecenter');
  await assert.rejects(deleteTeamThread(dane, b.thread.id, DANE, 'wavecenter'), /only an admin can delete this thread now/);
  await assert.rejects(deleteTeamThread(other, b.thread.id, OTHER, 'wavecenter'), /Only the member who started/);
  await deleteTeamThread(admin, b.thread.id, ADMIN, 'wavecenter');
  assert.equal(data.threads.length + data.posts.length, 0);
});

test('deleting a team deletes its threads and posts, and no other team’s', async () => {
  const { data, dane } = teams();
  const a = await startTeamThread(dane, 'team-1', 'A', 'words', 'wavecenter');
  await replyToTeamThread(dane, a.thread.id, 'more', 'wavecenter');
  await startTeamThread(dane, 'team-2', 'B', 'words', 'wavecenter');
  deleteTeam(data, 'team-1');
  assert.deepEqual(data.threads.map((t) => t.teamId), ['team-2']);
  assert.equal(data.posts.length, 1);
});

test('starting a thread and replying earn the same two actions as a project board; the opening post earns nothing of its own', async () => {
  const data = teamThreadData(['team-1']);
  const engagements = new MemoryEngagementStore();
  const dane = new MemoryTeamThreadStore(data, 'dane', false, engagements);
  const other = new MemoryTeamThreadStore(data, 'other', false, engagements);
  const { thread } = await startTeamThread(dane, 'team-1', 'T', 'words', 'wavecenter');
  await replyToTeamThread(other, thread.id, 'hi', 'wavecenter');
  const kinds = engagements.rows.map((e) => [e.memberId, e.kind]);
  assert.deepEqual(kinds, [['dane', 'started_a_project_thread'], ['other', 'replied_in_a_project_thread']]);
});

test('the board lists team threads newest activity first, with reply counts', async () => {
  const { dane, other, data } = teams();
  const a = await startTeamThread(dane, 'team-1', 'A', 'words', 'wavecenter');
  const b = await startTeamThread(dane, 'team-1', 'B', 'words', 'wavecenter');
  await replyToTeamThread(other, a.thread.id, 'hi', 'wavecenter');
  const list = summarizeThreads(data.threads, data.posts);
  assert.deepEqual(list.map((t) => [t.title, t.replies]), [['A', 1], ['B', 0]]);
  assert.equal(list[0].teamId, 'team-1');
  void b;
});
