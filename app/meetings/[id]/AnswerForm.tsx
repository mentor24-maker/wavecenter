"use client";

/**
 * The one confirming click on a meeting's answer page (WC-297): the answer
 * the email's button chose is already picked; Confirm saves it. The member
 * may pick another first. Nothing is called saved until the server says the
 * database took it (engineering rule 6).
 */
import { useState, useTransition } from "react";
import { INVITE_RESPONSES, RESPONSE_CHOICE, RESPONSE_LABEL, type InviteResponse } from "../../../core/meetings.ts";
import { KeptErrors, useMessages, WorkingLine } from "../../MessageStrip";
import { answerMeetingAction, type MeetingAnswerResult } from "../../teams/meetingActions";

export default function AnswerForm({ meetingId, picked }: { meetingId: string; picked: InviteResponse }) {
  const [choice, setChoice] = useState<InviteResponse>(picked);
  const messages = useMessages();
  const scope = `answer:${meetingId}`;
  const [pending, startTransition] = useTransition();

  function confirm() {
    messages.retry(scope);
    const saving = messages.track(scope, "Saving…", async (): Promise<MeetingAnswerResult> => {
      try {
        return await answerMeetingAction(meetingId, choice);
      } catch {
        return { ok: false, error: "Could not reach WaveCenter. Check your connection and try again." };
      }
    });
    startTransition(async () => {
      const result = await saving;
      if (result.ok) {
        messages.success(scope, `Your answer was saved. It is ${RESPONSE_LABEL[result.response]}.`);
      } else messages.error(scope, `Your answer was not saved. ${result.error}`);
    });
  }

  return (
    <form
      className="stack panel"
      data-message-scope={scope}
      onSubmit={(e) => {
        e.preventDefault();
        confirm();
      }}
    >
      <fieldset>
        <legend>Will You Come?</legend>
        {INVITE_RESPONSES.map((r) => (
          <label key={r} className="block">
            <input type="radio" name="answer" value={r} checked={choice === r} disabled={pending} onChange={() => setChoice(r)} />{" "}
            {RESPONSE_CHOICE[r]}
          </label>
        ))}
      </fieldset>
      <button className="btn btn-save" type="submit" disabled={pending}>
        {pending ? "Saving…" : `Confirm My Answer: ${RESPONSE_CHOICE[choice]}`}
      </button>
      <WorkingLine scope={scope} />
      <KeptErrors scope={scope} />
    </form>
  );
}
