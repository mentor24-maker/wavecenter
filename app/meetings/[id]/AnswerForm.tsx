"use client";

/**
 * The one confirming click on a meeting's answer page (WC-297): the answer
 * the email's button chose is already picked; Confirm saves it. The member
 * may pick another first. Nothing is called saved until the server says the
 * database took it (engineering rule 6).
 */
import { useState, useTransition } from "react";
import { INVITE_RESPONSES, RESPONSE_CHOICE, RESPONSE_LABEL, type InviteResponse } from "../../../core/meetings.ts";
import { answerMeetingAction, type MeetingAnswerResult } from "../../teams/meetingActions";

export default function AnswerForm({ meetingId, picked }: { meetingId: string; picked: InviteResponse }) {
  const [choice, setChoice] = useState<InviteResponse>(picked);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function confirm() {
    setNotice(null);
    startTransition(async () => {
      let result: MeetingAnswerResult;
      try {
        result = await answerMeetingAction(meetingId, choice);
      } catch {
        result = { ok: false, error: "Could not reach WaveCenter. Check your connection and try again." };
      }
      if (result.ok) {
        setNotice({ error: false, text: `Saved. Your answer is ${RESPONSE_LABEL[result.response]}.` });
      } else setNotice({ error: true, text: `Your answer was not saved. ${result.error}` });
    });
  }

  return (
    <form
      className="stack panel"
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
      {notice && <p className={notice.error ? "error" : "note"} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </form>
  );
}
