import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MemoryMeetingStore } from './memoryMeetingStore.ts';
import { MemoryTeamStore } from './memoryTeamStore.ts';
import {
  MEETING_NOTES_MAX, MEETING_TITLE_MAX, MEETING_VENUE_MAX, changeMeetingInvites, checkMeeting, clockTime, createMeeting, deleteMeeting,
  invitationRecipients, isCalendarDate, longDate, mayPlanMeetings, meetingAnswerPath, meetingInvitationText, monthGrid, mountainToday,
  respondToMeeting, safeReturnPath, sendMeetingInvitations, setMeetingInvites, shiftMonth, updateMeeting,
  type InvitationInbox, type Meeting, type MeetingDeps,
} from './meetings.ts';
import type { Mailer, MessageAddressBook } from './messages.ts';
import { CoreError } from './tool.ts';

const TOOL = 'wavecenter';
const TEAM_ID = 'team-1';

async function setup(): Promise<MeetingDeps & { meetings: MemoryMeetingStore; teams: MemoryTeamStore }> {
  const teams = new MemoryTeamStore();
  await teams.insert({ name: 'Design', slug: 'design', description: null }, 'migration');
  await teams.addMember(TEAM_ID, 'mia', 'migration');
  await teams.addMember(TEAM_ID, 'tom', 'migration');
  return { meetings: new MemoryMeetingStore(), teams };
}

const KICKOFF = { title: 'Kickoff', date: '2026-11-24', startTime: '10:00', venue: 'Zoom', notes: null };

test('checkMeeting tidies the fields and says what to fix', () => {
  assert.deepEqual(checkMeeting({ title: ' Kickoff ', date: '2026-11-24', startTime: '09:30:00', venue: '  ', notes: ' bring ideas ' }),
    { title: 'Kickoff', date: '2026-11-24', startTime: '09:30', venue: null, notes: 'bring ideas' });
  assert.throws(() => checkMeeting({ ...KICKOFF, title: '  ' }), /needs a title/);
  assert.throws(() => checkMeeting({ ...KICKOFF, title: 'x'.repeat(MEETING_TITLE_MAX + 1) }), /at most 120/);
  assert.throws(() => checkMeeting({ ...KICKOFF, date: '2026-02-30' }), /real date/);
  assert.throws(() => checkMeeting({ ...KICKOFF, date: '' }), /real date/);
  assert.throws(() => checkMeeting({ ...KICKOFF, startTime: '24:00' }), /start time/);
  assert.throws(() => checkMeeting({ ...KICKOFF, startTime: '' }), /start time/);
  assert.throws(() => checkMeeting({ ...KICKOFF, venue: 'v'.repeat(MEETING_VENUE_MAX + 1) }), /venue can be at most/);
  assert.throws(() => checkMeeting({ ...KICKOFF, notes: 'n'.repeat(MEETING_NOTES_MAX + 1) }), /notes can be at most/);
});

test('real dates only', () => {
  assert.equal(isCalendarDate('2028-02-29'), true);
  assert.equal(isCalendarDate('2027-02-29'), false);
  assert.equal(isCalendarDate('2026-13-01'), false);
  assert.equal(isCalendarDate('2026-1-01'), false);
});

test('only a member of the team plans its meetings (Dane, WC-204, "B")', async () => {
  const deps = await setup();
  assert.equal(await mayPlanMeetings(deps.teams, TEAM_ID, 'mia'), true);
  assert.equal(await mayPlanMeetings(deps.teams, TEAM_ID, 'outsider'), false);
  await assert.rejects(createMeeting(deps, { actorId: 'outsider', teamId: TEAM_ID, ...KICKOFF }, TOOL), /Only a member of this team can plan/);
  await assert.rejects(createMeeting(deps, { actorId: 'mia', teamId: 'gone', ...KICKOFF }, TOOL), /team no longer exists/);
  await assert.rejects(createMeeting(deps, { actorId: 'mia', teamId: TEAM_ID, ...KICKOFF }, '  '), /must name the tool/);
  assert.equal(deps.meetings.meetings.size, 0);
});

test('a team member makes, changes and deletes a meeting; any other team member may too', async () => {
  const deps = await setup();
  deps.meetings.signedIn = 'mia';
  const made = await createMeeting(deps, { actorId: 'mia', teamId: TEAM_ID, ...KICKOFF }, TOOL);
  assert.equal(made.teamId, TEAM_ID);
  assert.equal(made.venue, 'Zoom');
  assert.equal(made.createdBy, 'mia');
  const changed = await updateMeeting(deps, { actorId: 'tom', meetingId: made.id, ...KICKOFF, venue: 'Google Meet' }, 'other-tool');
  assert.equal(changed.venue, 'Google Meet');
  assert.equal(changed.tool, 'other-tool');
  await assert.rejects(updateMeeting(deps, { actorId: 'outsider', meetingId: made.id, ...KICKOFF }, TOOL), /Only a member of this team can change/);
  await assert.rejects(deleteMeeting(deps, { actorId: 'outsider', meetingId: made.id }, TOOL), /Only a member of this team can delete/);
  await deleteMeeting(deps, { actorId: 'tom', meetingId: made.id }, TOOL);
  assert.equal(deps.meetings.meetings.size, 0);
  await assert.rejects(updateMeeting(deps, { actorId: 'mia', meetingId: made.id, ...KICKOFF }, TOOL), /meeting no longer exists/);
});

test('a save the store refused is never called saved (engineering rule 6)', async () => {
  const deps = await setup();
  deps.meetings.failNextSave = true;
  await assert.rejects(createMeeting(deps, { actorId: 'mia', teamId: TEAM_ID, ...KICKOFF }, TOOL), /did not save/);
  const made = await createMeeting(deps, { actorId: 'mia', teamId: TEAM_ID, ...KICKOFF }, TOOL);
  deps.meetings.failNextSave = true;
  await assert.rejects(updateMeeting(deps, { actorId: 'mia', meetingId: made.id, ...KICKOFF, title: 'Renamed' }, TOOL), /did not save/);
  assert.equal((await deps.meetings.get(made.id))?.title, 'Kickoff');
  deps.meetings.failNextSave = true;
  await assert.rejects(deleteMeeting(deps, { actorId: 'mia', meetingId: made.id }, TOOL), /not deleted/);
  assert.ok(await deps.meetings.get(made.id));
});

test('a team member invites anyone, including members of no team, and uninvites them', async () => {
  const deps = await setup();
  const made = await createMeeting(deps, { actorId: 'mia', teamId: TEAM_ID, ...KICKOFF }, TOOL);
  assert.deepEqual((await setMeetingInvites(deps, { actorId: 'mia', meetingId: made.id, memberIds: ['tom', 'outsider', 'tom'] }, TOOL)).sort(), ['outsider', 'tom']);
  assert.equal(deps.meetings.invites.get(made.id)?.get('outsider'), TOOL);
  assert.deepEqual(await setMeetingInvites(deps, { actorId: 'tom', meetingId: made.id, memberIds: ['outsider', ''] }, TOOL), ['outsider']);
  await assert.rejects(setMeetingInvites(deps, { actorId: 'outsider', meetingId: made.id, memberIds: [] }, TOOL), /Only a member of this team can invite/);
  assert.deepEqual(await deps.meetings.invitees(made.id), ['outsider']);
  deps.meetings.failNextSave = true;
  await assert.rejects(setMeetingInvites(deps, { actorId: 'mia', meetingId: made.id, memberIds: ['outsider', 'tom'] }, TOOL), /not saved/);
  await deleteMeeting(deps, { actorId: 'mia', meetingId: made.id }, TOOL);
  assert.equal(deps.meetings.invites.has(made.id), false, 'deleting a meeting takes its invitations with it');
});

test('the calendar: Sunday-first weeks, whole months, months that roll over the year', () => {
  const nov = monthGrid(2026, 11);
  assert.equal(nov[0][0], '2026-11-01', 'Nov 1 2026 is a Sunday');
  assert.equal(nov.flat().filter(Boolean).length, 30);
  assert.ok(nov.every((w) => w.length === 7));
  const feb = monthGrid(2027, 2);
  assert.deepEqual(feb[0].slice(0, 1), [null], 'Feb 1 2027 is a Monday');
  assert.equal(feb[0][1], '2027-02-01');
  assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth(2026, 1, -1), { year: 2025, month: 12 });
});

test('today is Mountain time, and times read on a 12-hour clock', () => {
  // 03:00 UTC on Nov 23 is still the evening of Nov 22 in Denver.
  assert.equal(mountainToday(new Date('2026-11-23T03:00:00Z')), '2026-11-22');
  assert.equal(mountainToday(new Date('2026-11-23T08:00:00Z')), '2026-11-23');
  assert.equal(clockTime('00:05'), '12:05 AM');
  assert.equal(clockTime('12:00'), '12:00 PM');
  assert.equal(clockTime('14:30:00'), '2:30 PM');
});

test('the migration matches core: limits, row-level security on both tables, team-only changes', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261123120000_meetings.sql', import.meta.url), 'utf8');
  assert.match(sql, new RegExp(`length\\(btrim\\(title\\)\\) between 1 and ${MEETING_TITLE_MAX}\\b`));
  assert.match(sql, new RegExp(`length\\(venue\\) <= ${MEETING_VENUE_MAX}\\b`));
  assert.match(sql, new RegExp(`length\\(notes\\) <= ${MEETING_NOTES_MAX}\\b`));
  assert.match(sql, /alter table public\.meetings\s+enable row level security/);
  assert.match(sql, /alter table public\.meeting_invites enable row level security/);
  assert.match(sql, /grant update \(title, meets_on, start_time, venue, notes, tool\) on public\.meetings/);
  assert.doesNotMatch(sql, /grant update[^;]*team_id/);
});

// ── WC-297: invitations are sent and answered ─────────────────────────────

const MEETING_ID = '3f2b8c1e-1111-4222-8333-944455556666';
const MEETING: Meeting = {
  id: MEETING_ID, teamId: TEAM_ID, title: 'Kickoff', date: '2026-12-01', startTime: '14:30', venue: 'Zoom <link>',
  notes: 'Bring "ideas" & questions', tool: TOOL, createdAt: '2026-11-29T00:00:00Z', createdBy: 'mia',
};

test('a re-save invites only the new members, so only they are sent the invitation', async () => {
  const deps = await setup();
  deps.meetings.signedIn = 'mia';
  const made = await createMeeting(deps, { actorId: 'mia', teamId: TEAM_ID, ...KICKOFF }, TOOL);
  const first = await changeMeetingInvites(deps, { actorId: 'mia', meetingId: made.id, memberIds: ['tom', 'zoe'] }, TOOL);
  assert.deepEqual(first.added.sort(), ['tom', 'zoe']);
  const again = await changeMeetingInvites(deps, { actorId: 'mia', meetingId: made.id, memberIds: ['tom', 'zoe'] }, TOOL);
  assert.deepEqual(again.added, [], 'saving again without new invitees sends nothing');
  const more = await changeMeetingInvites(deps, { actorId: 'mia', meetingId: made.id, memberIds: ['zoe', 'ann'] }, TOOL);
  assert.deepEqual(more, { invitees: ['zoe', 'ann'], added: ['ann'] });
});

test('the owner and the member saving are never sent an invitation', () => {
  assert.deepEqual(invitationRecipients({ createdBy: 'mia' }, 'tom', ['mia', 'tom', 'zoe', 'zoe']), ['zoe']);
  assert.deepEqual(invitationRecipients({ createdBy: null }, 'tom', ['mia', 'zoe']), ['mia', 'zoe'], 'a meeting whose maker left has no owner to skip');
});

test('every invitation starts Pending; only the invitee changes their own answer', async () => {
  const deps = await setup();
  deps.meetings.signedIn = 'mia';
  const made = await createMeeting(deps, { actorId: 'mia', teamId: TEAM_ID, ...KICKOFF }, TOOL);
  await setMeetingInvites(deps, { actorId: 'mia', meetingId: made.id, memberIds: ['tom'] }, TOOL);
  assert.equal(await deps.meetings.response(made.id, 'tom'), 'pending');
  assert.equal(await deps.meetings.response(made.id, 'zoe'), null, 'not invited');

  deps.meetings.signedIn = 'tom';
  assert.equal(await respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: made.id, response: 'accepted' }, TOOL), 'accepted');
  assert.equal(await respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: made.id, response: 'declined' }, 'other-tool'), 'declined');
  assert.equal(deps.meetings.invites.get(made.id)?.get('tom'), 'other-tool', 'the answer names its tool');
  assert.equal(await respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: made.id, response: 'pending' }, TOOL), 'pending');

  deps.meetings.signedIn = 'mia';
  await assert.rejects(respondToMeeting(deps.meetings, { actorId: 'mia', meetingId: made.id, response: 'accepted' }, TOOL), /Only an invited member/);
  // Even naming the invitee, someone signed in as another member is refused by the store, as by the table's policy.
  await assert.rejects(respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: made.id, response: 'accepted' }, TOOL), /did not save/);
  assert.equal(await deps.meetings.response(made.id, 'tom'), 'pending');

  deps.meetings.signedIn = 'tom';
  await assert.rejects(respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: made.id, response: 'maybe' }, TOOL), /Accept, Decline or Pending/);
  await assert.rejects(respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: made.id, response: 'accepted' }, ' '), /must name the tool/);
  await assert.rejects(respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: 'gone', response: 'accepted' }, TOOL), /no longer exists/);
  deps.meetings.failNextSave = true;
  await assert.rejects(respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: made.id, response: 'accepted' }, TOOL), /did not save/);

  // Uninvited and invited again: a fresh invitation, Pending again.
  await respondToMeeting(deps.meetings, { actorId: 'tom', meetingId: made.id, response: 'accepted' }, TOOL);
  await setMeetingInvites(deps, { actorId: 'mia', meetingId: made.id, memberIds: [] }, TOOL);
  await setMeetingInvites(deps, { actorId: 'mia', meetingId: made.id, memberIds: ['tom'] }, TOOL);
  assert.equal(await deps.meetings.response(made.id, 'tom'), 'pending');
});

test('the invitation names the meeting, team, Mountain time, venue, notes and inviter, with three answer links', () => {
  const words = meetingInvitationText({ meeting: MEETING, teamName: 'Design', inviterName: 'Mia', siteUrl: 'https://app.example.com/' });
  assert.equal(words.subject, 'Meeting invitation: Kickoff');
  assert.match(words.text, /^Mia invited you to a meeting of Design in WaveCenter\./);
  assert.match(words.text, /When: Tuesday, December 1, 2026 at 2:30 PM Mountain time/);
  assert.match(words.text, /Where: Zoom <link>/);
  assert.match(words.text, /Notes: Bring "ideas" & questions/);
  for (const [label, answer] of [['Accept', 'accepted'], ['Decline', 'declined'], ['Pending', 'pending']]) {
    assert.ok(words.text.includes(`${label}: https://app.example.com/meetings/${MEETING_ID}?answer=${answer}`), label);
    assert.ok(words.html.includes(`href="https://app.example.com/meetings/${MEETING_ID}?answer=${answer}"`), label);
    assert.ok(words.html.includes(`>${label}</a>`), label);
  }
  assert.ok(words.html.includes('Zoom &lt;link&gt;') && !words.html.includes('<link>'), 'what members typed is escaped in the email');
  assert.ok(words.html.includes('Bring &quot;ideas&quot; &amp; questions'));
  assert.match(words.text, /Replies to this email are not read/);
  const bare = meetingInvitationText({ meeting: { ...MEETING, venue: null, notes: null }, teamName: 'Design', inviterName: 'Mia', siteUrl: 'https://x' });
  assert.match(bare.text, /Where: Not said yet/);
  assert.doesNotMatch(bare.text, /Notes:/);
});

test('only a meeting answer page is a page to come back to after logging in', () => {
  assert.equal(meetingAnswerPath(MEETING_ID, 'declined'), `/meetings/${MEETING_ID}?answer=declined`);
  assert.equal(safeReturnPath(`/meetings/${MEETING_ID}?answer=accepted`), `/meetings/${MEETING_ID}?answer=accepted`);
  assert.equal(safeReturnPath(`/meetings/${MEETING_ID}`), `/meetings/${MEETING_ID}`);
  for (const bad of [
    'https://evil.example/meetings/' + MEETING_ID, '//evil.example', `/meetings/${MEETING_ID}?answer=maybe`, '/meetings/not-a-uuid',
    `/meetings/${MEETING_ID}?answer=accepted&x=1`, `/meetings/${MEETING_ID}/../../admin`, '/admin', '', undefined, 42,
  ]) {
    assert.equal(safeReturnPath(bad), null, String(bad));
  }
  assert.equal(longDate('2026-12-01'), 'Tuesday, December 1, 2026');
});

function sendSetup() {
  const delivered: { meetingId: string; memberId: string; subject: string; body: string; tool: string }[] = [];
  const recorded: [string, string][] = [];
  const emails: { to: string; subject: string; text: string; html?: string }[] = [];
  const inbox: InvitationInbox = {
    async deliver(meetingId, memberId, words, tool) {
      if (memberId === 'broken-inbox') throw new Error('database down');
      delivered.push({ meetingId, memberId, ...words, tool });
      return { id: `msg-${memberId}` };
    },
  };
  const addresses: MessageAddressBook = {
    async recipientEmail(messageId, senderId) {
      assert.equal(senderId, 'tom', 'addresses are looked up for messages the member saving sent');
      if (messageId === 'msg-no-address') return null;
      if (messageId === 'msg-limit') throw new CoreError('You have sent 20 messages in the last hour, so this one was not emailed.');
      return `${messageId.slice(4)}@example.com`;
    },
  };
  const mailer: Mailer = {
    async send(email) {
      if (email.to === 'bounce@example.com') throw new Error('The email service refused the email (HTTP 422).');
      emails.push(email);
    },
  };
  const messages = { async recordEmail(id: string, status: 'sent' | 'failed') { recorded.push([id, status]); return status; } };
  return { delivered, recorded, emails, deps: { inbox, messages, addresses }, mailer };
}

const SEND = { actorId: 'tom', meeting: MEETING, teamName: 'Design', inviterName: 'Tom', siteUrl: 'https://app.example.com' };

test('each new invitee but the owner gets one inbox message and one email', async () => {
  const t = sendSetup();
  const outcomes = await sendMeetingInvitations(t.deps, t.mailer, { ...SEND, memberIds: ['zoe', 'mia', 'ann'] }, TOOL);
  assert.deepEqual(outcomes, [
    { memberId: 'zoe', delivered: true, emailed: true },
    { memberId: 'ann', delivered: true, emailed: true },
  ]);
  assert.deepEqual(t.delivered.map((d) => d.memberId), ['zoe', 'ann'], 'the owner (mia) gets no inbox message');
  assert.deepEqual(t.emails.map((e) => e.to), ['zoe@example.com', 'ann@example.com'], 'and no email');
  assert.ok(t.delivered.every((d) => d.meetingId === MEETING_ID && d.tool === TOOL && d.subject === 'Meeting invitation: Kickoff'));
  assert.equal(t.delivered[0].body, t.emails[0].text, 'the inbox gets the same message as the email');
  assert.ok(t.emails[0].html?.includes('>Accept</a>'));
  assert.deepEqual(t.recorded, [['msg-zoe', 'sent'], ['msg-ann', 'sent']]);
  await assert.rejects(sendMeetingInvitations(t.deps, t.mailer, { ...SEND, memberIds: ['zoe'] }, ''), /must name the tool/);
});

test('an email that does not go says who and why; the inbox message still lands', async () => {
  const t = sendSetup();
  const outcomes = await sendMeetingInvitations(t.deps, t.mailer, { ...SEND, memberIds: ['bounce', 'no-address', 'limit', 'broken-inbox', 'zoe'] }, TOOL);
  assert.deepEqual(outcomes, [
    { memberId: 'bounce', delivered: true, emailed: false, reason: 'The email service refused the email (HTTP 422).' },
    { memberId: 'no-address', delivered: true, emailed: false, reason: 'WaveCenter found no email address for them' },
    { memberId: 'limit', delivered: true, emailed: false, reason: 'You have sent 20 messages in the last hour, so this one was not emailed.' },
    { memberId: 'broken-inbox', delivered: false, emailed: false, reason: 'WaveCenter could not put the invitation in their inbox' },
    { memberId: 'zoe', delivered: true, emailed: true },
  ]);
  assert.deepEqual(t.recorded, [['msg-bounce', 'failed'], ['msg-no-address', 'failed'], ['msg-limit', 'failed'], ['msg-zoe', 'sent']]);

  const noMail = sendSetup();
  const unsent = await sendMeetingInvitations(noMail.deps, null, { ...SEND, memberIds: ['zoe'] }, TOOL);
  assert.deepEqual(unsent, [{ memberId: 'zoe', delivered: true, emailed: false, reason: 'WaveCenter has no email service set up yet' }]);
  assert.equal(noMail.delivered.length, 1, 'without RESEND_API_KEY the inbox message still lands');
  const noBook = sendSetup();
  const unlooked = await sendMeetingInvitations({ ...noBook.deps, addresses: null }, noBook.mailer, { ...SEND, memberIds: ['zoe'] }, TOOL);
  assert.equal(unlooked[0].emailed, false);
  assert.equal(noBook.emails.length, 0);
});

test('the answers migration: three answers, the invitee alone sets theirs, invitations score nothing', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261129143000_meeting_invite_responses.sql', import.meta.url), 'utf8');
  assert.match(sql, /response\s+text\s+not null default 'pending'/);
  assert.match(sql, /check \(response in \('pending', 'accepted', 'declined'\)\)/);
  assert.match(sql, /grant update \(response, tool\) on public\.meeting_invites to authenticated;/);
  assert.doesNotMatch(sql, /grant update \([^)]*(member_id|meeting_id|notified_at|responded_at)/);
  assert.match(sql, /for update to authenticated\s+using \(member_id = \(select auth\.uid\(\)\)\)\s+with check \(member_id = \(select auth\.uid\(\)\)\)/);
  assert.match(sql, /if member = owner then/);
  assert.match(sql, /and i\.notified_at is null;\s+if not found then/);
  assert.match(sql, /new\.sender_id <> new\.recipient_id and new\.meeting_id is null then\s+perform public\.record_engagement/);
  assert.match(sql, /revoke execute on function public\.send_meeting_invitation\(uuid, uuid, text, text, text\) from public, anon;/);
  assert.doesNotMatch(sql.replace(/--.*$/gm, ''), /create table|game_scoring_rules/i, 'no new table, and no rule or points changed');
});
