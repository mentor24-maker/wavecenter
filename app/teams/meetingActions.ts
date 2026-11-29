"use server";

/**
 * Planning, changing and deleting a team's meetings and who is invited, run
 * on the server through core (core/meetings.ts) as the tool `wavecenter`.
 *
 * Returns `{ ok: true }` only after the database confirmed the change.
 * Anything else comes back as `{ ok: false, error }` in plain words, and the
 * screen shows it without calling anything saved (engineering rule 6). When
 * a meeting saved but its invitations did not, the answer is marked
 * `invitesFailed` and carries the meeting's id, so the screen says the meeting
 * saved (never "not saved") and the next Save changes it rather than making
 * another.
 *
 * Once the invitations are saved, each member that Save newly invited, except
 * the meeting's owner, is sent the invitation (WC-297): into their WaveCenter
 * inbox and by email, through core's sendMeetingInvitations. Their email
 * addresses are looked up and used here on the server, never sent back. The
 * answer says who was not emailed, or not reached at all, and why; the
 * meeting and its invitations stay saved either way.
 */
import { revalidatePath } from "next/cache";
import {
  changeMeetingInvites, createMeeting, deleteMeeting, respondToMeeting, sendMeetingInvitations, updateMeeting,
  type InviteResponse, type Meeting, type MeetingDeps, type MeetingInput,
} from "../../core/meetings.ts";
import { senderName } from "../../core/messages.ts";
import { CoreError, WAVECENTER_TOOL } from "../../core/tool.ts";
import { resendMailer } from "../lib/mailer";
import { supabaseMemberProfileStore } from "../lib/memberProfileStore";
import { supabaseInvitationInbox, supabaseMeetingStore } from "../lib/meetingStore";
import { serviceAddressBook } from "../lib/messageAddressBook";
import { supabaseMessageStore } from "../lib/messageStore";
import { requestOrigin } from "../lib/requestOrigin";
import { currentUser, supabaseForRequest } from "../lib/supabase";
import { supabaseTeamStore } from "../lib/teamStore";
import type { InvitationMiss, MeetingSaveFailure } from "./meetingView";

export type MeetingSaveResult = { ok: true; meetingId: string; sent: number; missed: InvitationMiss[] } | MeetingSaveFailure;
export type MeetingDeleteResult = { ok: true } | { ok: false; error: string };
export type MeetingAnswerResult = { ok: true; response: InviteResponse } | { ok: false; error: string };

type Client = NonNullable<Awaited<ReturnType<typeof supabaseForRequest>>>;
type Signed = { deps: MeetingDeps; actorId: string; supabase: Client } | { error: string };

async function signIn(what: string): Promise<Signed> {
  const supabase = await supabaseForRequest();
  if (!supabase) return { error: "This copy of WaveCenter has no database settings, so nothing can be saved." };
  const { user, checkFailed } = await currentUser(supabase);
  if (!user) {
    return {
      error: checkFailed
        ? `WaveCenter could not check that you are signed in, so the ${what} did not happen. Try again in a minute.`
        : `You are signed out, so the ${what} did not happen. Reload the page and log in again.`,
    };
  }
  return { deps: { meetings: supabaseMeetingStore(supabase), teams: supabaseTeamStore(supabase) }, actorId: user.id, supabase };
}

function plain(err: unknown, what: string): string {
  if (err instanceof CoreError) return err.message;
  console.error(`meetings: the ${what} failed:`, err);
  return `The ${what} did not happen. Nothing was saved; try again.`;
}

/**
 * Save a meeting (a new one when `meetingId` is null) for `teamId`, then make
 * its invitations exactly `invitees`.
 */
export async function saveMeetingAction(
  meetingId: string | null,
  teamId: string,
  input: MeetingInput,
  invitees: string[],
): Promise<MeetingSaveResult> {
  let signed: Signed;
  try {
    signed = await signIn("save");
  } catch (err) {
    return { ok: false, error: plain(err, "save") };
  }
  if ("error" in signed) return { ok: false, error: signed.error };
  const { deps, actorId, supabase } = signed;

  let saved: Meeting;
  try {
    saved = meetingId
      ? await updateMeeting(deps, { actorId, meetingId, ...input }, WAVECENTER_TOOL)
      : await createMeeting(deps, { actorId, teamId, ...input }, WAVECENTER_TOOL);
  } catch (err) {
    return { ok: false, error: plain(err, "save") };
  }
  const savedId = saved.id;
  revalidatePath("/teams");

  let added: string[];
  try {
    added = (await changeMeetingInvites(deps, { actorId, meetingId: savedId, memberIds: invitees }, WAVECENTER_TOOL)).added;
  } catch (err) {
    // The meeting itself is saved, so this answer must not say "nothing was saved".
    let why: string;
    if (err instanceof CoreError) why = err.message;
    else {
      console.error("meetings: the invitations failed:", err);
      why = "the database did not take them";
    }
    return { ok: false, meetingId: savedId, invitesFailed: true, error: why };
  }
  if (added.length === 0) return { ok: true, meetingId: savedId, sent: 0, missed: [] };

  try {
    const team = await deps.teams.get(saved.teamId).catch(() => null);
    // The invitation names its sender as other members see them: their
    // display name only when their profile is public, anonymous otherwise.
    const inviterName = senderName(await supabaseMemberProfileStore(supabase, actorId).get().catch(() => null));
    const outcomes = await sendMeetingInvitations(
      { inbox: supabaseInvitationInbox(supabase), messages: supabaseMessageStore(supabase), addresses: serviceAddressBook() },
      resendMailer(),
      { actorId, meeting: saved, teamName: team?.name ?? "a WaveCenter team", inviterName, memberIds: added, siteUrl: await requestOrigin() },
      WAVECENTER_TOOL,
    );
    for (const o of outcomes) if (!o.delivered) console.error(`meetings: an invitation to ${savedId} did not reach an inbox: ${o.reason}`);
    return {
      ok: true,
      meetingId: savedId,
      sent: outcomes.filter((o) => o.delivered).length,
      missed: outcomes.flatMap((o) => (o.emailed ? [] : [{ memberId: o.memberId, inInbox: o.delivered, reason: o.reason }])),
    };
  } catch (err) {
    console.error("meetings: sending the invitations failed:", err);
    return {
      ok: true,
      meetingId: savedId,
      sent: 0,
      missed: added.map((memberId) => ({ memberId, inInbox: false, reason: "WaveCenter could not send the invitations" })),
    };
  }
}

/** The signed-in member answers their own invitation: Accept, Decline or Pending. */
export async function answerMeetingAction(meetingId: string, response: string): Promise<MeetingAnswerResult> {
  try {
    const signed = await signIn("answer");
    if ("error" in signed) return { ok: false, error: signed.error };
    const saved = await respondToMeeting(signed.deps.meetings, { actorId: signed.actorId, meetingId, response }, WAVECENTER_TOOL);
    revalidatePath("/teams");
    revalidatePath(`/meetings/${meetingId}`);
    return { ok: true, response: saved };
  } catch (err) {
    if (err instanceof CoreError) return { ok: false, error: err.message };
    console.error("meetings: an answer failed:", err);
    return { ok: false, error: "Your answer did not save. It is as it was; try again." };
  }
}

export async function deleteMeetingAction(meetingId: string): Promise<MeetingDeleteResult> {
  try {
    const signed = await signIn("delete");
    if ("error" in signed) return { ok: false, error: signed.error };
    await deleteMeeting(signed.deps, { actorId: signed.actorId, meetingId }, WAVECENTER_TOOL);
  } catch (err) {
    return { ok: false, error: plain(err, "delete") };
  }
  revalidatePath("/teams");
  return { ok: true };
}
