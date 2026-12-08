import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { ACCOUNT_FALLBACK_TOOL, newAccountData } from './accounts.ts';
import { handOffTask, setAgentsOn, type MemberSettings, type MemberSettingsStore } from './agents.ts';
import { attachFile, deleteTaskWithFiles, filePath, removeFile } from './files.ts';
import {
  ENGAGEMENT_KINDS, FACTOR_MAX, FACTOR_TESTS, RULE_NAME_MAX, RULE_TEXT_MAX, SCORING_TRIGGERS, STARTING_SCORING_RULES, addScoringRule,
  FINAL_CONFIRMATION, RESCORE_TOOL, applyGranularPoints, makeScoringFinal, applyRescore, previewRescore, rescoreCorrections, totalAfterRescore, changeFactorReasons, changeScoringFactors, changeScoringRule, checkFactors, checkReasons, checkRuleFields, engagementKindForTask, granularPoints, granularWorking, FORMULA_EXAMPLES,
  castScoringRuleVote, summarizeScoringRuleVotes, isWired, kindFromName, mayManageScoring, proposeGranularPoints, recalculateGranularPoints, recordEngagement, scoreEngagement,
  totalPoints, type EngagementInput, type FactorReasons, type GameActor, type RescoreStore, type ScoringFactors,
} from './game.ts';
import { profileChanged, saveProfile, type MemberProfile, type MemberProfileStore } from './profiles.ts';
import { setPoints } from './points.ts';
import { createTask, deleteTask, updateTask } from './tasks.ts';
import { MemoryAccountStore } from './memoryAccountStore.ts';
import { MemoryEngagementStore } from './memoryEngagementStore.ts';
import { MemoryScoringRuleVoteStore } from './memoryScoringRuleVoteStore.ts';
import { CoreError } from './tool.ts';
import { MemoryTaskFileStore } from './memoryTaskFileStore.ts';
import { MemoryTaskStore } from './memoryTaskStore.ts';

function setup(member = 'dane') {
  const ledger = new MemoryEngagementStore();
  const tasks = new MemoryTaskStore(member, ledger);
  const files = new MemoryTaskFileStore(member, ledger);
  // Deleting a task drops its file rows, as the real table's cascade does.
  const remove = tasks.remove.bind(tasks);
  tasks.remove = async (id, tool) => {
    const gone = await remove(id, tool);
    if (gone) files.dropRowsFor(id);
    return gone;
  };
  return { ledger, tasks, files };
}

const kinds = (ledger: MemoryEngagementStore) => ledger.rows.map((e) => e.kind);
const SWEEP_SQL = readFileSync(new URL('../supabase/migrations/20261102120000_scoring_actions_sweep.sql', import.meta.url), 'utf8');

/**
 * The four actions WC-324 renamed (the Forum became Projects). The migrations
 * that first listed and wired them are history and still say the old key, so
 * the tests read those files through this map: same row, new key and words.
 */
const RENAMED_KINDS: Record<string, string> = {
  added_a_forum_topic: 'added_a_project', added_a_forum_tag: 'added_a_project_tag',
  started_a_forum_thread: 'started_a_project_thread', replied_in_a_forum_thread: 'replied_in_a_project_thread',
};
/** A row read from a past migration, as the rule is called now. */
function asRenamed<T extends { kind: string; name?: string; description?: string; criteria?: string }>(row: T): T {
  const kind = RENAMED_KINDS[row.kind];
  if (!kind) return row;
  const now = STARTING_SCORING_RULES.find((r) => r.kind === kind)!;
  return { ...row, kind, ...(row.name === undefined ? {} : { name: now.name, description: now.description, criteria: now.criteria }) };
}

/** Actions listed after the formula was written, each worth its formula value from the start, by the migration that wires it. */
const LATER_ACTION_MIGRATIONS = ['20261112120000_chats.sql'];

/** Actions added after both sweeps, each listed at 1 point with its factors left for an admin to score, by the migration that wires it. */
const NEW_ACTION_MIGRATIONS = ['20261124150000_score_made_a_page.sql', '20261201190000_score_forum_threads_and_replies.sql', '20261208120000_member_contact_settings.sql'];

/**
 * The new-action migrations that also store each action's factors and
 * reasons, as the document gives them (the projects' two, WC-318); its points
 * stay at 1 until an admin puts the formula's value live.
 */
const NEW_ACTION_FACTOR_MIGRATIONS = ['20261201190000_score_forum_threads_and_replies.sql', '20261208120000_member_contact_settings.sql'];

const SWEEP_2_SQL = readFileSync(new URL('../supabase/migrations/20261122140000_scoring_actions_sweep_2.sql', import.meta.url), 'utf8');

/** The second sweep's rows, in its order. */
function sweep2Rows() {
  return [...SWEEP_2_SQL.matchAll(/^\s*\('([a-z_]+)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*(\d+),\s*(\d+)\)/gm)].map((m) => asRenamed({
    kind: m[1], name: m[2].replaceAll("''", "'"), description: m[3].replaceAll("''", "'"), criteria: m[4].replaceAll("''", "'"), points: Number(m[5]), ord: Number(m[6]),
  }));
}

/**
 * The migrations that wire a second-sweep action (one "earns its point"
 * ticket each). Each fills its row's four factors and four reasons with one
 * update, as the document gives them; its points stay at 1.
 */
const SWEEP_2_WIRING_MIGRATIONS = [
  '20261123130000_score_started_a_chat.sql',
  '20261123140000_score_added_a_forum_topic.sql',
  '20261123150000_score_added_a_forum_tag.sql',
  '20261123160000_score_made_a_proposal.sql',
  '20261123170000_score_changed_a_proposal.sql',
  '20261123180000_score_deleted_a_proposal.sql',
  '20261123190000_score_changed_a_home_box.sql',
  '20261123200000_score_starred_a_message.sql',
  '20261123210000_score_scored_an_action_s_factors.sql',
  '20261123220000_score_gave_a_reason_for_a_factor.sql',
  '20261123230000_score_added_a_token_size.sql',
  '20261124010000_score_changed_a_token_size.sql',
  '20261124020000_score_deleted_a_token_size.sql',
  '20261124030000_score_rescored_past_points.sql',
  '20261124040000_score_made_points_final.sql',
];

/**
 * The wired second-sweep migrations that set each reason through coalesce, so
 * a reason an admin already wrote is kept. "Made a proposal" (WC-192) was the
 * first to do so.
 */
const KEEPS_ADMIN_REASONS_MIGRATIONS = ['20261123160000_score_made_a_proposal.sql'];

/** Each wired second-sweep action's factors and reasons, as its migration stores them. */
function sweep2FactorRows() {
  return factorRowsOf(SWEEP_2_WIRING_MIGRATIONS);
}

const RENAMED_VALUE_REASONS: Record<string, Record<string, string>> = {
  added_a_forum_topic: { 'Adds a subject the other members read and discuss on the Forum.': 'Adds a subject the other members read and discuss on Projects.' },
  added_a_forum_tag: { 'Adds a label for sorting the Forum, but tags are only listed for now, not yet attached to topics.': 'Adds a label for sorting Projects, but tags are only listed for now, not yet attached to projects.' },
};

/** Each new action's factors and reasons, as its migration stores them. */
function newActionFactorRows() {
  return factorRowsOf(NEW_ACTION_FACTOR_MIGRATIONS);
}

/** Every action scored by an update that fills its factors and reasons after it was listed at 1 point. */
function wiredFactorRows() {
  return [...sweep2FactorRows(), ...newActionFactorRows()];
}

/** The factors and reasons `files` store, one update per action. */
function factorRowsOf(files: readonly string[]) {
  const quoted = String.raw`'((?:[^']|'')*)'`;
  // A reason is set as a plain string, or through coalesce so an admin's own reason is kept.
  const reason = (col: string) => String.raw`${col} = (?:coalesce\(${col}, )?${quoted}\)?`;
  const row = new RegExp(String.raw`set effort = (\d), value = (\d), rarity = (\d), farm_risk = (\d),\s*${reason('effort_reason')},\s*${reason('value_reason')},\s*${reason('rarity_reason')},\s*${reason('farm_risk_reason')}\s*where kind = '([a-z_]+)'`, 'g');
  const text = (t: string) => t.replaceAll("''", "'");
  // The rename migration (WC-324) rewords these two value reasons where an admin has not changed them; the older migrations stay as written.
  const reworded = (kind: string, t: string) => RENAMED_VALUE_REASONS[kind]?.[t] ?? t;
  return files.flatMap((file) => [...readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8').matchAll(row)].map((m) => ({
    kind: RENAMED_KINDS[m[9]] ?? m[9],
    factors: { effort: Number(m[1]), value: Number(m[2]), rarity: Number(m[3]), farmRisk: Number(m[4]) } as ScoringFactors,
    reasons: { effort: text(m[5]), value: reworded(m[9], text(m[6])), rarity: text(m[7]), farmRisk: text(m[8]) } as FactorReasons,
  })));
}

/** Each later action's row: its rule, its four factors and its four reasons, as its migration lists it. */
function laterRows() {
  const quoted = String.raw`'((?:[^']|'')*)'`;
  const row = new RegExp(String.raw`^\s*\('([a-z_]+)', ${quoted}, ${quoted}, ${quoted}, (\d+), (\d+),\s*(\d), (\d), (\d), (\d),\s*${quoted},\s*${quoted},\s*${quoted},\s*${quoted}\)`, 'gm');
  const text = (t: string) => t.replaceAll("''", "'");
  return LATER_ACTION_MIGRATIONS.flatMap((file) => [...readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8').matchAll(row)].map((m) => ({
    kind: m[1], name: text(m[2]), description: text(m[3]), criteria: text(m[4]), points: Number(m[5]), ord: Number(m[6]),
    factors: { effort: Number(m[7]), value: Number(m[8]), rarity: Number(m[9]), farmRisk: Number(m[10]) } as ScoringFactors,
    reasons: { effort: text(m[11]), value: text(m[12]), rarity: text(m[13]), farmRisk: text(m[14]) } as FactorReasons,
  })));
}

test('every kind has a starting rule; before the formula only finishing a task was worth more than 1, and later actions start at their formula value', () => {
  assert.deepEqual(STARTING_SCORING_RULES.map((r) => r.kind), [...ENGAGEMENT_KINDS]);
  const later = laterRows();
  assert.ok(later.length >= 1);
  for (const rule of STARTING_SCORING_RULES) {
    const added = later.find((r) => r.kind === rule.kind);
    assert.equal(rule.points, added ? granularPoints(added.factors) : rule.kind === 'finished_task' ? 5 : 1, rule.kind);
  }
});

test('each later action\'s migration gives the factors and reasons the document gives it', () => {
  const rows = documentRows();
  const reasons = documentReasons();
  for (const r of laterRows()) {
    assert.deepEqual(rows.find((d) => d.kind === r.kind)?.factors, r.factors, `${r.name}: the document's table`);
    assert.equal(rows.find((d) => d.kind === r.kind)?.proposed, r.points, `${r.name}: its points are the document's`);
    assert.deepEqual(reasons.get(r.kind)?.reasons, r.reasons, `${r.name}: the document's reasons, word for word`);
  }
});

test('the migrations seed exactly the starting rules core knows', () => {
  const read = (file: string) => readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
  const row = /^\s*\('([a-z_]+)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*(\d+),\s*(\d+)\)/gm;
  const rowsOf = (sql: string) => [...sql.matchAll(row)].map((m) => asRenamed({
    kind: m[1], name: m[2].replaceAll("''", "'"), description: m[3].replaceAll("''", "'"), criteria: m[4].replaceAll("''", "'"),
    points: Number(m[5]), position: Number(m[6]),
  }));
  const seeded = rowsOf(['20261027120000_game_layer.sql', '20261028120000_member_profiles.sql', '20261028140000_task_votes.sql'].map(read).join('\n'));
  // The sweep's rows go after those, in its own order; the ones wired since are starting rules too.
  const last = Math.max(...seeded.map((r) => r.position));
  const swept = sweepRows().filter((r) => isWired(r.kind)).map(({ ord, ...r }) => ({ ...r, position: last + ord }));
  // Each later action goes after everything listed before it.
  const afterSweep = Math.max(last, ...swept.map((r) => r.position));
  const later = laterRows().map(({ ord, factors, reasons, ...r }) => ({ ...r, position: afterSweep + ord }));
  // The second sweep's rows go after all of those; the ones wired since are starting rules too.
  const afterLater = Math.max(afterSweep, ...later.map((r) => r.position));
  const swept2 = sweep2Rows().filter((r) => isWired(r.kind)).map(({ ord, ...r }) => ({ ...r, position: afterLater + ord }));
  assert.ok(swept2.length >= 1);
  // Actions added after both sweeps go after everything listed before them.
  const afterSweep2 = Math.max(afterLater, ...swept2.map((r) => r.position));
  // Each migration's rows go after everything listed before it, so its own order counts from there.
  const added: ReturnType<typeof rowsOf> = [];
  for (const file of NEW_ACTION_MIGRATIONS) {
    const before = Math.max(afterSweep2, ...added.map((r) => r.position));
    added.push(...rowsOf(read(file)).map((r) => ({ ...r, position: before + r.position })));
  }
  assert.ok(added.length >= 1);
  assert.deepEqual([...seeded, ...swept, ...later, ...swept2, ...added], STARTING_SCORING_RULES);
});

test('making, changing, finishing and deleting a task each record exactly one engagement', async () => {
  const { ledger, tasks } = setup();
  const task = await createTask(tasks, { title: 'Game test' }, 'wavecenter', 'admin');
  assert.deepEqual(kinds(ledger), ['made_task']);
  await updateTask(tasks, task.id, { title: 'Game test, renamed' }, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['made_task', 'changed_task']);
  await updateTask(tasks, task.id, { status: 'done' }, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['made_task', 'changed_task', 'finished_task']);
  await deleteTask(tasks, task.id, 'cleanup-tool');
  assert.deepEqual(kinds(ledger), ['made_task', 'changed_task', 'finished_task', 'deleted_task']);
  assert.deepEqual(ledger.rows.map((e) => e.points), [1, 1, 5, 1]);
  for (const e of ledger.rows) {
    assert.equal(e.memberId, 'dane');
    assert.equal(e.taskId, task.id);
  }
  assert.deepEqual(ledger.rows.map((e) => e.tool), ['wavecenter', 'wavecenter', 'wavecenter', 'cleanup-tool'], 'a delete names the tool that deleted');
});

test('finishing a task again after reopening it is a change, not a second finish', async () => {
  const { ledger, tasks } = setup();
  const task = await createTask(tasks, { title: 'Ship it' }, 'wavecenter', 'admin');
  await updateTask(tasks, task.id, { status: 'done' }, 'wavecenter');
  await updateTask(tasks, task.id, { status: 'todo' }, 'wavecenter');
  await updateTask(tasks, task.id, { status: 'done' }, 'wavecenter');
  await updateTask(tasks, task.id, { status: 'doing' }, 'wavecenter');
  await updateTask(tasks, task.id, { status: 'done' }, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['made_task', 'finished_task', 'changed_task', 'changed_task', 'changed_task', 'changed_task']);
  // Another task still earns its own first finish.
  const other = await createTask(tasks, { title: 'Ship the next' }, 'wavecenter', 'admin');
  await updateTask(tasks, other.id, { status: 'done' }, 'wavecenter');
  assert.deepEqual(kinds(ledger).slice(-2), ['made_task', 'finished_task']);
});

test('saving a task with nothing changed records nothing; a real change still does', async () => {
  const { ledger, tasks } = setup();
  const task = await createTask(tasks, { title: 'Same' }, 'wavecenter', 'admin');
  await updateTask(tasks, task.id, { title: 'Same' }, 'wavecenter');
  await updateTask(tasks, task.id, { title: 'Same' }, 'another-tool');
  assert.deepEqual(kinds(ledger), ['made_task'], 'an unchanged save, even from another tool, records nothing');
  await updateTask(tasks, task.id, { title: 'Different' }, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['made_task', 'changed_task']);
});

test('changing a task\'s points is a change like any other', async () => {
  const { ledger, tasks } = setup();
  const task = await createTask(tasks, { title: 'x' }, 'wavecenter', 'admin');
  await setPoints(tasks, task.id, 8, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['made_task', 'changed_task']);
});

test('deleting a parent records one engagement, not one for each sub-task it lets go', async () => {
  const { ledger, tasks } = setup();
  const parent = await createTask(tasks, { title: 'Plan' }, 'wavecenter', 'admin');
  await createTask(tasks, { title: 'Step', parentTaskId: parent.id }, 'wavecenter', 'admin');
  ledger.rows.length = 0;
  await deleteTask(tasks, parent.id, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['deleted_task']);
});

test('attaching and removing a file each record one engagement; deleting the task with its files records one', async () => {
  const { ledger, tasks, files } = setup();
  const task = await createTask(tasks, { title: 'Add the logo' }, 'wavecenter', 'admin');
  const upload = (name: string) => {
    const path = filePath('dane', task.id, `r${files.objects.size + 1}`, name);
    files.objects.add(path);
    return { taskId: task.id, path, name, sizeBytes: 10 };
  };
  const file = await attachFile(tasks, files, upload('logo.png'), 'wavecenter');
  await removeFile(files, file.id, 'wavecenter');
  await attachFile(tasks, files, upload('again.png'), 'wavecenter');
  await deleteTaskWithFiles(tasks, files, task.id, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['made_task', 'attached_file', 'removed_file', 'attached_file', 'deleted_task']);
});

test('handing a task to agents is its own kind, credited to the member, naming the hand-off lane', async () => {
  const { ledger, tasks } = setup();
  const task = await createTask(tasks, { title: 'Build it' }, 'wavecenter', 'admin');
  await updateTask(tasks, task.id, { agentSelected: true }, 'wavecenter');
  await handOffTask(tasks, task.id, 'https://app.clickup.com/t/abc', 'loop-handoff');
  assert.deepEqual(kinds(ledger), ['made_task', 'changed_task', 'handed_to_agents']);
  assert.equal(ledger.rows[2].memberId, 'dane');
  assert.equal(ledger.rows[2].tool, 'loop-handoff');
});

test('flipping the AI agents switch records one engagement each time', async () => {
  const ledger = new MemoryEngagementStore();
  // What the member_settings trigger does: score the save inside it, unless the switch did not move.
  const settings: MemberSettingsStore & { row: MemberSettings | null } = {
    row: null,
    async get() { return this.row; },
    async save(s) {
      if (!this.row || this.row.agentsOn !== s.agentsOn) {
        await recordEngagement(ledger, { memberId: 'dane', kind: 'switched_agents', tool: s.tool });
      }
      this.row = { ...s };
      return this.row;
    },
  };
  await setAgentsOn(settings, true, 'wavecenter');
  await setAgentsOn(settings, false, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['switched_agents', 'switched_agents']);
  await setAgentsOn(settings, false, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['switched_agents', 'switched_agents'], 'saving the setting it already had is not a flip');
});

test('if the engagement cannot be written, the change is not saved either, and says so', async () => {
  const { ledger, tasks, files } = setup();
  const task = await createTask(tasks, { title: 'Keep me' }, 'wavecenter', 'admin');
  ledger.failInsert = true;
  await assert.rejects(createTask(tasks, { title: 'Never saved' }, 'wavecenter', 'admin'), /ledger is down/);
  assert.equal(tasks.rows.size, 1);
  await assert.rejects(updateTask(tasks, task.id, { status: 'done' }, 'wavecenter'), /ledger is down/);
  assert.equal(tasks.rows.get(task.id)?.status, 'todo');
  await assert.rejects(deleteTask(tasks, task.id, 'wavecenter'), /ledger is down/);
  assert.ok(tasks.rows.has(task.id));
  const path = filePath('dane', task.id, 'r1', 'a.png');
  files.objects.add(path);
  await assert.rejects(attachFile(tasks, files, { taskId: task.id, path, name: 'a.png', sizeBytes: 1 }, 'wavecenter'), /ledger is down/);
  assert.equal(files.rows.size, 0);
  assert.equal(files.objects.size, 0, 'the stored copy is cleaned up, as for any failed attach');
});

test('a tool cannot set the points; they come from the rule', async () => {
  const ledger = new MemoryEngagementStore();
  const sneaky = { memberId: 'dane', kind: 'made_task', tool: 'my-tool', points: 1000 } as EngagementInput;
  await assert.rejects(recordEngagement(ledger, sneaky), /cannot set what an engagement is worth/);
  assert.equal(ledger.rows.length, 0);
  ledger.ruleList = ledger.ruleList.map((r) => (r.kind === 'made_task' ? { ...r, points: 3 } : r));
  const e = await recordEngagement(ledger, { memberId: 'dane', kind: 'made_task', tool: 'my-tool' });
  assert.equal(e.points, 3);
});

test('an unknown kind, a kind with no rule, no tool and no member are refused, and nothing is saved', async () => {
  const ledger = new MemoryEngagementStore();
  await assert.rejects(recordEngagement(ledger, { memberId: 'dane', kind: 'won_lottery', tool: 'x' }), /"won_lottery" is not a kind of engagement WaveCenter scores, so nothing was saved/);
  ledger.ruleList = ledger.ruleList.filter((r) => r.kind !== 'removed_file');
  await assert.rejects(recordEngagement(ledger, { memberId: 'dane', kind: 'removed_file', tool: 'x' }), /no scoring rule for "removed_file"/);
  await assert.rejects(recordEngagement(ledger, { memberId: 'dane', kind: 'made_task', tool: '' }), /must name the tool/);
  await assert.rejects(recordEngagement(ledger, { memberId: '', kind: 'made_task', tool: 'x' }), /name the member/);
  assert.equal(ledger.rows.length, 0);
  assert.throws(() => scoreEngagement([], 'made_task'), /no scoring rule/);
});

test('a member\'s ledger holds only their own engagements, newest first, with their total', async () => {
  const ledger = new MemoryEngagementStore();
  const dane = new MemoryTaskStore('dane', ledger);
  const other = new MemoryTaskStore('someone-else', ledger);
  const t = await createTask(dane, { title: 'a' }, 'wavecenter', 'admin');
  await updateTask(dane, t.id, { status: 'done' }, 'wavecenter');
  await createTask(other, { title: 'b' }, 'wavecenter', 'admin');
  const mine = ledger.ledgerFor('dane');
  assert.deepEqual((await mine.latest(10)).map((e) => e.kind), ['finished_task', 'made_task']);
  assert.equal(await mine.total(), 6);
  assert.equal(await ledger.ledgerFor('nobody').total(), 0);
  assert.deepEqual(await ledger.ledgerFor('nobody').latest(10), []);
});

test('engagementKindForTask and totalPoints', () => {
  const open = { status: 'todo' as const, agentTicketUrl: null };
  assert.equal(engagementKindForTask(null, open), 'made_task');
  assert.equal(engagementKindForTask(open, null), 'deleted_task');
  assert.equal(engagementKindForTask(open, { status: 'done', agentTicketUrl: null }), 'finished_task');
  assert.equal(engagementKindForTask({ status: 'done', agentTicketUrl: null }, { status: 'done', agentTicketUrl: null }), 'changed_task');
  assert.equal(engagementKindForTask(open, { status: 'doing', agentTicketUrl: 'https://x' }), 'handed_to_agents');
  assert.equal(engagementKindForTask(open, { status: 'done', agentTicketUrl: null }, true), 'changed_task', 'a task finished before is not finished again');
  assert.equal(totalPoints([{ points: 1 }, { points: 5 }]), 6);
  assert.equal(totalPoints([]), 0);
});

test('saving a profile records one engagement each time it changes, and none when nothing changed', async () => {
  const ledger = new MemoryEngagementStore();
  // What the member_profiles trigger does: score the save inside it, unless nothing changed.
  const profiles: MemberProfileStore & { row: MemberProfile | null } = {
    row: null,
    async get() { return this.row; },
    async save(p) {
      if (profileChanged(this.row, p)) {
        await recordEngagement(ledger, { memberId: 'dane', kind: 'changed_profile', tool: p.tool });
      }
      this.row = { ...p };
      return this.row;
    },
  };
  const profile = { displayName: 'Dane', avatar: 'sun', bio: null, visibility: 'public' };
  await saveProfile(profiles, profile, 'wavecenter');
  await saveProfile(profiles, { ...profile, bio: 'Builds WaveCenter.' }, 'wavecenter');
  assert.deepEqual(kinds(ledger), ['changed_profile', 'changed_profile']);
  await saveProfile(profiles, { ...profile, bio: 'Builds WaveCenter.' }, 'another-tool');
  assert.deepEqual(kinds(ledger), ['changed_profile', 'changed_profile'], 'an unchanged save, even from another tool, records nothing');
});

test('joining WaveCenter records one engagement, credited to the new member, naming the tool', async () => {
  const ledger = new MemoryEngagementStore();
  const accounts = new MemoryAccountStore(ledger);
  const vee = await accounts.create('vee@example.com', newAccountData(' wavecenter '));
  assert.deepEqual(ledger.rows.map((e) => [e.memberId, e.kind, e.points, e.tool, e.taskId]), [[vee, 'joined_wavecenter', 1, 'wavecenter', null]]);

  // An email already registered makes no account and records nothing.
  assert.equal(await accounts.create('vee@example.com', newAccountData('wavecenter')), null);
  assert.equal(ledger.rows.length, 1);

  // An account made without a tool (the service key) still counts, naming Supabase Auth.
  const eddie = await accounts.create('eddie@example.com');
  assert.deepEqual(ledger.rows.slice(1).map((e) => [e.memberId, e.tool]), [[eddie, ACCOUNT_FALLBACK_TOOL]]);
  assert.throws(() => newAccountData(' '), /must name the tool/);

  // If the engagement cannot be written, the account is not made either.
  ledger.failInsert = true;
  await assert.rejects(accounts.create('kai@example.com', newAccountData('wavecenter')), /ledger is down/);
  assert.equal(accounts.accounts.has('kai@example.com'), false);
  assert.equal(ledger.rows.length, 2);
});

test('every kind names the core function that triggers it, its database trigger, and a test that exists', async () => {
  assert.deepEqual(Object.keys(SCORING_TRIGGERS).sort(), [...ENGAGEMENT_KINDS].sort());
  const migrations = readdirSync(new URL('../supabase/migrations/', import.meta.url))
    .map((f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8'))
    .join('\n');
  for (const kind of ENGAGEMENT_KINDS) {
    const t = SCORING_TRIGGERS[kind];
    for (const part of ['fn', 'file', 'database', 'test', 'testFile'] as const) assert.ok(t?.[part], `${kind} has no ${part}`);
    const module = await import(new URL(`../${t.file}`, import.meta.url).href);
    assert.equal(typeof module[t.fn], 'function', `${kind}: ${t.file} exports no function ${t.fn}`);
    const tests = readFileSync(new URL(`../${t.testFile}`, import.meta.url), 'utf8');
    assert.ok(tests.includes(`test('${t.test}'`), `${kind}: ${t.testFile} has no test "${t.test}"`);
    assert.ok(migrations.includes(`function public.${t.database}()`), `${kind}: no migration makes public.${t.database}`);
    assert.ok(migrations.includes(`'${kind}'`), `${kind}: no migration names it`);
  }
});

const ADMIN: GameActor = { role: 'admin' };
const rule = async (ledger: MemoryEngagementStore, kind: string) => (await ledger.rules()).find((r) => r.kind === kind)!;

test('an admin changes what an action is worth: the next engagement earns it, earlier ones keep theirs', async () => {
  const { ledger, tasks } = setup();
  await createTask(tasks, { title: 'Before' }, 'wavecenter');
  const change = await changeScoringRule(ledger, ADMIN, { kind: 'made_task', name: ' Made a task ', description: 'Added a task.', criteria: 'A new task is saved.', points: 3 }, 'wavecenter');
  assert.equal(change.before.points, 1);
  assert.deepEqual(change.after, { kind: 'made_task', name: 'Made a task', description: 'Added a task.', criteria: 'A new task is saved.', points: 3, position: 1 });
  assert.equal(change.tool, 'wavecenter');
  assert.equal(ledger.ruleTools.get('made_task'), 'wavecenter');
  await createTask(tasks, { title: 'After' }, 'wavecenter');
  assert.deepEqual(ledger.rows.map((e) => [e.kind, e.points]), [['made_task', 1], ['made_task', 3]]);
});

test('changing a scoring rule records one engagement, credited to the admin who changed it', async () => {
  const ledger = new MemoryEngagementStore();
  ledger.signedIn = 'dane';
  const made = await rule(ledger, 'made_task');
  await changeScoringRule(ledger, ADMIN, { ...made, description: 'Added a task to the list.' }, 'rule-tool');
  assert.deepEqual(ledger.rows.map((e) => [e.memberId, e.kind, e.points, e.tool, e.taskId]), [['dane', 'changed_a_scoring_rule', 1, 'rule-tool', null]]);

  // Each field counts; a save that changes nothing does not.
  await changeScoringRule(ledger, ADMIN, { ...made, description: 'Added a task to the list.', points: 2 }, 'wavecenter');
  assert.equal(ledger.rows.length, 2);
  await changeScoringRule(ledger, ADMIN, { ...made, description: 'Added a task to the list.', points: 2 }, 'wavecenter');
  assert.equal(ledger.rows.length, 2);

  // Refused or failed: nothing is recorded, and the failure says so.
  ledger.signedIn = 'vee';
  await assert.rejects(changeScoringRule(ledger, { role: 'contributor' }, { ...made, points: 9 }, 'wavecenter'), /Only an admin/);
  ledger.signedIn = 'dane';
  await assert.rejects(changeScoringRule(ledger, ADMIN, { ...made, points: -1 }, 'wavecenter'), /negative/);
  ledger.failNextRuleSave = true;
  await assert.rejects(changeScoringRule(ledger, ADMIN, { ...made, points: 9 }, 'wavecenter'), /did not save/);
  assert.equal(ledger.rows.length, 2);

  // Adding a new action is not this action.
  await addScoringRule(ledger, ADMIN, { name: 'Wrote a comment', points: 1 }, 'wavecenter');
  assert.equal(ledger.rows.filter((e) => e.kind === 'changed_a_scoring_rule').length, 2);

  // If the engagement cannot be written, the rule does not change either.
  ledger.failInsert = true;
  await assert.rejects(changeScoringRule(ledger, ADMIN, { ...made, points: 9 }, 'wavecenter'), /ledger is down/);
  assert.equal((await rule(ledger, 'made_task')).points, 2);
});

test('only a role with "Manage game scoring" may change or add an action, and nothing is saved otherwise', async () => {
  const ledger = new MemoryEngagementStore();
  const fields = { kind: 'made_task', name: 'Made a task', points: 100 };
  for (const actor of [{ role: 'contributor' }, { role: 'editor' }, { role: null }, { role: 'admin', grants: { admin: ['member.edit'] } }] as GameActor[]) {
    assert.equal(mayManageScoring(actor), false, JSON.stringify(actor));
    await assert.rejects(changeScoringRule(ledger, actor, fields, 'wavecenter'), /Only an admin can manage the game scoring/);
    await assert.rejects(addScoringRule(ledger, actor, { name: 'Wrote a comment', points: 2 }, 'wavecenter'), /Only an admin/);
  }
  assert.deepEqual(await ledger.rules(), STARTING_SCORING_RULES);
  assert.equal(mayManageScoring(ADMIN), true);
  assert.equal(mayManageScoring({ role: 'editor', grants: { editor: ['game.edit'] } }), true, 'follows the grants the database holds');
});

test('points must be a whole number from 0 up, and every action needs a name; anything else saves nothing', async () => {
  const ledger = new MemoryEngagementStore();
  const bad: [object, RegExp][] = [
    [{ points: -1 }, /can't be negative.*Nothing was saved/],
    [{ points: 2.5 }, /whole number.*Nothing was saved/],
    [{ points: '3' }, /whole number/],
    [{ points: null }, /whole number/],
    [{ name: '   ' }, /needs a name/],
    [{ name: 'x'.repeat(RULE_NAME_MAX + 1) }, /at most 80 characters/],
    [{ description: 'x'.repeat(RULE_TEXT_MAX + 1) }, /at most 500 characters/],
    [{ criteria: 7 }, /must be text/],
  ];
  for (const [extra, message] of bad) {
    await assert.rejects(changeScoringRule(ledger, ADMIN, { kind: 'made_task', name: 'Made a task', points: 2, ...extra }, 'wavecenter'), message);
    await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'Wrote a comment', points: 2, ...extra }, 'wavecenter'), message);
  }
  await assert.rejects(changeScoringRule(ledger, ADMIN, { kind: 'made_task', name: 'Made a task', points: 2 }, ''), /must name the tool/);
  await assert.rejects(changeScoringRule(ledger, ADMIN, { kind: 'won_lottery', name: 'Won', points: 2 }, 'wavecenter'), /no action "won_lottery"/);
  assert.deepEqual(await ledger.rules(), STARTING_SCORING_RULES);
  assert.deepEqual(checkRuleFields({ name: 'A', points: 0 }), { name: 'A', description: '', criteria: '', points: 0 }, '0 is allowed');
});

test('a rule change or a new action that does not save says so', async () => {
  const ledger = new MemoryEngagementStore();
  ledger.failNextRuleSave = true;
  await assert.rejects(changeScoringRule(ledger, ADMIN, { kind: 'made_task', name: 'Made a task', points: 4 }, 'wavecenter'), /did not save/);
  ledger.failNextRuleSave = true;
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'Wrote a comment', points: 4 }, 'wavecenter'), /did not save/);
  assert.equal((await rule(ledger, 'made_task')).points, 1);
});

test('an admin adds a new action: it is listed, inactive, and earns nothing until it is wired', async () => {
  const ledger = new MemoryEngagementStore();
  const added = await addScoringRule(ledger, ADMIN, { name: 'Wrote a comment!', description: 'Commented on a task.', criteria: '', points: 2 }, 'wavecenter');
  assert.deepEqual(added, { kind: 'wrote_a_comment', name: 'Wrote a comment!', description: 'Commented on a task.', criteria: '', points: 2, position: Math.max(...STARTING_SCORING_RULES.map((r) => r.position)) + 1, factors: null, reasons: { effort: null, value: null, rarity: null, farmRisk: null } });
  assert.equal(isWired(added.kind), false);
  assert.equal(ENGAGEMENT_KINDS.every(isWired), true);
  await assert.rejects(recordEngagement(ledger, { memberId: 'dane', kind: 'wrote_a_comment', tool: 'x' }), /not a kind of engagement WaveCenter scores/);
  assert.equal(ledger.rows.length, 0);
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'wrote a  COMMENT', points: 1 }, 'wavecenter'), /already an action "Wrote a comment!" \(wrote_a_comment\)/);
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'Made a task', points: 9 }, 'wavecenter'), /already an action/);
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: '123', points: 1 }, 'wavecenter'), /at least one letter/);
  assert.equal(kindFromName('  Shared a link (to X) '), 'shared_a_link_to_x');
});

function sweepRows() {
  return [...SWEEP_SQL.matchAll(/^\s*\('([a-z_]+)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*(\d+),\s*(\d+)\)/gm)].map((m) => ({
    kind: m[1], name: m[2].replaceAll("''", "'"), description: m[3].replaceAll("''", "'"), criteria: m[4].replaceAll("''", "'"), points: Number(m[5]), ord: Number(m[6]),
  }));
}

test('the sweep lists each new action once, under the kind the Add form would make, worth 1, and only the wired ones are starting rules', () => {
  const rows = sweepRows();
  assert.equal(rows.length, 14);
  assert.equal(new Set(rows.map((r) => r.kind)).size, rows.length, 'no action twice');
  for (const r of rows) {
    assert.equal(r.kind, kindFromName(r.name), r.name);
    assert.equal(r.points, 1, r.kind);
    assert.ok(r.name.length <= RULE_NAME_MAX && r.description.length <= RULE_TEXT_MAX && r.criteria.length <= RULE_TEXT_MAX, r.kind);
    // Wired since the sweep: each has its own ticket (Dane chose B).
    const starting = STARTING_SCORING_RULES.find((s) => s.kind === r.kind || s.name === r.name);
    assert.equal(Boolean(starting), isWired(r.kind), `${r.kind} is a starting rule exactly when it is wired`);
  }
  assert.equal(isWired('posted_a_comment'), true);
  assert.equal(isWired('edited_a_comment'), true);
  assert.equal(isWired('deleted_a_comment'), true);
  assert.equal(isWired('send_a_message_to_another_member'), true);
  assert.equal(isWired('made_a_team'), true);
  assert.equal(isWired('changed_a_team'), true);
  assert.equal(isWired('deleted_a_team'), true);
  assert.equal(isWired('added_a_member_to_a_team'), true);
  assert.equal(isWired('removed_a_member_from_a_team'), true);
  assert.equal(isWired('changed_a_member_s_role'), true);
  assert.equal(isWired('approved_a_proposed_task'), true);
  assert.equal(isWired('joined_wavecenter'), true);
  assert.equal(isWired('changed_a_scoring_rule'), true);
  assert.equal(isWired('added_a_scoring_action'), true);
  assert.match(SWEEP_SQL, /on conflict \(kind\) do nothing;\s*$/);
  assert.doesNotMatch(SWEEP_SQL.replace(/--.*$/gm, ''), /\b(update|delete)\b/i, 'touches no existing row');
});

test('the second sweep lists each new action once, under the kind the Add form would make, worth 1, none already on the list', () => {
  const rows = sweep2Rows();
  assert.deepEqual(rows.map((r) => r.kind), [
    'started_a_chat', 'added_a_project', 'added_a_project_tag', 'made_a_proposal', 'changed_a_proposal', 'deleted_a_proposal',
    'changed_a_home_box', 'starred_a_message', 'scored_an_action_s_factors', 'gave_a_reason_for_a_factor',
    'added_a_token_size', 'changed_a_token_size', 'deleted_a_token_size', 'rescored_past_points', 'made_points_final',
  ]);
  const already = [...STARTING_SCORING_RULES, ...sweepRows()];
  rows.forEach((r, i) => {
    assert.equal(r.kind, kindFromName(r.name), r.name);
    assert.equal(r.points, 1, r.kind);
    assert.equal(r.ord, i + 1, `${r.kind} goes after the rows before it`);
    assert.ok(r.name.length <= RULE_NAME_MAX && r.description.length <= RULE_TEXT_MAX && r.criteria.length <= RULE_TEXT_MAX, r.kind);
    assert.ok(r.description && r.criteria, `${r.kind} says what it is and what counts`);
    // Listed only (Dane chose B on the first sweep): each is wired by its own
    // ticket, and is a starting rule exactly when it is wired.
    const before = already.filter((a) => a.kind !== r.kind || !isWired(r.kind));
    assert.ok(!before.some((a) => a.kind === r.kind || a.name.toLowerCase() === r.name.toLowerCase()), `${r.kind} is not on the list already`);
    assert.equal(STARTING_SCORING_RULES.some((s) => s.kind === r.kind), isWired(r.kind), `${r.kind} is a starting rule exactly when it is wired`);
  });
  assert.equal(isWired('started_a_chat'), true);
  assert.equal(isWired('added_a_project'), true);
  assert.equal(isWired('added_a_project_tag'), true);
  assert.equal(isWired('made_a_proposal'), true);
  assert.equal(isWired('changed_a_proposal'), true);
  assert.equal(isWired('deleted_a_proposal'), true);
  assert.equal(isWired('changed_a_home_box'), true);
  assert.equal(isWired('starred_a_message'), true);
  assert.equal(isWired('scored_an_action_s_factors'), true);
  assert.equal(isWired('gave_a_reason_for_a_factor'), true);
  assert.equal(isWired('added_a_token_size'), true);
  assert.equal(isWired('changed_a_token_size'), true);
  assert.equal(isWired('deleted_a_token_size'), true);
  assert.equal(isWired('rescored_past_points'), true);
  assert.equal(isWired('made_points_final'), true);
  assert.match(SWEEP_2_SQL, /on conflict \(kind\) do nothing;\s*$/);
  assert.doesNotMatch(SWEEP_2_SQL.replace(/--.*$/gm, ''), /\b(update|delete)\b/i, 'touches no existing row');
});

test('adding a scoring action records one engagement, credited to the admin who added it', async () => {
  const ledger = new MemoryEngagementStore();
  ledger.signedIn = 'dane';
  await addScoringRule(ledger, ADMIN, { name: 'Wrote a comment', points: 3 }, 'rule-tool');
  assert.deepEqual(ledger.rows.map((e) => [e.memberId, e.kind, e.points, e.tool, e.taskId]), [['dane', 'added_a_scoring_action', 1, 'rule-tool', null]]);

  // Refused or failed: nothing is recorded, and the failure says so.
  ledger.signedIn = 'vee';
  await assert.rejects(addScoringRule(ledger, { role: 'contributor' }, { name: 'Shared a link', points: 1 }, 'wavecenter'), /Only an admin/);
  ledger.signedIn = 'dane';
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'Wrote a comment', points: 1 }, 'wavecenter'), /already an action/);
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'Shared a link', points: -1 }, 'wavecenter'), /negative/);
  ledger.failNextRuleSave = true;
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'Shared a link', points: 1 }, 'wavecenter'), /did not save/);
  assert.equal(ledger.rows.length, 1);

  // Changing an action is not this action.
  await changeScoringRule(ledger, ADMIN, { kind: 'made_task', name: 'Made a task', points: 2 }, 'wavecenter');
  assert.equal(ledger.rows.filter((e) => e.kind === 'added_a_scoring_action').length, 1);

  // If the engagement cannot be written, the action is not added either.
  ledger.failInsert = true;
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'Shared a link', points: 1 }, 'wavecenter'), /ledger is down/);
  assert.equal((await ledger.rules()).some((r) => r.kind === 'shared_a_link'), false);
});

test('the migration checks the same lengths core does and grants Manage game scoring to admins only', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261031140000_game_scoring_admin.sql', import.meta.url), 'utf8');
  assert.match(sql, new RegExp(`length\\(name\\) <= ${RULE_NAME_MAX} and length\\(description\\) <= ${RULE_TEXT_MAX} and length\\(criteria\\) <= ${RULE_TEXT_MAX}`));
  assert.doesNotMatch(sql, /grant (insert|update|delete|all)[^;]* on public\.game_scoring_rules/i, 'members never write the table directly');
});

// Granular scoring by formula (docs/GRANULAR_SCORING_ALGORITHM.md) and the
// Admin page's batch job that puts it live.

/** Every row of the document's two tables: the action's kind, its factors, today's points and the proposed points. */
function documentRows() {
  const doc = readFileSync(new URL('../docs/GRANULAR_SCORING_ALGORITHM.md', import.meta.url), 'utf8');
  return [...doc.matchAll(/^\| ([^|]+?) \| (\d+) \| (\d) \| (\d) \| (\d)\*? \| (\d) \| \*\*(\d+)\*\* \|/gm)].map((m) => ({
    name: m[1],
    kind: STARTING_SCORING_RULES.find((r) => r.name === m[1])?.kind ?? kindFromName(m[1]),
    now: Number(m[2]),
    factors: { effort: Number(m[3]), value: Number(m[4]), rarity: Number(m[5]), farmRisk: Number(m[6]) } as ScoringFactors,
    proposed: Number(m[7]),
  }));
}

test('the formula gives the Proposed column of every row in the document', () => {
  const rows = documentRows();
  assert.equal(rows.length, 24 + laterRows().length + wiredFactorRows().length);
  for (const r of rows) assert.equal(granularPoints(r.factors), r.proposed, r.name);
});

test('the formula: 1 + E + 2V + R, farm risk not counted, never below 1', () => {
  assert.equal(granularPoints({ effort: 0, value: 0, rarity: 0, farmRisk: 0 }), 1, 'all-zero factors still score 1');
  assert.equal(granularPoints({ effort: 3, value: 3, rarity: 1, farmRisk: 3 }), 11, 'Finished a task');
  assert.equal(granularPoints({ effort: 0, value: 0, rarity: 0, farmRisk: 3 }), 1, 'Switched AI agents on or off');
  for (const farmRisk of [0, 1, 2, 3]) assert.equal(granularPoints({ effort: 1, value: 2, rarity: 1, farmRisk }), 7, `farm risk ${farmRisk} has no effect`);
  assert.equal(granularPoints({ effort: 3, value: 3, rarity: 2, farmRisk: 0 }), 12, 'the top of the scale');
  assert.throws(() => granularPoints({ effort: 4, value: 0, rarity: 0, farmRisk: 0 }), /Effort must be a whole number from 0 to 3/);
  assert.throws(() => granularPoints({ effort: 0, value: 0, rarity: 3, farmRisk: 0 }), /Rarity must be a whole number from 0 to 2/);
  assert.throws(() => granularPoints({ effort: 0, value: 1.5, rarity: 0, farmRisk: 0 }), /Value must be a whole number/);
});

test('each worked example on the Admin page gives the points it says, matching the document', () => {
  const rows = documentRows();
  assert.ok(FORMULA_EXAMPLES.length >= 2);
  for (const e of FORMULA_EXAMPLES) {
    assert.equal(granularPoints(e.factors), e.points, e.action);
    assert.match(granularWorking(e.factors), new RegExp(`= ${e.points}$`), e.action);
    const row = rows.find((r) => r.name === e.action);
    assert.ok(row, `${e.action} is in the document's table`);
    assert.deepEqual(row.factors, e.factors, e.action);
  }
});

test('the written-out working shows the sum, with farm risk left out', () => {
  assert.equal(granularWorking({ effort: 1, value: 2, rarity: 0, farmRisk: 3 }), '1 + 1 + 2 × 2 + 0 = 6');
  assert.equal(granularWorking({ effort: 3, value: 3, rarity: 1, farmRisk: 3 }), '1 + 3 + 2 × 3 + 1 = 11');
  assert.equal(granularWorking({ effort: 1, value: 1, rarity: 2, farmRisk: 1 }), '1 + 1 + 2 × 1 + 2 = 6');
  assert.equal(granularWorking({ effort: 0, value: 0, rarity: 0, farmRisk: 3 }), '1 + 0 + 2 × 0 + 0 = 1');
});

test('every factor says what it measures and how it moves the points, with one test per level', () => {
  for (const [k, t] of Object.entries(FACTOR_TESTS)) {
    assert.ok(t.measures && t.effect, k);
    assert.equal(t.levels.length, FACTOR_MAX[k as keyof typeof FACTOR_MAX] + 1, k);
  }
});

test('factors are all four or none; text digits from a form are accepted', () => {
  assert.equal(checkFactors(null), null);
  assert.equal(checkFactors({ effort: '', value: '', rarity: '', farmRisk: '' }), null);
  assert.deepEqual(checkFactors({ effort: '1', value: '2', rarity: '0', farmRisk: '3' }), { effort: 1, value: 2, rarity: 0, farmRisk: 3 });
  assert.throws(() => checkFactors({ effort: 1, value: 2 }), /all four factors or none; rarity and farm risk are missing/);
  assert.throws(() => checkFactors({ effort: -1, value: 0, rarity: 0, farmRisk: 0 }), /Effort/);
});

test('the dropdowns offer one plain test per level, and the migration holds the same ranges', () => {
  for (const [key, max] of Object.entries(FACTOR_MAX)) assert.equal(FACTOR_TESTS[key as keyof ScoringFactors].levels.length, max + 1, key);
  const doc = readFileSync(new URL('../docs/GRANULAR_SCORING_ALGORITHM.md', import.meta.url), 'utf8').replaceAll('**', '');
  for (const t of Object.values(FACTOR_TESTS)) for (const level of t.levels) assert.ok(doc.includes(level), `${t.name}: "${level}" is word for word from the document`);
  const sql = readFileSync(new URL('../supabase/migrations/20261102180000_scoring_factors.sql', import.meta.url), 'utf8');
  assert.match(sql, new RegExp(`effort between 0 and ${FACTOR_MAX.effort} and value between 0 and ${FACTOR_MAX.value} and rarity between 0 and ${FACTOR_MAX.rarity} and farm_risk between 0 and ${FACTOR_MAX.farmRisk}`));
  assert.doesNotMatch(sql, /grant (insert|update|delete|all)[^;]* on public\.game_scoring_rules/i, 'members never write the table directly');
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /set[^;]*\bpoints\s*=/i, 'the migration changes no points');
});

test('the migration fills every action the document scores, with the same factors', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261102180000_scoring_factors.sql', import.meta.url), 'utf8');
  const filled = [...sql.matchAll(/^\s*\('([a-z_]+)',\s*(\d), (\d), (\d), (\d)\)/gm)].map((m) => ({
    kind: m[1], factors: { effort: Number(m[2]), value: Number(m[3]), rarity: Number(m[4]), farmRisk: Number(m[5]) },
  }));
  const later = new Set([...laterRows(), ...wiredFactorRows()].map((r) => r.kind));
  assert.deepEqual(filled, documentRows().filter((r) => !later.has(r.kind)).map((r) => ({ kind: r.kind, factors: r.factors })));
});

/** The document's "Why each factor got its score" table: per action, each factor's score and the reason for it. */
function documentReasons() {
  const doc = readFileSync(new URL('../docs/GRANULAR_SCORING_ALGORITHM.md', import.meta.url), 'utf8');
  const section = doc.slice(doc.indexOf('### Why each factor got its score'), doc.indexOf('## Scoring an action added later'));
  const keyOf = Object.fromEntries(Object.entries(FACTOR_TESTS).map(([k, t]) => [t.name, k as keyof ScoringFactors]));
  const byKind = new Map<string, { factors: Partial<ScoringFactors>; reasons: Partial<FactorReasons> }>();
  for (const m of section.matchAll(/^\| ([^|]+?) \| (Effort|Value|Rarity|Farm risk) \| (\d) \| ([^|]+?) \|$/gm)) {
    const kind = STARTING_SCORING_RULES.find((r) => r.name === m[1])?.kind ?? kindFromName(m[1]);
    const row = byKind.get(kind) ?? { factors: {}, reasons: {} };
    row.factors[keyOf[m[2]]] = Number(m[3]);
    row.reasons[keyOf[m[2]]] = m[4];
    byKind.set(kind, row);
  }
  return byKind;
}

test('every action the document scores has one reason per factor, given against the same score', () => {
  const reasons = documentReasons();
  const rows = documentRows();
  assert.deepEqual([...reasons.keys()], rows.map((r) => r.kind));
  for (const r of rows) {
    assert.deepEqual(reasons.get(r.kind)?.factors, r.factors, `${r.name}: the reasons table gives the same scores`);
    for (const k of Object.keys(FACTOR_TESTS)) assert.ok(reasons.get(r.kind)?.reasons[k as keyof ScoringFactors], `${r.name}: ${k} has a reason`);
  }
});

test('the reasons migration stores the document\'s 96 reasons word for word, and changes nothing else', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261103120000_scoring_factor_reasons.sql', import.meta.url), 'utf8');
  const quoted = String.raw`'((?:[^']|'')*)'`;
  const filled = [...sql.matchAll(new RegExp(String.raw`^\s*\('([a-z_]+)',\s*${quoted},\s*${quoted},\s*${quoted},\s*${quoted}\)`, 'gm'))].map((m) => [
    m[1], m.slice(2, 6).map((t) => t.replaceAll("''", "'")),
  ]);
  const reasons = [...documentReasons()].filter(([kind]) => ![...laterRows(), ...wiredFactorRows()].some((r) => r.kind === kind));
  assert.equal(reasons.length * 4, 96);
  assert.deepEqual(filled, reasons.map(([kind, r]) => [kind, (['effort', 'value', 'rarity', 'farmRisk'] as const).map((k) => r.reasons[k])]));
  const code = sql.replace(/--.*$/gm, '');
  assert.doesNotMatch(code, /set[^;]*\b(points|effort|value|rarity|farm_risk)\s*=/i, 'the migration changes no points and no factor');
  assert.doesNotMatch(code, /grant (insert|update|delete|all)[^;]*on public\.game_scoring_rules/i, 'members never write the table directly');
});

test('each wired second-sweep action\'s migration stores the factors and reasons the document gives it, and keeps its points', () => {
  const rows = documentRows();
  const reasons = documentReasons();
  const filled = sweep2FactorRows();
  assert.deepEqual(filled.map((r) => r.kind), sweep2Rows().filter((r) => isWired(r.kind)).map((r) => r.kind), 'every wired one, in sweep order');
  for (const r of filled) {
    const doc = rows.find((d) => d.kind === r.kind);
    assert.deepEqual(doc?.factors, r.factors, `${r.kind}: the document's table`);
    assert.equal(doc?.now, 1, `${r.kind}: worth 1 until an admin puts the formula live`);
    assert.equal(STARTING_SCORING_RULES.find((s) => s.kind === r.kind)?.points, 1, r.kind);
    assert.deepEqual(reasons.get(r.kind)?.reasons, r.reasons, `${r.kind}: the document's reasons, word for word`);
  }
  for (const file of SWEEP_2_WIRING_MIGRATIONS) {
    const code = readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8').replace(/--.*$/gm, '');
    assert.doesNotMatch(code, /\bpoints\s*=/i, `${file} changes no points`);
    assert.match(code, /and effort is null and value is null and rarity is null and farm_risk is null;/, `${file} never overwrites an admin's scores`);
    if (KEEPS_ADMIN_REASONS_MIGRATIONS.includes(file)) {
      for (const col of ['effort_reason', 'value_reason', 'rarity_reason', 'farm_risk_reason']) {
        assert.match(code, new RegExp(String.raw`\b${col} = coalesce\(${col}, '`), `${file} never overwrites a ${col} an admin wrote`);
        assert.doesNotMatch(code, new RegExp(String.raw`\b${col} = '`), `${file} sets ${col} only through coalesce`);
      }
    }
  }
});

test('each new action\'s migration stores the factors and reasons the document gives it, keeps its points, and never overwrites an admin\'s', () => {
  const rows = documentRows();
  const reasons = documentReasons();
  const filled = newActionFactorRows();
  assert.deepEqual(filled.map((r) => r.kind), ['started_a_project_thread', 'replied_in_a_project_thread', 'changed_a_contact_setting']);
  for (const r of filled) {
    const doc = rows.find((d) => d.kind === r.kind);
    assert.deepEqual(doc?.factors, r.factors, `${r.kind}: the document's table`);
    assert.equal(doc?.now, 1, `${r.kind}: worth 1 until an admin puts the formula live`);
    assert.equal(STARTING_SCORING_RULES.find((s) => s.kind === r.kind)?.points, 1, r.kind);
    assert.deepEqual(reasons.get(r.kind)?.reasons, r.reasons, `${r.kind}: the document's reasons, word for word`);
  }
  for (const file of NEW_ACTION_FACTOR_MIGRATIONS) {
    const code = readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8').replace(/--.*$/gm, '');
    assert.doesNotMatch(code, /\bset\b[^;]*\bpoints\s*=/i, `${file} changes no points`);
    assert.equal(code.match(/and effort is null and value is null and rarity is null and farm_risk is null;/g)?.length, file.includes('contact_settings') ? 1 : 2, `${file} never overwrites an admin's scores`);
    for (const col of ['effort_reason', 'value_reason', 'rarity_reason', 'farm_risk_reason']) {
      assert.doesNotMatch(code, new RegExp(String.raw`\b${col} = '`), `${file} sets ${col} only through coalesce`);
    }
  }
});

function scoredLedger() {
  const ledger = new MemoryEngagementStore();
  const rows = documentRows();
  const reasons = documentReasons();
  ledger.ruleList = ledger.ruleList.map((r) => ({
    ...r,
    factors: rows.find((d) => d.kind === r.kind)?.factors ?? null,
    reasons: (reasons.get(r.kind)?.reasons as FactorReasons | undefined) ?? null,
  }));
  return ledger;
}

test('the batch shows now and proposed for every action and saves nothing', async () => {
  const ledger = scoredLedger();
  ledger.ruleList.push({ kind: 'shared_a_link', name: 'Shared a link', description: '', criteria: '', points: 1, position: 11, factors: null });
  const before = await ledger.rules();
  const proposals = await recalculateGranularPoints(ledger, ADMIN);
  assert.deepEqual(await ledger.rules(), before, 'nothing saved');
  assert.deepEqual(proposals.find((p) => p.kind === 'finished_task'), {
    kind: 'finished_task', name: 'Finished a task', factors: { effort: 3, value: 3, rarity: 1, farmRisk: 3 },
    reasons: documentReasons().get('finished_task')?.reasons, now: 5, proposed: 11, changes: true,
  });
  assert.deepEqual(proposals.find((p) => p.kind === 'switched_agents')?.changes, false, '1 stays 1');
  const unscored = proposals.find((p) => p.kind === 'shared_a_link');
  assert.deepEqual([unscored?.proposed, unscored?.changes], [null, false], 'not scored yet, never 0 by accident');
  await assert.rejects(recalculateGranularPoints(ledger, { role: 'viewer' }), /Only an admin can recalculate/);
});

test('the batch passes each action\'s factor reasons through unchanged; a reason not written yet is null', async () => {
  const ledger = scoredLedger();
  ledger.ruleList.push({ kind: 'shared_a_link', name: 'Shared a link', description: '', criteria: '', points: 1, position: 25, factors: null });
  ledger.ruleList.push({
    kind: 'read_a_task', name: 'Read a task', description: '', criteria: '', points: 1, position: 26,
    factors: { effort: 0, value: 0, rarity: 0, farmRisk: 3 }, reasons: { effort: 'One click.', value: null, rarity: null, farmRisk: null },
  });
  const rules = await ledger.rules();
  const proposals = await recalculateGranularPoints(ledger, ADMIN);
  for (const r of rules.filter((x) => x.reasons)) assert.deepEqual(proposals.find((p) => p.kind === r.kind)?.reasons, r.reasons, r.name);
  assert.equal(proposals.find((p) => p.kind === 'made_task')?.reasons.farmRisk, 'Paired with deleting it, so make-and-delete loops.');
  assert.deepEqual(proposals.find((p) => p.kind === 'shared_a_link')?.reasons, { effort: null, value: null, rarity: null, farmRisk: null });
  assert.deepEqual(proposals.find((p) => p.kind === 'read_a_task')?.reasons, { effort: 'One click.', value: null, rarity: null, farmRisk: null });
});

test('putting the batch live saves only the rows that change, and only for an admin', async () => {
  const ledger = scoredLedger();
  const accepted = proposeGranularPoints(await ledger.rules()).flatMap((p) => (p.proposed === null ? [] : [{ kind: p.kind, now: p.now, proposed: p.proposed }]));
  await assert.rejects(applyGranularPoints(ledger, { role: 'viewer' }, accepted, 'wavecenter'), /Only an admin can put new action points live/);
  assert.equal(ledger.ruleTools.size, 0, 'a refused run saves nothing');

  const result = await applyGranularPoints(ledger, ADMIN, accepted, 'wavecenter');
  assert.deepEqual(result.failed, []);
  const changing = documentRows().filter((r) => isWired(r.kind) && r.now !== r.proposed);
  assert.deepEqual(result.saved.map((s) => s.kind), changing.map((r) => r.kind));
  assert.deepEqual([...ledger.ruleTools.keys()], changing.map((r) => r.kind), 'unchanged rows are not written');
  assert.equal((await ledger.rules()).find((r) => r.kind === 'finished_task')?.points, 11);
});

test('a row that fails or changed meanwhile is named with its reason, and the others still save', async () => {
  const ledger = scoredLedger();
  const accepted = [
    { kind: 'made_task', now: 1, proposed: 6 },
    { kind: 'finished_task', now: 5, proposed: 11 },
    { kind: 'deleted_task', now: 1, proposed: 3 },
  ];
  ledger.ruleList = ledger.ruleList.map((r) => (r.kind === 'finished_task' ? { ...r, points: 6 } : r));
  ledger.failNextRuleSave = true;
  const result = await applyGranularPoints(ledger, ADMIN, accepted, 'wavecenter');
  assert.deepEqual(result.failed.map((f) => [f.kind, f.reason.split('.')[0]]), [
    ['made_task', 'The change did not save'],
    ['finished_task', 'It changed since you recalculated (now 6, formula 11)'],
  ]);
  assert.deepEqual(result.saved, [{ kind: 'deleted_task', name: 'Deleted a task', from: 1, to: 3 }]);
});

test('an admin scores an action by hand on Game > Manage, when adding it or later', async () => {
  const ledger = new MemoryEngagementStore();
  const added = await addScoringRule(ledger, ADMIN, { name: 'Shared a link', points: 1, factors: { effort: '1', value: '2', rarity: '0', farmRisk: '2' } }, 'wavecenter');
  assert.deepEqual(added.factors, { effort: 1, value: 2, rarity: 0, farmRisk: 2 });
  const plain = await addScoringRule(ledger, ADMIN, { name: 'Read a task', points: 1 }, 'wavecenter');
  assert.equal(plain.factors, null);
  const scored = await changeScoringFactors(ledger, ADMIN, { kind: 'read_a_task', factors: { effort: 0, value: 0, rarity: 0, farmRisk: 3 } }, 'wavecenter');
  assert.deepEqual(scored.factors, { effort: 0, value: 0, rarity: 0, farmRisk: 3 });
  assert.equal(scored.points, 1, 'the factors change no points until the batch is put live');
  await assert.rejects(changeScoringFactors(ledger, { role: 'viewer' }, { kind: 'read_a_task', factors: null }, 'wavecenter'), /Only an admin/);
  await assert.rejects(changeScoringFactors(ledger, ADMIN, { kind: 'read_a_task', factors: { effort: 9, value: 0, rarity: 0, farmRisk: 0 } }, 'wavecenter'), /Effort/);
  ledger.failNextRuleSave = true;
  await assert.rejects(changeScoringFactors(ledger, ADMIN, { kind: 'read_a_task', factors: null }, 'wavecenter'), /did not save/);
});

test('scoring an action records one engagement for the admin who changed its factors, naming the tool; a save that changes no factor, a refused or failed one, or a service-key write records none', async () => {
  const ledger = new MemoryEngagementStore();
  const scored = () => ledger.rows.filter((e) => e.kind === 'scored_an_action_s_factors');
  const worth = (await rule(ledger, 'scored_an_action_s_factors')).points;
  assert.equal(worth, 1);

  // A service-key write (nobody signed in) saves and scores nothing.
  await changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: { effort: 1, value: 2, rarity: 0, farmRisk: 2 } }, 'wavecenter');
  assert.equal(scored().length, 0);

  ledger.signedIn = 'dane';
  await changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: { effort: 1, value: 2, rarity: 0, farmRisk: 3 } }, 'factor-tool');
  assert.deepEqual(scored().map((e) => [e.memberId, e.points, e.tool, e.taskId]), [['dane', worth, 'factor-tool', null]]);

  // Saving the same four again changes no factor, so it scores nothing.
  await changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: { effort: '1', value: '2', rarity: '0', farmRisk: '3' } }, 'wavecenter');
  assert.equal(scored().length, 1);

  // Clearing them ("not scored yet") is a change; scoring them again is another.
  await changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: null }, 'wavecenter');
  await changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: { effort: 1, value: 2, rarity: 0, farmRisk: 3 } }, 'wavecenter');
  assert.equal(scored().length, 3);

  // Refused or failed: nothing is recorded. Changing wording or reasons is not this action.
  ledger.signedIn = 'vee';
  await assert.rejects(changeScoringFactors(ledger, { role: 'contributor' }, { kind: 'made_task', factors: null }, 'wavecenter'), /Only an admin/);
  ledger.signedIn = 'dane';
  await assert.rejects(changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: { effort: 9, value: 0, rarity: 0, farmRisk: 0 } }, 'wavecenter'), /Effort/);
  ledger.failNextRuleSave = true;
  await assert.rejects(changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: null }, 'wavecenter'), /did not save/);
  const made = await rule(ledger, 'made_task');
  await changeScoringRule(ledger, ADMIN, { ...made, description: 'Added a task to the list.' }, 'wavecenter');
  await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { effort: 'Typing a title.' } }, 'wavecenter');
  assert.equal(scored().length, 3);

  // If the engagement cannot be written, the factors do not change either.
  ledger.failInsert = true;
  await assert.rejects(changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: null }, 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.deepEqual((await rule(ledger, 'made_task')).factors, { effort: 1, value: 2, rarity: 0, farmRisk: 3 });
  assert.equal(scored().length, 3);
});

test('the database scores a change of factors only for the signed-in admin who made it, and skips a no-change save', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261123210000_score_scored_an_action_s_factors.sql', import.meta.url), 'utf8');
  assert.match(sql, /if new\.changed_by is not null and new\.changed_by = auth\.uid\(\) then\s+perform public\.record_engagement\(new\.changed_by, 'scored_an_action_s_factors', new\.tool, null\);/);
  assert.match(sql, /after update of effort, value, rarity, farm_risk on public\.game_scoring_rules\s+for each row\s+when \(\(old\.effort, old\.value, old\.rarity, old\.farm_risk\) is distinct from \(new\.effort, new\.value, new\.rarity, new\.farm_risk\)\)/);
  assert.match(sql, /revoke execute on function public\.game_scoring_rules_score_factors\(\) from public, anon, authenticated/);
});

test('giving a reason for a factor records one engagement for the admin who changed it, naming the tool; a save that changes no reason, a refused or failed one, or a service-key write records none', async () => {
  const ledger = new MemoryEngagementStore();
  const given = () => ledger.rows.filter((e) => e.kind === 'gave_a_reason_for_a_factor');
  const worth = (await rule(ledger, 'gave_a_reason_for_a_factor')).points;
  assert.equal(worth, 1);

  // A service-key write (nobody signed in) saves and scores nothing.
  await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { effort: 'Typing a title.' } }, 'wavecenter');
  assert.equal(given().length, 0);

  ledger.signedIn = 'dane';
  await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { value: 'Adds work for others.' } }, 'reason-tool');
  assert.deepEqual(given().map((e) => [e.memberId, e.points, e.tool, e.taskId]), [['dane', worth, 'reason-tool', null]]);

  // Saving the same reason again, even with spaces around it, changes nothing, so it scores nothing.
  await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { value: '  Adds work for others.  ' } }, 'wavecenter');
  await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: {} }, 'wavecenter');
  assert.equal(given().length, 1);

  // Clearing a reason is a change; writing it again is another.
  await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { value: '' } }, 'wavecenter');
  await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { value: 'Adds work for others.' } }, 'wavecenter');
  assert.equal(given().length, 3);

  // Refused or failed: nothing is recorded. Changing wording or factors is not this action.
  ledger.signedIn = 'vee';
  await assert.rejects(changeFactorReasons(ledger, { role: 'contributor' }, { kind: 'made_task', reasons: { value: 'Mine.' } }, 'wavecenter'), /Only an admin/);
  ledger.signedIn = 'dane';
  await assert.rejects(changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { value: 'x'.repeat(301) } }, 'wavecenter'), /Nothing was saved/);
  ledger.failNextRuleSave = true;
  await assert.rejects(changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { value: 'Other.' } }, 'wavecenter'), /did not save/);
  const made = await rule(ledger, 'made_task');
  await changeScoringRule(ledger, ADMIN, { ...made, description: 'Added a task to the list.' }, 'wavecenter');
  await changeScoringFactors(ledger, ADMIN, { kind: 'made_task', factors: { effort: 1, value: 2, rarity: 0, farmRisk: 2 } }, 'wavecenter');
  assert.equal(given().length, 3);

  // If the engagement cannot be written, the reason does not change either.
  ledger.failInsert = true;
  await assert.rejects(changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { value: 'Other.' } }, 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.equal((await rule(ledger, 'made_task')).reasons?.value, 'Adds work for others.');
  assert.equal(given().length, 3);
});

test('the database scores a change of reasons only for the signed-in admin who made it, and skips a no-change save', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261123220000_score_gave_a_reason_for_a_factor.sql', import.meta.url), 'utf8');
  assert.match(sql, /if new\.changed_by is not null and new\.changed_by = auth\.uid\(\) then\s+perform public\.record_engagement\(new\.changed_by, 'gave_a_reason_for_a_factor', new\.tool, null\);/);
  assert.match(sql, /after update of effort_reason, value_reason, rarity_reason, farm_risk_reason on public\.game_scoring_rules\s+for each row\s+when \(\(old\.effort_reason, old\.value_reason, old\.rarity_reason, old\.farm_risk_reason\) is distinct from \(new\.effort_reason, new\.value_reason, new\.rarity_reason, new\.farm_risk_reason\)\)/);
  assert.match(sql, /revoke execute on function public\.game_scoring_rules_score_reasons\(\) from public, anon, authenticated/);
});

test('a factor reason is trimmed, a blank one is none, and one over 300 characters is refused', () => {
  assert.deepEqual(checkReasons(null), { effort: null, value: null, rarity: null, farmRisk: null });
  assert.deepEqual(checkReasons({ effort: '  One click.  ', value: '   ', farmRisk: 'x'.repeat(300) }), { effort: 'One click.', value: null, rarity: null, farmRisk: 'x'.repeat(300) });
  assert.throws(() => checkReasons({ farmRisk: 'x'.repeat(301) }), /Farm risk reason can be at most 300 characters; this one is 301\. Nothing was saved\./);
  assert.throws(() => checkReasons({ value: 7 }), /must be text/);
  assert.throws(() => checkReasons('Because.'), /must be effort, value, rarity and farm risk/);
});

test('an admin writes or changes one factor reason on Game > Manage, and the others keep theirs', async () => {
  const ledger = new MemoryEngagementStore();
  ledger.ruleList = ledger.ruleList.map((r) => (r.kind === 'made_task' ? { ...r, reasons: { effort: 'A short form.', value: 'Adds work.', rarity: 'Many a day.', farmRisk: 'Make and delete.' } } : r));
  const changed = await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { farmRisk: '  Make-and-delete loops.  ' } }, 'wavecenter');
  assert.deepEqual(changed.reasons, { effort: 'A short form.', value: 'Adds work.', rarity: 'Many a day.', farmRisk: 'Make-and-delete loops.' });
  assert.equal(ledger.ruleTools.get('made_task'), 'wavecenter');
  const proposal = proposeGranularPoints(await ledger.rules()).find((p) => p.kind === 'made_task');
  assert.equal(proposal?.reasons.farmRisk, 'Make-and-delete loops.', 'the Recalculate pop-up reads the new text');
  const cleared = await changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { value: '' } }, 'wavecenter');
  assert.equal(cleared.reasons?.value, null, 'a blank reason saves as none');
  assert.equal(cleared.points, 1, 'a reason changes no points');
});

test('a reason change is refused for a member without game.edit, when too long, or when the save fails', async () => {
  const ledger = new MemoryEngagementStore();
  for (const role of ['editor', 'contributor', 'reviewer', 'viewer', null] as const) {
    await assert.rejects(changeFactorReasons(ledger, { role }, { kind: 'made_task', reasons: { farmRisk: 'Mine now.' } }, 'wavecenter'), /Only an admin/);
  }
  await assert.rejects(changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { farmRisk: 'x'.repeat(301) } }, 'wavecenter'), /at most 300 characters/);
  await assert.rejects(changeFactorReasons(ledger, ADMIN, { kind: 'no_such_action', reasons: { farmRisk: 'Hm.' } }, 'wavecenter'), /There is no action/);
  assert.equal(ledger.ruleTools.size, 0, 'a refused change saves nothing');
  ledger.failNextRuleSave = true;
  await assert.rejects(changeFactorReasons(ledger, ADMIN, { kind: 'made_task', reasons: { farmRisk: 'Hm.' } }, 'wavecenter'), /reasons did not save/);
});

test('a new action is added with its reasons, or with none written yet', async () => {
  const ledger = new MemoryEngagementStore();
  const added = await addScoringRule(ledger, ADMIN, { name: 'Shared a link', points: 1, reasons: { effort: ' Paste a link. ', farmRisk: 'Easy to repeat.' } }, 'wavecenter');
  assert.deepEqual(added.reasons, { effort: 'Paste a link.', value: null, rarity: null, farmRisk: 'Easy to repeat.' });
  const plain = await addScoringRule(ledger, ADMIN, { name: 'Read a task', points: 1 }, 'wavecenter');
  assert.deepEqual(plain.reasons, { effort: null, value: null, rarity: null, farmRisk: null });
  await assert.rejects(addScoringRule(ledger, ADMIN, { name: 'Wrote a poem', points: 1, reasons: { value: 'x'.repeat(301) } }, 'wavecenter'), /Value reason can be at most 300/);
  assert.equal((await ledger.rules()).some((r) => r.kind === 'wrote_a_poem'), false, 'nothing was saved');
});

/** A ledger where Dane made 3 tasks and finished 1, and Sam made 1, all at the starting values (1 and 5). */
async function earlyLedger() {
  const ledger = new MemoryEngagementStore();
  ledger.memberNames.set('dane', 'Dane');
  for (const [memberId, kind] of [['dane', 'made_task'], ['dane', 'made_task'], ['dane', 'made_task'], ['dane', 'finished_task'], ['sam', 'made_task']] as const) {
    await recordEngagement(ledger, { memberId, kind, tool: 'wavecenter' });
  }
  return ledger;
}

function setPointsOf(ledger: MemoryEngagementStore, kind: string, points: number) {
  ledger.ruleList = ledger.ruleList.map((r) => (r.kind === kind ? { ...r, points } : r));
}

test('the rescore preview shows each action and each member now and after, and saves nothing', async () => {
  const ledger = await earlyLedger();
  setPointsOf(ledger, 'made_task', 4);
  const before = ledger.rows.length;
  const preview = await previewRescore(ledger, ADMIN);
  assert.equal(ledger.rows.length, before, 'nothing saved');
  assert.equal(preview.provisional, true);
  assert.deepEqual(preview.actions, [
    { kind: 'made_task', name: 'Made a task', timesDone: 4, creditedNow: 4, wouldBe: 16, difference: 12, membersChanging: 2 },
    { kind: 'finished_task', name: 'Finished a task', timesDone: 1, creditedNow: 5, wouldBe: 5, difference: 0, membersChanging: 0 },
  ]);
  const dane = preview.members.find((m) => m.memberId === 'dane')!;
  assert.equal(dane.memberName, 'Dane');
  assert.equal(dane.now, 8);
  assert.equal(totalAfterRescore(dane, ['made_task', 'finished_task']), 17);
  assert.equal(totalAfterRescore(dane, []), 8, 'an unticked action changes nothing');
  const sam = preview.members.find((m) => m.memberId === 'sam')!;
  assert.equal(sam.memberName, null);
  assert.equal(totalAfterRescore(sam, ['made_task']), 4);
  await assert.rejects(previewRescore(ledger, { role: 'viewer' }), /Only an admin can rescore past points/);
});

test('a rescore adds correction rows only, never changing a row already there, and the totals come out right', async () => {
  const ledger = await earlyLedger();
  setPointsOf(ledger, 'made_task', 4);
  const earlier = ledger.rows.map((e) => ({ ...e }));
  const result = await applyRescore(ledger, ADMIN, ['made_task', 'finished_task'], 'wavecenter');
  assert.deepEqual(ledger.rows.slice(0, earlier.length), earlier, 'every earlier row is just as it was');
  const added = ledger.rows.slice(earlier.length);
  assert.deepEqual(added.map((e) => [e.memberId, e.kind, e.points, e.tool, e.taskId]), [['dane', 'made_task', 9, RESCORE_TOOL, null], ['sam', 'made_task', 3, RESCORE_TOOL, null]]);
  assert.ok(added.every((e) => e.rescoreId === result.rescoreId && result.rescoreId));
  assert.deepEqual({ rows: result.rows, points: result.points }, { rows: 2, points: 12 });
  assert.deepEqual(ledger.rescores, [{ id: result.rescoreId, tool: 'wavecenter', rows: 2, points: 12 }]);
  assert.equal(await ledger.ledgerFor('dane').total(), 17);
  assert.equal(await ledger.ledgerFor('sam').total(), 4);
  // A correction is not an action: the times done stay 4.
  assert.equal((await previewRescore(ledger, ADMIN)).actions[0].timesDone, 4);
});

test('a second rescore in a row changes nothing and says so', async () => {
  const ledger = await earlyLedger();
  setPointsOf(ledger, 'made_task', 4);
  await applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter');
  const rows = ledger.rows.length;
  const again = await applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter');
  assert.deepEqual(again, { rescoreId: null, rows: 0, points: 0 });
  assert.equal(ledger.rows.length, rows);
  assert.equal(ledger.rescores.length, 1, 'no empty rescore is recorded');
  assert.ok((await previewRescore(ledger, ADMIN)).actions.every((a) => a.difference === 0 && a.membersChanging === 0));
});

test('an action whose members\' corrections cancel out still needs rescoring, and is rescored', async () => {
  // Now worth 2: A did it 3 times at 1 (credited 3, should be 6: +3), B once at 5 (credited 5, should be 2: -3).
  const ledger = new MemoryEngagementStore();
  setPointsOf(ledger, 'made_task', 2);
  for (const _ of [1, 2, 3]) await ledger.insert({ memberId: 'a', kind: 'made_task', points: 1, tool: 'wavecenter', taskId: null });
  await ledger.insert({ memberId: 'b', kind: 'made_task', points: 5, tool: 'wavecenter', taskId: null });
  const preview = await previewRescore(ledger, ADMIN);
  const made = preview.actions.find((a) => a.kind === 'made_task')!;
  assert.deepEqual({ difference: made.difference, membersChanging: made.membersChanging }, { difference: 0, membersChanging: 2 }, 'net 0, but two members change');
  assert.equal(totalAfterRescore(preview.members.find((m) => m.memberId === 'a')!, ['made_task']), 6);
  assert.equal(totalAfterRescore(preview.members.find((m) => m.memberId === 'b')!, ['made_task']), 2);
  const saved = await applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter');
  assert.deepEqual({ rows: saved.rows, points: saved.points }, { rows: 2, points: 0 });
  assert.equal(await ledger.ledgerFor('a').total(), 6);
  assert.equal(await ledger.ledgerFor('b').total(), 2);
  assert.equal((await previewRescore(ledger, ADMIN)).actions.find((a) => a.kind === 'made_task')!.membersChanging, 0);
});

test('a rescore is the store\'s own answer: a short read of the tallies cannot make it skip the save', async () => {
  // The database's API returns at most 1,000 rows; core must not decide "nothing to change" from a read like that.
  const ledger = await earlyLedger();
  setPointsOf(ledger, 'made_task', 4);
  const shortRead: RescoreStore = {
    rules: () => ledger.rules(),
    provisional: () => ledger.provisional(),
    tallies: async () => [],
    apply: (kinds, tool) => ledger.apply(kinds, tool),
  };
  const saved = await applyRescore(shortRead, ADMIN, ['made_task'], 'wavecenter');
  assert.deepEqual({ rows: saved.rows, points: saved.points }, { rows: 2, points: 12 });
});

test('a value that went down gives a negative correction, and later changes count from the last correction', async () => {
  const ledger = await earlyLedger();
  setPointsOf(ledger, 'finished_task', 2);
  const down = await applyRescore(ledger, ADMIN, ['finished_task'], 'wavecenter');
  assert.deepEqual({ rows: down.rows, points: down.points }, { rows: 1, points: -3 });
  assert.equal(await ledger.ledgerFor('dane').total(), 5);
  setPointsOf(ledger, 'finished_task', 7);
  assert.deepEqual(rescoreCorrections(await ledger.rules(), await ledger.tallies()), [{ memberId: 'dane', kind: 'finished_task', points: 5 }]);
  await applyRescore(ledger, ADMIN, ['finished_task'], 'wavecenter');
  assert.equal(await ledger.ledgerFor('dane').total(), 3 + 7);
});

test('only the ticked actions are rescored', async () => {
  const ledger = await earlyLedger();
  setPointsOf(ledger, 'made_task', 4);
  setPointsOf(ledger, 'finished_task', 2);
  await applyRescore(ledger, ADMIN, ['finished_task'], 'wavecenter');
  assert.deepEqual(ledger.rows.filter((e) => e.rescoreId).map((e) => e.kind), ['finished_task']);
});

test('a rescore is refused for a non-admin, once points are final, with nothing ticked, or when the save fails', async () => {
  const ledger = await earlyLedger();
  setPointsOf(ledger, 'made_task', 4);
  const rows = ledger.rows.length;
  await assert.rejects(applyRescore(ledger, { role: 'viewer' }, ['made_task'], 'wavecenter'), /Only an admin can rescore past points. Nothing was saved/);
  await assert.rejects(applyRescore(ledger, ADMIN, [], 'wavecenter'), /Tick at least one action/);
  await assert.rejects(applyRescore(ledger, ADMIN, 'made_task', 'wavecenter'), /Tick at least one action/);
  await assert.rejects(applyRescore(ledger, ADMIN, ['made_task'], ''), /tool/);
  ledger.failNextRescore = true;
  await assert.rejects(applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter'), /The rescore did not save/);
  ledger.scoringProvisional = false;
  await assert.rejects(applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter'), /Points are final for this DEO/);
  // The store refuses too, as the database's apply_rescore does, even past core.
  await assert.rejects(ledger.apply(['made_task'], 'wavecenter'), /Points are final for this DEO/);
  assert.equal((await previewRescore(ledger, ADMIN)).provisional, false, 'the preview still opens, and says points are final');
  assert.equal(ledger.rows.length, rows, 'nothing was saved by any of them');
});

test('the rescore migration works the difference out the way core does, and its tables have row-level security from the start', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261103160000_rescore_past_points.sql', import.meta.url), 'utf8');
  for (const table of ['rescores', 'game_settings']) {
    const made = sql.indexOf(`create table if not exists public.${table}`);
    const secured = sql.indexOf(`alter table public.${table} enable row level security`);
    assert.ok(made >= 0 && secured > made, `${table} turns on row-level security when it is made`);
  }
  assert.match(sql, /count\(\*\) filter \(where e\.rescore_id is null\) \* r\.points - sum\(e\.points\)/, 'times done x points today, minus everything credited');
  assert.match(sql, new RegExp(`'${RESCORE_TOOL}'`), 'correction rows name the rescore tool');
  assert.match(sql, /scoring_provisional/);
});

test('a rescore that saves records one engagement for the admin who ran it, naming the tool, and is not itself a correction; one that changes nothing, a refused or failed one, or a service-key rescore records none', async () => {
  const ledger = await earlyLedger();
  const rescored = () => ledger.rows.filter((e) => e.kind === 'rescored_past_points');
  const worth = (await ledger.rules()).find((r) => r.kind === 'rescored_past_points')!.points;
  assert.equal(worth, 1);

  // A service-key rescore (nobody signed in) saves its corrections and scores nothing.
  setPointsOf(ledger, 'made_task', 2);
  const unsigned = await applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter');
  assert.ok(unsigned.rows > 0);
  assert.equal(rescored().length, 0);

  // A rescore that saves: one engagement for the admin who ran it, at the rule's points, naming the tool.
  ledger.signedIn = 'dane';
  setPointsOf(ledger, 'made_task', 3);
  const saved = await applyRescore(ledger, ADMIN, ['made_task'], 'rescore-tool');
  assert.equal(saved.rows, 2, 'only the corrections are counted as the rescore\'s rows');
  assert.deepEqual(rescored().map((e) => [e.memberId, e.points, e.tool, e.taskId, e.rescoreId ?? null]), [['dane', worth, 'rescore-tool', null, null]]);

  // The point is a real action, not a correction, and the run that earned it does not rescore it.
  const tally = (await ledger.tallies()).find((t) => t.memberId === 'dane' && t.kind === 'rescored_past_points');
  assert.deepEqual([tally?.actions, tally?.credited], [1, worth]);

  // A rescore that changes nothing saves nothing and earns nothing.
  const again = await applyRescore(ledger, ADMIN, ['made_task', 'rescored_past_points'], 'wavecenter');
  assert.deepEqual(again, { rescoreId: null, rows: 0, points: 0 });
  assert.equal(rescored().length, 1);

  // Refused or failed: nothing is recorded.
  setPointsOf(ledger, 'made_task', 4);
  await assert.rejects(applyRescore(ledger, { role: 'viewer' }, ['made_task'], 'wavecenter'), /Only an admin/);
  await assert.rejects(applyRescore(ledger, ADMIN, ['made_task'], ' '), /tool/i);
  ledger.failNextRescore = true;
  await assert.rejects(applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter'), /did not save/);
  assert.equal(rescored().length, 1);

  // If the engagement cannot be written, the rescore adds nothing either.
  const before = ledger.rows.length;
  ledger.failInsert = true;
  await assert.rejects(applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.equal(ledger.rows.length, before);
  assert.equal(ledger.rescores.length, 2);

  await applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter');
  assert.equal(rescored().length, 2);
});

test('the database scores a rescore once it saves, only for the signed-in admin who ran it, naming its tool', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261124030000_score_rescored_past_points.sql', import.meta.url), 'utf8');
  assert.match(sql, /v_member uuid := auth\.uid\(\);/);
  assert.match(sql, /if v_member is not null and new\.run_by = v_member then\s+perform public\.record_engagement\(v_member, 'rescored_past_points', new\.tool, null\);/);
  assert.match(sql, /create trigger rescores_score\s+after update of rows_changed on public\.rescores\s+for each row\s+when \(old\.rows_changed = 0 and new\.rows_changed > 0\)\s+execute function public\.rescores_score\(\);/);
  assert.match(sql, /revoke execute on function public\.rescores_score\(\) from public, anon, authenticated/);
  // apply_rescore saves a rescore by setting rows_changed from 0, and deletes one that changed nothing.
  const apply = readFileSync(new URL('../supabase/migrations/20261103160000_rescore_past_points.sql', import.meta.url), 'utf8');
  assert.match(apply, /values \(caller, btrim\(tool\), 0, 0\)/);
  assert.match(apply, /if v_rows = 0 then\s+delete from public\.rescores where id = v_id;/);
  assert.match(apply, /update public\.rescores set rows_changed = v_rows, points_changed = v_points where id = v_id;/);
});

test('making points final records one engagement for the admin who did it, naming the tool; a refused, repeated or failed one, or a service-key one, records none', async () => {
  const finals = (ledger: MemoryEngagementStore) => ledger.rows.filter((e) => e.kind === 'made_points_final');
  const ledger = await earlyLedger();
  const worth = (await ledger.rules()).find((r) => r.kind === 'made_points_final')!.points;
  assert.equal(worth, 1);

  // Refused: nothing is recorded, and points stay provisional.
  ledger.signedIn = 'dane';
  await assert.rejects(makeScoringFinal(ledger, { role: 'viewer' }, FINAL_CONFIRMATION, 'wavecenter'), /Only an admin/);
  await assert.rejects(makeScoringFinal(ledger, ADMIN, 'final', 'wavecenter'), /Type FINAL/);
  await assert.rejects(makeScoringFinal(ledger, ADMIN, FINAL_CONFIRMATION, ' '), /tool/i);
  assert.equal(finals(ledger).length, 0);

  // If the engagement cannot be written, points stay provisional: the two always agree.
  const before = ledger.rows.length;
  ledger.failInsert = true;
  await assert.rejects(makeScoringFinal(ledger, ADMIN, FINAL_CONFIRMATION, 'wavecenter'), /ledger is down/);
  ledger.failInsert = false;
  assert.equal(ledger.rows.length, before);
  assert.equal((await ledger.phase()).provisional, true);

  // Made final: one engagement for the admin who did it, at the rule's points, naming the tool.
  await makeScoringFinal(ledger, ADMIN, FINAL_CONFIRMATION, 'final-tool');
  assert.deepEqual(finals(ledger).map((e) => [e.memberId, e.points, e.tool, e.taskId]), [['dane', worth, 'final-tool', null]]);

  // A second try is refused and records nothing: it can happen only once.
  await assert.rejects(makeScoringFinal(ledger, ADMIN, FINAL_CONFIRMATION, 'wavecenter'), /already final/);
  await assert.rejects(ledger.makeFinal('wavecenter'), /already final/);
  assert.equal(finals(ledger).length, 1);

  // A service-key write (nobody signed in) makes points final and scores nothing.
  const unsigned = await earlyLedger();
  const saved = await makeScoringFinal(unsigned, ADMIN, FINAL_CONFIRMATION, 'wavecenter');
  assert.equal(saved.provisional, false);
  assert.equal(finals(unsigned).length, 0);
});

test('the database scores making points final once, only for the signed-in admin who did it, naming its tool', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261124040000_score_made_points_final.sql', import.meta.url), 'utf8');
  assert.match(sql, /v_member uuid := auth\.uid\(\);/);
  assert.match(sql, /if v_member is not null and new\.scoring_final_by = v_member then\s+perform public\.record_engagement\(v_member, 'made_points_final', public\.engagement_tool\('supabase-api'\), null\);/);
  assert.match(sql, /create trigger game_settings_score_final\s+after update of scoring_provisional on public\.game_settings\s+for each row\s+when \(old\.scoring_provisional and not new\.scoring_provisional\)\s+execute function public\.game_settings_score_final\(\);/);
  assert.match(sql, /revoke execute on function public\.game_settings_score_final\(\) from public, anon, authenticated/);
  // make_scoring_final ends the phase with one update naming the admin, and nothing can set it back.
  const final = readFileSync(new URL('../supabase/migrations/20261103170000_scoring_final.sql', import.meta.url), 'utf8');
  assert.match(final, /set scoring_provisional = false, scoring_final_at = now\(\), scoring_final_by = caller/);
  assert.match(final, /not old\.scoring_provisional and new\.scoring_provisional then\s+raise exception/);
});

test('an admin makes points final once, with FINAL typed, and then nothing can be rescored', async () => {
  const ledger = await earlyLedger();
  ledger.signedIn = 'dane';
  setPointsOf(ledger, 'made_task', 4);
  await assert.rejects(makeScoringFinal(ledger, { role: 'viewer' }, FINAL_CONFIRMATION, 'wavecenter'), /Only an admin can make points final. Nothing was changed/);
  await assert.rejects(makeScoringFinal(ledger, ADMIN, '', 'wavecenter'), /Type FINAL in capitals to confirm/);
  await assert.rejects(makeScoringFinal(ledger, ADMIN, 'final', 'wavecenter'), /Type FINAL in capitals to confirm/);
  await assert.rejects(makeScoringFinal(ledger, ADMIN, FINAL_CONFIRMATION, ''), /tool/);
  assert.equal((await ledger.phase()).provisional, true, 'none of those changed anything');

  const saved = await makeScoringFinal(ledger, ADMIN, ' FINAL ', 'wavecenter');
  assert.equal(saved.provisional, false);
  assert.equal(saved.finalBy, 'dane');
  assert.ok(saved.finalAt && !Number.isNaN(Date.parse(saved.finalAt)), 'it records when');

  await assert.rejects(makeScoringFinal(ledger, ADMIN, FINAL_CONFIRMATION, 'wavecenter'), /Points are already final for this DEO. That cannot be undone/);
  // The store refuses a second time too, as the database's make_scoring_final does, even past core.
  await assert.rejects(ledger.makeFinal('wavecenter'), /already final/);
  assert.deepEqual(await ledger.phase(), saved, 'the second try changed nothing');
  await assert.rejects(applyRescore(ledger, ADMIN, ['made_task'], 'wavecenter'), /Points are final for this DEO/);
});

test('making points final reports a save that did not stick, never success', async () => {
  const ledger = new MemoryEngagementStore();
  const stuck = { phase: () => ledger.phase(), makeFinal: () => ledger.phase() };
  await assert.rejects(makeScoringFinal(stuck, ADMIN, FINAL_CONFIRMATION, 'wavecenter'), /did not make points final/);
});

test('the final switch migration is one-way in the database itself', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261103170000_scoring_final.sql', import.meta.url), 'utf8');
  assert.match(sql, /not old\.scoring_provisional and new\.scoring_provisional then\s+raise exception/, 'a change back to provisional is refused');
  assert.match(sql, /before update or delete on public\.game_settings/, 'the trigger guards updates and deletes');
  assert.match(sql, /create or replace function public\.make_scoring_final[\s\S]*private\.require_game_edit\(tool\)/, 'only game.edit may make points final');
  assert.match(sql, /revoke execute on function public\.make_scoring_final\(text\) from public, anon/);
});

test('a member votes on what an action is worth: once per action, changed by voting again, withdrawn with null', async () => {
  const ledger = new MemoryEngagementStore();
  const votes = new MemoryScoringRuleVoteStore(ledger);
  const dane = votes.as('dane');
  const saved = await castScoringRuleVote(dane, 'voted_on_task', 3, 'wavecenter');
  assert.equal(saved?.points, 3);
  assert.equal(saved?.memberId, 'dane');
  assert.equal(saved?.tool, 'wavecenter');
  await castScoringRuleVote(dane, 'voted_on_task', 5, 'wavecenter');
  assert.equal(votes.rows.size, 1, 'voting again changes the vote, it does not add one');
  assert.equal((await dane.mine('voted_on_task'))?.points, 5);
  assert.equal(await castScoringRuleVote(dane, 'voted_on_task', null, 'wavecenter'), null);
  assert.equal(votes.rows.size, 0);
  // Withdrawing a vote that is not there changes nothing and is not an error.
  assert.equal(await castScoringRuleVote(dane, 'voted_on_task', null, 'wavecenter'), null);
});

test('a vote that is not a whole number from 0 up, or is on an action that does not exist, is refused in plain words', async () => {
  const votes = new MemoryScoringRuleVoteStore(new MemoryEngagementStore());
  const dane = votes.as('dane');
  for (const bad of [-1, 1.5, '3', undefined, Number.NaN]) {
    await assert.rejects(castScoringRuleVote(dane, 'voted_on_task', bad, 'wavecenter'), (err: Error) => err instanceof CoreError && /not saved/.test(err.message), String(bad));
  }
  await assert.rejects(castScoringRuleVote(dane, 'no_such_action', 3, 'wavecenter'), /There is no action "no_such_action" to vote on.*not saved/);
  await assert.rejects(castScoringRuleVote(dane, '', 3, 'wavecenter'), /which action/);
  await assert.rejects(castScoringRuleVote(dane, 'voted_on_task', 3, ''), CoreError);
  assert.equal(votes.rows.size, 0, 'nothing refused was saved');
  assert.equal(await castScoringRuleVote(dane, 'voted_on_task', 0, 'wavecenter').then((v) => v?.points), 0, 'zero is a vote');
});

test('a vote that did not save is never reported as saved', async () => {
  const votes = new MemoryScoringRuleVoteStore(new MemoryEngagementStore());
  const store = { ...votes.as('dane'), save: async () => ({ kind: 'voted_on_task', memberId: 'dane', points: 1, tool: 'wavecenter', createdAt: '', updatedAt: '' }) };
  await assert.rejects(castScoringRuleVote(store, 'voted_on_task', 4, 'wavecenter'), /did not save/);
  await castScoringRuleVote(votes.as('dane'), 'voted_on_task', 4, 'wavecenter');
  const stuck = { ...votes.as('dane'), remove: async () => false };
  await assert.rejects(castScoringRuleVote(stuck, 'voted_on_task', null, 'wavecenter'), /not withdrawn/);
});

test('the members’ average of an action is a whole number with a half rounding up, or no votes yet', async () => {
  const votes = new MemoryScoringRuleVoteStore(new MemoryEngagementStore());
  await castScoringRuleVote(votes.as('dane'), 'voted_on_task', 4, 'wavecenter');
  await castScoringRuleVote(votes.as('ana'), 'voted_on_task', 5, 'wavecenter');
  await castScoringRuleVote(votes.as('ana'), 'made_task', 2, 'wavecenter');
  const all = await votes.as('dane').all();
  const mine = summarizeScoringRuleVotes(all, 'dane');
  assert.deepEqual(mine.get('voted_on_task'), { average: 5, voters: 2, mine: 4 });
  assert.deepEqual(mine.get('made_task'), { average: 2, voters: 1, mine: null });
  assert.equal(mine.get('finished_task'), undefined, 'no votes yet');
  assert.equal(summarizeScoringRuleVotes(all, null).get('voted_on_task')?.mine, null, 'nobody signed in has no vote of their own');
});

test('a vote on an action changes neither the rule’s points nor any point already in the ledger', async () => {
  const { ledger, tasks } = setup('dane');
  await createTask(tasks, { title: 'Earn something' }, 'wavecenter');
  await recordEngagement(ledger, { memberId: 'ana', kind: 'voted_on_task', tool: 'wavecenter' });
  const before = ledger.rows.map((e) => ({ ...e }));
  const rulesBefore = await ledger.rules();
  const votes = new MemoryScoringRuleVoteStore(ledger);
  await castScoringRuleVote(votes.as('dane'), 'voted_on_task', 9, 'wavecenter');
  await castScoringRuleVote(votes.as('ana'), 'made_task', 0, 'wavecenter');
  assert.deepEqual(ledger.rows, before, 'every ledger entry keeps the points it was given, and none is added');
  assert.deepEqual(await ledger.rules(), rulesBefore, 'what an action earns is still the admin’s value');
  // The next engagement still earns the admin's value, not the members' average.
  const next = await recordEngagement(ledger, { memberId: 'ana', kind: 'voted_on_task', tool: 'wavecenter' });
  assert.equal(next.points, rulesBefore.find((r) => r.kind === 'voted_on_task')!.points);
});
