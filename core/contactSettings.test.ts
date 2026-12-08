import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getContactSettings, saveContactSettings, shouldDing } from './contactSettings.ts';
import { MemoryContactSettingsStore } from './memoryContactSettingsStore.ts';
import { MemoryEngagementStore } from './memoryEngagementStore.ts';

const TOOL = 'contacts-tool';

function setup() {
  const ledger = new MemoryEngagementStore();
  return { ledger, store: new MemoryContactSettingsStore('dane', ledger) };
}

test('a contact with nothing saved has the ding off', async () => {
  const { store } = setup();
  assert.deepEqual(await getContactSettings(store, 'dane', 'kim'), { contactId: 'kim', dingOnMessage: false });
});

test('switching a contact setting records one engagement for the member, naming the tool; an unchanged or refused save records none', async () => {
  const { ledger, store } = setup();
  await saveContactSettings(store, 'dane', 'kim', { dingOnMessage: false }, TOOL);
  assert.equal(ledger.rows.length, 0, 'off is what no row means');
  await saveContactSettings(store, 'dane', 'kim', { dingOnMessage: true }, TOOL);
  await saveContactSettings(store, 'dane', 'kim', { dingOnMessage: true }, TOOL);
  assert.deepEqual(ledger.rows.map((e) => [e.memberId, e.kind, e.points, e.tool]), [['dane', 'changed_a_contact_setting', 1, TOOL]]);
  assert.deepEqual(await getContactSettings(store, 'dane', 'kim'), { contactId: 'kim', dingOnMessage: true });
  store.ignoreNextSave = true;
  await assert.rejects(saveContactSettings(store, 'dane', 'kim', { dingOnMessage: false }, TOOL), /did not save/);
  assert.equal(ledger.rows.length, 1);
});

test('a failed engagement leaves the setting unsaved', async () => {
  const { ledger, store } = setup();
  ledger.failInsert = true;
  await assert.rejects(saveContactSettings(store, 'dane', 'kim', { dingOnMessage: true }, TOOL));
  assert.deepEqual(await store.list(), []);
});

test('a message rings only for another member whose ding is on, and a change counts at once', async () => {
  const { store } = setup();
  assert.equal(await shouldDing(store, 'dane', 'kim'), false);
  await saveContactSettings(store, 'dane', 'kim', { dingOnMessage: true }, TOOL);
  assert.equal(await shouldDing(store, 'dane', 'kim'), true);
  assert.equal(await shouldDing(store, 'dane', 'lee'), false);
  assert.equal(await shouldDing(store, 'dane', 'dane'), false);
  assert.equal(await shouldDing(store, 'dane', null), false);
  await saveContactSettings(store, 'dane', 'kim', { dingOnMessage: false }, TOOL);
  assert.equal(await shouldDing(store, 'dane', 'kim'), false);
  store.get = async () => {
    throw new Error('the database is down');
  };
  await assert.rejects(shouldDing(store, 'dane', 'kim'), /database is down/);
});

test('nobody sets anything about themselves, for no contact, with no tool, or with a value that is not on or off', async () => {
  const { store } = setup();
  await assert.rejects(saveContactSettings(store, 'dane', 'dane', { dingOnMessage: true }, TOOL), /your own contact/);
  await assert.rejects(saveContactSettings(store, 'dane', 'DANE', { dingOnMessage: true }, TOOL), /your own contact/);
  await assert.rejects(saveContactSettings(store, 'dane', '  ', { dingOnMessage: true }, TOOL), /which contact/);
  await assert.rejects(saveContactSettings(store, 'dane', 'kim', { dingOnMessage: true }, ''));
  await assert.rejects(saveContactSettings(store, 'dane', 'kim', { dingOnMessage: 'yes' as unknown as boolean }, TOOL), /on or off/);
  assert.deepEqual(await store.list(), []);
});

test('the table turns on row-level security where it is made, lets only the owner in, and refuses a row about oneself', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261208120000_member_contact_settings.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  assert.match(sql, /create table if not exists public\.member_contact_settings/);
  assert.match(sql, /alter table public\.member_contact_settings enable row level security/);
  assert.match(sql, /check \(member_id <> contact_id\)/);
  assert.equal(sql.match(/create policy/g)?.length, 3);
  assert.equal(sql.match(/\(select auth\.uid\(\)\) = member_id/g)?.length, 4);
  assert.match(sql, /revoke execute on function public\.member_contact_settings_score\(\) from public, anon, authenticated/);
});
