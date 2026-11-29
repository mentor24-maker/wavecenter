/**
 * The words the Meeting Manager shows after a Save that did not fully land.
 * Kept apart from the component so a test can pin them (engineering rule 6:
 * never call a change saved unless the database took it, and never call it
 * not saved when the database did take it).
 */
import { RESPONSE_LABEL, type InviteResponse } from "../../core/meetings.ts";

/** What a failed Save returns; `invitesFailed` means the meeting itself saved. */
export type MeetingSaveFailure = { ok: false; error: string; meetingId?: string; invitesFailed?: boolean };

/** One new invitee whose email did not go (WC-297); `inInbox` says whether the WaveCenter message landed. */
export type InvitationMiss = { memberId: string; inInbox: boolean; reason: string };

function withoutFinalStop(text: string): string {
  return text.trim().replace(/[.!]+$/, "");
}

/** The one message shown under the form after a Save that did not fully land. */
export function saveFailureText(result: MeetingSaveFailure): string {
  if (result.invitesFailed && result.meetingId) {
    return `The meeting saved, but the invitations did not: ${withoutFinalStop(result.error)}. Save again to retry the invitations.`;
  }
  return `Not saved. ${result.error}`;
}

/**
 * What the pop-up says after a Save that landed: the meeting is saved, how
 * many new invitees were sent the invitation, and, by name, anyone it did not
 * reach by email or at all, with the reason.
 */
export function savedText(title: string, sent: number, missed: readonly InvitationMiss[], nameOf: (memberId: string) => string): string {
  const parts = [`${title}: saved.`];
  const emailed = sent - missed.filter((m) => m.inInbox).length;
  if (sent > 0) {
    parts.push(
      emailed === sent
        ? `The invitation went to ${sent === 1 ? "the new invitee" : `all ${sent} new invitees`} by email and in their WaveCenter inbox.`
        : `The invitation is in ${sent === 1 ? "the new invitee’s" : `${sent} new invitees’`} WaveCenter inbox.`,
    );
  }
  for (const m of missed) {
    parts.push(
      m.inInbox
        ? `${nameOf(m.memberId)} was not emailed: ${withoutFinalStop(m.reason)}.`
        : `${nameOf(m.memberId)} was not sent the invitation at all: ${withoutFinalStop(m.reason)}.`,
    );
  }
  return parts.join(" ");
}

/** "Mia: Accepted, Tom: Pending": each invitee with their answer. */
export function answersText(invitees: readonly string[], answers: Readonly<Record<string, InviteResponse>>, nameOf: (memberId: string) => string): string {
  return invitees.map((id) => `${nameOf(id)}: ${RESPONSE_LABEL[answers[id] ?? "pending"]}`).join(", ");
}
