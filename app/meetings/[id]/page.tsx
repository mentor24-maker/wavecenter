import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { clockTime, isInviteResponse, longDate, meetingAnswerPath, RESPONSE_LABEL, safeReturnPath } from "../../../core/meetings.ts";
import { headerPoints, type HeaderPoints } from "../../lib/engagementStore";
import { supabaseMeetingStore } from "../../lib/meetingStore";
import { headerName } from "../../lib/memberProfileStore";
import { currentUser, SIGN_IN_CHECK_FAILED, supabaseForRequest } from "../../lib/supabase";
import { supabaseTeamStore } from "../../lib/teamStore";
import { MessageProvider } from "../../MessageStrip";
import SiteHeader from "../../SiteHeader";
import AnswerForm from "./AnswerForm";
import TitleRow from "../../TitleRow";

/** A meeting id is a UUID; anything else cannot be a meeting, so it is not asked for. */
const MEETING_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where a meeting invitation is answered (Dane, 2026-11-29, WC-297): each of
 * the email's three buttons opens this page with its answer picked
 * (`?answer=accepted`, `declined` or `pending`), and one click on Confirm
 * saves it. A visitor who is not logged in is sent to log in first, and the
 * log-in brings them straight back here with the same answer picked (Dane:
 * "it remembers the click origin and goes straight to the confirmation
 * page"). Nothing is saved until Confirm. Every missing or failed part says
 * why (engineering rule 7).
 */
export default async function MeetingAnswerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ answer?: string | string[] }>;
}) {
  const { id } = await params;
  const { answer } = await searchParams;
  const picked = typeof answer === "string" && isInviteResponse(answer) ? answer : undefined;
  const supabase = await supabaseForRequest();
  const { user, checkFailed } = supabase ? await currentUser(supabase) : { user: null, checkFailed: false };
  if (supabase && !user && !checkFailed) {
    const back = safeReturnPath(meetingAnswerPath(id, picked));
    redirect(back ? `/sign-in?next=${encodeURIComponent(back)}` : "/sign-in");
  }

  if (!supabase || !user) {
    return (
      <Shell>
        <p className="error" role="alert">
          {!supabase ? "This copy of WaveCenter has no database settings, so there is no meeting to show." : SIGN_IN_CHECK_FAILED}
        </p>
      </Shell>
    );
  }

  const [name, points] = await Promise.all([headerName(supabase, user), headerPoints(supabase, user.id)]);
  const store = supabaseMeetingStore(supabase);
  let loaded;
  try {
    const meeting = MEETING_ID.test(id) ? await store.get(id) : null;
    loaded = meeting
      ? { meeting, response: await store.response(meeting.id, user.id), team: await supabaseTeamStore(supabase).get(meeting.teamId) }
      : null;
  } catch (err) {
    return (
      <Shell name={name} points={points}>
        <p className="error" role="alert">
          This meeting could not be loaded: {err instanceof Error ? err.message : String(err)}. Nothing has been lost; try reloading the page.
        </p>
      </Shell>
    );
  }

  if (!loaded) {
    return (
      <Shell name={name} points={points}>
        <p className="note" role="status">
          There is no such meeting: it may have been deleted, or the link is not whole. The <Link href="/teams">Teams page</Link> shows
          every meeting planned.
        </p>
      </Shell>
    );
  }

  const { meeting, response, team } = loaded;
  return (
    <Shell name={name} points={points}>
      <h2>{meeting.title}</h2>
      <dl className="task-facts">
        <dt>Team</dt>
        <dd>{team?.name ?? <span className="note">A team that is no longer listed</span>}</dd>
        <dt>When</dt>
        <dd>{longDate(meeting.date)} at {clockTime(meeting.startTime)} Mountain time</dd>
        <dt>Venue</dt>
        <dd>{meeting.venue ?? <span className="note">Not said yet</span>}</dd>
        {meeting.notes && (
          <>
            <dt>Notes</dt>
            <dd className="task-notes">{meeting.notes}</dd>
          </>
        )}
      </dl>
      {response === null ? (
        <p className="note" role="status">
          You are not invited to this meeting, so there is nothing to answer. If the invitation was sent to you, it may have been
          withdrawn; ask the person who invited you.
        </p>
      ) : (
        <>
          <p>Your answer now: <b>{RESPONSE_LABEL[response]}</b></p>
          <AnswerForm meetingId={meeting.id} picked={picked ?? response} />
        </>
      )}
      <p className="note">
        <Link href="/teams">See every meeting on the Teams page</Link>
      </p>
    </Shell>
  );
}

function Shell({ name, points, children }: { name?: string | null; points?: HeaderPoints; children: ReactNode }) {
  return (
    <>
      <SiteHeader name={name} points={points} />
      <MessageProvider>
        <main>
          <TitleRow title="Meeting Invitation" />
          {children}
        </main>
      </MessageProvider>
    </>
  );
}
