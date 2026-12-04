import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addProjectEntry, attachTopicTag, deleteTag, deleteTopic, detachTopicTag, editTag, editTopic, entriesByName, findProjectEntryByName, PROJECT_NAME_MAX, mayChangeTag, mayChangeTopic, possibleParents,
  possibleSubTopics, setTopicParent, subTopicsOf, topicSlug, uniqueTopicSlug, type ProjectEntry, type ProjectTopic, type TopicTagPair,
} from './projects.ts';
import { MemoryProjectStore } from './memoryProjectStore.ts';
import { MemoryEngagementStore } from './memoryEngagementStore.ts';

test('addProjectEntry adds a topic and a tag, trimmed, in the member’s name, naming the tool', async () => {
  const store = new MemoryProjectStore('dane');
  const topic = await addProjectEntry(store, 'topic', '  Voting rules ', 'wavecenter');
  const tag = await addProjectEntry(store, 'tag', 'governance', 'wavecenter');
  assert.deepEqual([topic.kind, topic.name, topic.createdBy, topic.tool], ['topic', 'Voting rules', 'dane', 'wavecenter']);
  assert.deepEqual([tag.kind, tag.name, tag.createdBy], ['tag', 'governance', 'dane']);
  assert.equal(store.rows.length, 2);
});

test('addProjectEntry refuses a blank or over-long name, a missing tool and an unknown kind', async () => {
  const store = new MemoryProjectStore();
  await assert.rejects(addProjectEntry(store, 'topic', '   ', 'wavecenter'), /A topic needs a name/);
  await assert.rejects(addProjectEntry(store, 'tag', undefined, 'wavecenter'), /A tag needs a name/);
  await assert.rejects(addProjectEntry(store, 'topic', 'x'.repeat(PROJECT_NAME_MAX + 1), 'wavecenter'), /at most 80 characters; this one has 81/);
  await assert.rejects(addProjectEntry(store, 'topic', 'Fine', ''), /must name the tool/);
  await assert.rejects(addProjectEntry(store, 'thread' as never, 'Fine', 'wavecenter'), /is a topic or a tag/);
  assert.equal(store.rows.length, 0);
  const longest = await addProjectEntry(store, 'topic', 'x'.repeat(PROJECT_NAME_MAX), 'wavecenter');
  assert.equal(longest.name.length, PROJECT_NAME_MAX);
});

test('a name already on the list is refused, whoever added it and whatever its capitals', async () => {
  const rows: never[] = [];
  const dane = new MemoryProjectStore('dane', rows);
  const other = new MemoryProjectStore('other', rows);
  await addProjectEntry(dane, 'topic', 'Voting', 'wavecenter');
  await assert.rejects(addProjectEntry(other, 'topic', ' voting ', 'wavecenter'), /already a topic called "Voting"/);
  // A topic and a tag may share a name: they are separate lists.
  const tag = await addProjectEntry(other, 'tag', 'Voting', 'wavecenter');
  assert.equal(tag.createdBy, 'other');
  assert.equal(rows.length, 2);
});

test('no character in a name is a wildcard: "Q*", "100%" and "a_b" are their own names', async () => {
  const entry = (name: string): ProjectEntry => ({ id: name, kind: 'topic', name, createdBy: null, tool: 'wavecenter', createdAt: '' });
  const list = [entry('Quorum'), entry('1000'), entry('axb'), entry('a\\b')];
  for (const name of ['Q*', 'Q%', '100%', '100_', 'a_b', 'a*b', '*', '%', '_']) {
    assert.equal(findProjectEntryByName(list, name), null, `"${name}" matched something`);
  }
  assert.equal(findProjectEntryByName(list, ' QUORUM ')?.name, 'Quorum');
  assert.equal(findProjectEntryByName(list, 'A\\B')?.name, 'a\\b');

  const store = new MemoryProjectStore('dane');
  await addProjectEntry(store, 'topic', 'Quorum', 'wavecenter');
  const star = await addProjectEntry(store, 'topic', 'Q*', 'wavecenter');
  assert.equal(star.name, 'Q*');
  await assert.rejects(addProjectEntry(store, 'topic', 'q*', 'wavecenter'), /already a topic called "Q\*"/);
});

// --- WC-183: a topic's details, changing it and deleting it ----------------

const DANE = { memberId: 'dane', isAdmin: false };
const OTHER = { memberId: 'other', isAdmin: false };
const ADMIN = { memberId: 'boss', isAdmin: true };

async function projects() {
  const rows: never[] = [];
  const dane = new MemoryProjectStore('dane', rows);
  const other = new MemoryProjectStore('other', rows);
  const voting = await addProjectEntry(dane, 'topic', 'Voting rules', 'wavecenter');
  const quorum = await addProjectEntry(dane, 'topic', 'Quorum', 'wavecenter');
  const budget = await addProjectEntry(other, 'topic', 'Budget', 'wavecenter');
  return { rows: rows as ProjectTopic[], dane, other, voting, quorum, budget };
}
const edit = (name: string, more: Record<string, unknown> = {}) => ({ name, slug: '', description: '', details: '', parentId: null, ...more });

test('a slug is made from the name: lower case, hyphens, never blank, made unique', async () => {
  assert.equal(topicSlug('  Voting Rules!  2026 '), 'voting-rules-2026');
  assert.equal(topicSlug('Café & co'), 'caf-co');
  assert.equal(topicSlug('***'), 'topic');
  assert.equal(topicSlug('x'.repeat(100)).length, 80);
  assert.equal(uniqueTopicSlug('voting', ['voting', 'voting-2']), 'voting-3');
  assert.equal(uniqueTopicSlug('x'.repeat(80), ['x'.repeat(80)]), `${'x'.repeat(78)}-2`);
  const { rows } = await projects();
  assert.deepEqual(rows.map((t) => t.slug), ['voting-rules', 'quorum', 'budget']);
  assert.deepEqual([rows[0].description, rows[0].details, rows[0].parentId], ['', '', null]);
});

test('editTopic changes the name, slug, description, details and parent, trimmed', async () => {
  const { dane, voting, quorum } = await projects();
  const saved = await editTopic(dane, quorum.id, edit(' Quorum size ', { slug: 'quorum-size', description: ' How many must vote ', details: '**Bold** words\n- one', parentId: voting.id }), DANE, 'wavecenter');
  assert.deepEqual([saved.name, saved.slug, saved.description, saved.details, saved.parentId], ['Quorum size', 'quorum-size', 'How many must vote', '**Bold** words\n- one', voting.id]);
  const blankSlug = await editTopic(dane, quorum.id, edit('Quorum Rules'), DANE, 'wavecenter');
  assert.equal(blankSlug.slug, 'quorum-rules');
  assert.equal(blankSlug.parentId, null);
});

test('only the topic’s adder or an admin may change or delete it', async () => {
  const { dane, other, voting, budget } = await projects();
  assert.equal(mayChangeTopic(voting, DANE), true);
  assert.equal(mayChangeTopic(voting, OTHER), false);
  assert.equal(mayChangeTopic(voting, ADMIN), true);
  assert.equal(mayChangeTopic({ createdBy: null }, { memberId: '', isAdmin: false }), false);
  await assert.rejects(editTopic(other, voting.id, edit('Mine now'), OTHER, 'wavecenter'), /Only the member who added "Voting rules", or an admin, can change it/);
  await assert.rejects(deleteTopic(other, voting.id, OTHER, 'wavecenter'), /can delete it/);
  const byAdmin = await editTopic(other, voting.id, edit('Voting'), ADMIN, 'wavecenter');
  assert.equal(byAdmin.name, 'Voting');
  await deleteTopic(dane, budget.id, ADMIN, 'wavecenter');
  assert.equal((await dane.listTopics()).some((t) => t.id === budget.id), false);
});

test('a duplicate name or slug, a badly formed slug and over-long words are refused in plain words', async () => {
  const { dane, voting, quorum } = await projects();
  await assert.rejects(editTopic(dane, quorum.id, edit(' VOTING RULES '), DANE, 'wavecenter'), /already a topic called "Voting rules"/);
  await assert.rejects(editTopic(dane, quorum.id, edit('Quorum', { slug: 'voting-rules' }), DANE, 'wavecenter'), /slug "voting-rules" is already used by the topic "Voting rules"/);
  for (const slug of ['Has Caps', 'two--hyphens', '-start', 'end-', 'under_score', 'q*']) {
    await assert.rejects(editTopic(dane, quorum.id, edit('Quorum', { slug }), DANE, 'wavecenter'), /cannot be a slug/, slug);
  }
  await assert.rejects(editTopic(dane, quorum.id, edit('Quorum', { description: 'x'.repeat(501) }), DANE, 'wavecenter'), /at most 500 characters/);
  await assert.rejects(editTopic(dane, quorum.id, edit('Quorum', { description: 'one\ntwo' }), DANE, 'wavecenter'), /description is one line/);
  await assert.rejects(editTopic(dane, quorum.id, edit('Quorum', { details: 'x'.repeat(10001) }), DANE, 'wavecenter'), /at most 10,000 characters/);
  await assert.rejects(editTopic(dane, quorum.id, edit('  '), DANE, 'wavecenter'), /A topic needs a name/);
  await assert.rejects(editTopic(dane, 'nope', edit('Quorum'), DANE, 'wavecenter'), /topic was not found/);
  await assert.rejects(editTopic(dane, quorum.id, edit('Quorum'), DANE, ''), /must name the tool/);
  // Its own name and slug are fine to keep.
  assert.equal((await editTopic(dane, voting.id, edit('Voting rules', { slug: 'voting-rules' }), DANE, 'wavecenter')).slug, 'voting-rules');
});

test('a parent that is missing, the topic itself or one of its own sub-topics is refused', async () => {
  const { dane, voting, quorum } = await projects();
  const sub = await addProjectEntry(dane, 'topic', 'Quorum size', 'wavecenter');
  await editTopic(dane, quorum.id, edit('Quorum', { parentId: voting.id }), DANE, 'wavecenter');
  await editTopic(dane, sub.id, edit('Quorum size', { parentId: quorum.id }), DANE, 'wavecenter');
  await assert.rejects(editTopic(dane, voting.id, edit('Voting rules', { parentId: voting.id }), DANE, 'wavecenter'), /cannot be its own parent/);
  await assert.rejects(editTopic(dane, voting.id, edit('Voting rules', { parentId: quorum.id }), DANE, 'wavecenter'), /"Quorum" is already under "Voting rules"/);
  await assert.rejects(editTopic(dane, voting.id, edit('Voting rules', { parentId: sub.id }), DANE, 'wavecenter'), /"Quorum size" is already under "Voting rules"/);
  await assert.rejects(editTopic(dane, voting.id, edit('Voting rules', { parentId: 'gone' }), DANE, 'wavecenter'), /parent topic was not found/);
  const all = await dane.listTopics();
  assert.deepEqual(possibleParents(all, voting.id).map((t) => t.name), ['Budget']);
  assert.deepEqual(possibleParents(all, sub.id).map((t) => t.name).sort(), ['Budget', 'Quorum', 'Voting rules']);
});

test('deleting a topic keeps its sub-topics, with no parent', async () => {
  const { dane, voting, quorum } = await projects();
  await editTopic(dane, quorum.id, edit('Quorum', { parentId: voting.id }), DANE, 'wavecenter');
  await deleteTopic(dane, voting.id, DANE, 'wavecenter');
  const left = await dane.listTopics();
  assert.deepEqual(left.map((t) => [t.name, t.parentId]), [['Quorum', null], ['Budget', null]]);
  await assert.rejects(deleteTopic(dane, voting.id, DANE, 'wavecenter'), /topic was not found/);
});

test('adding a forum tag records one engagement for the member who added it, naming the tool; a topic or a refused tag records none', async () => {
  const ledger = new MemoryEngagementStore();
  const rows: ProjectEntry[] = [];
  const relations: [string, string][] = [];
  const dane = new MemoryProjectStore('dane', rows, relations, ledger);
  const other = new MemoryProjectStore('other', rows, relations, ledger);
  const scored = () => ledger.rows.filter((e) => e.kind === 'added_a_forum_tag');
  const worth = (await ledger.rules()).find((r) => r.kind === 'added_a_forum_tag')?.points;

  await addProjectEntry(dane, 'tag', 'governance', 'wavecenter');
  assert.deepEqual(scored().map((e) => [e.memberId, e.tool, e.points, e.taskId ?? null]), [['dane', 'wavecenter', worth, null]]);

  // A topic is its own action, not this one.
  await addProjectEntry(dane, 'topic', 'Voting rules', 'wavecenter');
  // A name already on the list, or a blank one, saves nothing and scores nothing.
  await assert.rejects(addProjectEntry(other, 'tag', 'GOVERNANCE', 'wavecenter'), /already a tag/);
  await assert.rejects(addProjectEntry(other, 'tag', '  ', 'wavecenter'), /needs a name/);
  assert.equal(scored().length, 1);

  // Credited to whoever added it.
  await addProjectEntry(other, 'tag', 'treasury', 'mcp');
  assert.deepEqual(scored().map((e) => [e.memberId, e.tool]), [['dane', 'wavecenter'], ['other', 'mcp']]);

  // If the engagement cannot be written, the tag is not saved either.
  ledger.failInsert = true;
  await assert.rejects(addProjectEntry(dane, 'tag', 'meetings', 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.equal(rows.filter((r) => r.kind === 'tag').length, 2);
  assert.equal(scored().length, 2);
});

test('adding a forum topic records one engagement for the member who added it, naming the tool; a tag or a refused topic records none', async () => {
  const ledger = new MemoryEngagementStore();
  const rows: ProjectEntry[] = [];
  const dane = new MemoryProjectStore('dane', rows, [], ledger);
  const other = new MemoryProjectStore('other', rows, [], ledger);
  const scored = () => ledger.rows.filter((e) => e.kind === 'added_a_forum_topic');
  const worth = (await ledger.rules()).find((r) => r.kind === 'added_a_forum_topic')?.points;

  await addProjectEntry(dane, 'topic', 'Voting rules', 'wavecenter');
  assert.deepEqual(scored().map((e) => [e.memberId, e.tool, e.points, e.taskId ?? null]), [['dane', 'wavecenter', worth, null]]);

  // A tag is its own action, not this one.
  await addProjectEntry(dane, 'tag', 'governance', 'wavecenter');
  // A name already on the list, or a blank one, saves nothing and scores nothing.
  await assert.rejects(addProjectEntry(other, 'topic', 'voting RULES', 'wavecenter'), /already a topic/);
  await assert.rejects(addProjectEntry(other, 'topic', '  ', 'wavecenter'), /needs a name/);
  assert.equal(scored().length, 1);

  // Credited to whoever added it.
  await addProjectEntry(other, 'topic', 'Treasury', 'mcp');
  assert.deepEqual(scored().map((e) => [e.memberId, e.tool]), [['dane', 'wavecenter'], ['other', 'mcp']]);

  // If the engagement cannot be written, the topic is not saved either.
  ledger.failInsert = true;
  await assert.rejects(addProjectEntry(dane, 'topic', 'Meetings', 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.equal(rows.filter((r) => r.kind === 'topic').length, 2);
  assert.equal(scored().length, 2);
});

test('setTopicParent sets and clears only the parent, keeping every other field', async () => {
  const { dane, voting, quorum } = await projects();
  await editTopic(dane, quorum.id, edit('Quorum', { slug: 'q', description: 'How many', details: 'Words' }), DANE, 'wavecenter');
  const under = await setTopicParent(dane, quorum.id, voting.id, DANE, 'wavecenter');
  assert.deepEqual([under.parentId, under.name, under.slug, under.description, under.details], [voting.id, 'Quorum', 'q', 'How many', 'Words']);
  assert.deepEqual(subTopicsOf(await dane.listTopics(), voting.id).map((t) => t.name), ['Quorum']);
  for (const none of [null, '', undefined]) {
    assert.equal((await setTopicParent(dane, quorum.id, none, DANE, 'wavecenter')).parentId, null);
  }
  assert.deepEqual(subTopicsOf(await dane.listTopics(), voting.id), []);
});

test('adopting a sub-topic is setTopicParent with the chosen topic moved under this one', async () => {
  const { dane, other, voting, budget } = await projects();
  // Budget was added by another member: only they or an admin may move it.
  await assert.rejects(setTopicParent(dane, budget.id, voting.id, DANE, 'wavecenter'), /Only the member who added "Budget", or an admin, can move it/);
  assert.equal((await setTopicParent(other, budget.id, voting.id, OTHER, 'wavecenter')).parentId, voting.id);
  assert.equal((await setTopicParent(dane, budget.id, null, ADMIN, 'wavecenter')).parentId, null);
});

test('setTopicParent refuses itself, a loop at any depth, a missing topic or parent, and no tool', async () => {
  const { dane, voting, quorum } = await projects();
  const sub = await addProjectEntry(dane, 'topic', 'Quorum size', 'wavecenter');
  await setTopicParent(dane, quorum.id, voting.id, DANE, 'wavecenter');
  await setTopicParent(dane, sub.id, quorum.id, DANE, 'wavecenter');
  await assert.rejects(setTopicParent(dane, voting.id, voting.id, DANE, 'wavecenter'), /cannot be its own parent/);
  await assert.rejects(setTopicParent(dane, voting.id, sub.id, DANE, 'wavecenter'), /"Quorum size" is already under "Voting rules"/);
  await assert.rejects(setTopicParent(dane, 'gone', voting.id, DANE, 'wavecenter'), /topic was not found/);
  await assert.rejects(setTopicParent(dane, voting.id, 'gone', DANE, 'wavecenter'), /parent topic was not found/);
  await assert.rejects(setTopicParent(dane, voting.id, null, DANE, ''), /must name the tool/);
  assert.equal((await dane.listTopics()).find((t) => t.id === voting.id)?.parentId, null);
});

test('possibleSubTopics leaves out the topic itself, its direct sub-topics and everything above it', async () => {
  const { dane, voting, quorum } = await projects();
  const sub = await addProjectEntry(dane, 'topic', 'Quorum size', 'wavecenter');
  await setTopicParent(dane, quorum.id, voting.id, DANE, 'wavecenter');
  await setTopicParent(dane, sub.id, quorum.id, DANE, 'wavecenter');
  const all = await dane.listTopics();
  // Voting may adopt Quorum size (a grandchild, moved up) and Budget, not Quorum (already its child).
  assert.deepEqual(possibleSubTopics(all, voting.id).map((t) => t.name).sort(), ['Budget', 'Quorum size']);
  // Quorum size sits under Quorum under Voting rules, so it may adopt only Budget.
  assert.deepEqual(possibleSubTopics(all, sub.id).map((t) => t.name), ['Budget']);
});

// --- WC-186: a tag's details, related tags, changing it and deleting it ----

async function tags() {
  const rows: never[] = [];
  const relations: [string, string][] = [];
  const dane = new MemoryProjectStore('dane', rows, relations);
  const other = new MemoryProjectStore('other', rows, relations);
  const voting = await addProjectEntry(dane, 'tag', 'Voting', 'wavecenter');
  const budget = await addProjectEntry(dane, 'tag', 'Budget', 'wavecenter');
  const roads = await addProjectEntry(other, 'tag', 'Roads', 'wavecenter');
  return { relations, dane, other, voting, budget, roads };
}
const tagEdit = (name: string, more: Record<string, unknown> = {}) => ({ name, slug: '', description: '', details: '', relatedIds: [], ...more });
const related = async (store: MemoryProjectStore, id: string) => {
  const all = await store.listTags();
  const names = new Map(all.map((t) => [t.id, t.name]));
  return all.find((t) => t.id === id)!.relatedIds.map((r) => names.get(r)).sort();
};

test('a new tag gets a slug from its name ("tag" if nothing is left), blank words and no related tags', async () => {
  const { dane } = await tags();
  await addProjectEntry(dane, 'tag', '***', 'wavecenter');
  const all = await dane.listTags();
  assert.deepEqual(all.map((t) => t.slug), ['voting', 'budget', 'roads', 'tag']);
  assert.deepEqual([all[0].description, all[0].details, all[0].relatedIds], ['', '', []]);
  assert.equal(topicSlug('***', 'tag'), 'tag');
});

test('editTag changes the name, slug, description, details and related tags, and a relation shows both ways', async () => {
  const { dane, relations, voting, budget, roads } = await tags();
  const saved = await editTag(dane, voting.id, tagEdit(' Voting rules ', { slug: 'voting-rules', description: ' How we vote ', details: '**Bold**', relatedIds: [budget.id, roads.id] }), DANE, 'wavecenter');
  assert.deepEqual([saved.name, saved.slug, saved.description, saved.details], ['Voting rules', 'voting-rules', 'How we vote', '**Bold**']);
  assert.deepEqual(await related(dane, voting.id), ['Budget', 'Roads']);
  assert.deepEqual(await related(dane, budget.id), ['Voting rules']);
  assert.deepEqual(await related(dane, roads.id), ['Voting rules']);
  assert.equal(relations.length, 2, 'each relation is kept once');
  // Saving Budget with Voting already related from the other side keeps one copy.
  await editTag(dane, budget.id, tagEdit('Budget', { relatedIds: [voting.id, voting.id] }), DANE, 'wavecenter');
  assert.equal(relations.length, 2);
  // Unticking replaces the list: Budget no longer relates to Voting, from either side.
  await editTag(dane, budget.id, tagEdit('Budget', { relatedIds: [] }), DANE, 'wavecenter');
  assert.deepEqual(await related(dane, voting.id), ['Roads']);
  assert.deepEqual(await related(dane, budget.id), []);
  const blankSlug = await editTag(dane, budget.id, tagEdit('Budget Plans'), DANE, 'wavecenter');
  assert.equal(blankSlug.slug, 'budget-plans');
});

test('a tag cannot be related to itself or to a tag that is not there, and nothing is saved', async () => {
  const { dane, voting, budget } = await tags();
  await assert.rejects(editTag(dane, voting.id, tagEdit('Voting', { relatedIds: [voting.id] }), DANE, 'wavecenter'), /cannot be related to itself/);
  await assert.rejects(editTag(dane, voting.id, tagEdit('Voting', { relatedIds: [budget.id, 'gone'] }), DANE, 'wavecenter'), /related tags was not found/);
  await assert.rejects(editTag(dane, voting.id, tagEdit('Voting', { relatedIds: budget.id }), DANE, 'wavecenter'), /must be a list/);
  assert.deepEqual(await related(dane, voting.id), []);
});

test('a duplicate tag name or slug, a bad slug and over-long words are refused in plain words', async () => {
  const { dane, voting, budget } = await tags();
  await assert.rejects(editTag(dane, budget.id, tagEdit(' VOTING '), DANE, 'wavecenter'), /already a tag called "Voting"/);
  await assert.rejects(editTag(dane, budget.id, tagEdit('Budget', { slug: 'voting' }), DANE, 'wavecenter'), /slug "voting" is already used by the tag "Voting"/);
  await assert.rejects(editTag(dane, budget.id, tagEdit('Budget', { slug: 'Not A Slug' }), DANE, 'wavecenter'), /cannot be a slug/);
  await assert.rejects(editTag(dane, budget.id, tagEdit('Budget', { description: 'one\ntwo' }), DANE, 'wavecenter'), /A tag's description is one line/);
  await assert.rejects(editTag(dane, budget.id, tagEdit('Budget', { details: 'x'.repeat(10001) }), DANE, 'wavecenter'), /A tag's details can be at most 10,000/);
  await assert.rejects(editTag(dane, budget.id, tagEdit('  '), DANE, 'wavecenter'), /A tag needs a name/);
  await assert.rejects(editTag(dane, 'nope', tagEdit('Budget'), DANE, 'wavecenter'), /tag was not found/);
  // Its own name and slug are fine to keep, and a tag may share a topic's slug: they are separate lists.
  await addProjectEntry(dane, 'topic', 'Voting', 'wavecenter');
  assert.equal((await editTag(dane, voting.id, tagEdit('Voting', { slug: 'voting' }), DANE, 'wavecenter')).slug, 'voting');
});

test('only the tag’s adder or an admin may change or delete it', async () => {
  const { dane, other, voting, roads } = await tags();
  assert.equal(mayChangeTag(voting, DANE), true);
  assert.equal(mayChangeTag(voting, OTHER), false);
  assert.equal(mayChangeTag(voting, ADMIN), true);
  await assert.rejects(editTag(other, voting.id, tagEdit('Mine now'), OTHER, 'wavecenter'), /Only the member who added "Voting", or an admin, can change it/);
  await assert.rejects(deleteTag(other, voting.id, OTHER, 'wavecenter'), /can delete it/);
  assert.equal((await editTag(other, voting.id, tagEdit('Voting', { relatedIds: [roads.id] }), ADMIN, 'wavecenter')).name, 'Voting');
  await deleteTag(dane, roads.id, ADMIN, 'wavecenter');
  assert.equal((await dane.listTags()).some((t) => t.id === roads.id), false);
});

test('deleting a tag takes it off every other tag’s related tags', async () => {
  const { dane, relations, voting, budget } = await tags();
  await editTag(dane, voting.id, tagEdit('Voting', { relatedIds: [budget.id] }), DANE, 'wavecenter');
  await deleteTag(dane, budget.id, DANE, 'wavecenter');
  assert.deepEqual(await related(dane, voting.id), []);
  assert.equal(relations.length, 0);
  await assert.rejects(deleteTag(dane, budget.id, DANE, 'wavecenter'), /tag was not found/);
});

// Tags on a topic (WC-249).

async function tagged() {
  const rows: ProjectEntry[] = [];
  const pairs: TopicTagPair[] = [];
  const dane = new MemoryProjectStore('dane', rows, [], null, pairs);
  const other = new MemoryProjectStore('other', rows, [], null, pairs);
  const topic = await addProjectEntry(dane, 'topic', 'How we decide', 'wavecenter');
  const voting = await addProjectEntry(other, 'tag', 'Voting', 'wavecenter');
  const budget = await addProjectEntry(dane, 'tag', 'Budget', 'wavecenter');
  return { dane, other, pairs, topic, voting, budget };
}

test('attachTopicTag attaches an existing tag to the topic, and detachTopicTag removes it', async () => {
  const { dane, pairs, topic, voting, budget } = await tagged();
  assert.deepEqual(await attachTopicTag(dane, topic.id, voting.id, DANE, 'wavecenter'), [voting.id]);
  assert.deepEqual(await attachTopicTag(dane, topic.id, budget.id, DANE, 'wavecenter'), [voting.id, budget.id]);
  assert.deepEqual(pairs, [{ topicId: topic.id, tagId: voting.id }, { topicId: topic.id, tagId: budget.id }]);
  assert.deepEqual(await detachTopicTag(dane, topic.id, voting.id, DANE, 'wavecenter'), [budget.id]);
  assert.deepEqual(pairs, [{ topicId: topic.id, tagId: budget.id }]);
});

test('attaching a tag twice adds nothing new, and removing one it does not carry changes nothing', async () => {
  const { dane, pairs, topic, voting, budget } = await tagged();
  await attachTopicTag(dane, topic.id, voting.id, DANE, 'wavecenter');
  assert.deepEqual(await attachTopicTag(dane, topic.id, voting.id, DANE, 'wavecenter'), [voting.id]);
  assert.equal(pairs.length, 1);
  assert.deepEqual(await detachTopicTag(dane, topic.id, budget.id, DANE, 'wavecenter'), [voting.id]);
  assert.equal(pairs.length, 1);
});

test('only the topic’s adder or an admin may attach or remove its tags, whoever added the tag', async () => {
  const { dane, other, pairs, topic, voting } = await tagged();
  // Other added the Voting tag, but not the topic.
  await assert.rejects(attachTopicTag(other, topic.id, voting.id, OTHER, 'wavecenter'), /Only the member who added "How we decide", or an admin, can change its tags/);
  assert.equal(pairs.length, 0);
  assert.deepEqual(await attachTopicTag(other, topic.id, voting.id, ADMIN, 'wavecenter'), [voting.id]);
  await assert.rejects(detachTopicTag(other, topic.id, voting.id, OTHER, 'wavecenter'), /can change its tags/);
  assert.equal(pairs.length, 1);
  assert.deepEqual(await detachTopicTag(dane, topic.id, voting.id, ADMIN, 'wavecenter'), []);
});

test('an unknown topic or tag, or no tool, is refused and nothing is saved', async () => {
  const { dane, pairs, topic, voting } = await tagged();
  await assert.rejects(attachTopicTag(dane, 'gone', voting.id, DANE, 'wavecenter'), /topic was not found/);
  await assert.rejects(attachTopicTag(dane, topic.id, 'gone', DANE, 'wavecenter'), /tag was not found/);
  await assert.rejects(attachTopicTag(dane, topic.id, undefined, DANE, 'wavecenter'), /tag was not found/);
  await assert.rejects(detachTopicTag(dane, topic.id, 'gone', DANE, 'wavecenter'), /tag was not found/);
  await assert.rejects(attachTopicTag(dane, topic.id, voting.id, DANE, ''), /tool/i);
  assert.equal(pairs.length, 0);
});

test('deleting the topic or the tag removes its pairs', async () => {
  const { dane, pairs, topic, voting, budget } = await tagged();
  const second = await addProjectEntry(dane, 'topic', 'Second', 'wavecenter');
  await attachTopicTag(dane, topic.id, voting.id, DANE, 'wavecenter');
  await attachTopicTag(dane, topic.id, budget.id, DANE, 'wavecenter');
  await attachTopicTag(dane, second.id, voting.id, DANE, 'wavecenter');
  await deleteTag(dane, voting.id, ADMIN, 'wavecenter');
  assert.deepEqual(pairs, [{ topicId: topic.id, tagId: budget.id }]);
  await deleteTopic(dane, topic.id, DANE, 'wavecenter');
  assert.deepEqual(pairs, []);
});

test('entriesByName picks the entries with the given ids, A to Z', () => {
  const e = (id: string, name: string) => ({ id, name });
  assert.deepEqual(entriesByName([e('1', 'voting'), e('2', 'Budget'), e('3', 'Roads')], ['1', '2']).map((x) => x.name), ['Budget', 'voting']);
  assert.deepEqual(entriesByName([e('1', 'Voting')], []), []);
});
