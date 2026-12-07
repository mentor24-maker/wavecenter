import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SITE_POLL_ALREADY_VOTED, castSitePollVote, sitePollResults, type SitePollStore } from './sitePolls.ts';
import { newSiteModule, normalizeSiteSections, siteModuleDrawsLive, siteModuleProblem, siteModulesProblem, type SitePage } from './website.ts';

const poll = { id: 'p1', type: 'poll', cell: 'main', settings: { question: 'Tea or coffee?', answers: [{ id: 'tea', text: 'Tea' }, { id: 'coffee', text: 'Coffee' }] } };

const page = (isPublished = true) => ({
  id: 'page-1', name: 'P', slug: 'p', isPublished, isHome: false, createdBy: null, tool: 't', createdAt: '', updatedAt: '',
  sections: normalizeSiteSections([{ id: 's', layout: 'single', modules: [poll] }]),
}) as SitePage;

function store(opts: { published?: boolean; sticks?: boolean } = {}) {
  const votes = new Map<string, string>();
  const s: SitePollStore = {
    publishedPage: async () => page(opts.published ?? true),
    ownVote: async (p, m, who) => votes.get(`${p}/${m}/${who}`) ?? null,
    insert: async (r) => { if (opts.sticks ?? true) votes.set(`${r.pageId}/${r.moduleId}/ann`, r.answerId); },
  };
  return { s, votes };
}
const vote = { memberId: 'ann', pageId: 'page-1', moduleId: 'p1', answerId: 'tea' };

test('a new poll has a question and two answers with their own ids, and may be saved', () => {
  const m = newSiteModule('poll', 'main');
  assert.equal(m.type, 'poll');
  assert.equal(siteModuleProblem(m), null);
  assert.equal(siteModuleDrawsLive(m), true);
  if (m.type !== 'poll') return;
  assert.equal(m.settings.answers.length, 2);
  assert.notEqual(m.settings.answers[0].id, m.settings.answers[1].id);
});

test('a save is refused for a blank question, a blank answer, one answer or eleven', () => {
  const bad = (settings: object) => siteModulesProblem([{ modules: [{ ...poll, settings: { ...poll.settings, ...settings } }] }]) ?? '';
  const answers = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, text: `A${i}` }));
  assert.match(bad({ question: '  ' }), /needs a question/);
  assert.match(bad({ answers: [{ id: 'a', text: 'A' }, { id: 'b', text: ' ' }] }), /Answer 2 of the poll is blank/);
  assert.match(bad({ answers: answers(1) }), /at least 2/);
  assert.match(bad({ answers: answers(11) }), /at most 10/);
  assert.equal(bad({ answers: answers(2) }), '');
  assert.equal(bad({ answers: answers(10) }), '');
});

test('stored answers keep their ids; a missing or repeated id is replaced the same way on every read', () => {
  const read = () => normalizeSiteSections([{ id: 's', modules: [{ ...poll, settings: { question: 'Q', answers: [{ id: 'x', text: 'X' }, { id: 'x', text: 'Y' }, { text: 'Z' }] } }] }])[0].modules[0];
  assert.deepEqual(read(), read());
  const m = read();
  assert.deepEqual(m.type === 'poll' && m.settings.answers.map((a) => a.id), ['x', 'answer-1', 'answer-2']);
});

test('a vote is saved once', async () => {
  const { s, votes } = store();
  assert.equal((await castSitePollVote(s, vote, 'test')).length, 2);
  await assert.rejects(castSitePollVote(s, { ...vote, answerId: 'coffee' }, 'test'), { message: SITE_POLL_ALREADY_VOTED });
  assert.deepEqual([...votes.values()], ['tea']);
});

test('a vote is refused for a draft page, a missing poll or a missing answer, and says when it did not save', async () => {
  await assert.rejects(castSitePollVote(store({ published: false }).s, vote, 'test'), /no longer published/);
  await assert.rejects(castSitePollVote(store().s, { ...vote, moduleId: 'nope' }, 'test'), /no longer on the page/);
  await assert.rejects(castSitePollVote(store().s, { ...vote, answerId: 'water' }, 'test'), /no longer part of this poll/);
  await assert.rejects(castSitePollVote(store({ sticks: false }).s, vote, 'test'), /did not save/);
});

test('results give each answer its votes and share, leaving out removed answers and other polls', () => {
  const answers = poll.settings.answers;
  const totals = [
    { moduleId: 'p1', answerId: 'tea', votes: 2 }, { moduleId: 'p1', answerId: 'coffee', votes: 1 },
    { moduleId: 'p1', answerId: 'gone', votes: 9 }, { moduleId: 'p2', answerId: 'tea', votes: 9 },
  ];
  const got = sitePollResults('p1', answers, totals, 'coffee');
  assert.equal(got.total, 3);
  assert.deepEqual(got.rows.map((r) => [r.votes, r.percent, r.mine]), [[2, 67, false], [1, 33, true]]);
  assert.deepEqual(sitePollResults('p1', answers, [], null).rows.map((r) => r.percent), [0, 0]);
});
