import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextHandOff, recordHandOff, recordChatTicket, createChatTask, DANE_MEMBER_ID, syncBack, serviceDb, taskLine, ticketIdFromUrl, ticketRef, ticketUrl, ticketPriority, ticketProblems,
  ticketOutcome, returnNote, handOffStartedBy, emptyTakes, withTake, pickFromLine, skipLine, SKIP_AFTER_TAKES,
} from './handoff.mjs';
import { MemoryTaskStore } from '../../core/memoryTaskStore.ts';
import { createTask, updateTask } from '../../core/tasks.ts';
import { handOffTask } from '../../core/agents.ts';

const LIST = '901422159126';

/** A fake service-role database over core's memory store, answering the reads the lane makes. */
function fakeDb(store, agentsOn = ['member-1']) {
  const snake = (t) => ({
    id: t.id, title: t.title, notes: t.notes, owner_id: t.ownerId, status: t.status, parent_task_id: t.parentTaskId,
    points: t.points, position: t.position, priority: t.priority, agent_selected: t.agentSelected,
    agent_ticket_url: t.agentTicketUrl, tool: t.tool, created_at: t.createdAt, updated_at: t.updatedAt, completed_at: t.completedAt,
  });
  const reads = [];
  return {
    reads,
    store,
    async read(path) {
      reads.push(path);
      if (path.startsWith('member_settings')) return agentsOn.map((owner_id) => ({ owner_id }));
      if (path.startsWith('member_roles')) return path.includes(DANE_MEMBER_ID) ? [{ role: 'admin' }] : [];
      const rows = [...store.rows.values()].map(snake);
      if (path.includes('agent_ticket_url=is.null')) {
        return rows.filter((r) => agentsOn.includes(r.owner_id) && r.agent_selected && r.status !== 'done' && !r.agent_ticket_url);
      }
      if (path.includes('agent_ticket_url=not.is.null')) return rows.filter((r) => r.agent_ticket_url && r.status !== 'done');
      throw new Error(`unexpected read ${path}`);
    },
  };
}

async function ticked(store, title, priority = 'normal') {
  const t = await createTask(store, { title, priority }, 'wavecenter', 'admin');
  await new Promise((r) => setTimeout(r, 2)); // distinct created times
  return updateTask(store, t.id, { agentSelected: true }, 'wavecenter');
}

const ticketFor = (taskId, extra = {}) => ({
  id: 'abc123', name: 'Ticket', list: { id: LIST }, tags: [{ name: 'from-wavecenter' }],
  markdown_description: `## Goal\nx\n\n${taskLine(taskId)}\n`, status: { status: 'queued' }, ...extra,
});

test('the next hand-off is the first ticked task in agentOrder: priority, then oldest', async () => {
  const store = new MemoryTaskStore();
  await ticked(store, 'old normal');
  const high = await ticked(store, 'newer high', 'high');
  await ticked(store, 'newest high', 'high');
  const next = await nextHandOff(fakeDb(store));
  assert.equal(next.task?.id, high.id);
  assert.equal(next.waiting, 3);
});

test('with the switch off, nothing is handed over', async () => {
  const store = new MemoryTaskStore();
  await ticked(store, 'waiting');
  const db = fakeDb(store, []);
  const next = await nextHandOff(db);
  assert.equal(next.task, null);
  assert.match(next.why, /No member has "Launch AI Agents" on/);
  assert.equal(db.reads.length, 1, 'tasks are not even read');
});

test('a task already handed off is not offered again', async () => {
  const store = new MemoryTaskStore();
  const t = await ticked(store, 'only one');
  await handOffTask(store, t.id, 'https://app.clickup.com/t/first', 'loop-handoff');
  const next = await nextHandOff(fakeDb(store));
  assert.equal(next.task, null);
});

test('a task two passes took without a ticket is skipped, and the next one comes back', async () => {
  const store = new MemoryTaskStore();
  const stuck = await ticked(store, 'Use the other version of the header background', 'high');
  const second = await ticked(store, 'second in line');
  const db = fakeDb(store);

  let takes = emptyTakes();
  for (let pass = 1; pass <= SKIP_AFTER_TAKES; pass += 1) {
    const next = await nextHandOff(db, takes);
    assert.equal(next.task?.id, stuck.id, `pass ${pass} still takes the first task`);
    assert.deepEqual(next.skipped, []);
    takes = withTake(next.takes, next.task, new Date('2026-10-30T21:12:00Z'));
  }

  const next = await nextHandOff(db, takes);
  assert.equal(next.task?.id, second.id);
  assert.equal(next.waiting, 2);
  assert.equal(next.skipped.length, 1);
  assert.equal(next.skipped[0].task.id, stuck.id);
  assert.equal(next.skipped[0].count, SKIP_AFTER_TAKES);
  const line = skipLine(next.skipped[0]);
  assert.match(line, /^SKIPPED "Use the other version of the header background"/);
  assert.match(line, /2 pass\(es\) took it and none recorded a ticket, last at Oct 30, 2026, 3:12 PM Mountain/);
});

test('a skipped task stops being skipped once it gets a ticket, is unticked, or is edited', async () => {
  const store = new MemoryTaskStore();
  const stuck = await ticked(store, 'stuck', 'high');
  const second = await ticked(store, 'second');
  const db = fakeDb(store);
  const t1 = await store.get(stuck.id);

  // A ticket: it leaves the line, and its take is forgotten.
  let takes = withTake(withTake(emptyTakes(), t1), t1);
  await handOffTask(store, stuck.id, 'https://app.clickup.com/t/abc123', 'loop-handoff');
  let next = await nextHandOff(db, takes);
  assert.equal(next.task?.id, second.id);
  assert.deepEqual(next.skipped, []);
  assert.equal(next.takes.takes[stuck.id], undefined, 'a task with a ticket is forgotten');

  // Unticked and ticked again: a fresh start, even with no pass in between.
  const store2 = new MemoryTaskStore();
  const s2 = await ticked(store2, 'stuck', 'high');
  await ticked(store2, 'second');
  const db2 = fakeDb(store2);
  const t2 = await store2.get(s2.id);
  takes = withTake(withTake(emptyTakes(), t2), t2);
  assert.equal((await nextHandOff(db2, takes)).skipped.length, 1);
  await new Promise((r) => setTimeout(r, 2));
  await updateTask(store2, s2.id, { agentSelected: false }, 'wavecenter');
  next = await nextHandOff(db2, takes);
  assert.equal(next.takes.takes[s2.id], undefined, 'an unticked task is forgotten');
  await new Promise((r) => setTimeout(r, 2));
  await updateTask(store2, s2.id, { agentSelected: true }, 'wavecenter');
  next = await nextHandOff(db2, takes);
  assert.equal(next.task?.id, s2.id, 'ticked again, it is first in line again');
  assert.deepEqual(next.skipped, []);

  // Edited: the old takes no longer count.
  await new Promise((r) => setTimeout(r, 2));
  const t3 = await store2.get(s2.id);
  takes = withTake(withTake(emptyTakes(), t3), t3);
  await new Promise((r) => setTimeout(r, 2));
  await updateTask(store2, s2.id, { notes: 'the dark colours on the left' }, 'wavecenter');
  assert.equal((await nextHandOff(db2, takes)).task?.id, s2.id);
});

test('when every waiting task is stuck, nothing is handed over and the reason says so', async () => {
  const store = new MemoryTaskStore();
  const only = await ticked(store, 'only one');
  const t = await store.get(only.id);
  const next = await nextHandOff(fakeDb(store), withTake(withTake(emptyTakes(), t), t));
  assert.equal(next.task, null);
  assert.equal(next.skipped.length, 1);
  assert.match(next.why, /All 1 ticked task\(s\) waiting are skipped/);
});

test('one take is not a skip, and withTake never changes the takes it is given', () => {
  const task = { id: 'a', title: 'A', updatedAt: '2026-10-30T00:00:00Z' };
  const before = emptyTakes();
  const once = withTake(before, task);
  assert.deepEqual(before, emptyTakes());
  assert.equal(once.takes.a.count, 1);
  assert.equal(pickFromLine([task], once).task, task);
  assert.equal(pickFromLine([task], withTake(once, task)).task, null);
});

test('Urgent carries over only when the member set it on their own screen', () => {
  assert.equal(ticketPriority({ priority: 'urgent', tool: 'wavecenter' }), 'urgent');
  assert.equal(ticketPriority({ priority: 'urgent', tool: 'some-tool' }), 'high');
  assert.equal(ticketPriority({ priority: 'low', tool: 'some-tool' }), 'low');
});

test('a hand-off ticket is started by the operator when the task is Dane\'s, by a client otherwise', () => {
  assert.equal(handOffStartedBy({ ownerId: DANE_MEMBER_ID }), 'operator');
  assert.equal(handOffStartedBy({ ownerId: 'some-other-member' }), 'client');
});

test('recordHandOff records the ticket through core as loop-handoff', async () => {
  const store = new MemoryTaskStore();
  const t = await ticked(store, 'Logo');
  const saved = await recordHandOff({ db: fakeDb(store), ticket: ticketFor(t.id), taskId: t.id, listId: LIST, tool: 'loop-handoff' });
  assert.equal(saved.agentTicketUrl, 'https://app.clickup.com/t/abc123');
  assert.equal(saved.status, 'doing');
  assert.equal(saved.tool, 'loop-handoff');
});

test('a ticket that is not the one filed for this task is never recorded', async () => {
  const store = new MemoryTaskStore();
  const t = await ticked(store, 'Logo');
  const db = fakeDb(store);
  for (const ticket of [
    ticketFor('some-other-task'),
    ticketFor(t.id, { list: { id: '901418546619' } }),
    ticketFor(t.id, { tags: [] }),
  ]) {
    await assert.rejects(recordHandOff({ db, ticket, taskId: t.id, listId: LIST, tool: 'loop-handoff' }), /was not recorded/);
  }
  assert.equal((await store.get(t.id))?.agentTicketUrl, null);
  assert.equal(ticketProblems(ticketFor(t.id), t.id, LIST).length, 0);
});

test('a second ticket for the same task is refused, keeping the first', async () => {
  const store = new MemoryTaskStore();
  const t = await ticked(store, 'Logo');
  const db = fakeDb(store);
  await recordHandOff({ db, ticket: ticketFor(t.id), taskId: t.id, listId: LIST, tool: 'loop-handoff' });
  await assert.rejects(
    recordHandOff({ db, ticket: ticketFor(t.id, { id: 'dup999' }), taskId: t.id, listId: LIST, tool: 'loop-handoff' }),
    /already handed/,
  );
  assert.equal((await store.get(t.id))?.agentTicketUrl, 'https://app.clickup.com/t/abc123');
});

test('a chat task is Dane\'s, unticked, 0 points unless he gave a number, and his role sets its status', async () => {
  const store = new MemoryTaskStore(DANE_MEMBER_ID);
  const db = fakeDb(store, [DANE_MEMBER_ID]);
  const t = await createChatTask({ db, title: 'Make the logo bigger', notes: '  He said so.  ', tool: 'loop-spec' });
  assert.equal(t.ownerId, DANE_MEMBER_ID);
  assert.equal(t.status, 'todo');
  assert.equal(t.points, 0);
  assert.equal(t.notes, 'He said so.');
  assert.equal(t.agentSelected, false);
  assert.ok(db.reads.some((r) => r.startsWith(`member_roles?member_id=eq.${DANE_MEMBER_ID}`)));
  // Unticked, so the hand-off lane does not offer it, even with his switch on.
  assert.equal((await nextHandOff(db)).task, null);
  const pointed = await createChatTask({ db, title: 'Five of them', points: 5, tool: 'loop-spec' });
  assert.equal(pointed.points, 5);
  assert.equal(pointed.notes, null);
});

test('recordChatTicket ticks the chat task and records its ticket, and the hand-off lane never files it again', async () => {
  const store = new MemoryTaskStore(DANE_MEMBER_ID);
  const db = fakeDb(store, [DANE_MEMBER_ID]);
  const t = await createChatTask({ db, title: 'Make the logo bigger', tool: 'loop-spec' });
  for (const ticket of [ticketFor('some-other-task'), ticketFor(t.id, { tags: [] }), ticketFor(t.id, { list: { id: '901418546619' } })]) {
    await assert.rejects(recordChatTicket({ db, ticket, taskId: t.id, listId: LIST, tool: 'loop-spec' }), /was not recorded/);
  }
  assert.equal((await store.get(t.id))?.agentSelected, false);
  const saved = await recordChatTicket({ db, ticket: ticketFor(t.id), taskId: t.id, listId: LIST, tool: 'loop-spec' });
  assert.equal(saved.agentTicketUrl, 'https://app.clickup.com/t/abc123');
  assert.equal(saved.agentSelected, true);
  assert.equal(saved.status, 'doing');
  assert.equal((await nextHandOff(db)).task, null);
  await assert.rejects(recordHandOff({ db, ticket: ticketFor(t.id, { id: 'dup999' }), taskId: t.id, listId: LIST, tool: 'loop-handoff' }), /already handed/);
  await assert.rejects(recordChatTicket({ db, ticket: ticketFor(t.id, { id: 'dup999' }), taskId: t.id, listId: LIST, tool: 'loop-spec' }), /already handed/);
  // When the ticket goes Live, the sync marks it done like any handed-off task.
  const tally = await syncBack({ db, readTicket: async () => ({ id: 'abc123', name: 'x', status: { status: 'live' }, tags: [] }), tool: 'loop-handoff', log: () => {} });
  assert.equal(tally.done, 1);
  assert.equal((await store.get(t.id))?.status, 'done');
});

test('the service store makes a new task for its owner, never through a column core writes', async () => {
  const calls = [];
  const db = serviceDb({
    url: 'https://x.supabase.co', serviceKey: 'k', owner: DANE_MEMBER_ID,
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (url.includes('member_roles')) return { ok: true, status: 200, text: async () => '[{"role":"admin"}]' };
      const body = JSON.parse(init.body);
      return { ok: true, status: 201, text: async () => JSON.stringify([{ id: 't1', ...body, created_at: 'a', updated_at: 'a' }]) };
    },
  });
  const t = await createChatTask({ db, title: 'Logo', tool: 'loop-spec' });
  const post = calls.find((c) => c.init?.method === 'POST');
  assert.equal(JSON.parse(post.init.body).owner_id, DANE_MEMBER_ID);
  assert.equal(t.ownerId, DANE_MEMBER_ID);
});

test('ticket outcomes: Live is done, Live with wont-do or deferred comes back, anything else waits', () => {
  assert.deepEqual(ticketOutcome({ status: { status: 'Live' }, tags: [] }), { action: 'done' });
  assert.deepEqual(ticketOutcome({ status: { status: 'live' }, tags: [{ name: 'wont-do' }] }), { action: 'return', tag: 'wont-do' });
  assert.deepEqual(ticketOutcome({ status: { status: 'live' }, tags: [{ name: 'Deferred' }] }), { action: 'return', tag: 'deferred' });
  assert.deepEqual(ticketOutcome({ status: { status: 'in review' }, tags: [{ name: 'wont-do' }] }), { action: 'wait' });
});

test('syncBack finishes, returns and leaves tasks by their tickets, and one failure does not stop the rest', async () => {
  const store = new MemoryTaskStore();
  const shipped = await ticked(store, 'Shipped');
  const dropped = await ticked(store, 'Dropped');
  const building = await ticked(store, 'Building');
  const broken = await ticked(store, 'Broken');
  await handOffTask(store, shipped.id, 'https://app.clickup.com/t/live1', 'loop-handoff');
  await handOffTask(store, dropped.id, 'https://app.clickup.com/t/wont1', 'loop-handoff');
  await handOffTask(store, building.id, 'https://app.clickup.com/t/build1', 'loop-handoff');
  await handOffTask(store, broken.id, 'https://app.clickup.com/t/gone1', 'loop-handoff');
  const tickets = {
    live1: { id: 'live1', name: 'Shipped', status: { status: 'live' }, tags: [] },
    wont1: { id: 'wont1', name: 'Dropped', status: { status: 'live' }, tags: [{ name: 'wont-do' }] },
    build1: { id: 'build1', name: 'Building', status: { status: 'building' }, tags: [] },
  };
  const lines = [];
  const tally = await syncBack({
    db: fakeDb(store),
    readTicket: async ({ id }) => { if (!tickets[id]) throw new Error('HTTP 404'); return tickets[id]; },
    tool: 'loop-handoff',
    log: (l) => lines.push(l),
    now: new Date('2026-10-13T03:00:00Z'),
  });
  assert.deepEqual(tally, { done: 1, returned: 1, waiting: 1, failed: 1 });
  assert.equal((await store.get(shipped.id))?.status, 'done');
  const back = await store.get(dropped.id);
  assert.equal(back?.status, 'todo');
  assert.equal(back?.agentSelected, false);
  assert.equal(back?.agentTicketUrl, null);
  assert.equal(back?.tool, 'loop-handoff');
  assert.match(back?.notes ?? '', /^Handed back by the AI agents on 2026-10-12: the ticket "Dropped" .* closed as wont-do/);
  assert.equal((await store.get(building.id))?.status, 'doing');
  assert.equal((await store.get(broken.id))?.status, 'doing', 'a failed read leaves the task as it was');
  assert.ok(lines.some((l) => l.startsWith('FAILED') && l.includes('HTTP 404')));
});

const TRACKER = 'https://mac-mini.tail7fc5c6.ts.net:8443';
const LOCAL = 'http://mac-mini.local:4180';

test('ticket outcomes: How It Ended wont-do or duplicate comes back, and a tag still wins', () => {
  assert.deepEqual(ticketOutcome({ status: { status: 'live' }, tags: [], outcome: 'wont-do' }), { action: 'return', tag: 'wont-do' });
  assert.deepEqual(ticketOutcome({ status: { status: 'live' }, tags: [], outcome: 'duplicate' }), { action: 'return', tag: 'duplicate' });
  assert.deepEqual(ticketOutcome({ status: { status: 'live' }, tags: [], outcome: 'done' }), { action: 'done' });
  assert.deepEqual(ticketOutcome({ status: { status: 'live' }, tags: [], outcome: null }), { action: 'done' });
  assert.deepEqual(ticketOutcome({ status: { status: 'live' }, tags: [{ name: 'deferred' }], outcome: 'duplicate' }), { action: 'return', tag: 'deferred' });
  assert.deepEqual(ticketOutcome({ status: { status: 'building' }, tags: [], outcome: 'wont-do' }), { action: 'wait' });
});

test('syncBack reads How It Ended: ended wont-do or duplicate with no tag sends the task back, a wont-do tag with no ending still does', async () => {
  const store = new MemoryTaskStore();
  const db = fakeDb(store);
  const names = ['Ended wont-do', 'Ended duplicate', 'Tagged only', 'Ended done', 'Ending unreadable', 'Still building'];
  const tasks = [];
  for (const [i, name] of names.entries()) {
    const t = await ticked(store, name);
    await handOffTask(store, t.id, `${TRACKER}/t/WC-${i + 1}`, 'loop-handoff');
    tasks.push(t);
  }
  const live = (id, tags = []) => ({ id, name: id, status: { status: id === 'WC-6' ? 'building' : 'live' }, tags });
  const endings = { 'WC-1': 'wont-do', 'WC-2': 'duplicate', 'WC-3': null, 'WC-4': 'done' };
  const askedEnding = [];
  const lines = [];
  const tally = await syncBack({
    db,
    trackerUrls: [TRACKER],
    readTicket: async ({ id }) => live(id, id === 'WC-3' ? [{ name: 'wont-do' }] : []),
    readEnding: async (id) => {
      askedEnding.push(id);
      if (!(id in endings)) throw new Error('HTTP 503');
      return endings[id];
    },
    tool: 'loop-handoff',
    log: (l) => lines.push(l),
    now: new Date('2026-11-29T05:00:00Z'),
  });
  assert.deepEqual(tally, { done: 1, returned: 3, waiting: 1, failed: 1 });
  const [wont, dup, tagged, done, unreadable, building] = await Promise.all(tasks.map((t) => store.get(t.id)));
  for (const back of [wont, dup, tagged]) {
    assert.equal(back?.status, 'todo');
    assert.equal(back?.agentSelected, false);
    assert.equal(back?.agentTicketUrl, null);
  }
  assert.match(wont?.notes ?? '', /\/t\/WC-1\) was closed as wont-do/);
  assert.match(dup?.notes ?? '', /\/t\/WC-2\) was closed as duplicate/);
  assert.match(tagged?.notes ?? '', /\/t\/WC-3\) was closed as wont-do/);
  assert.equal(done?.status, 'done');
  assert.equal(unreadable?.status, 'doing', 'an ending that could not be read leaves the task as it was, never done');
  assert.ok(lines.some((l) => l.startsWith('FAILED') && l.includes('HTTP 503')));
  assert.equal(building?.status, 'doing');
  assert.deepEqual(askedEnding.sort(), ['WC-1', 'WC-2', 'WC-4', 'WC-5'], 'the ending is read only for a Live ticket no tag already sends back');
});

test('syncBack never asks a ClickUp ticket from before the move how it ended', async () => {
  const store = new MemoryTaskStore();
  const old = await ticked(store, 'From before the move');
  await handOffTask(store, old.id, 'https://app.clickup.com/t/old2', 'loop-handoff');
  const tally = await syncBack({
    db: fakeDb(store),
    trackerUrls: [TRACKER],
    readTicket: async ({ id }) => ({ id, name: 'x', status: { status: 'live' }, tags: [] }),
    readEnding: async () => { throw new Error('should not be asked'); },
    tool: 'loop-handoff',
    log: () => {},
  });
  assert.deepEqual(tally, { done: 1, returned: 0, waiting: 0, failed: 0 });
});

test('ticket links are read strictly, and the note names the ticket', () => {
  assert.equal(ticketIdFromUrl('https://app.clickup.com/t/86bch40q7'), '86bch40q7');
  assert.equal(ticketIdFromUrl('https://evil.example/t/86bch40q7'), null);
  assert.match(returnNote({ id: 'x1', name: 'Logo' }, 'deferred'), /"Logo" \(https:\/\/app\.clickup\.com\/t\/x1\) was closed as deferred/);
});

test('tracker ticket links: the tracker page is recorded, read back, and older ClickUp links still read', () => {
  assert.equal(ticketUrl('WC-12', TRACKER), `${TRACKER}/t/WC-12`);
  assert.equal(ticketUrl('WC-12', `${TRACKER}/`), `${TRACKER}/t/WC-12`);
  assert.equal(ticketUrl('86abc'), 'https://app.clickup.com/t/86abc');
  assert.deepEqual(ticketRef(`${TRACKER}/t/WC-12`, TRACKER), { where: 'tracker', id: 'WC-12' });
  assert.deepEqual(ticketRef(`${LOCAL}/t/WC-12`, [TRACKER, LOCAL]), { where: 'tracker', id: 'WC-12' });
  assert.deepEqual(ticketRef(`${TRACKER}/t/WC-12`, [null, TRACKER]), { where: 'tracker', id: 'WC-12' });
  assert.deepEqual(ticketRef(`${TRACKER}/t/wc-12/`, TRACKER), { where: 'tracker', id: 'WC-12' });
  assert.deepEqual(ticketRef('https://app.clickup.com/t/86bch40q7', TRACKER), { where: 'clickup', id: '86bch40q7' });
  assert.equal(ticketRef(`${LOCAL}/t/WC-12`), null, 'without the tracker address, a tracker link is not trusted');
  assert.equal(ticketRef('http://mac-miniXlocal:4180/t/WC-12', LOCAL), null, 'the address is matched exactly, dots included');
  assert.equal(ticketRef(`${TRACKER}/tickets/WC-12`, TRACKER), null);
});

test('on the tracker, a filed ticket is recorded as its page, and the sync reads tracker and ClickUp links both', async () => {
  const store = new MemoryTaskStore();
  const db = fakeDb(store);
  const fresh = await ticked(store, 'Fresh');
  const old = await ticked(store, 'From before the move');
  const onTracker = ticketFor(fresh.id, { id: 'WC-40', list: { id: 'wavecenter', name: 'wavecenter' } });
  assert.ok(ticketProblems(onTracker, fresh.id, LIST).length, 'the old Loop Queue list id is not the tracker project');
  const saved = await recordHandOff({ db, ticket: onTracker, taskId: fresh.id, listId: 'wavecenter', tool: 'loop-handoff', trackerUrl: TRACKER });
  assert.equal(saved.agentTicketUrl, `${TRACKER}/t/WC-40`);
  await handOffTask(store, old.id, 'https://app.clickup.com/t/old1', 'loop-handoff');
  const asked = [];
  const tally = await syncBack({
    db,
    trackerUrls: [TRACKER, LOCAL],
    readTicket: async (ref) => { asked.push(ref); return { id: ref.id, name: 'x', status: { status: 'live' }, tags: ref.where === 'clickup' ? [{ name: 'deferred' }] : [] }; },
    tool: 'loop-handoff',
    log: () => {},
  });
  assert.deepEqual(tally, { done: 1, returned: 1, waiting: 0, failed: 0 });
  assert.deepEqual(asked.map((r) => `${r.where}:${r.id}`).sort(), ['clickup:old1', 'tracker:WC-40']);
  assert.equal((await store.get(fresh.id))?.status, 'done');
  assert.match((await store.get(old.id))?.notes ?? '', /\(https:\/\/app\.clickup\.com\/t\/old1\) was closed as deferred/);
});

test('the service database refuses to start without its settings, and a failed read throws', async () => {
  assert.throws(() => serviceDb({ url: 'https://x.supabase.co' }), /SUPABASE_SERVICE_ROLE_KEY/);
  const db = serviceDb({
    url: 'https://x.supabase.co', serviceKey: 'k',
    fetch: async () => ({ ok: false, status: 500, text: async () => 'boom' }),
  });
  await assert.rejects(db.read('member_settings?agents_on=eq.true'), /HTTP 500/);
});
