import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addProjectEntry, attachProjectTag, deleteTag, deleteProject, detachProjectTag, editTag, editProject, entriesByName, findProjectEntryByName, PROJECT_NAME_MAX, mayChangeTag, mayChangeProject, possibleParents,
  possibleSubProjects, setProjectParent, subProjectsOf, projectSlug, uniqueProjectSlug, type ProjectEntry, type Project, type ProjectTagPair,
} from './projects.ts';
import { MemoryProjectStore } from './memoryProjectStore.ts';
import { MemoryEngagementStore } from './memoryEngagementStore.ts';

test('addProjectEntry adds a project and a tag, trimmed, in the member’s name, naming the tool', async () => {
  const store = new MemoryProjectStore('dane');
  const project = await addProjectEntry(store, 'project', '  Voting rules ', 'wavecenter');
  const tag = await addProjectEntry(store, 'tag', 'governance', 'wavecenter');
  assert.deepEqual([project.kind, project.name, project.createdBy, project.tool], ['project', 'Voting rules', 'dane', 'wavecenter']);
  assert.deepEqual([tag.kind, tag.name, tag.createdBy], ['tag', 'governance', 'dane']);
  assert.equal(store.rows.length, 2);
});

test('addProjectEntry refuses a blank or over-long name, a missing tool and an unknown kind', async () => {
  const store = new MemoryProjectStore();
  await assert.rejects(addProjectEntry(store, 'project', '   ', 'wavecenter'), /A project needs a name/);
  await assert.rejects(addProjectEntry(store, 'tag', undefined, 'wavecenter'), /A tag needs a name/);
  await assert.rejects(addProjectEntry(store, 'project', 'x'.repeat(PROJECT_NAME_MAX + 1), 'wavecenter'), /at most 80 characters; this one has 81/);
  await assert.rejects(addProjectEntry(store, 'project', 'Fine', ''), /must name the tool/);
  await assert.rejects(addProjectEntry(store, 'thread' as never, 'Fine', 'wavecenter'), /is a project or a tag/);
  assert.equal(store.rows.length, 0);
  const longest = await addProjectEntry(store, 'project', 'x'.repeat(PROJECT_NAME_MAX), 'wavecenter');
  assert.equal(longest.name.length, PROJECT_NAME_MAX);
});

test('a name already on the list is refused, whoever added it and whatever its capitals', async () => {
  const rows: never[] = [];
  const dane = new MemoryProjectStore('dane', rows);
  const other = new MemoryProjectStore('other', rows);
  await addProjectEntry(dane, 'project', 'Voting', 'wavecenter');
  await assert.rejects(addProjectEntry(other, 'project', ' voting ', 'wavecenter'), /already a project called "Voting"/);
  // A project and a tag may share a name: they are separate lists.
  const tag = await addProjectEntry(other, 'tag', 'Voting', 'wavecenter');
  assert.equal(tag.createdBy, 'other');
  assert.equal(rows.length, 2);
});

test('no character in a name is a wildcard: "Q*", "100%" and "a_b" are their own names', async () => {
  const entry = (name: string): ProjectEntry => ({ id: name, kind: 'project', name, createdBy: null, tool: 'wavecenter', createdAt: '' });
  const list = [entry('Quorum'), entry('1000'), entry('axb'), entry('a\\b')];
  for (const name of ['Q*', 'Q%', '100%', '100_', 'a_b', 'a*b', '*', '%', '_']) {
    assert.equal(findProjectEntryByName(list, name), null, `"${name}" matched something`);
  }
  assert.equal(findProjectEntryByName(list, ' QUORUM ')?.name, 'Quorum');
  assert.equal(findProjectEntryByName(list, 'A\\B')?.name, 'a\\b');

  const store = new MemoryProjectStore('dane');
  await addProjectEntry(store, 'project', 'Quorum', 'wavecenter');
  const star = await addProjectEntry(store, 'project', 'Q*', 'wavecenter');
  assert.equal(star.name, 'Q*');
  await assert.rejects(addProjectEntry(store, 'project', 'q*', 'wavecenter'), /already a project called "Q\*"/);
});

// --- WC-183: a project's details, changing it and deleting it ----------------

const DANE = { memberId: 'dane', isAdmin: false };
const OTHER = { memberId: 'other', isAdmin: false };
const ADMIN = { memberId: 'boss', isAdmin: true };

async function projects() {
  const rows: never[] = [];
  const dane = new MemoryProjectStore('dane', rows);
  const other = new MemoryProjectStore('other', rows);
  const voting = await addProjectEntry(dane, 'project', 'Voting rules', 'wavecenter');
  const quorum = await addProjectEntry(dane, 'project', 'Quorum', 'wavecenter');
  const budget = await addProjectEntry(other, 'project', 'Budget', 'wavecenter');
  return { rows: rows as Project[], dane, other, voting, quorum, budget };
}
const edit = (name: string, more: Record<string, unknown> = {}) => ({ name, slug: '', description: '', details: '', parentId: null, ...more });

test('a slug is made from the name: lower case, hyphens, never blank, made unique', async () => {
  assert.equal(projectSlug('  Voting Rules!  2026 '), 'voting-rules-2026');
  assert.equal(projectSlug('Café & co'), 'caf-co');
  assert.equal(projectSlug('***'), 'project');
  assert.equal(projectSlug('x'.repeat(100)).length, 80);
  assert.equal(uniqueProjectSlug('voting', ['voting', 'voting-2']), 'voting-3');
  assert.equal(uniqueProjectSlug('x'.repeat(80), ['x'.repeat(80)]), `${'x'.repeat(78)}-2`);
  const { rows } = await projects();
  assert.deepEqual(rows.map((t) => t.slug), ['voting-rules', 'quorum', 'budget']);
  assert.deepEqual([rows[0].description, rows[0].details, rows[0].parentId], ['', '', null]);
});

test('editProject changes the name, slug, description, details and parent, trimmed', async () => {
  const { dane, voting, quorum } = await projects();
  const saved = await editProject(dane, quorum.id, edit(' Quorum size ', { slug: 'quorum-size', description: ' How many must vote ', details: '**Bold** words\n- one', parentId: voting.id }), DANE, 'wavecenter');
  assert.deepEqual([saved.name, saved.slug, saved.description, saved.details, saved.parentId], ['Quorum size', 'quorum-size', 'How many must vote', '**Bold** words\n- one', voting.id]);
  const blankSlug = await editProject(dane, quorum.id, edit('Quorum Rules'), DANE, 'wavecenter');
  assert.equal(blankSlug.slug, 'quorum-rules');
  assert.equal(blankSlug.parentId, null);
});

test('only the project’s adder or an admin may change or delete it', async () => {
  const { dane, other, voting, budget } = await projects();
  assert.equal(mayChangeProject(voting, DANE), true);
  assert.equal(mayChangeProject(voting, OTHER), false);
  assert.equal(mayChangeProject(voting, ADMIN), true);
  assert.equal(mayChangeProject({ createdBy: null }, { memberId: '', isAdmin: false }), false);
  await assert.rejects(editProject(other, voting.id, edit('Mine now'), OTHER, 'wavecenter'), /Only the member who added "Voting rules", or an admin, can change it/);
  await assert.rejects(deleteProject(other, voting.id, OTHER, 'wavecenter'), /can delete it/);
  const byAdmin = await editProject(other, voting.id, edit('Voting'), ADMIN, 'wavecenter');
  assert.equal(byAdmin.name, 'Voting');
  await deleteProject(dane, budget.id, ADMIN, 'wavecenter');
  assert.equal((await dane.listProjects()).some((t) => t.id === budget.id), false);
});

test('a duplicate name or slug, a badly formed slug and over-long words are refused in plain words', async () => {
  const { dane, voting, quorum } = await projects();
  await assert.rejects(editProject(dane, quorum.id, edit(' VOTING RULES '), DANE, 'wavecenter'), /already a project called "Voting rules"/);
  await assert.rejects(editProject(dane, quorum.id, edit('Quorum', { slug: 'voting-rules' }), DANE, 'wavecenter'), /slug "voting-rules" is already used by the project "Voting rules"/);
  for (const slug of ['Has Caps', 'two--hyphens', '-start', 'end-', 'under_score', 'q*']) {
    await assert.rejects(editProject(dane, quorum.id, edit('Quorum', { slug }), DANE, 'wavecenter'), /cannot be a slug/, slug);
  }
  await assert.rejects(editProject(dane, quorum.id, edit('Quorum', { description: 'x'.repeat(501) }), DANE, 'wavecenter'), /at most 500 characters/);
  await assert.rejects(editProject(dane, quorum.id, edit('Quorum', { description: 'one\ntwo' }), DANE, 'wavecenter'), /description is one line/);
  await assert.rejects(editProject(dane, quorum.id, edit('Quorum', { details: 'x'.repeat(10001) }), DANE, 'wavecenter'), /at most 10,000 characters/);
  await assert.rejects(editProject(dane, quorum.id, edit('  '), DANE, 'wavecenter'), /A project needs a name/);
  await assert.rejects(editProject(dane, 'nope', edit('Quorum'), DANE, 'wavecenter'), /project was not found/);
  await assert.rejects(editProject(dane, quorum.id, edit('Quorum'), DANE, ''), /must name the tool/);
  // Its own name and slug are fine to keep.
  assert.equal((await editProject(dane, voting.id, edit('Voting rules', { slug: 'voting-rules' }), DANE, 'wavecenter')).slug, 'voting-rules');
});

test('a parent that is missing, the project itself or one of its own sub-projects is refused', async () => {
  const { dane, voting, quorum } = await projects();
  const sub = await addProjectEntry(dane, 'project', 'Quorum size', 'wavecenter');
  await editProject(dane, quorum.id, edit('Quorum', { parentId: voting.id }), DANE, 'wavecenter');
  await editProject(dane, sub.id, edit('Quorum size', { parentId: quorum.id }), DANE, 'wavecenter');
  await assert.rejects(editProject(dane, voting.id, edit('Voting rules', { parentId: voting.id }), DANE, 'wavecenter'), /cannot be its own parent/);
  await assert.rejects(editProject(dane, voting.id, edit('Voting rules', { parentId: quorum.id }), DANE, 'wavecenter'), /"Quorum" is already under "Voting rules"/);
  await assert.rejects(editProject(dane, voting.id, edit('Voting rules', { parentId: sub.id }), DANE, 'wavecenter'), /"Quorum size" is already under "Voting rules"/);
  await assert.rejects(editProject(dane, voting.id, edit('Voting rules', { parentId: 'gone' }), DANE, 'wavecenter'), /parent project was not found/);
  const all = await dane.listProjects();
  assert.deepEqual(possibleParents(all, voting.id).map((t) => t.name), ['Budget']);
  assert.deepEqual(possibleParents(all, sub.id).map((t) => t.name).sort(), ['Budget', 'Quorum', 'Voting rules']);
});

test('deleting a project keeps its sub-projects, with no parent', async () => {
  const { dane, voting, quorum } = await projects();
  await editProject(dane, quorum.id, edit('Quorum', { parentId: voting.id }), DANE, 'wavecenter');
  await deleteProject(dane, voting.id, DANE, 'wavecenter');
  const left = await dane.listProjects();
  assert.deepEqual(left.map((t) => [t.name, t.parentId]), [['Quorum', null], ['Budget', null]]);
  await assert.rejects(deleteProject(dane, voting.id, DANE, 'wavecenter'), /project was not found/);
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

  // A project is its own action, not this one.
  await addProjectEntry(dane, 'project', 'Voting rules', 'wavecenter');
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

  await addProjectEntry(dane, 'project', 'Voting rules', 'wavecenter');
  assert.deepEqual(scored().map((e) => [e.memberId, e.tool, e.points, e.taskId ?? null]), [['dane', 'wavecenter', worth, null]]);

  // A tag is its own action, not this one.
  await addProjectEntry(dane, 'tag', 'governance', 'wavecenter');
  // A name already on the list, or a blank one, saves nothing and scores nothing.
  await assert.rejects(addProjectEntry(other, 'project', 'voting RULES', 'wavecenter'), /already a project/);
  await assert.rejects(addProjectEntry(other, 'project', '  ', 'wavecenter'), /needs a name/);
  assert.equal(scored().length, 1);

  // Credited to whoever added it.
  await addProjectEntry(other, 'project', 'Treasury', 'mcp');
  assert.deepEqual(scored().map((e) => [e.memberId, e.tool]), [['dane', 'wavecenter'], ['other', 'mcp']]);

  // If the engagement cannot be written, the project is not saved either.
  ledger.failInsert = true;
  await assert.rejects(addProjectEntry(dane, 'project', 'Meetings', 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.equal(rows.filter((r) => r.kind === 'project').length, 2);
  assert.equal(scored().length, 2);
});

test('setProjectParent sets and clears only the parent, keeping every other field', async () => {
  const { dane, voting, quorum } = await projects();
  await editProject(dane, quorum.id, edit('Quorum', { slug: 'q', description: 'How many', details: 'Words' }), DANE, 'wavecenter');
  const under = await setProjectParent(dane, quorum.id, voting.id, DANE, 'wavecenter');
  assert.deepEqual([under.parentId, under.name, under.slug, under.description, under.details], [voting.id, 'Quorum', 'q', 'How many', 'Words']);
  assert.deepEqual(subProjectsOf(await dane.listProjects(), voting.id).map((t) => t.name), ['Quorum']);
  for (const none of [null, '', undefined]) {
    assert.equal((await setProjectParent(dane, quorum.id, none, DANE, 'wavecenter')).parentId, null);
  }
  assert.deepEqual(subProjectsOf(await dane.listProjects(), voting.id), []);
});

test('adopting a sub-project is setProjectParent with the chosen project moved under this one', async () => {
  const { dane, other, voting, budget } = await projects();
  // Budget was added by another member: only they or an admin may move it.
  await assert.rejects(setProjectParent(dane, budget.id, voting.id, DANE, 'wavecenter'), /Only the member who added "Budget", or an admin, can move it/);
  assert.equal((await setProjectParent(other, budget.id, voting.id, OTHER, 'wavecenter')).parentId, voting.id);
  assert.equal((await setProjectParent(dane, budget.id, null, ADMIN, 'wavecenter')).parentId, null);
});

test('setProjectParent refuses itself, a loop at any depth, a missing project or parent, and no tool', async () => {
  const { dane, voting, quorum } = await projects();
  const sub = await addProjectEntry(dane, 'project', 'Quorum size', 'wavecenter');
  await setProjectParent(dane, quorum.id, voting.id, DANE, 'wavecenter');
  await setProjectParent(dane, sub.id, quorum.id, DANE, 'wavecenter');
  await assert.rejects(setProjectParent(dane, voting.id, voting.id, DANE, 'wavecenter'), /cannot be its own parent/);
  await assert.rejects(setProjectParent(dane, voting.id, sub.id, DANE, 'wavecenter'), /"Quorum size" is already under "Voting rules"/);
  await assert.rejects(setProjectParent(dane, 'gone', voting.id, DANE, 'wavecenter'), /project was not found/);
  await assert.rejects(setProjectParent(dane, voting.id, 'gone', DANE, 'wavecenter'), /parent project was not found/);
  await assert.rejects(setProjectParent(dane, voting.id, null, DANE, ''), /must name the tool/);
  assert.equal((await dane.listProjects()).find((t) => t.id === voting.id)?.parentId, null);
});

test('possibleSubProjects leaves out the project itself, its direct sub-projects and everything above it', async () => {
  const { dane, voting, quorum } = await projects();
  const sub = await addProjectEntry(dane, 'project', 'Quorum size', 'wavecenter');
  await setProjectParent(dane, quorum.id, voting.id, DANE, 'wavecenter');
  await setProjectParent(dane, sub.id, quorum.id, DANE, 'wavecenter');
  const all = await dane.listProjects();
  // Voting may adopt Quorum size (a grandchild, moved up) and Budget, not Quorum (already its child).
  assert.deepEqual(possibleSubProjects(all, voting.id).map((t) => t.name).sort(), ['Budget', 'Quorum size']);
  // Quorum size sits under Quorum under Voting rules, so it may adopt only Budget.
  assert.deepEqual(possibleSubProjects(all, sub.id).map((t) => t.name), ['Budget']);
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
  assert.equal(projectSlug('***', 'tag'), 'tag');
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
  // Its own name and slug are fine to keep, and a tag may share a project's slug: they are separate lists.
  await addProjectEntry(dane, 'project', 'Voting', 'wavecenter');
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

// Tags on a project (WC-249).

async function tagged() {
  const rows: ProjectEntry[] = [];
  const pairs: ProjectTagPair[] = [];
  const dane = new MemoryProjectStore('dane', rows, [], null, pairs);
  const other = new MemoryProjectStore('other', rows, [], null, pairs);
  const project = await addProjectEntry(dane, 'project', 'How we decide', 'wavecenter');
  const voting = await addProjectEntry(other, 'tag', 'Voting', 'wavecenter');
  const budget = await addProjectEntry(dane, 'tag', 'Budget', 'wavecenter');
  return { dane, other, pairs, project, voting, budget };
}

test('attachProjectTag attaches an existing tag to the project, and detachProjectTag removes it', async () => {
  const { dane, pairs, project, voting, budget } = await tagged();
  assert.deepEqual(await attachProjectTag(dane, project.id, voting.id, DANE, 'wavecenter'), [voting.id]);
  assert.deepEqual(await attachProjectTag(dane, project.id, budget.id, DANE, 'wavecenter'), [voting.id, budget.id]);
  assert.deepEqual(pairs, [{ projectId: project.id, tagId: voting.id }, { projectId: project.id, tagId: budget.id }]);
  assert.deepEqual(await detachProjectTag(dane, project.id, voting.id, DANE, 'wavecenter'), [budget.id]);
  assert.deepEqual(pairs, [{ projectId: project.id, tagId: budget.id }]);
});

test('attaching a tag twice adds nothing new, and removing one it does not carry changes nothing', async () => {
  const { dane, pairs, project, voting, budget } = await tagged();
  await attachProjectTag(dane, project.id, voting.id, DANE, 'wavecenter');
  assert.deepEqual(await attachProjectTag(dane, project.id, voting.id, DANE, 'wavecenter'), [voting.id]);
  assert.equal(pairs.length, 1);
  assert.deepEqual(await detachProjectTag(dane, project.id, budget.id, DANE, 'wavecenter'), [voting.id]);
  assert.equal(pairs.length, 1);
});

test('only the project’s adder or an admin may attach or remove its tags, whoever added the tag', async () => {
  const { dane, other, pairs, project, voting } = await tagged();
  // Other added the Voting tag, but not the project.
  await assert.rejects(attachProjectTag(other, project.id, voting.id, OTHER, 'wavecenter'), /Only the member who added "How we decide", or an admin, can change its tags/);
  assert.equal(pairs.length, 0);
  assert.deepEqual(await attachProjectTag(other, project.id, voting.id, ADMIN, 'wavecenter'), [voting.id]);
  await assert.rejects(detachProjectTag(other, project.id, voting.id, OTHER, 'wavecenter'), /can change its tags/);
  assert.equal(pairs.length, 1);
  assert.deepEqual(await detachProjectTag(dane, project.id, voting.id, ADMIN, 'wavecenter'), []);
});

test('an unknown project or tag, or no tool, is refused and nothing is saved', async () => {
  const { dane, pairs, project, voting } = await tagged();
  await assert.rejects(attachProjectTag(dane, 'gone', voting.id, DANE, 'wavecenter'), /project was not found/);
  await assert.rejects(attachProjectTag(dane, project.id, 'gone', DANE, 'wavecenter'), /tag was not found/);
  await assert.rejects(attachProjectTag(dane, project.id, undefined, DANE, 'wavecenter'), /tag was not found/);
  await assert.rejects(detachProjectTag(dane, project.id, 'gone', DANE, 'wavecenter'), /tag was not found/);
  await assert.rejects(attachProjectTag(dane, project.id, voting.id, DANE, ''), /tool/i);
  assert.equal(pairs.length, 0);
});

test('deleting the project or the tag removes its pairs', async () => {
  const { dane, pairs, project, voting, budget } = await tagged();
  const second = await addProjectEntry(dane, 'project', 'Second', 'wavecenter');
  await attachProjectTag(dane, project.id, voting.id, DANE, 'wavecenter');
  await attachProjectTag(dane, project.id, budget.id, DANE, 'wavecenter');
  await attachProjectTag(dane, second.id, voting.id, DANE, 'wavecenter');
  await deleteTag(dane, voting.id, ADMIN, 'wavecenter');
  assert.deepEqual(pairs, [{ projectId: project.id, tagId: budget.id }]);
  await deleteProject(dane, project.id, DANE, 'wavecenter');
  assert.deepEqual(pairs, []);
});

test('entriesByName picks the entries with the given ids, A to Z', () => {
  const e = (id: string, name: string) => ({ id, name });
  assert.deepEqual(entriesByName([e('1', 'voting'), e('2', 'Budget'), e('3', 'Roads')], ['1', '2']).map((x) => x.name), ['Budget', 'voting']);
  assert.deepEqual(entriesByName([e('1', 'Voting')], []), []);
});
