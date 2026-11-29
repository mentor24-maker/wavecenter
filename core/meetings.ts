/**
 * Meetings: a team's planned get-togethers (Dane, 2026-11-22, WC-204, "Add a
 * Meeting Manager to the Teams page": "a dropdown selector for the team, a
 * calendar table with clickable dates to pop-up a meeting details page. In
 * that page, include a field for details about the venue (e.g. Zoom, Google
 * Meet, etc.) and the ability to invite members").
 *
 * Who may do what (Dane, on WC-204, "B": any member of that team, inviting
 * anyone): every role that may view teams sees every meeting; a member of a
 * meeting's team makes, changes and deletes it and invites and uninvites
 * members; anyone with a WaveCenter account may be invited.
 *
 * Invitations are sent and answered (Dane, 2026-11-29, WC-297): each member
 * newly invited by a save, except the meeting's owner (the member who made
 * it), gets the invitation in their WaveCenter inbox and by email
 * (sendMeetingInvitations). The email has three buttons, Accept, Decline and
 * Pending; each opens WaveCenter (logging in first when needed) on the
 * meeting's answer page with that answer picked, and one more click confirms
 * it (Dane: "two clicks after opening the email"). Only the invitee sets
 * their own answer (respondToMeeting); every invitation starts Pending.
 * Nothing about meetings is scored.
 *
 * A meeting's date and start time are Mountain time, kept as typed.
 *
 * Like teams (core/teams.ts), meetings are reached through a store a client
 * supplies, and every change names its tool. The database's row-level
 * security repeats who may do what (supabase/migrations/20261123120000_meetings.sql).
 */
import type { Mailer, MessageAddressBook, MessageStore } from './messages.ts';
import type { TeamStore } from './teams.ts';
import { CoreError, requireTool } from './tool.ts';

/** The longest title, venue and notes a meeting holds. The migration checks the same. */
export const MEETING_TITLE_MAX = 120;
export const MEETING_VENUE_MAX = 300;
export const MEETING_NOTES_MAX = 2000;

/** One meeting, in core's own names. */
export interface Meeting {
  id: string;
  teamId: string;
  title: string;
  /** The Mountain time date, "YYYY-MM-DD". */
  date: string;
  /** The Mountain time start, "HH:MM" on a 24-hour clock. */
  startTime: string;
  /** Where it happens, in the planner's words ("Zoom", a link, a room). Null means not said. */
  venue: string | null;
  /** Null means none. */
  notes: string | null;
  /** The tool that last changed this record. */
  tool: string;
  createdAt: string;
  /** Null once the member who made it has left. */
  createdBy: string | null;
}

/** What a planner asks to save. A blank venue or notes means none. */
export interface MeetingInput {
  title: string;
  date: string;
  startTime: string;
  venue: string | null;
  notes: string | null;
}

/** A meeting's fields once core has checked and tidied them. */
export type MeetingFields = Pick<Meeting, 'title' | 'date' | 'startTime' | 'venue' | 'notes'>;

/** What core needs from storage for meetings. */
export interface MeetingStore {
  get(id: string): Promise<Meeting | null>;
  /** Make the meeting. Returns what was saved, or null if nothing was. */
  insert(teamId: string, fields: MeetingFields, tool: string): Promise<Meeting | null>;
  /** Change the meeting. Returns what is now saved, or null if nothing was. */
  update(id: string, fields: MeetingFields, tool: string): Promise<Meeting | null>;
  /** Delete the meeting and its invitations. True only if a meeting was deleted. */
  remove(id: string): Promise<boolean>;
  /** The ids of the members invited to the meeting. */
  invitees(meetingId: string): Promise<string[]>;
  /** True only if the member is now invited. */
  invite(meetingId: string, memberId: string, tool: string): Promise<boolean>;
  /** True only if an invitation was removed. */
  uninvite(meetingId: string, memberId: string): Promise<boolean>;
  /** The member's answer to their invitation, or null when they are not invited. */
  response(meetingId: string, memberId: string): Promise<InviteResponse | null>;
  /** The signed-in member's own answer, set. Returns the answer now saved, or null if nothing was. */
  respond(meetingId: string, memberId: string, response: InviteResponse, tool: string): Promise<InviteResponse | null>;
}

/**
 * An invitee's answer (Dane, WC-297: "accept, decline, or pending"). Every
 * invitation starts `pending`. The migration checks the same three
 * (20261129143000_meeting_invite_responses.sql).
 */
export type InviteResponse = 'pending' | 'accepted' | 'declined';

/** The three answers, in the order the email and the screen offer them. */
export const INVITE_RESPONSES: readonly InviteResponse[] = ['accepted', 'declined', 'pending'];

/** What a button offers: "Accept", "Decline", "Pending". */
export const RESPONSE_CHOICE: Record<InviteResponse, string> = { accepted: 'Accept', declined: 'Decline', pending: 'Pending' };

/** How an answer reads once given: "Accepted", "Declined", "Pending". */
export const RESPONSE_LABEL: Record<InviteResponse, string> = { accepted: 'Accepted', declined: 'Declined', pending: 'Pending' };

export function isInviteResponse(value: unknown): value is InviteResponse {
  return value === 'pending' || value === 'accepted' || value === 'declined';
}

/** What a meeting change needs: the meetings, and the teams (to know who is on which). */
export interface MeetingDeps {
  meetings: MeetingStore;
  teams: TeamStore;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Is this a real calendar date written "YYYY-MM-DD"? */
export function isCalendarDate(value: string): boolean {
  const m = DATE_PATTERN.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 9999 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

/** How many days the month has (month 1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Check and tidy what a planner typed. Throws a CoreError saying what to fix. */
export function checkMeeting(input: MeetingInput): MeetingFields {
  const title = (input.title ?? '').trim();
  if (!title) throw new CoreError('A meeting needs a title.');
  if (title.length > MEETING_TITLE_MAX) throw new CoreError(`A meeting title can be at most ${MEETING_TITLE_MAX} characters.`);
  const date = (input.date ?? '').trim();
  if (!isCalendarDate(date)) throw new CoreError('A meeting needs a real date.');
  const startTime = (input.startTime ?? '').trim().slice(0, 5);
  if (!TIME_PATTERN.test(startTime)) throw new CoreError('A meeting needs a start time, for example 10:00.');
  const venue = (input.venue ?? '').trim() || null;
  if (venue && venue.length > MEETING_VENUE_MAX) throw new CoreError(`A venue can be at most ${MEETING_VENUE_MAX} characters.`);
  const notes = (input.notes ?? '').trim() || null;
  if (notes && notes.length > MEETING_NOTES_MAX) throw new CoreError(`Meeting notes can be at most ${MEETING_NOTES_MAX} characters.`);
  return { title, date, startTime, venue, notes };
}

/** May `memberId` plan meetings for the team? Only its own members may (Dane, WC-204, "B"). */
export async function mayPlanMeetings(teams: TeamStore, teamId: string, memberId: string): Promise<boolean> {
  return teams.hasMember(teamId, memberId);
}

async function requirePlanner(deps: MeetingDeps, teamId: string, actorId: string, doing: string): Promise<void> {
  if (!(await deps.teams.get(teamId))) {
    throw new CoreError('That team no longer exists. Reload the page to see the teams as they are now.');
  }
  if (!(await mayPlanMeetings(deps.teams, teamId, actorId))) {
    throw new CoreError(`Only a member of this team can ${doing}.`);
  }
}

async function requireMeeting(deps: MeetingDeps, meetingId: string): Promise<Meeting> {
  const meeting = await deps.meetings.get(meetingId);
  if (!meeting) throw new CoreError('That meeting no longer exists. Reload the page to see the meetings as they are now.');
  return meeting;
}

function sameFields(saved: Meeting, fields: MeetingFields): boolean {
  return (
    saved.title === fields.title &&
    saved.date === fields.date &&
    saved.startTime === fields.startTime &&
    saved.venue === fields.venue &&
    saved.notes === fields.notes
  );
}

/** `actorId` plans a meeting for a team they are on, on behalf of `tool`. */
export async function createMeeting(
  deps: MeetingDeps,
  change: { actorId: string; teamId: string } & MeetingInput,
  tool: string,
): Promise<Meeting> {
  const named = requireTool(tool);
  const fields = checkMeeting(change);
  await requirePlanner(deps, change.teamId, change.actorId, 'plan its meetings');
  const saved = await deps.meetings.insert(change.teamId, fields, named);
  if (!saved || saved.teamId !== change.teamId || !sameFields(saved, fields)) {
    throw new CoreError('The meeting did not save. Nothing changed; try again.');
  }
  return saved;
}

/** `actorId` changes a meeting of a team they are on, on behalf of `tool`. */
export async function updateMeeting(
  deps: MeetingDeps,
  change: { actorId: string; meetingId: string } & MeetingInput,
  tool: string,
): Promise<Meeting> {
  const named = requireTool(tool);
  const fields = checkMeeting(change);
  const meeting = await requireMeeting(deps, change.meetingId);
  await requirePlanner(deps, meeting.teamId, change.actorId, 'change its meetings');
  const saved = await deps.meetings.update(change.meetingId, fields, named);
  if (!saved || !sameFields(saved, fields)) throw new CoreError('The change did not save. The meeting is as it was; try again.');
  return saved;
}

/** `actorId` deletes a meeting of a team they are on, and its invitations, on behalf of `tool`. */
export async function deleteMeeting(deps: MeetingDeps, change: { actorId: string; meetingId: string }, tool: string): Promise<void> {
  requireTool(tool);
  const meeting = await requireMeeting(deps, change.meetingId);
  await requirePlanner(deps, meeting.teamId, change.actorId, 'delete its meetings');
  if (!(await deps.meetings.remove(change.meetingId))) throw new CoreError('The meeting was not deleted. Try again.');
}

/**
 * `actorId` makes the meeting's invitations exactly `memberIds` (anyone with
 * an account; Dane, WC-204, "B"), on behalf of `tool`: it invites the new
 * ones, uninvites the dropped ones, then reads the list back. Returns who is
 * invited now, and who this change invited (the members to send the
 * invitation to; anyone invited before is not sent it again).
 */
export async function changeMeetingInvites(
  deps: MeetingDeps,
  change: { actorId: string; meetingId: string; memberIds: readonly string[] },
  tool: string,
): Promise<{ invitees: string[]; added: string[] }> {
  const named = requireTool(tool);
  const meeting = await requireMeeting(deps, change.meetingId);
  await requirePlanner(deps, meeting.teamId, change.actorId, 'invite members to its meetings');
  const wanted = new Set(change.memberIds.filter((id) => typeof id === 'string' && id.trim() !== ''));
  const before = new Set(await deps.meetings.invitees(change.meetingId));
  for (const id of before) {
    if (!wanted.has(id) && !(await deps.meetings.uninvite(change.meetingId, id))) {
      throw new CoreError('An invitation was not removed. Reload the page to see who is invited now, then try again.');
    }
  }
  const added: string[] = [];
  for (const id of wanted) {
    if (before.has(id)) continue;
    if (!(await deps.meetings.invite(change.meetingId, id, named))) {
      throw new CoreError('An invitation was not saved. Reload the page to see who is invited now, then try again.');
    }
    added.push(id);
  }
  const after = await deps.meetings.invitees(change.meetingId);
  if (after.length !== wanted.size || after.some((id) => !wanted.has(id))) {
    throw new CoreError('The invitations did not all save. Reload the page to see who is invited now, then try again.');
  }
  return { invitees: after, added };
}

/** `changeMeetingInvites`, answering only who is invited now. */
export async function setMeetingInvites(
  deps: MeetingDeps,
  change: { actorId: string; meetingId: string; memberIds: readonly string[] },
  tool: string,
): Promise<string[]> {
  return (await changeMeetingInvites(deps, change, tool)).invitees;
}

/**
 * `actorId` answers their own invitation to a meeting, on behalf of `tool`.
 * Only the invited member may (the database repeats it). Returns the answer
 * now saved; throws a CoreError if they are not invited, the answer is not
 * one of the three, or the store did not save it (engineering rule 6).
 */
export async function respondToMeeting(
  store: MeetingStore,
  change: { actorId: string; meetingId: string; response: string },
  tool: string,
): Promise<InviteResponse> {
  const named = requireTool(tool);
  if (!change.actorId) throw new CoreError('You are signed out, so your answer was not saved.');
  if (!isInviteResponse(change.response)) throw new CoreError('An answer is Accept, Decline or Pending.');
  if (!(await store.get(change.meetingId))) {
    throw new CoreError('That meeting no longer exists. Reload the page to see the meetings as they are now.');
  }
  if ((await store.response(change.meetingId, change.actorId)) === null) {
    throw new CoreError('Only an invited member can answer this invitation, and you are not invited to this meeting.');
  }
  const saved = await store.respond(change.meetingId, change.actorId, change.response, named);
  if (saved !== change.response) throw new CoreError('Your answer did not save. It is as it was; try again.');
  return saved;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where an invitee answers: the meeting's answer page, with `response` picked when given. */
export function meetingAnswerPath(meetingId: string, response?: InviteResponse): string {
  return `/meetings/${encodeURIComponent(meetingId)}${response ? `?answer=${response}` : ''}`;
}

/**
 * The page to come back to after logging in, when it is a meeting's answer
 * page (the only one an email sends a signed-out member to), or null. Only
 * that exact shape passes, so the log-in form can never be used to send a
 * visitor anywhere else.
 */
export function safeReturnPath(next: unknown): string | null {
  if (typeof next !== 'string') return null;
  const m = /^\/meetings\/([^/?#]+)(?:\?answer=([a-z]+))?$/.exec(next);
  if (!m || !UUID_PATTERN.test(m[1])) return null;
  if (m[2] !== undefined && !isInviteResponse(m[2])) return null;
  return next;
}

/** "2026-12-01" → "Tuesday, December 1, 2026": a Mountain time date, read as it was typed. */
export function longDate(date: string): string {
  if (!isCalendarDate(date)) return date;
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    .format(new Date(`${date}T12:00:00Z`));
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * The invitation, as the inbox message and the email carry it (Dane: "the
 * same message" in both): the meeting's title, team, Mountain time date and
 * start, venue and notes, who invited them, and how to answer. `text` is the
 * inbox message and the email's plain text; `html` is the email with its
 * three buttons. `siteUrl` is this copy of WaveCenter's address, so the links
 * come back to it.
 */
export function meetingInvitationText(invitation: {
  meeting: Pick<Meeting, 'id' | 'title' | 'date' | 'startTime' | 'venue' | 'notes'>;
  teamName: string;
  inviterName: string;
  siteUrl: string;
}): { subject: string; text: string; html: string } {
  const { meeting, teamName, inviterName } = invitation;
  const site = invitation.siteUrl.replace(/\/+$/, '');
  const when = `${longDate(meeting.date)} at ${clockTime(meeting.startTime)} Mountain time`;
  const where = meeting.venue ?? 'Not said yet';
  const link = (r: InviteResponse) => `${site}${meetingAnswerPath(meeting.id, r)}`;
  const footer =
    `Replies to this email are not read, and ${inviterName} does not see your email address. ` +
    `You can also answer from the meeting on the Teams page in WaveCenter.`;
  const text =
    `${inviterName} invited you to a meeting of ${teamName} in WaveCenter.\n\n` +
    `${meeting.title}\nWhen: ${when}\nWhere: ${where}\n` +
    (meeting.notes ? `Notes: ${meeting.notes}\n` : '') +
    `\nWill you come? Pick an answer, then confirm it in WaveCenter:\n` +
    INVITE_RESPONSES.map((r) => `${RESPONSE_CHOICE[r]}: ${link(r)}`).join('\n') +
    `\n\n--\n${footer}`;
  const row = (label: string, value: string) =>
    `<tr><td style="padding:2px 12px 2px 0;color:#555;vertical-align:top">${label}</td><td style="padding:2px 0">${escapeHtml(value).replace(/\n/g, '<br>')}</td></tr>`;
  const button = (r: InviteResponse) =>
    `<a href="${escapeHtml(link(r))}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 18px;border-radius:6px;` +
    `background:${r === 'accepted' ? '#1d6b3a' : r === 'declined' ? '#8a1f1f' : '#555'};color:#fff;text-decoration:none;font-weight:bold">${RESPONSE_CHOICE[r]}</a>`;
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#222">` +
    `<p>${escapeHtml(inviterName)} invited you to a meeting of ${escapeHtml(teamName)} in WaveCenter.</p>` +
    `<h2 style="margin:16px 0 8px">${escapeHtml(meeting.title)}</h2>` +
    `<table style="border-collapse:collapse">${row('When', when)}${row('Where', where)}${meeting.notes ? row('Notes', meeting.notes) : ''}</table>` +
    `<p style="margin-top:20px">Will you come? Pick an answer, then confirm it in WaveCenter:</p>` +
    `<p>${INVITE_RESPONSES.map(button).join('')}</p>` +
    `<p style="color:#666;font-size:13px">${escapeHtml(footer)}</p></div>`;
  return { subject: `Meeting invitation: ${meeting.title}`, text, html };
}

/**
 * Where an invitation is put in an invitee's WaveCenter inbox, from the
 * signed-in member: the database's `send_meeting_invitation`, which repeats
 * the rules (a member of the meeting's team, an invited member who is not
 * the owner, once per invitation) and scores nothing. Returns the message's
 * id; throws if it is refused.
 */
export interface InvitationInbox {
  deliver(meetingId: string, memberId: string, words: { subject: string; body: string }, tool: string): Promise<{ id: string }>;
}

/** How one invitation went. In the inbox or not, and emailed or not, with the reason when not. */
export type InvitationOutcome =
  | { memberId: string; delivered: true; emailed: true }
  | { memberId: string; delivered: true; emailed: false; reason: string }
  | { memberId: string; delivered: false; emailed: false; reason: string };

/**
 * Who a save's new invitations go to: everyone it invited except the
 * meeting's owner (Dane, WC-297, "except the owner"; the member who made the
 * meeting) and the member saving, who needs no invitation from themselves.
 */
export function invitationRecipients(meeting: Pick<Meeting, 'createdBy'>, actorId: string, added: readonly string[]): string[] {
  return [...new Set(added)].filter((id) => id !== meeting.createdBy && id !== actorId);
}

/**
 * `actorId` sends `memberIds` (the members a save newly invited) the
 * invitation to `meeting`, on behalf of `tool`: first into their WaveCenter
 * inbox, then by email through `mailer` (null when this copy has no email
 * set up), to the address `deps.addresses` finds (null when it cannot look
 * addresses up), recording each email's result on the message. The owner
 * and the actor are skipped (invitationRecipients). One invitation failing
 * never stops the others; each outcome says what happened, so the screen
 * can name who was not emailed (engineering rule 6).
 */
export async function sendMeetingInvitations(
  deps: { inbox: InvitationInbox; messages: Pick<MessageStore, 'recordEmail'>; addresses: MessageAddressBook | null },
  mailer: Mailer | null,
  invitation: { actorId: string; meeting: Meeting; teamName: string; inviterName: string; memberIds: readonly string[]; siteUrl: string },
  tool: string,
): Promise<InvitationOutcome[]> {
  const named = requireTool(tool);
  const words = meetingInvitationText(invitation);
  const outcomes: InvitationOutcome[] = [];
  for (const memberId of invitationRecipients(invitation.meeting, invitation.actorId, invitation.memberIds)) {
    let messageId: string;
    try {
      messageId = (await deps.inbox.deliver(invitation.meeting.id, memberId, { subject: words.subject, body: words.text }, named)).id;
      if (!messageId) throw new Error('no message id came back');
    } catch (err) {
      outcomes.push({
        memberId, delivered: false, emailed: false,
        reason: err instanceof CoreError ? err.message : 'WaveCenter could not put the invitation in their inbox',
      });
      continue;
    }
    let reason: string | null = null;
    if (!mailer) reason = 'WaveCenter has no email service set up yet';
    else if (!deps.addresses) reason = 'WaveCenter cannot look up members’ email addresses yet';
    else {
      try {
        const to = await deps.addresses.recipientEmail(messageId, invitation.actorId);
        if (!to) reason = 'WaveCenter found no email address for them';
        else {
          try {
            await mailer.send({ to, subject: words.subject, text: words.text, html: words.html });
          } catch (err) {
            reason = err instanceof Error ? err.message : String(err);
          }
        }
      } catch (err) {
        reason = err instanceof CoreError ? err.message : 'WaveCenter could not look up their email address';
      }
    }
    try {
      await deps.messages.recordEmail(messageId, reason === null ? 'sent' : 'failed');
    } catch {
      // The email's result is only bookkeeping; what the member is told below is still true.
    }
    outcomes.push(reason === null ? { memberId, delivered: true, emailed: true } : { memberId, delivered: true, emailed: false, reason });
  }
  return outcomes;
}

/** Today's date in Mountain time, "YYYY-MM-DD". */
export function mountainToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * A month laid out as a calendar, Sunday first: weeks of seven cells, each
 * "YYYY-MM-DD" or null for a day outside the month.
 */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = daysInMonth(year, month);
  const cells: (string | null)[] = Array.from({ length: first }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** The month before or after (month 1–12), by `step` months. */
export function shiftMonth(year: number, month: number, step: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + step;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** "10:00" → "10:00 AM", "14:30" → "2:30 PM": how a start time reads on screen (Mountain time). */
export function clockTime(startTime: string): string {
  const m = TIME_PATTERN.exec(startTime.slice(0, 5));
  if (!m) return startTime;
  const hour = Number(m[1]);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${m[2]} ${hour < 12 ? 'AM' : 'PM'}`;
}
